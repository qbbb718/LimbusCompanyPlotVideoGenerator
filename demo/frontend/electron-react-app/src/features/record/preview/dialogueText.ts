/**
 * @module 预览 - 台词文字（纯计算）
 *
 * 播放预览里"把文字也画出来"需要的全部换算：文字锚点 / 字号 / 颜色 / 对齐（与成片同一套
 * 设计画布坐标）、打字动画的逐帧可见字数、以及时长标签的格式化。
 *
 * <h2>为什么前端要重算一遍</h2>
 * 后端逐帧渲染走 {@code RenderOfVideo.buildFrameTexts} + {@code renderSingleFrame}，
 * 锚点常量在 {@code ProjectConfig}，排版在 {@code TextLineBreaker}。栅格预览图只画
 * **整段台词**；播放时栅格图被隐藏、改由 DOM 场景层逐帧重绘，文字这一层必须按**同一套规则**
 * 再算一次，否则播放里要么看不到台词，要么"整段台词一上来就全在"，看不出打字节奏。
 *
 * <p>本模块**不碰 DOM**（行高测量与字体加载在组件 / textMetrics 里做），所以可以直接单测；
 * 公式与后端逐条对应，改这里的规则时必须同步改 Java 侧，否则预览与成片会错位。
 *
 * @see com.lbc_plot.render.engine.RenderOfVideo#getUnifiedSpeed(int)
 * @see com.lbc_plot.render.engine.RenderOfVideo#buildFrameTexts(Dialogue, int, int)
 * @see com.lbc_plot.common.util.RecordDurationCalculator#calculateTextDuration(Record, int)
 * @see com.lbc_plot.render.engine.RenderOfImage#renderDialogueText
 */
import type { Dialogue } from "@types";
import { normalizeHexColor } from "@features/common/utils/color";
import { FRAME_RATE } from "./useCameraPlayback";

/* ============================ 设计画布常量 ============================ */

/**
 * 台词相关常量：与后端 {@code ProjectConfig} 一一对应（设计画布 = 1920×1080）。
 *
 * <p>这些值**不能**按预览窗口大小改：预览图 / 视频帧是先把设计画布整幅等比缩放到输出
 * 分辨率，再乘 0.8 的那一层与台词无关（台词画在设计画布上，不受摄像机影响）。
 */
export const DIALOGUE_FONT_SIZE = 28; // ProjectConfig.DIALOGUE_FONT_SIZE
export const DIALOGUE_LEFT_X = 376; // ProjectConfig.DIALOGUE_LEFT_X
export const DIALOGUE_LEFT_Y = 912; // ProjectConfig.DIALOGUE_LEFT_Y
export const DIALOGUE_CENTER_X = 960; // ProjectConfig.DIALOGUE_CENTER_X
export const DIALOGUE_CENTER_Y = 960; // ProjectConfig.DIALOGUE_CENTER_Y
export const DIALOGUE_MAX_WIDTH = 1120; // ProjectConfig.DIALOGUE_MAX_WIDTH
/** 自由文本：整段文字块锚定在画面中心（可再按记录里的 freeTextX / freeTextY 偏移） */
export const FREE_TEXT_CENTER_X = 960; // ProjectConfig.FREE_TEXT_CENTER_X
export const FREE_TEXT_CENTER_Y = 540; // ProjectConfig.FREE_TEXT_CENTER_Y
/** 默认文字颜色（旁白 / 角色台词 / 自由文本未设置颜色时）：#FBDBB3 */
export const DEFAULT_TEXT_COLOR = "#FBDBB3";

/** 旁白：后端 {@code Dialogue.DEFAULT_NARRATOR}（判定是**精确相等**，与 Java 一致） */
export const NARRATOR_NAME = "旁白";

/* ============================ 打字速度 ============================ */

/**
 * 速度档位 → 统一速度（与 {@code RenderOfVideo.getUnifiedSpeed} 逐档一致）。
 *
 * <ul>
 *   <li>1 → 0.1（极慢：1 字符 / 10 帧）</li>
 *   <li>2 → 0.5（很慢：1 字符 / 2 帧）</li>
 *   <li>3 → 1.0（标准：1 字符 / 帧）</li>
 *   <li>4 → 2.0（快速：2 字符 / 帧）</li>
 *   <li>5 → 4.0（很快：4 字符 / 帧）</li>
 *   <li>6 → 8.0（极快：8 字符 / 帧）</li>
 *   <li>其它（0 / 越界 / 非数字）→ 1.0（标准）</li>
 * </ul>
 */
export function unifiedTextSpeed(speed: number | null | undefined): number {
  switch (Math.trunc(Number(speed))) {
    case 1:
      return 0.1;
    case 2:
      return 0.5;
    case 3:
      return 1;
    case 4:
      return 2;
    case 5:
      return 4;
    case 6:
      return 8;
    default:
      return 1;
  }
}

