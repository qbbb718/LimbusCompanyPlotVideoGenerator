package com.lbc_plot.common.util;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link TagUtils} 的单元测试。
 *
 * <p>角色标签的持久化全靠这一层做"列表 ↔ 数据库文本"的转换，
 * 所以这里把四类容易出问题的情况都钉住：
 * <ul>
 *   <li>空白 / 空值 / 重复标签的规范化；</li>
 *   <li>JSON 往返（含中文、空格、逗号等合法字符）；</li>
 *   <li>脏数据（损坏 JSON、早期逗号分隔文本）不能让读取端抛异常；</li>
 *   <li>空标签必须存成 {@code "[]"} 而不是 null，保证"确实没有标签"可区分于"没写"。</li>
 * </ul>
 */
class TagUtilsTest {

    @Test
    @DisplayName("规范化：去空白、丢空串、忽略大小写去重，并保持首次出现的写法与顺序")
    void normalizeTrimsAndDeduplicatesCaseInsensitively() {
        List<String> normalized = TagUtils.normalize(Arrays.asList(
                " 主角 ", "N公司", "", "   ", null, "主角", "n公司", "反派"));

        assertEquals(Arrays.asList("主角", "N公司", "反派"), normalized,
                "应去空白、丢空标签、按忽略大小写去重，并保持输入顺序");
    }

    @Test
    @DisplayName("规范化：null 与空列表都得到空列表，不会返回 null")
    void normalizeNullReturnsEmptyList() {
        assertTrue(TagUtils.normalize(null).isEmpty());
        assertTrue(TagUtils.normalize(Collections.emptyList()).isEmpty());
    }

    @Test
    @DisplayName("JSON 往返：中文、空格、逗号、引号都原样保留")
    void jsonRoundTripKeepsSpecialCharacters() {
        List<String> tags = Arrays.asList("主角", "N 公司", "A, B", "他说\"好\"");
        String json = TagUtils.toJson(tags);

        assertEquals(tags, TagUtils.fromJson(json),
                "标签里可能带空格和逗号，JSON 往返后必须一个字符都不变");
    }

    @Test
    @DisplayName("空标签写成 \"[]\" 而不是 null（和\"从没写过\"区分开）")
    void emptyTagsSerializedAsEmptyJsonArray() {
        assertEquals("[]", TagUtils.toJson(null));
        assertEquals("[]", TagUtils.toJson(Collections.emptyList()));
        assertTrue(TagUtils.fromJson("[]").isEmpty());
        assertTrue(TagUtils.fromJson(null).isEmpty());
        assertTrue(TagUtils.fromJson("   ").isEmpty());
    }

    @Test
    @DisplayName("脏数据容错：损坏的 JSON 返回空列表，不抛异常")
    void brokenJsonDoesNotThrow() {
        // 一个角色的标签坏了，不能让 GET /api/characters 整个 500（角色和立绘都会消失）
        assertTrue(TagUtils.fromJson("[\"主角\"").isEmpty(),
                "以 [ 开头说明本来是 JSON 数组，解析失败只能当没有标签");
        assertTrue(TagUtils.fromJson("[\"主角\",]").isEmpty());
        // 不带方括号的内容按"早期逗号分隔文本"兼容解析，不会丢历史数据
        assertEquals(Arrays.asList("不是JSON"), TagUtils.fromJson("不是JSON"));
    }

    @Test
    @DisplayName("兼容早期逗号分隔的标签文本")
    void legacyCommaSeparatedTextIsAccepted() {
        assertEquals(Arrays.asList("主角", "反派"), TagUtils.fromJson("主角, 反派,主角"));
    }
}
