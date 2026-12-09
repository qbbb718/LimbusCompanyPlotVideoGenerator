import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  applyUiTheme,
  normalizeUiThemeMode,
  resolveUiTheme,
  syncElectronUiTheme,
  systemPrefersDark,
  watchSystemTheme,
  type UiTheme,
  type UiThemeMode,
} from "./uiTheme";

interface UiThemeContextValue {
  /** 用户偏好（可能是"跟随系统"） */
  mode: UiThemeMode;
  /** 当前真正生效的主题（已解析系统偏好） */
  theme: UiTheme;
  /** 切换偏好（跟随系统 / 浅色 / 深色） */
  setMode: (mode: UiThemeMode) => void;
}

/**
 * 默认值：没套 Provider 时（例如单独渲染某个组件的测试）当浅色用，
 * `setMode` 是空实现——不让缺 Provider 变成运行时崩溃。
 */
const UiThemeContext = createContext<UiThemeContextValue>({
  mode: "system",
  theme: "light",
  setMode: () => {},
});

export interface UiThemeProviderProps {
  /** 持久化的偏好（来自项目设置 `theme`），非法值按"跟随系统"处理 */
  mode: string | undefined;
  /** 偏好变化时回写设置（App 层实时保存到 localStorage） */
  onModeChange: (mode: UiThemeMode) => void;
  children: React.ReactNode;
}

/**
 * 界面主题的单一入口：解析系统偏好 → 写到 `<html data-theme>` → 通知 Electron 主进程。
 *
 * <p>主题偏好本身不在这里存：它跟着项目设置走（`projectSettings.theme`），
 * 这样设置页、顶栏按钮、localStorage 只有一份真相，不会出现"顶栏说深色、设置页说浅色"。
 */
export const UiThemeProvider: React.FC<UiThemeProviderProps> = ({
  mode,
  onModeChange,
  children,
}) => {
  const activeMode = normalizeUiThemeMode(mode);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

  // 只有"跟随系统"时才需要监听；固定浅色/深色时也留着监听没坏处（解析结果不看它），
  // 但会在系统切换时触发一次无意义的重渲染，所以按模式挂载。
  useEffect(() => {
    if (activeMode !== "system") return undefined;
    setSystemDark(systemPrefersDark());
    return watchSystemTheme(setSystemDark);
  }, [activeMode]);

  const theme = resolveUiTheme(activeMode, systemDark);

  // 绘制前落属性：避免"先按浅色画一帧再变深"的闪烁
  useLayoutEffect(() => {
    applyUiTheme(theme);
  }, [theme]);

  // Electron 原生窗口（标题栏 / 窗口底色）跟着走；浏览器里是空操作
  useEffect(() => {
    syncElectronUiTheme(activeMode);
  }, [activeMode]);

  const setMode = useCallback(
    (next: UiThemeMode) => {
      onModeChange(normalizeUiThemeMode(next));
    },
    [onModeChange],
  );

  const value = useMemo<UiThemeContextValue>(
    () => ({ mode: activeMode, theme, setMode }),
    [activeMode, theme, setMode],
  );

  return (
    <UiThemeContext.Provider value={value}>{children}</UiThemeContext.Provider>
  );
};

/** 读取当前主题与切换方法；必须渲染在 `UiThemeProvider` 里面才有实际效果 */
export const useUiTheme = (): UiThemeContextValue =>
  useContext(UiThemeContext);
