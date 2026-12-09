import React from "react";
import { useUiTheme } from "@features/common/theme";
import type { UiThemeMode } from "@features/common/theme";
import "../Settings.css";

interface ThemeOption {
  value: UiThemeMode;
  label: string;
  hint: string;
}

/**
 * 三个选项各自说明"会变成什么样"：
 * 设置页的项目设置本来就有个「主题」，这里把话说明白——它只管软件界面，进不了成片。
 */
const THEME_OPTIONS: ThemeOption[] = [
  {
    value: "system",
    label: "跟随系统",
    hint: "系统切换深色时一起变",
  },
  {
    value: "light",
    label: "浅色",
    hint: "始终使用浅色界面",
  },
  {
    value: "dark",
    label: "深色",
    hint: "始终使用深色界面",
  },
];

/**
 * 设置页的「界面外观」分区（深色模式开关）。
 *
 * <p>偏好存在 `projectSettings.theme` 里（和顶栏按钮共用一份状态），
 * 所以在这里点了，顶栏按钮和整个界面会立刻跟着变，不需要按「保存设置」。
 */
const AppearanceSection: React.FC = () => {
  const { mode, theme, setMode } = useUiTheme();

  return (
    <div className="settings-section">
      <h3>界面外观</h3>
      <div className="settings-section-content">
        <p className="settings-hint">
          只影响软件界面，不影响导出的视频画面（成片配色由每条记录自己的设置决定）。
        </p>

        <div
          className="theme-mode-options"
          role="radiogroup"
          aria-label="界面主题"
        >
          {THEME_OPTIONS.map((option) => {
            const active = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`theme-mode-option${active ? " is-active" : ""}`}
                onClick={() => setMode(option.value)}
                title={option.hint}
              >
                <span className="theme-mode-option-label">{option.label}</span>
                <span className="theme-mode-option-hint">{option.hint}</span>
              </button>
            );
          })}
        </div>

        <p className="theme-mode-current">
          当前显示：{theme === "dark" ? "深色" : "浅色"}
          {mode === "system" ? "（跟随系统）" : ""}
        </p>
      </div>
    </div>
  );
};

export default AppearanceSection;
