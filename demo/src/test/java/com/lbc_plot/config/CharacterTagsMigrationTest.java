package com.lbc_plot.config;

import com.lbc_plot.common.util.TagUtils;
import com.lbc_plot.resource.dao.CharacterDAO;
import com.lbc_plot.resource.dao.MyCharacterMapper;
import com.lbc_plot.resource.model.MyCharacter;

import org.jdbi.v3.core.Jdbi;
import org.jdbi.v3.sqlobject.SqlObjectPlugin;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.sqlite.SQLiteDataSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * 老库升级（迁移）测试：给 already 存在的 characters 表补上 tags 列。
 *
 * <p>为什么单独测：{@link CharacterTagsPersistenceTest} 用的是"全新库"（建表脚本里
 * 自带 tags），而真实用户升级时走的是另一条路 —— 表已存在，只有
 * {@link DatabaseInitializer} 里的 {@code ALTER TABLE ... ADD COLUMN} 会补列。
 * 这条路一旦没走到，表现就是"保存成功、刷新后标签没了"，而且新装用户复现不出来。
 *
 * <p>这里在临时文件库上手工造一个"老结构"（characters 没有 tags + 一条历史角色），
 * 跑一次初始化器，然后断言：列补上了、历史数据还在、经由 DAO 写入/读回的标签正确。
 */
class CharacterTagsMigrationTest {

    private static final String OLD_CHARACTER_ID = "char_old_without_tags";

    private Path databaseFile;
    private SQLiteDataSource dataSource;
    private JdbcTemplate jdbcTemplate;
    private Jdbi jdbi;

    @BeforeEach
    void setUp() throws Exception {
        databaseFile = Files.createTempFile("character-tags-migration-", ".db");
        dataSource = new SQLiteDataSource();
        // SQLite 用文件路径建库：临时文件本身就是库文件
        dataSource.setUrl("jdbc:sqlite:" + databaseFile.toAbsolutePath());
        jdbcTemplate = new JdbcTemplate(dataSource);

        // ---- 造一个"升级前"的库 ----
        // characters：没有 tags 列（正是要修复的那种老库），并留一条历史角色
        jdbcTemplate.execute("""
                CREATE TABLE characters (
                    character_id TEXT PRIMARY KEY NOT NULL,
                    character_name TEXT NOT NULL,
                    height INTEGER DEFAULT 170,
                    color_bg TEXT,
                    color_text TEXT,
                    faction TEXT,
                    character_card_image_path TEXT,
                    folder_name TEXT
                )
                """);
        jdbcTemplate.update(
                "INSERT INTO characters (character_id, character_name, height) VALUES (?, ?, ?)",
                OLD_CHARACTER_ID, "升级前的老角色", 171);

        // 其它必要表也建好：DatabaseInitializer 只有在"表都齐全"时才会走逐列检查分支，
        // 表不全时它会去执行建表脚本，测不到迁移逻辑
        jdbcTemplate.execute("CREATE TABLE portraits (portrait_id TEXT PRIMARY KEY NOT NULL, "
                + "character_id TEXT NOT NULL, image_path TEXT NOT NULL, port_name TEXT, emotion TEXT)");
        jdbcTemplate.execute("CREATE TABLE backgrounds (background_id TEXT PRIMARY KEY NOT NULL, "
                + "image_path TEXT NOT NULL, display_name TEXT, source TEXT, thumbnail_path TEXT)");
        jdbcTemplate.execute("CREATE TABLE audios (uuid TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, "
                + "path TEXT NOT NULL, type TEXT, tags TEXT, created_time DATETIME DEFAULT CURRENT_TIMESTAMP)");
        jdbcTemplate.execute("CREATE TABLE character_portraits (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                + "character_id TEXT NOT NULL, portrait_id TEXT NOT NULL)");
        jdbcTemplate.execute("CREATE TABLE app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT)");
    }

    @AfterEach
    void tearDown() throws Exception {
        if (databaseFile != null) {
            // SQLite 的 WAL / SHM 文件也要一起删，否则临时目录里会留垃圾
            for (String suffix : new String[] { "", "-wal", "-shm" }) {
                Files.deleteIfExists(Path.of(databaseFile + suffix));
            }
        }
    }