/** 打字节奏：`slow` 时"每个字符占多少帧"，否则"每帧出多少个字符" */
export interface TypingProfile {
  /** 是否慢速档（unifiedSpeed < 1） */
  slow: boolean;
  /** 快速档：每帧显示的字符数（慢速档时无意义，恒为 1） */
  charsPerFrame: number;
  /** 慢速档：每个字符持续的帧数（快速档时无意义，恒为 1） */
  framesPerChar: number;
}

/**
 * @function 把"显示速度档位"换算成打字节奏
 * @param speed 记录里的显示速度（1~6）
 * @return 节奏参数（与后端 buildFrameTexts 的分支条件一致：以 1.0 为界）
 */
export function typingProfile(speed: number | null | undefined): TypingProfile {
  const unified = unifiedTextSpeed(speed);
  if (unified < 1) {
    return {
      slow: true,
      charsPerFrame: 1,
      framesPerChar: Math.max(1, Math.round(1 / unified)),
    };
  }
  return {
    slow: false,
    charsPerFrame: Math.max(1, Math.round(unified)),
    framesPerChar: 1,
  };
}

/**
 * @function 第 `frame` 帧应该露出多少个字符
 *
 * <p>逐条镜像后端 `buildFrameTexts` 的展开规则：
 * <ul>
 *   <li>慢速档：第 i 个字符在 `[i × framesPerChar, (i+1) × framesPerChar)` 帧可见；</li>
 *   <li>快速档：第 f 帧露出前 `(f+1) × charsPerFrame` 个字符。</li>
 * </ul>
 * 超过字符总数时就是整段文字（后端"打完就定格"）。**注意**：这里按**原始文本长度**算
 * （含换行符），与后端一致；而"文字时长"用的是 `trim()` 之后的长度，两者刻意分开
 * （见 {@link textFrameCount}），否则末尾多敲一个空格会让打字动画与时长对不上。
 *
 * @param text  原始台词
 * @param speed 显示速度档位
 * @param frame 记录内的帧号（会向下取整、负数按 0）
 * @return 可见字符数（0 ~ text.length）
 */
export function visibleTextLength(
  text: string | null | undefined,
  speed: number | null | undefined,
  frame: number,
): number {
  const length = (text ?? "").length;
  if (length <= 0) return 0;

  const safeFrame = Math.max(0, Math.floor(Number(frame) || 0));
  const { slow, charsPerFrame, framesPerChar } = typingProfile(speed);
  const visible = slow
    ? Math.floor(safeFrame / framesPerChar) + 1
    : (safeFrame + 1) * charsPerFrame;
  return Math.min(length, visible);
}

/**
 * @function 规范化台词换行：把 CRLF / CR 统一成 LF，并去掉**末尾**的空行
 *
 * <p>与 `TextLineBreaker.normalizeLineBreaks` + "末尾空段落不占行高"一致：
 * 打字打到 `"abc\n"` 这一帧时画面应该还是 `abc`，不能先冒出一个空行再被后面的字顶走。
 *
 * @param raw 任意来源的文本
 * @return 只含 '\n' 且末尾没有空行的文本
 */
export function normalizeDialogueText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n+$/, "");
}

/**
 * @function 第 `frame` 帧要画的台词
 * @param text  原始台词
 * @param speed 显示速度档位
 * @param frame 记录内的帧号
 * @return 已经规范化换行的可见片段（可能为 ""）
 */
export function visibleTextAt(
  text: string | null | undefined,
  speed: number | null | undefined,
  frame: number,
): string {
  const raw = text ?? "";
  return normalizeDialogueText(raw.slice(0, visibleTextLength(raw, speed, frame)));
}

/**
 * @function 打字动画需要多少帧（= 后端"文字时长"项）
 *
 * <p>逐条镜像 {@code RecordDurationCalculator.calculateTextDuration}：
 * 文本先 `trim()`，慢速档 `长度 × 每字帧数`，快速档 `ceil(长度 ÷ 每帧字数)`。
 * 它与 {@link visibleTextLength} 的口径差异（trim vs 原始长度）是历史行为，这里保留。
 *
 * @param text  台词
 * @param speed 显示速度档位
 * @return 帧数（空文本为 0）
 */
export function textFrameCount(
  text: string | null | undefined,
  speed: number | null | undefined,
): number {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return 0;

  const { slow, charsPerFrame, framesPerChar } = typingProfile(speed);
  return slow
    ? trimmed.length * framesPerChar
    : Math.ceil(trimmed.length / charsPerFrame);
}

/* ============================ 文字布局 ============================ */

/** 对齐方式：台词只有左对齐（角色说话）与居中（旁白 / 自由文本）两种 */
export type DialogueTextAlign = "left" | "center";

/**
 * 一条记录里台词在设计画布上的摆放。
 *
 * <p>`anchorX / anchorY` 的语义由 `align` 决定，与 `TextLineBreaker.drawLines` 完全一致：
 * `left` = 整块文字的左上角；`center` = 整块文字的中心（水平 + 垂直）。
 */
