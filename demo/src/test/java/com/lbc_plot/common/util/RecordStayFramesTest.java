package com.lbc_plot.common.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lbc_plot.config.ProjectConfig;
import com.lbc_plot.plot.model.Dialogue;
import com.lbc_plot.plot.model.Record;

/**
 * 单条记录的「结尾停留帧数」（{@code record.stayFrames}）。
 *
 * <p>语义：语音与动画都播完之后，这条记录还要再多停多少帧。优先级是
 * <b>记录自己的 &gt; 工程级设置 &gt; config 默认值</b>，与前端 `effectiveStayFrames()` 一一对应 ——
 * 两边不一致就会出现"界面说停 150 帧、成片只停 75"，所以这里把优先级锁死。
 *
 * <p>另外锁住**序列化往返**：导出时记录是请求体的一部分，停留帧数只写在前端、后端读不到的话，
 * 用户给单条记录调的时长在成片里就会丢（与 camera / effects 当年踩过的坑同源）。
 */
class RecordStayFramesTest {

    private static final int FPS = 30;

    /** 一条没有音频、没有动画的记录：时长 = 文字帧数 + 停留帧数 */
    private static Record recordWithStay(Integer stayFrames) {
        return new Record.Builder()
                .uuid("stay-" + stayFrames)
                .dialogue(Dialogue.builder().text("一句台词").speakerName(Dialogue.DEFAULT_NARRATOR).build())
                .stayFrames(stayFrames)
                .build();
    }

    /* ==================== 生效值优先级 ==================== */

    @Test
    @DisplayName("记录自己设了停留帧数 → 用它，覆盖工程级设置")
    void recordStayWinsOverProjectStay() {
        Record record = recordWithStay(150);

        assertEquals(150, RecordDurationCalculator.effectiveStayFrames(record, 75));
        // 时长也跟着按 150 算，而不是工程级的 75
        RecordDurationCalculator.DurationBreakdown breakdown =
                RecordDurationCalculator.breakdown(record, FPS, true, 75);
        assertEquals(150, breakdown.stayFrames());
        assertEquals(breakdown.textFrames() + 150, breakdown.totalFrames());
    }

    @Test
    @DisplayName("记录没设（null）→ 用工程级设置")
    void nullFallsBackToProjectStay() {
        Record record = recordWithStay(null);

        assertEquals(120, RecordDurationCalculator.effectiveStayFrames(record, 120));
        assertNull(record.getStayFrames());
    }

    @Test
    @DisplayName("0 是合法值（播完立刻切），不能被当成\"没设置\"")
    void zeroIsMeaningful() {
        Record record = recordWithStay(0);

        assertEquals(0, RecordDurationCalculator.effectiveStayFrames(record, 75));
        assertEquals(0, RecordDurationCalculator.breakdown(record, FPS, true, 75).stayFrames());
    }

    @Test
    @DisplayName("负值按 0 处理（与前端 [0,300] 的归一化同口径）")
    void negativeIsClampedToZero() {
        assertEquals(0, RecordDurationCalculator.effectiveStayFrames(recordWithStay(-30), 75));
        assertEquals(0, RecordDurationCalculator.effectiveStayFrames(recordWithStay(null), -30));
    }

    @Test
    @DisplayName("record 为 null 时不炸：退回工程级设置")
    void nullRecordFallsBack() {
        assertEquals(75, RecordDurationCalculator.effectiveStayFrames(null, 75));
    }

    @Test
    @DisplayName("工程级缺省就是 config 常量（导出请求不带 stayFrames 时）")
    void projectDefaultComesFromConfig() {
        Record record = recordWithStay(null);

        assertEquals(ProjectConfig.DEFAULT_STAY_FRAMES,
                RecordDurationCalculator.calculateDurationFrames(record, FPS, true,
                        ProjectConfig.DEFAULT_STAY_FRAMES)
                        - RecordDurationCalculator.breakdown(record, FPS, true,
                                ProjectConfig.DEFAULT_STAY_FRAMES).textFrames());
    }

    /* ==================== 序列化往返（请求体 / 工程文件） ==================== */

    @Test
    @DisplayName("JSON 往返：stayFrames 不丢（Record 走 Builder 反序列化）")
    void jsonRoundTripKeepsStayFrames() throws Exception {
        ObjectMapper mapper = new ObjectMapper();

        String json = mapper.writeValueAsString(recordWithStay(150));
        assertTrue(json.contains("stayFrames"), "序列化结果里必须有 stayFrames: " + json);

        Record parsed = mapper.readValue(json, Record.class);
        assertEquals(Integer.valueOf(150), parsed.getStayFrames());
    }

    @Test
    @DisplayName("旧记录的 JSON 没有这个字段 → null（跟随工程级），不报错")
    void missingFieldDeserializesAsNull() throws Exception {
        ObjectMapper mapper = new ObjectMapper();

        Record parsed = mapper.readValue(
                "{\"uuid\":\"old\",\"dialogue\":{\"text\":\"旧记录\"}}", Record.class);

        assertNull(parsed.getStayFrames());
    }
}
