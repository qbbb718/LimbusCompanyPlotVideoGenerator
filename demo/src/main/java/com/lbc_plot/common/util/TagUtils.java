package com.lbc_plot.common.util;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * @module 角色标签工具
 *
 * <p>角色标签在数据库里存成一个 JSON 字符串数组（{@code characters.tags}，形如
 * {@code ["主角","N公司"]}），而接口 / 前端 / 模型里始终是 {@code List<String>}。
 * 两个方向的转换只放在这里，避免 DAO、Mapper、控制器各写一份后逐渐漂移。
 *
 * <h2>为什么用 JSON 而不是逗号分隔</h2>
 * 标签是用户手输的，完全可能带逗号、空格、引号、emoji。JSON 能原样往返这些字符，
 * 不会出现"存进去一个标签、读出来两个"；早期若真的写入过逗号分隔的文本，
 * {@link #fromJson(String)} 也兼容解析。
 *
 * <h2>容错</h2>
 * 读库遇到空值 / 损坏的 JSON 时宁可丢掉这个角色的标签，也不能抛异常：
 * 否则一个角色的脏数据会让 {@code GET /api/characters} 整个 500，
 * 角色和立绘在界面上全部消失，代价远大于少几个标签。
 */
public final class TagUtils {

    private static final Logger logger = LoggerFactory.getLogger(TagUtils.class);

    /** JSON 字符串数组的反序列化目标类型 */
    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() {
    };

    /**
     * 共用的 ObjectMapper。
     *
     * <p>只做 List&lt;String&gt; 的读写，不涉及任何业务模型，因此保持默认配置即可；
     * 单独创建一个而不是复用全局 mapper，是为了不让全局序列化配置（颜色、忽略字段等）
     * 影响标签的存储格式。
     */
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private TagUtils() {
        // 工具类不允许实例化
    }

    /**
     * @function 规范化标签列表
     *
     * <p>规则（与前端输入框的校验保持一致）：
     * <ul>
     *   <li>去掉首尾空白，空白标签直接丢弃；</li>
     *   <li>按"忽略大小写"去重，保留第一次出现的写法（"主角" 和 " 主角 " 视为同一个）；</li>
     *   <li>保持用户输入顺序，不做排序（保存后刷新看到的顺序与输入一致）。</li>
     * </ul>
     *
     * <p>刻意<b>不</b>截断超长标签、也不限制数量：那是界面的输入限制，
     * 后端如果静默丢弃，用户只会看到"我明明加过这个标签，怎么没了"，
     * 比直接显示一个超长标签更难排查。
     *
     * @param tags 原始标签列表，可为 null
     * @return 新的、可直接落库的列表（不为 null）
     */
    public static List<String> normalize(List<String> tags) {
        List<String> normalized = new ArrayList<>();
        if (tags == null || tags.isEmpty()) {
            return normalized;
        }

        // LinkedHashMap 只用来去重并保持顺序；key 是小写标签，value 是第一次出现的原写法
        Map<String, String> unique = new LinkedHashMap<>();
        for (String tag : tags) {
            if (tag == null) {
                continue;
            }
            String trimmed = tag.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            unique.putIfAbsent(trimmed.toLowerCase(Locale.ROOT), trimmed);
        }
        normalized.addAll(unique.values());
        return normalized;
    }

    /**
     * @function 把标签列表序列化成数据库里的 JSON 文本
     * @param tags 标签列表，可为 null
     * @return JSON 数组文本；空列表返回 {@code "[]"}（而不是 null），
     *         让"这个角色确实没有标签"在库里有一个明确的值
     */
    public static String toJson(List<String> tags) {
        List<String> normalized = normalize(tags);
        if (normalized.isEmpty()) {
            return "[]";
        }
        try {
            return MAPPER.writeValueAsString(normalized);
        } catch (Exception e) {
            // 理论上不会发生（List<String> 一定能序列化）；真出了也不能让保存角色整体失败
            logger.warn("序列化角色标签失败，按空标签保存: {}", e.getMessage());
            return "[]";
        }
    }

    /**
     * @function 把数据库里的标签文本解析成列表
     *
     * <p>按顺序尝试两种格式：
     * <ol>
     *   <li>JSON 数组（当前格式，由 {@link #toJson(List)} 写入）；</li>
     *   <li>逗号分隔文本（早期/手工导入的兼容格式）。</li>
     * </ol>
     * 两种都解析不了时返回空列表并记一条 debug 日志 —— 标签坏了不该影响角色本身。
     *
     * @param json 数据库列内容，可为 null
     * @return 规范化后的标签列表（不为 null）
     */
    public static List<String> fromJson(String json) {
        if (json == null) {
            return new ArrayList<>();
        }
        String trimmed = json.trim();
        if (trimmed.isEmpty()) {
            return new ArrayList<>();
        }

        if (trimmed.startsWith("[")) {
            try {
                List<String> parsed = MAPPER.readValue(trimmed, STRING_LIST);
                return normalize(parsed);
            } catch (Exception e) {
                logger.debug("角色标签 JSON 解析失败，按空标签处理: {}", trimmed);
                return new ArrayList<>();
            }
        }

        // 兼容早期可能写入的 "标签A,标签B" 文本
        return normalize(Arrays.asList(trimmed.split(",")));
    }
}