export interface DialogueTextLayout {
  /** 锚点 X（设计画布像素） */
  anchorX: number;
  /** 锚点 Y（设计画布像素） */
  anchorY: number;
  /** 自动折行宽度（设计画布像素） */
  maxWidth: number;
  /** 字号（设计画布像素） */
  fontSize: number;
  align: DialogueTextAlign;
  /** 文字颜色（#RRGGBB） */
  color: string;
  bold: boolean;
  italic: boolean;
}

const asNumber = (value: unknown, fallback: number): number => {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

/** 是否旁白（后端 Dialogue.isNarrator：speakerName 精确等于"旁白"） */
export function isNarratorDialogue(
  dialogue: Dialogue | null | undefined,
): boolean {
  return (dialogue?.speakerName ?? "") === NARRATOR_NAME;
}

/**
 * @function 算出这条记录的台词该摆在哪、多大、什么颜色
 *
 * <p>分支顺序与 `RenderOfImage.renderDialogueText` / `RenderOfVideo.renderSingleFrame`
 * 完全一致：自由文本 → 旁白（居中）→ 角色台词（左对齐）。
 *
 * @param dialogue 当前记录的对话
 * @return 布局参数；没有对话信息时返回 null
 */
export function dialogueTextLayout(
  dialogue: Dialogue | null | undefined,
): DialogueTextLayout | null {
  if (!dialogue) return null;

  if (dialogue.freeText === true) {
    // 自由文本：字体/字号与旁白同一套，但整块锚定在画面中心（可按 freeTextX/Y 偏移）。
    // 字号 <= 0 时后端拿 DIALOGUE_FONT_SIZE 兜底（ProjectConfig.getEffectiveFreeTextFontSize），
    // 而界面里新建的记录都会写入显式字号，所以这条兜底只对"手改过的工程文件"生效。
    const fontSize =
      asNumber(dialogue.freeTextFontSize, 0) > 0
        ? Math.round(asNumber(dialogue.freeTextFontSize, DIALOGUE_FONT_SIZE))
        : DIALOGUE_FONT_SIZE;
    return {
      anchorX: FREE_TEXT_CENTER_X + asNumber(dialogue.freeTextX, 0),
      anchorY: FREE_TEXT_CENTER_Y + asNumber(dialogue.freeTextY, 0),
      maxWidth: DIALOGUE_MAX_WIDTH,
      fontSize,
      align: "center",
      // 后端 ProjectConfig.parseColor 支持 #RGB / #RRGGBB；非法值回退默认文字色
      color: normalizeHexColor(dialogue.freeTextColor) ?? DEFAULT_TEXT_COLOR,
      bold: dialogue.bold === true,
      italic: dialogue.italic === true,
    };
  }

  if (isNarratorDialogue(dialogue)) {
    // 旁白：文字块中心在 (960, 960)，居中
    return {
      anchorX: DIALOGUE_CENTER_X,
      anchorY: DIALOGUE_CENTER_Y,
      maxWidth: DIALOGUE_MAX_WIDTH,
      fontSize: DIALOGUE_FONT_SIZE,
      align: "center",
      color: DEFAULT_TEXT_COLOR,
      bold: false,
      italic: false,
    };
  }

  // 角色台词（以及说话人名字为空的旧数据）：左上角锚点 (376, 912)，左对齐
  return {
    anchorX: DIALOGUE_LEFT_X,
    anchorY: DIALOGUE_LEFT_Y,
    maxWidth: DIALOGUE_MAX_WIDTH,
    fontSize: DIALOGUE_FONT_SIZE,
    align: "left",
    color: DEFAULT_TEXT_COLOR,
    bold: false,
    italic: false,
  };
}

/* ============================ 时长格式化 ============================ */

/**
 * @function 帧数 → 秒（保留原始精度，格式化交给调用方）
 * @param frames    帧数
 * @param frameRate 帧率（默认与成片一致的 30）
 */
export function framesToSeconds(frames: number, frameRate: number = FRAME_RATE): number {
  const fps = Number.isFinite(frameRate) && frameRate > 0 ? frameRate : FRAME_RATE;
  const safeFrames = Number.isFinite(frames) && frames > 0 ? frames : 0;
  return safeFrames / fps;
}

/**
 * @function 秒 → `分:秒.十分位`（例如 65.4 → "1:05.4"）
 *
 * <p>进度条两端用它：比"12.345 秒"短，又比"0:12"精确到十分位（30fps 下 3 帧）。
 * 负数 / 非数字一律按 0 处理，避免播放头出现 `NaN:NaN`。
 */
export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const tenths = Math.round(safe * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest < 10 ? "0" : ""}${rest.toFixed(1)}`;
}

/**
 * @function 帧数 → 带单位的时长（"2.60 秒"）
 * @param frames    帧数
 * @param frameRate 帧率
 */
export function formatDuration(frames: number, frameRate: number = FRAME_RATE): string {
  return `${framesToSeconds(frames, frameRate).toFixed(2)} 秒`;
}
