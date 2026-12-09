package com.lbc_plot.common.controller;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.lbc_plot.config.ProjectConfig;

/**
 * @module 运行时默认值
 *
 * 把后端 config（{@code application*.yml} 的 {@code project.*}，缺省值见 {@link ProjectConfig}
 * 的常量）里前端也要用的几个数暴露出来。
 *
 * <h2>为什么需要这个接口</h2>
 * 前端原来把默认值"抄一份"写在 JS 常量里（例如 {@code DEFAULT_STAY_FRAMES = 75}，注释
 * "与后端保持一致"）。一旦后端配置改了（{@code project.defaultStayFrames: 90}），前端那份
 * 就对不上：界面上写着"默认 75 帧"，成片却按 90 帧渲，用户完全无从判断哪个是真的。
 * 这里让前端在启动时读一次，默认值只保留后端一份来源，前端常量只作"后端没起"时的兜底。
 *
 * <h2>约定</h2>
 * <ul>
 *   <li>只读、无副作用，不参与渲染流程；</li>
 *   <li>取的是**生效值**（yml 覆盖之后），不是 Java 静态常量的初始值；</li>
 *   <li>前端拿不到（离线 / 后端没起）时回落到自己镜像的常量，功能不受影响。</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/config")
public class RuntimeConfigController {

    /** 配置 bean：{@code @ConfigurationProperties(prefix = "project")}，字段即 yml 的值 */
    private final ProjectConfig projectConfig;

    public RuntimeConfigController(ProjectConfig projectConfig) {
        this.projectConfig = projectConfig;
    }

    /**
     * 前端需要的运行期默认值。
     *
     * @return defaultStayFrames（结尾停留帧数默认值）/ defaultDialogueSpeed / frameRate，全是帧率口径的整数
     */
    @GetMapping("/defaults")
    public Map<String, Object> defaults() {
        Map<String, Object> response = new LinkedHashMap<>();
        // 「文本」页单条记录的"结尾停留"输入框：没填时显示的就是这个值
        response.put("defaultStayFrames", projectConfig.getDefaultStayFrames());
        // 新建记录的"显示速度"档位（与前端 DEFAULT_TEXT_SPEED 对应）
        response.put("defaultDialogueSpeed", projectConfig.getDefaultDialogueSpeed());
        // 帧率：前端把帧换算成秒时用（时长条、提示文案）
        response.put("frameRate", projectConfig.getFrameRate());
        return response;
    }
}
