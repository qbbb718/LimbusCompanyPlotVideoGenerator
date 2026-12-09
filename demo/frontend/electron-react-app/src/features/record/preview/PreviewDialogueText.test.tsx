/**
 * 预览台词层（播放时 DOM 重画的那一段文字）。
 *
 * 只管两件容易错的事：
 * 1. **逐帧露字**（打字机）：第 N 帧该只显示前几个字，播完保持整段；
 * 2. **摆位**：锚点 / 字号按设计画布换算到舞台像素，旁白/自由文本居中、角色台词左上角。
 */
import React from "react";
import { render } from "@testing-library/react";

import PreviewDialogueText from "./PreviewDialogueText";

const dialogue = (patch: Record<string, unknown> = {}): any => ({
  text: "第一行\n第二行",
  speakerName: "罗佳",
  speed: 3,
  ...patch,
});

/** 舞台按 1920×1080 输出、实际显示 960px 宽（正好一半） */
const renderLayer = (props: Partial<React.ComponentProps<typeof PreviewDialogueText>> = {}) =>
  render(
    <PreviewDialogueText
      dialogue={dialogue()}
      frame={0}
      videoWidth={1920}
      videoHeight={1080}
      stageWidth={960}
      {...props}
    />,
  );

/** 台词节点（组件只在有字时才渲染，所以断言前先确认存在） */
const textNode = (): HTMLElement | null =>
  // 台词层不是交互元素（没有 role / aria-label），只能按类名取
  // eslint-disable-next-line testing-library/no-node-access
  document.querySelector(".preview-dialogue-text");

describe("逐帧露字", () => {
  test("第 0 帧只露出第一个字", () => {
    renderLayer({ frame: 0 });
    expect(textNode()?.textContent).toBe("第");
  });

  test("按标准速度逐帧加字", () => {
    renderLayer({ frame: 2 });
    expect(textNode()?.textContent).toBe("第一行");
  });

  test("打到换行这一帧不会先多出一个空行", () => {
    renderLayer({ frame: 3 });
    expect(textNode()?.textContent).toBe("第一行");
  });

  test("打完显示整段（含换行）", () => {
    renderLayer({ frame: 6 });
    expect(textNode()?.textContent).toBe("第一行\n第二行");
  });

  test("超过打字时长的帧保持整段（结尾停留）", () => {
    renderLayer({ frame: 300 });
    expect(textNode()?.textContent).toBe("第一行\n第二行");
  });

  test("frame = null 是代表帧：直接画整段（拖动元素时栅格图隐藏，文字不能消失）", () => {
    renderLayer({ frame: null });
    expect(textNode()?.textContent).toBe("第一行\n第二行");
    expect(textNode()?.dataset.frame).toBe("poster");
  });

  test("空台词 / 空舞台不渲染任何节点", () => {
    const { container: empty } = renderLayer({ dialogue: dialogue({ text: "" }) });
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(empty.querySelector(".preview-dialogue-layer")).toBeNull();
    expect(textNode()).toBeNull();

    const { container: noStage } = renderLayer({ stageWidth: 0 });
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(noStage.querySelector(".preview-dialogue-layer")).toBeNull();
  });

  test("没有对话信息也不崩", () => {
    const { container } = renderLayer({ dialogue: null });
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    expect(container.firstChild).toBeNull();
  });
});

describe("摆位：设计画布 → 舞台", () => {
  test("角色台词：左上角锚点 (376, 912)、宽度 1120，字号按舞台缩放", () => {
    renderLayer({ frame: 6 });
    const node = textNode()!;
    expect(parseFloat(node.style.left)).toBeCloseTo((376 / 1920) * 100, 3);
    expect(parseFloat(node.style.top)).toBeCloseTo((912 / 1080) * 100, 3);
    expect(parseFloat(node.style.width)).toBeCloseTo((1120 / 1920) * 100, 3);
    expect(node.style.fontSize).toBe("14px"); // 28 × 960/1920
    // 设计字号 28 的一半是 14；行高在 jsdom 里量不出来 → 回退 1.2 倍
    expect(node.style.lineHeight).toBe("16.8px");
    expect(node.style.textAlign).toBe("left");
    expect(node.style.transform).toBe("");
    expect(node.style.color).toBe("rgb(251, 219, 179)"); // #FBDBB3
  });

  test("旁白：整块居中的中心锚点 + translate(-50%, -50%)", () => {
    renderLayer({ dialogue: dialogue({ speakerName: "旁白" }), frame: 6 });
    const node = textNode()!;
    expect(parseFloat(node.style.left)).toBeCloseTo(50, 3);
    expect(parseFloat(node.style.top)).toBeCloseTo((960 / 1080) * 100, 3);
    expect(node.style.textAlign).toBe("center");
    expect(node.style.transform).toBe("translate(-50%, -50%)");
  });

  test("自由文本：中心 + 偏移、自定义字号/颜色、粗斜体", () => {
    renderLayer({
      dialogue: dialogue({
        freeText: true,
        freeTextX: 40,
        freeTextY: -60,
        freeTextFontSize: 36,
        freeTextColor: "#FF0000",
        bold: true,
        italic: true,
      }),
      frame: 6,
    });
    const node = textNode()!;
    expect(parseFloat(node.style.left)).toBeCloseTo(((960 + 40) / 1920) * 100, 3);
    expect(parseFloat(node.style.top)).toBeCloseTo(((540 - 60) / 1080) * 100, 3);
    expect(node.style.fontSize).toBe("18px"); // 36 × 960/1920
    expect(node.style.color).toBe("rgb(255, 0, 0)");
    expect(node.style.fontWeight).toBe("700");
    expect(node.style.fontStyle).toBe("italic");
  });

  test("自由文本勾了「隐藏UI」也照样画台词（后端只隐藏对话框/名片/地点牌）", () => {
    renderLayer({
      dialogue: dialogue({ freeText: true, hideUI: true }),
      frame: 6,
    });
    expect(textNode()?.textContent).toBe("第一行\n第二行");
  });
});
