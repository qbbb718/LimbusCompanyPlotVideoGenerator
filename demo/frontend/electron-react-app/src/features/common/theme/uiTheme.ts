/**
 * 界面主题（浅色 / 深色 / 跟随系统）的纯逻辑。
 *
 * <p>这里不碰 React，方便单测：颜色表在 `uiTheme.css`，状态在 `UiThemeProvider`。
 *
 * <p>三档偏好里只有 `system` 需要实时听系统变化；`light` / `dark` 是用户显式选择，
 * 即使系统改了也保持不动（这正是"我就要深色"的语义）。
 */

/** 用户可选的偏好：跟随系统 / 固定浅色 / 固定深色 */
export type UiThemeMode = "system" | "light" | "dark";

/** 真正落到界面上的主题（跟随系统解析之后的结果） */
export type UiTheme = "light" | "dark";

/** 挂在 `<html>` 上的属性名，`uiTheme.css` 用它切变量表 */
export const UI_THEME_ATTRIBUTE = "data-theme";

/** 系统深色偏好的媒体查询（Electron 里由 nativeTheme 决定，浏览器里由系统决定） */
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

/**
 * 把任何来源的值收窄成合法偏好。
 *
 * <p>历史数据里可能存着 `"default"`（早期设置页的「主题」下拉框默认值）或空值，
 * 统一回落到 `system`：用户没选过就跟随系统，而不是硬锁成浅色。
 */
export const normalizeUiThemeMode = (value: unknown): UiThemeMode => {
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
};

/** 解析偏好 + 系统当前是否为深色 → 实际主题 */
export const resolveUiTheme = (
  mode: UiThemeMode,
  systemPrefersDark: boolean,
): UiTheme => {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return systemPrefersDark ? "dark" : "light";
};

/**
 * 系统当前是否偏好深色。
 *
 * <p>jsdom（单元测试）里没有 `matchMedia`，这里直接当浅色处理，
 * 免得渲染整页的测试因为环境缺 API 而崩掉。
 */
export const systemPrefersDark = (): boolean => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia(DARK_SCHEME_QUERY).matches;
  } catch (error) {
    return false;
  }
};

/**
 * 把主题写到根节点。
 *
 * <p>`data-theme` 给 CSS 变量表用；`color-scheme` 让滚动条、原生控件（下拉框、
 * 复选框、日期选择器）一起变深，否则深色面板里会冒出几处亮白。
 */
export const applyUiTheme = (
  theme: UiTheme,
  root: HTMLElement | null = typeof document === "undefined"
    ? null
    : document.documentElement,
): void => {
  if (!root) return;
  root.setAttribute(UI_THEME_ATTRIBUTE, theme);
  root.style.colorScheme = theme;
};

/**
 * 订阅系统深色偏好的变化，返回取消订阅函数。
 *
 * <p>Electron 39 的 Chromium 支持 `addEventListener("change")`；
 * 老版本只有 `addListener`，这里都兜住（打包后跑的是同一个内核，但测试/浏览器环境不一定）。
 */
export const watchSystemTheme = (
  listener: (prefersDark: boolean) => void,
): (() => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  const handler = (event: MediaQueryListEvent) => listener(event.matches);

  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", handler);
    return () => query.removeEventListener("change", handler);
  }
  // 兼容旧实现：MediaQueryList.addListener 已废弃，但保留兜底
  const legacy = query as MediaQueryList & {
    addListener?: (cb: (event: MediaQueryListEvent) => void) => void;
    removeListener?: (cb: (event: MediaQueryListEvent) => void) => void;
  };
  legacy.addListener?.(handler);
  return () => legacy.removeListener?.(handler);
};

/**
 * 通知主进程切换原生窗口的主题。
 *
 * <p>为什么非要做：窗口边框和标题栏是系统画的，不告诉它的话，
 * 界面变深了标题栏还是白的，非常割裂。主进程会把它翻译成 `nativeTheme.themeSource`，
 * 并同步窗口底色（避免新开窗口时闪一下浅色）。
 *
 * <p>浏览器里（`npm start` 直接开网页）没有这个 API，静默跳过。
 */
export const syncElectronUiTheme = (mode: UiThemeMode): void => {
  if (typeof window === "undefined") return;
  try {
    window.electronAPI?.setUiTheme?.(mode);
  } catch (error) {
    // 主进程还没注册监听（开发时热更新、或者单独跑渲染进程）不该影响界面
  }
};
