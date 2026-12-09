import {
  applyUiTheme,
  normalizeUiThemeMode,
  resolveUiTheme,
  syncElectronUiTheme,
  systemPrefersDark,
  watchSystemTheme,
  DARK_SCHEME_QUERY,
  UI_THEME_ATTRIBUTE,
} from "./uiTheme";

describe("normalizeUiThemeMode", () => {
  it("保留三个合法值", () => {
    expect(normalizeUiThemeMode("light")).toBe("light");
    expect(normalizeUiThemeMode("dark")).toBe("dark");
    expect(normalizeUiThemeMode("system")).toBe("system");
  });

  it("旧数据里的 default / 空值 / 乱写的一律回落到 system", () => {
    // "default" 是早期设置页「主题」下拉框的默认值，不能当成浅色锁死
    expect(normalizeUiThemeMode("default")).toBe("system");
    expect(normalizeUiThemeMode(undefined)).toBe("system");
    expect(normalizeUiThemeMode(null)).toBe("system");
    expect(normalizeUiThemeMode("")).toBe("system");
    expect(normalizeUiThemeMode("DARK")).toBe("system");
  });
});

describe("resolveUiTheme", () => {
  it("显式选择不受系统偏好影响", () => {
    expect(resolveUiTheme("light", true)).toBe("light");
    expect(resolveUiTheme("dark", false)).toBe("dark");
  });

  it("跟随系统时按系统偏好走", () => {
    expect(resolveUiTheme("system", true)).toBe("dark");
    expect(resolveUiTheme("system", false)).toBe("light");
  });
});

describe("applyUiTheme", () => {
  afterEach(() => {
    document.documentElement.removeAttribute(UI_THEME_ATTRIBUTE);
    document.documentElement.style.colorScheme = "";
  });

  it("同时写 data-theme 与 color-scheme", () => {
    // color-scheme 决定滚动条 / 原生下拉框的颜色，只写 data-theme 会留下亮白控件
    applyUiTheme("dark");
    expect(document.documentElement.getAttribute(UI_THEME_ATTRIBUTE)).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    applyUiTheme("light");
    expect(document.documentElement.getAttribute(UI_THEME_ATTRIBUTE)).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("根节点缺失时不抛异常", () => {
    expect(() => applyUiTheme("dark", null)).not.toThrow();
  });
});

describe("systemPrefersDark", () => {
  const original = window.matchMedia;

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  it("按 matchMedia 的结果返回", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: query === DARK_SCHEME_QUERY,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    expect(systemPrefersDark()).toBe(true);
  });

  it("环境没有 matchMedia（jsdom / 特殊环境）时当作浅色", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    expect(systemPrefersDark()).toBe(false);
  });
});

describe("watchSystemTheme", () => {
  const original = window.matchMedia;

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  it("系统切换时回调新的偏好，取消订阅后不再回调", () => {
    let handler: ((event: { matches: boolean }) => void) | undefined;
    const removeEventListener = jest.fn();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: () => ({
        matches: false,
        media: DARK_SCHEME_QUERY,
        onchange: null,
        addEventListener: (_type: string, cb: (event: { matches: boolean }) => void) => {
          handler = cb;
        },
        removeEventListener,
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    const listener = jest.fn();
    const unsubscribe = watchSystemTheme(listener);
    expect(handler).toBeDefined();

    handler?.({ matches: true });
    expect(listener).toHaveBeenLastCalledWith(true);

    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith("change", handler);
  });

  it("环境没有 matchMedia 时返回空操作", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    const unsubscribe = watchSystemTheme(jest.fn());
    expect(typeof unsubscribe).toBe("function");
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe("syncElectronUiTheme", () => {
  const original = window.electronAPI;

  afterEach(() => {
    Object.defineProperty(window, "electronAPI", {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  it("把偏好转给主进程（不是解析后的主题，跟随系统要原样传）", () => {
    const setUiTheme = jest.fn();
    Object.defineProperty(window, "electronAPI", {
      writable: true,
      configurable: true,
      value: { setUiTheme },
    });

    syncElectronUiTheme("system");
    expect(setUiTheme).toHaveBeenCalledWith("system");
  });

  it("浏览器环境没有 electronAPI 时静默跳过", () => {
    Object.defineProperty(window, "electronAPI", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    expect(() => syncElectronUiTheme("dark")).not.toThrow();
  });
});
