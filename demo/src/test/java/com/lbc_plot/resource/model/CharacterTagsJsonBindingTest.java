package com.lbc_plot.resource.model;

import com.fasterxml.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 角色标签的 JSON 约定测试（前后端接口契约）。
 *
 * <p>前端 {@code MyCharacter.tags} 的类型是 {@code string[]}，后端必须原样接收成
 * {@code List<String>}、原样返回成 JSON 数组。字段名 / 类型 / 格式一旦对不上，
 * 典型症状就是"前端明明传了标签，后端收到的是 null / 空列表" ——
 * 表现与"没写进数据库"完全一样，所以单独在这里锁住。
 */
class CharacterTagsJsonBindingTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    @DisplayName("前端提交的 tags: string[] 能绑定成 List<String>")
    void bindsFrontendTagsArray() throws Exception {
        String payload = "{\"characterID\":\"char_json\",\"characterName\":\"JSON 测试\","
                + "\"tags\":[\"主角\",\"N公司\",\" 带空格 \"]}";

        MyCharacter character = mapper.readValue(payload, MyCharacter.class);

        assertNotNull(character.getTags());
        assertEquals(Arrays.asList("主角", "N公司", " 带空格 "), character.getTags(),
                "标签必须按数组顺序原样接收（规范化在保存时统一做）");
    }

    @Test
    @DisplayName("请求里没有 tags 字段时得到空列表，而不是 null")
    void missingTagsDefaultsToEmptyList() throws Exception {
        MyCharacter character = mapper.readValue(
                "{\"characterID\":\"char_json\",\"characterName\":\"JSON 测试\"}",
                MyCharacter.class);

        assertNotNull(character.getTags(), "缺字段时不能让 tags 为 null（保存时还要遍历）");
        assertTrue(character.getTags().isEmpty());
    }

    @Test
    @DisplayName("接口返回的 tags 是 JSON 数组（不是逗号分隔字符串）")
    void serializesTagsAsJsonArray() throws Exception {
        MyCharacter character = MyCharacter.builder()
                .characterID("char_json")
                .characterName("JSON 测试")
                .tags(Arrays.asList("主角", "N公司"))
                .build();

        String json = mapper.writeValueAsString(character);

        assertEquals("[\"主角\",\"N公司\"]",
                mapper.readTree(json).get("tags").toString(),
                "返回给前端的 tags 必须是数组，前端才能直接 tags.map(...)");
    }
}
