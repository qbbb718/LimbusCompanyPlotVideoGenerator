// 界面主题：全部对外入口都从这里走，方便以后换实现（例如加"高对比度"档）
export {
  UiThemeProvider,
  useUiTheme,
  type UiThemeProviderProps,
} from "./UiThemeProvider";
export { ThemeToggle } from "./ThemeToggle";
export {
  applyUiTheme,
  normalizeUiThemeMode,
  resolveUiTheme,
  systemPrefersDark,
  syncElectronUiTheme,
  watchSystemTheme,
  DARK_SCHEME_QUERY,
  UI_THEME_ATTRIBUTE,
  type UiTheme,
  type UiThemeMode,
} from "./uiTheme";
