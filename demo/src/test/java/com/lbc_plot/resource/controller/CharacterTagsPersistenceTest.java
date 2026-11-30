package com.lbc_plot.resource.controller;

import com.lbc_plot.common.util.TagUtils;
import com.lbc_plot.resource.character.CharacterCardImageCache;
import com.lbc_plot.resource.dao.CharacterDAO;
import com.lbc_plot.resource.dao.MyCharacterMapper;
import com.lbc_plot.resource.dao.PortraitMapper;
import com.lbc_plot.resource.model.MyCharacter;
import com.lbc_plot.resource.service.CharacterFolderService;

import helpers.SQLiteTestDatabaseManager;

import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.sqlobject.SqlObjectPlugin;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 角色标签持久化的回归测试。
 *
 * <p>修复的 bug：标签保存后刷新页面就丢。原因有三层，缺一层修都不够：
 * <ol>
 *   <li>{@code characters} 表根本没有 tags 列；</li>
 *   <li>{@code CharacterDAO} 的 INSERT / UPDATE 语句里没有写 tags；</li>
 *   <li>{@code MyCharacterMapper} 把标签硬编码成空列表，即使库里有值也读不出来。</li>
 * </ol>
 *
 * <p>这里直接用真实的 SQLite（内存库）+ 控制器走完整的"新增 → 读回 → 修改 → 读回"，
 * 断言的是数据库里的原文和接口返回值，而不是内存对象 —— 只有这样才拦得住
 * "接口返回成功、其实没落库"这种问题。
 */
class CharacterTagsPersistenceTest {

    private static final String CHARACTER_ID = "char_tags_persist";

    private SQLiteTestDatabaseManager dbManager;
    private Jdbi jdbi;
    private CharacterController controller;

    @BeforeEach
    void setUp() throws Exception {
        dbManager = new SQLiteTestDatabaseManager();
        jdbi = Jdbi.create(dbManager.getConnection())
                .installPlugin(new SqlObjectPlugin())
                .registerRowMapper(new PortraitMapper())
                // 与 SpringBootConfig 的全局注册保持一致：findById / findAll 走同一个映射器
                .registerRowMapper(MyCharacter.class, new MyCharacterMapper());

        controller = new CharacterController();
        ReflectionTestUtils.setField(controller, "jdbi", jdbi);
        // 名片渲染 / 目录创建是保存流程的副作用，与本用例无关，用 mock 免掉
        ReflectionTestUtils.setField(controller, "characterCardImageCache",
                mock(CharacterCardImageCache.class));
        CharacterFolderService folderService = mock(CharacterFolderService.class);
        when(folderService.resolveOrCreateFolder(CHARACTER_ID)).thenReturn(CHARACTER_ID);
        ReflectionTestUtils.setField(controller, "characterFolderService", folderService);
    }

    @AfterEach
    void tearDown() {
        if (dbManager != null) {
            dbManager.closeConnection();
        }
    }

    private MyCharacter character(List<String> tags) {
        MyCharacter character = MyCharacter.builder()
                .characterID(CHARACTER_ID)
                .characterName("标签持久化测试角色")
                .faction("测试阵营")
                .build();
        character.setTags(tags);
        return character;
    }

    /** 从接口返回的列表里挑出本用例的角色 */
    private MyCharacter reloadFromApi() {
        List<MyCharacter> characters = controller.getCharacters();
        return characters.stream()
                .filter(c -> CHARACTER_ID.equals(c.getCharacterID()))
                .findFirst()
                .orElse(null);
    }

    /** 直接读数据库里的原始文本，绕过所有映射器 */
    private String rawTagsColumn() {
        return jdbi.withExtension(CharacterDAO.class, dao -> dao.findTagsJson(CHARACTER_ID));
    }

    @Test
    @DisplayName("新增角色时标签写进数据库，并能在重新拉取的角色列表里读回来")
    void tagsSurviveCreateAndReload() {
        MyCharacter saved = controller.addCharacter(character(
                Arrays.asList(" 主角 ", "N公司", "主角", "", "   ")));

        assertEquals(Arrays.asList("主角", "N公司"), saved.getTags(),
                "接口响应应是规范化后的标签（去空白 / 去重）");

        assertEquals(Arrays.asList("主角", "N公司"), TagUtils.fromJson(rawTagsColumn()),
                "数据库里必须真的写进 tags 列，而不是只改内存对象");

        MyCharacter reloaded = reloadFromApi();
        assertNotNull(reloaded, "重新拉取的角色列表里应有这个角色");
        assertEquals(Arrays.asList("主角", "N公司"), reloaded.getTags(),
                "刷新页面（重新 GET /api/characters）后标签不能丢");
    }

    @Test
    @DisplayName("更新角色时标签被覆盖（新增 / 删除都生效），刷新后仍是新值")
    void tagsSurviveUpdateAndReload() {
        controller.addCharacter(character(Collections.singletonList("旧标签")));

        MyCharacter updated = controller.updateCharacter(CHARACTER_ID,
                character(Arrays.asList("反派", "主角", "反派")));

        assertEquals(Arrays.asList("反派", "主角"), updated.getTags(),
                "更新接口应返回去重后的新标签");
        assertEquals(Arrays.asList("反派", "主角"), TagUtils.fromJson(rawTagsColumn()),
                "UPDATE 语句必须带上 tags 列，否则标签会被静默丢弃");

        MyCharacter reloaded = reloadFromApi();
        assertNotNull(reloaded);
        assertEquals(Arrays.asList("反派", "主角"), reloaded.getTags(),
                "刷新后应看到更新后的标签，而不是旧值 / 空值");
    }

    @Test
    @DisplayName("把标签全部删掉也能落库：库里存 \"[]\"，读回来是空列表")
    void clearingAllTagsPersists() {
        controller.addCharacter(character(Arrays.asList("主角", "反派")));

        controller.updateCharacter(CHARACTER_ID, character(Collections.emptyList()));

        assertEquals("[]", rawTagsColumn(), "清空标签应显式写入 []，而不是留旧值");
        MyCharacter reloaded = reloadFromApi();
        assertNotNull(reloaded);
        assertTrue(reloaded.getTags().isEmpty(), "刷新后不应该又冒出被删掉的标签");
    }

    @Test
    @DisplayName("数据库里的标签文本损坏时，角色仍能正常返回（标签按空处理，不 500）")
    void brokenTagsColumnDoesNotBreakCharacterList() {
        controller.addCharacter(character(Collections.singletonList("主角")));
        jdbi.useHandle(handle -> handle.execute(
                "UPDATE characters SET tags = ? WHERE character_id = ?", "[\"主角\"", CHARACTER_ID));

        MyCharacter reloaded = reloadFromApi();

        assertNotNull(reloaded, "标签列内容坏了也不能让整个角色列表接口失败");
        assertTrue(reloaded.getTags().isEmpty(), "解析不了的标签按空列表返回");
    }
}
