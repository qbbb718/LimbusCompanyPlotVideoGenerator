/**
 * 预览时长条：把"这条记录在成片里有多长"摆出来，并且能拖着看任意一帧。
 *
 * 锁三件事：
 * 1. 总时长 / 总帧数必须来自传进来的 `totalFrames`（后端准数），不能自己猜；
 * 2. 后端分项要能解释时长构成，并画出「台词打完」的刻度；
 * 3. 拖进度 = `onSeek(帧号)`，不自己改记录。
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import PreviewDurationBar from "./PreviewDurationBar";

const BREAKDOWN = {
  frames: 315,
  audioFrames: 240,
  textFrames: 90,
  animationFrames: 315,
  stayFrames: 75,
  frameRate: 30,
};

const renderBar = (
  props: Partial<React.ComponentProps<typeof PreviewDurationBar>> = {},
) => render(<PreviewDurationBar totalFrames={315} frame={0} {...props} />);

/** 进度填充（按百分比宽度画的那条蓝线）；不是交互元素，只能按类名取 */
const fillNode = (): HTMLElement | null =>
  // eslint-disable-next-line testing-library/no-node-access
  document.querySelector(".preview-duration-fill");

describe("本记录的持续时长", () => {
  test("显示总时长与总帧数", () => {
    renderBar();
    expect(screen.getByText("10.50 秒")).toBeTruthy();
    expect(screen.getByText("315 帧")).toBeTruthy();
  });

  test("当前时间跟着播放头走，总时间固定在右边", () => {
    renderBar({ frame: 90 });
    expect(screen.getByText("0:03.0")).toBeTruthy(); // 90 / 30fps
    expect(screen.getByText("0:10.5")).toBeTruthy(); // 315 / 30fps
  });

  test("分项写在悬停说明里（文字 / 音频 / 动画 / 停留）", () => {
    renderBar({ breakdown: BREAKDOWN });
    const title = screen.getByTitle(/时长构成/).getAttribute("title") ?? "";
    expect(title).toContain("文字 90 帧");
    expect(title).toContain("音频 240 帧");
    expect(title).toContain("动画 315 帧");
    expect(title).toContain("结尾停留 75 帧");
    expect(title).toContain("30fps");
  });

  test("还没有后端准数时标上约等号，并说明这是本地近似", () => {
    renderBar({ exact: false, breakdown: null });
    expect(screen.getByText("≈")).toBeTruthy();
    const title = screen.getByTitle(/本地近似/).getAttribute("title") ?? "";
    expect(title).toContain("后端时长还没拿到");
  });

  test("总帧数非法时按 1 帧兜底，不崩", () => {
    renderBar({ totalFrames: 0 });
    expect(screen.getByText("1 帧")).toBeTruthy();
  });
});

describe("进度与跳帧", () => {
  test("进度按当前帧填充（末帧 = 100%）", () => {
    const { unmount } = renderBar({ frame: 90 });
    expect(parseFloat(fillNode()!.style.width)).toBeCloseTo((90 / 314) * 100, 1);
    unmount();

    renderBar({ frame: 314 });
    expect(parseFloat(fillNode()!.style.width)).toBeCloseTo(100, 1);
  });

  test("没停在某一帧时进度是 0", () => {
    renderBar({ frame: null });
    expect(parseFloat(fillNode()!.style.width)).toBeCloseTo(0, 1);
    expect(screen.getByText("0:00.0")).toBeTruthy();
  });

  test("拖动进度条 → onSeek(那一帧)", () => {
    const onSeek = jest.fn();
    renderBar({ frame: 0, onSeek });

    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("max")).toBe("314");
    fireEvent.change(slider, { target: { value: "123" } });

    expect(onSeek).toHaveBeenCalledWith(123);
  });

  test("不传 onSeek 时进度条只读（禁用）", () => {
    renderBar();
    expect((screen.getByRole("slider") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("台词打完的刻度", () => {
  test("文字时长比整条记录短时画出刻度", () => {
    renderBar({ breakdown: BREAKDOWN });
    const marker = screen.getByTitle(/台词打完：第 90 帧/);
    expect(parseFloat((marker as HTMLElement).style.left)).toBeCloseTo(
      (90 / 314) * 100,
      1,
    );
  });

  test("没有分项 / 文字就是整条记录时不画刻度", () => {
    const { container: noBreakdown } = renderBar({ breakdown: null });
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(noBreakdown.querySelector(".preview-duration-marker")).toBeNull();

    const { container: fullText } = renderBar({
      breakdown: { ...BREAKDOWN, textFrames: 315 },
    });
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(fullText.querySelector(".preview-duration-marker")).toBeNull();
  });
});