    private void runDatabaseInitializer() throws Exception {
        DatabaseInitializer initializer = new DatabaseInitializer();
        ReflectionTestUtils.setField(initializer, "jdbcTemplate", jdbcTemplate);
        initializer.run();
    }

    private Jdbi jdbi() {
        if (jdbi == null) {
            jdbi = Jdbi.create(dataSource)
                    .installPlugin(new SqlObjectPlugin())
                    // 与 SpringBootConfig 的注册保持一致
                    .registerRowMapper(MyCharacter.class, new MyCharacterMapper());
        }
        return jdbi;
    }

    private Integer tagsColumnCount() {
        return jdbcTemplate.queryForObject(
                "SELECT count(*) FROM pragma_table_info('characters') WHERE name='tags'",
                Integer.class);
    }

    @Test
    @DisplayName("老库启动时自动补上 characters.tags 列，历史角色不丢")
    void addsTagsColumnToExistingDatabase() throws Exception {
        assertEquals(0, tagsColumnCount(), "用例前提：老库的 characters 表没有 tags 列");

        runDatabaseInitializer();

        assertEquals(1, tagsColumnCount(), "启动迁移必须把 tags 列补上");
        MyCharacter old = jdbi().withExtension(CharacterDAO.class, dao -> dao.findById(OLD_CHARACTER_ID))
                .orElseThrow(() -> new AssertionError("迁移不能丢掉历史角色"));
        assertEquals("升级前的老角色", old.getCharacterName());
        assertEquals(171, old.getHeight());
        // 老数据没有标签：列是 NULL，映射器应按空列表处理
        assertEquals(0, old.getTags().size(), "迁移后老角色的标签应为空，而不是读出脏数据");
    }

    @Test
    @DisplayName("即使老库缺别的表（走建表脚本分支），tags 列也会被补上")
    void addsTagsColumnEvenWhenDatabaseInitializerRunsCreateScript() throws Exception {
        // 缺 portraits：DatabaseInitializer 会判定"表不全"并执行建表脚本，
        // 此时 CREATE TABLE IF NOT EXISTS characters 不会给已有表补列，
        // 只能靠 if/else 之外的兜底检查补 tags —— 这条用例锁住那个兜底。
        jdbcTemplate.execute("DROP TABLE portraits");
        assertEquals(0, tagsColumnCount(), "用例前提：走建表脚本分支时 characters 仍没有 tags");

        runDatabaseInitializer();

        assertEquals(1, tagsColumnCount(), "无论走哪个分支，启动后都必须有 tags 列");
        MyCharacter old = jdbi().withExtension(CharacterDAO.class, dao -> dao.findById(OLD_CHARACTER_ID))
                .orElseThrow(() -> new AssertionError("执行建表脚本不能丢掉历史角色"));
        assertEquals("升级前的老角色", old.getCharacterName());
    }

    @Test
    @DisplayName("迁移后旧角色的标签可以正常保存 / 读回（真实升级路径的持久化回归）")
    void savesTagsAfterMigration() throws Exception {
        runDatabaseInitializer();

        MyCharacter old = jdbi().withExtension(CharacterDAO.class, dao -> dao.findById(OLD_CHARACTER_ID))
                .orElseThrow();
        List<String> tags = Arrays.asList("主角", " 旧角色 ");
        old.setTags(tags);
        jdbi().useExtension(CharacterDAO.class, dao -> dao.update(old));

        // 1) 直接看数据库里的原文：确认真的写进了 tags 列
        String raw = jdbi().withExtension(CharacterDAO.class, dao -> dao.findTagsJson(OLD_CHARACTER_ID));
        assertNotNull(raw, "UPDATE 之后 tags 列不应为 NULL");
        assertEquals(Arrays.asList("主角", "旧角色"), TagUtils.fromJson(raw));

        // 2) 重新查一次角色：确认映射器能把标签读回来（刷新页面的效果）
        MyCharacter reloaded = jdbi().withExtension(CharacterDAO.class, dao -> dao.findById(OLD_CHARACTER_ID))
                .orElseThrow();
        assertEquals(Arrays.asList("主角", "旧角色"), reloaded.getTags());
    }
}
