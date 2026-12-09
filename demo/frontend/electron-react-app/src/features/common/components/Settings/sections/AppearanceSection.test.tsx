// 本项目没有全局 setupTests，jest-dom 匹配器由用到它的测试自行引入
import "@testing-library/jest-dom";
import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import AppearanceSection from "./AppearanceSection";
import { UiThemeProvider } from "@features/common/theme";
import type { UiThemeMode } from "@features/common/theme";

/** 与 App 里的用法一致：偏好由外部状态持有，Provider 只负责解析和应用 */
const Harness: React.FC<{ initial?: UiThemeMode }> = ({ initial = "system" }) => {
  const [mode, setMode] = useState<UiThemeMode>(initial);
  return (
    <UiThemeProvider mode={mode} onModeChange={setMode}>
      <AppearanceSection />
      <span data-testid="mode">{mode}</span>
    </UiThemeProvider>
  );
};

describe("AppearanceSection（界面外观）", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: () => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    document.documentElement.removeAttribute("data-theme");
  });

  it("三个选项都在，默认跟随系统且当前显示浅色", () => {
    render(<Harness />);

    expect(screen.getByRole("radio", { name: /跟随系统/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: /^浅色/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^深色/ })).toBeInTheDocument();
    expect(screen.getByText(/当前显示：浅色（跟随系统）/)).toBeInTheDocument();
  });

  it("点「深色」立刻切过去，并回写偏好", () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole("radio", { name: /^深色/ }));

    expect(screen.getByTestId("mode")).toHaveTextContent("dark");
    expect(screen.getByRole("radio", { name: /^深色/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(screen.getByText(/当前显示：深色/)).toBeInTheDocument();
  });

  it("从深色切回「跟随系统」时显示当前解析结果但标注来源", () => {
    render(<Harness initial="dark" />);

    fireEvent.click(screen.getByRole("radio", { name: /跟随系统/ }));

    expect(screen.getByTestId("mode")).toHaveTextContent("system");
    expect(screen.getByText(/当前显示：浅色（跟随系统）/)).toBeInTheDocument();
  });
});
