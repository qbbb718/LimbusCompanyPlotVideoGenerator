import React from "react";
import { useUiTheme } from "./UiThemeProvider";

/**
 * 顶栏右上角的深色模式切换按钮。
 *
 * <p>只做"浅色 ↔ 深色"的快速切换；"跟随系统"放在设置页的「界面外观」里，
 * 顶栏这种一次点击的地方不适合塞三个选项。
 *
 * <p>图标/文字显示的是**点下去会变成什么**（深色时显示太阳+浅色），
 * 和系统音量、亮度那类开关的习惯一致。
 */
export const ThemeToggle: React.FC = () => {
  const { theme, setMode } = useUiTheme();
  const isDark = theme === "dark";
  const label = isDark ? "切换到浅色模式" : "切换到深色模式";

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => setMode(isDark ? "light" : "dark")}
      title={label}
      aria-label={label}
    >
      <span className="theme-toggle-icon" aria-hidden="true">
        {isDark ? "☀️" : "🌙"}
      </span>
      <span className="theme-toggle-label">{isDark ? "浅色" : "深色"}</span>
    </button>
  );
};

export default ThemeToggle;
