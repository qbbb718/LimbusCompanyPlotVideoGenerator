import "@testing-library/jest-dom";
import React, { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UiThemeProvider, useUiTheme } from "./UiThemeProvider";
import { ThemeToggle } from "./ThemeToggle";
import type { UiThemeMode } from "./uiTheme";

/** 简易 matchMedia mock：只实现主题需要的 matches + change 事件 */
const installMatchMedia = (initialMatches: boolean) => {
  let listener: ((event: { matches: boolean }) => void) | undefined;
  let matches = initialMatches;
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: () => ({
      get matches() {
        return matches;
      },
      media: "(prefers-color-scheme: dark)",
      onchange: null,
      addEventListener: (_type: string, cb: (event: { matches: boolean }) => void) => {
        listener = cb;
      },
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  return {
    emit(nextMatches: boolean) {
      matches = nextMatches;
      listener?.({ matches: nextMatches });
    },
  };
};

const Harness: React.FC<{ initial?: UiThemeMode }> = ({ initial = "light" }) => {
  const [mode, setMode] = useState<UiThemeMode>(initial);
  return (
    <UiThemeProvider mode={mode} onModeChange={setMode}>
      <ThemeToggle />
      <span data-testid="mode">{mode}</span>
      <ThemeProbe />
    </UiThemeProvider>
  );
};

const ThemeProbe: React.FC = () => {
  const { theme } = useUiTheme();
  return <span data-testid="resolved-theme">{theme}</span>;
};

describe("UiThemeProvider + ThemeToggle", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    document.documentElement.removeAttribute("data-theme");
  });

  it("初始浅色：点一下变深色，并把选择回写给上层设置", () => {
    installMatchMedia(false);
    render(<Harness initial="light" />);

    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    // 按钮显示"点下去会变成什么"
    const button = screen.getByRole("button", { name: "切换到深色模式" });
    expect(button).toHaveTextContent("深色");

    fireEvent.click(button);

    expect(screen.getByTestId("mode")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      screen.getByRole("button", { name: "切换到浅色模式" }),
    ).toBeInTheDocument();
  });

  it("跟随系统：系统切深色时界面跟着变，切回浅色也跟着回来", () => {
    const media = installMatchMedia(false);
    render(<Harness initial="system" />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    act(() => media.emit(true));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    act(() => media.emit(false));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
  });

  it("显式选了深色后，系统切换不再影响界面", () => {
    const media = installMatchMedia(false);
    render(<Harness initial="dark" />);

    act(() => media.emit(false));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("没有 Provider 时按钮也能渲染（不崩），点击是空操作", () => {
    installMatchMedia(false);
    render(<ThemeToggle />);
    expect(() =>
      fireEvent.click(screen.getByRole("button", { name: "切换到深色模式" })),
    ).not.toThrow();
  });
});
