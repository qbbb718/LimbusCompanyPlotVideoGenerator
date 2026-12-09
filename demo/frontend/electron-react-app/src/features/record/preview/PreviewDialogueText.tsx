/**
 * @component 预览台词层（播放 / 跳帧时的 DOM 文字）
 *
 * 成片里的台词是后端逐帧画上去的（打字机），预览的栅格图只画"整段台词"。
 * 播放时栅格图被隐藏、画面交给 DOM 场景层，台词这一层就负责把**当前帧该露出的那几个字**
 * 按成片的锚点 / 字号 / 颜色 / 对齐重画一遍——于是预览里也能看到打字节奏。
 *
 * <h2>坐标</h2>
 * 位置用**百分比**（分母 = 输出帧尺寸），字号按舞台实际像素宽换算：
 * 舞台是等比缩放的，所以窗口怎么变，文字与画面的相对关系都不变。
 *
 * <h2>与后端的差异（刻意保留）</h2>
 * 这是"几何准确、像素近似"的 DOM 近似：字体用同一份 TTF、字号/锚点/行宽逐项对齐，
 * 但排版引擎不同（Java `LineBreakMeasurer` vs 浏览器 CSS），行高是量出来的近似值，
 * 抗锯齿也不一样。要看逐像素效果仍然以导出的成片为准。
 *
 * @see dialogueText.ts 锚点/字号/打字规则（与 Java 逐条对应）
 * @see textMetrics.ts 行高测量
 * @see useDialogueFont.ts 字体加载
 */
import React, { useMemo } from "react";

import type { Dialogue } from "@types";

import {
  dialogueTextLayout,
  normalizeDialogueText,
  visibleTextAt,
} from "./dialogueText";
import { measureLineHeight } from "./textMetrics";
import { DIALOGUE_FONT_STACK, useDialogueFont } from "./useDialogueFont";

export interface PreviewDialogueTextProps {
  /** 当前记录的对话（台词、速度、自由文本样式都在里面） */
  dialogue: Dialogue | null | undefined;
  /**
   * 当前帧（记录内的绝对帧号）。
   *
   * <p>`null` = **代表帧**：画整段台词。用于"没在播放、但画面也由 DOM 接管"的场合
   * （拖动元素时栅格图会隐藏），此时后端栅格图里画的就是整段台词，DOM 必须对上。
   */
  frame: number | null;
  /** 输出帧尺寸（设计画布的缩放基准；与预览图请求用的是同一组） */
  videoWidth: number;
  videoHeight: number;
  /** 舞台在页面上的实际像素宽度（字号按它等比换算） */
  stageWidth: number;
}

const PreviewDialogueText: React.FC<PreviewDialogueTextProps> = ({
  dialogue,
  frame,
  videoWidth,
  videoHeight,
  stageWidth,
}) => {
  // 字体就绪后重渲染一次：行高要按真实字体重新量（见 textMetrics 的说明）
  const fontReady = useDialogueFont();

  const layout = useMemo(() => dialogueTextLayout(dialogue), [dialogue]);

  /**
   * 当前帧的可见文字。
   *
   * `frame === null` → 整段（代表帧）；否则按后端同一套打字规则切片，
   * **不做**"播完就补全"——后端的逐帧文本在记录比台词短时会停在半句，这里必须一致。
   */
  const text = useMemo(() => {
    if (!dialogue) return "";
    return frame === null
      ? normalizeDialogueText(dialogue.text)
      : visibleTextAt(dialogue.text, dialogue.speed, frame);
  }, [dialogue, frame]);

  if (!layout || !text || stageWidth <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return null;
  }

  /** 设计画布像素 → 舞台像素：舞台是等比缩放，用宽度比即可（纵向会按同一比例） */
  const scale = stageWidth / videoWidth;
  const fontSize = layout.fontSize * scale;

  const style: React.CSSProperties = {
    left: `${(layout.anchorX / videoWidth) * 100}%`,
    top: `${(layout.anchorY / videoHeight) * 100}%`,
    width: `${(layout.maxWidth / videoWidth) * 100}%`,
    fontSize: `${fontSize}px`,
    lineHeight: `${measureLineHeight(fontSize, DIALOGUE_FONT_STACK, fontReady)}px`,
    color: layout.color,
    textAlign: layout.align,
    fontWeight: layout.bold ? 700 : 400,
    fontStyle: layout.italic ? "italic" : "normal",
    // 居中锚点是"整块文字的中心"（后端 drawLines 的 CENTER 语义）
    transform: layout.align === "center" ? "translate(-50%, -50%)" : undefined,
  };

  return (
    <div className="preview-dialogue-layer">
      <div className="preview-dialogue-text" style={style} data-frame={frame ?? "poster"}>
        {text}
      </div>
    </div>
  );
};

export default PreviewDialogueText;
