package com.lbc_plot.render.engine;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.image.BufferedImage;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lbc_plot.plot.model.Dialogue;

/**
 * 说话人「临时名片」（手填名字、speakerC 为空）的自定义颜色。
 *
 * <p>锁住两件事：
 * <ul>
 *   <li>工程 JSON 往返保留 {@code tempCardColorText / tempCardColorBg}，旧工程缺省为 null
 *       （渲染回退默认色）；</li>
 *   <li>临时名片渲染真的使用 Dialogue 上的颜色，并且缓存键包含颜色——
 *       否则同一名字改色后会一直命中改色前的旧名片图。</li>
 * </ul>
 */
class TempNameCardRenderingTest {

    private static final int WIDTH = 1920;
    private static final int HEIGHT = 1080;

    @Test
    @DisplayName("工程 JSON 往返保留临时名片颜色字段；旧工程缺省为 null")
    void jsonRoundTripKeepsTempCardColors() throws Exception {
        Dialogue dialogue = Dialogue.builder()
                .text("台词")
                .speakerName("临时角色")
                .faction("阵营")
                .tempCardColorText("#12AB34")
                .tempCardColorBg("#4C361F")
                .build();

        ObjectMapper mapper = new ObjectMapper();
        String json = mapper.writeValueAsString(dialogue);
        assertTrue(json.contains("\"tempCardColorText\":\"#12AB34\""), "JSON 应包含 tempCardColorText");
        assertTrue(json.contains("\"tempCardColorBg\":\"#4C361F\""), "JSON 应包含 tempCardColorBg");

        Dialogue restored = mapper.readValue(json, Dialogue.class);
        assertEquals("#12AB34", restored.getTempCardColorText());
        assertEquals("#4C361F", restored.getTempCardColorBg());

        // 旧工程没有这两个字段：按 null 处理，渲染回退默认颜色
        Dialogue legacy = mapper.readValue("{\"text\":\"旧工程对话\",\"speakerName\":\"旁白\"}",
                Dialogue.class);
        assertNull(legacy.getTempCardColorText());
        assertNull(legacy.getTempCardColorBg());
    }

    @Test
    @DisplayName("临时名片按 Dialogue 的颜色渲染，且不同颜色不会命中同一张缓存")
    void tempCardUsesDialogueColorsAndSeparatesCacheByColor() throws Exception {
        // 名字带时间戳：避免命中上一次运行留在磁盘上的临时名片缓存
        String name = "临时名片颜色测试_" + System.nanoTime();

        Dialogue green = Dialogue.builder()
                .text("台词")
                .speakerName(name)
                .faction("测试阵营")
                .tempCardColorText("#FF0000")
                .tempCardColorBg("#00FF00")
                .build();
        Dialogue blue = Dialogue.builder()
                .text("台词")
                .speakerName(name)
                .faction("测试阵营")
                .tempCardColorText("#0000FF")
                .tempCardColorBg("#FFFFFF")
                .build();

        BufferedImage first = RenderOfImage.renderUI(true, green);
        BufferedImage second = RenderOfImage.renderUI(true, blue);

        assertEquals(WIDTH, first.getWidth());
        assertEquals(HEIGHT, first.getHeight());
        int different = countDifferentPixels(first, second);
        assertTrue(different > 100,
                "改临时名片颜色后画面应变化（实际只差 " + different + " 个像素）——"
                        + "要么颜色没参与渲染，要么缓存键没带颜色");
    }

    private static int countDifferentPixels(BufferedImage a, BufferedImage b) {
        assertEquals(a.getWidth(), b.getWidth(), "比较双方宽度必须一致");
        assertEquals(a.getHeight(), b.getHeight(), "比较双方高度必须一致");
        int count = 0;
        for (int y = 0; y < a.getHeight(); y++) {
            for (int x = 0; x < a.getWidth(); x++) {
                if (a.getRGB(x, y) != b.getRGB(x, y)) {
                    count++;
                }
            }
        }
        return count;
    }
}
