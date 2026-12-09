package com.lbc_plot.common.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.lbc_plot.config.ProjectConfig;

/**
 * {@code GET /api/config/defaults}：前端读后端 config 默认值的入口。
 *
 * <p>锁的是"读生效值而不是常量初始值"：yml 里把 {@code project.defaultStayFrames} 改成 90，
 * 前端拿到的就应该是 90（否则界面上的"默认值"又在骗人）。
 */
class RuntimeConfigControllerTest {

    @Test
    @DisplayName("返回 config bean 当前生效的默认值（yml 覆盖后以覆盖值为准）")
    void returnsBoundConfigValues() {
        ProjectConfig config = new ProjectConfig();
        config.setDefaultStayFrames(90);
        config.setDefaultDialogueSpeed(4);
        config.setFrameRate(24);

        Map<String, Object> defaults = new RuntimeConfigController(config).defaults();

        assertEquals(90, defaults.get("defaultStayFrames"));
        assertEquals(4, defaults.get("defaultDialogueSpeed"));
        assertEquals(24, defaults.get("frameRate"));
    }

    @Test
    @DisplayName("没有配置覆盖时给的是 ProjectConfig 里的常量默认值")
    void fallsBackToConstants() {
        Map<String, Object> defaults = new RuntimeConfigController(new ProjectConfig()).defaults();

        assertEquals(ProjectConfig.DEFAULT_STAY_FRAMES, defaults.get("defaultStayFrames"));
        assertEquals(ProjectConfig.FRAME_RATE, defaults.get("frameRate"));
        assertTrue(defaults.get("defaultDialogueSpeed") instanceof Integer);
    }
}
