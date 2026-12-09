/**
 * 台词文字的纯计算：打字节奏 / 逐帧可见文字 / 时长 / 布局。
 *
 * <p>这些期望值都是**照着后端抄下来的**（`RenderOfVideo.getUnifiedSpeed` /
 * `buildFrameTexts`、`RecordDurationCalculator.calculateTextDuration`、
 * `RenderOfImage.renderDialogueText` 的锚点），改前端公式时必须两边一起改，
 * 否则播放预览里的打字节奏与成片不一致。
 */
import {
  DEFAULT_TEXT_COLOR,
  DIALOGUE_FONT_SIZE,
  DIALOGUE_LEFT_X,
  DIALOGUE_LEFT_Y,
  DIALOGUE_MAX_WIDTH,
  DIALOGUE_CENTER_X,
  DIALOGUE_CENTER_Y,
  FREE_TEXT_CENTER_X,
  FREE_TEXT_CENTER_Y,
  dialogueTextLayout,
  formatClock,
  formatDuration,
  framesToSeconds,
  isNarratorDialogue,
  normalizeDialogueText,
  textFrameCount,
  typingProfile,
  unifiedTextSpeed,
  visibleTextAt,
  visibleTextLength,
} from "./dialogueText";

const dialogue = (patch: Record<string, unknown> = {}): any => ({
  text: "台词",
  speakerName: "罗佳",
  speed: 3,
  ...patch,
});

describe("unifiedTextSpeed：速度档位 → 统一速度（与 getUnifiedSpeed 逐档一致）", () => {
  test.each([
    [1, 0.1],
    [2, 0.5],
    [3, 1],
    [4, 2],
    [5, 4],
    [6, 8],
  ])("档位 %s → %s", (level, expected) => {
    expect(unifiedTextSpeed(level)).toBeCloseTo(expected, 6);
  });

  test("0 / 越界 / 非数字都按标准速度（1 字符/帧）", () => {
    expect(unifiedTextSpeed(0)).toBe(1);
    expect(unifiedTextSpeed(7)).toBe(1);
    expect(unifiedTextSpeed(undefined)).toBe(1);
    expect(unifiedTextSpeed(null)).toBe(1);
    expect(unifiedTextSpeed(Number.NaN)).toBe(1);
  });

  test("小数按整数部分取档（后端字段是 int）", () => {
    expect(unifiedTextSpeed(2.9)).toBe(0.5);
    expect(unifiedTextSpeed("4" as unknown as number)).toBe(2);
  });
});

describe("typingProfile：慢速档每字多帧，快速档每帧多字", () => {
  test("1 档 = 1 字 10 帧；2 档 = 1 字 2 帧", () => {
    expect(typingProfile(1)).toMatchObject({ slow: true, framesPerChar: 10 });
    expect(typingProfile(2)).toMatchObject({ slow: true, framesPerChar: 2 });
  });

  test("3 档起步是快速档：1 / 2 / 4 / 8 字每帧", () => {
    expect(typingProfile(3)).toMatchObject({ slow: false, charsPerFrame: 1 });
    expect(typingProfile(4)).toMatchObject({ slow: false, charsPerFrame: 2 });
    expect(typingProfile(5)).toMatchObject({ slow: false, charsPerFrame: 4 });
    expect(typingProfile(6)).toMatchObject({ slow: false, charsPerFrame: 8 });
  });
});

describe("visibleTextAt：逐帧可见文字（打字机）", () => {
  test("标准速度：每帧一个字", () => {
    expect(visibleTextAt("abcd", 3, 0)).toBe("a");
    expect(visibleTextAt("abcd", 3, 2)).toBe("abc");
    expect(visibleTextAt("abcd", 3, 3)).toBe("abcd");
    expect(visibleTextAt("abcd", 3, 99)).toBe("abcd");
  });

  test("慢速档：一个字占多帧（第 2 档 1 字 2 帧）", () => {
    const expected = ["a", "a", "ab", "ab", "abc", "abc", "abcd"];
    expected.forEach((text, frame) => {
      expect(visibleTextAt("abcd", 2, frame)).toBe(text);
    });
  });

  test("快速档：一帧出多个字（第 4 档 2 字/帧）", () => {
    const expected = ["ab", "abcd", "abcdef", "abcdef"];
    expected.forEach((text, frame) => {
      expect(visibleTextAt("abcdef", 4, frame)).toBe(text);
    });
  });

  test("负数 / 非数字帧按第 0 帧算", () => {
    expect(visibleTextAt("abcd", 3, -5)).toBe("a");
    expect(visibleTextAt("abcd", 3, Number.NaN)).toBe("a");
  });

  test("空台词 / null 一律返回空串", () => {
    expect(visibleTextAt("", 3, 0)).toBe("");
    expect(visibleTextAt(null, 3, 0)).toBe("");
    expect(visibleTextAt(undefined, 3, 5)).toBe("");
    expect(visibleTextLength("", 3, 5)).toBe(0);
  });

  test("跨行：打到 '\\n' 这一帧还不该多出一个空行（与 TextLineBreaker 一致）", () => {
    const text = "ab\ncd";
    expect(visibleTextAt(text, 3, 1)).toBe("ab");
    // 第 3 个字符是换行：这一帧视觉上仍然是 "ab"，不能变成 "ab\n"（多一个空行）
    expect(visibleTextAt(text, 3, 2)).toBe("ab");
    expect(visibleTextAt(text, 3, 3)).toBe("ab\nc");
    expect(visibleTextAt(text, 3, 5)).toBe("ab\ncd");
  });

  test("CRLF 被规范成 LF", () => {
    expect(visibleTextAt("ab\r\ncd", 3, 5)).toBe("ab\ncd");
  });
});

describe("textFrameCount：打字需要多少帧（= 后端'文字时长'）", () => {
  test("标准速度 = 字数；慢速档 = 字数 × 每字帧数；快速档 = 字数 ÷ 每帧字数（向上取整）", () => {
    expect(textFrameCount("abc", 3)).toBe(3);
    expect(textFrameCount("abc", 2)).toBe(6);
    expect(textFrameCount("abcde", 4)).toBe(3);
    expect(textFrameCount("abcdefgh", 6)).toBe(1);
  });

  test("先 trim：首尾空格不计入时长（与后端 calculateTextDuration 一致）", () => {
    expect(textFrameCount("  abc  ", 3)).toBe(3);
  });

  test("空文本 / 纯空白 → 0", () => {
    expect(textFrameCount("", 3)).toBe(0);
    expect(textFrameCount("   ", 3)).toBe(0);
    expect(textFrameCount(undefined, 3)).toBe(0);
  });
});

describe("normalizeDialogueText：换行规范化 + 末尾空行", () => {
  test("CRLF / CR → LF", () => {
    expect(normalizeDialogueText("a\r\nb\rc")).toBe("a\nb\nc");
  });

  test("只去掉末尾空行，中间空行保留", () => {
    expect(normalizeDialogueText("a\n\nb\n")).toBe("a\n\nb");
    expect(normalizeDialogueText("a\n\n")).toBe("a");
  });
});

describe("dialogueTextLayout：锚点 / 字号 / 颜色（与后端渲染同一套）", () => {
  test("角色台词：左上角 (376, 912)，左对齐，默认字号与颜色", () => {
    expect(dialogueTextLayout(dialogue())).toEqual({
      anchorX: DIALOGUE_LEFT_X,
      anchorY: DIALOGUE_LEFT_Y,
      maxWidth: DIALOGUE_MAX_WIDTH,
      fontSize: DIALOGUE_FONT_SIZE,
      align: "left",
      color: DEFAULT_TEXT_COLOR,
      bold: false,
      italic: false,
    });
  });

  test("旁白：整块居中在 (960, 960)", () => {
    const layout = dialogueTextLayout(dialogue({ speakerName: "旁白" }))!;
    expect(layout).toMatchObject({
      anchorX: DIALOGUE_CENTER_X,
      anchorY: DIALOGUE_CENTER_Y,
      align: "center",
    });
    expect(isNarratorDialogue(dialogue({ speakerName: "旁白" }))).toBe(true);
    // 精确相等才算旁白（后端 DEFAULT_NARRATOR.equals），带空格就不是
    expect(isNarratorDialogue(dialogue({ speakerName: " 旁白 " }))).toBe(false);
  });

  test("自由文本：锚点在画面中心 + 偏移，字号 / 颜色 / 加粗斜体都生效", () => {
    const layout = dialogueTextLayout(
      dialogue({
        freeText: true,
        freeTextX: 40,
        freeTextY: -60,
        freeTextFontSize: 44,
        freeTextColor: "#fdb",
        bold: true,
        italic: true,
      }),
    )!;
    expect(layout).toEqual({
      anchorX: FREE_TEXT_CENTER_X + 40,
      anchorY: FREE_TEXT_CENTER_Y - 60,
      maxWidth: DIALOGUE_MAX_WIDTH,
      fontSize: 44,
      align: "center",
      color: "#FFDDBB",
      bold: true,
      italic: true,
    });
  });

  test("自由文本没写字号时用旁白字号兜底；非法颜色回退默认色", () => {
    const layout = dialogueTextLayout(
      dialogue({ freeText: true, freeTextFontSize: 0, freeTextColor: "红色" }),
    )!;
    expect(layout.fontSize).toBe(DIALOGUE_FONT_SIZE);
    expect(layout.color).toBe(DEFAULT_TEXT_COLOR);
  });

  test("没有对话信息 → null", () => {
    expect(dialogueTextLayout(null)).toBeNull();
    expect(dialogueTextLayout(undefined)).toBeNull();
  });
});

describe("时长格式化", () => {
  test("帧 → 秒（默认 30fps）", () => {
    expect(framesToSeconds(78)).toBeCloseTo(2.6, 6);
    expect(framesToSeconds(0)).toBe(0);
    expect(framesToSeconds(-10)).toBe(0);
    expect(framesToSeconds(78, 0)).toBeCloseTo(2.6, 6); // 非法帧率按 30
  });

  test("formatClock：分:秒.十分位", () => {
    expect(formatClock(0)).toBe("0:00.0");
    expect(formatClock(2.6)).toBe("0:02.6");
    expect(formatClock(65.44)).toBe("1:05.4");
    expect(formatClock(59.96)).toBe("1:00.0"); // 四舍五入进位到整分
    expect(formatClock(-1)).toBe("0:00.0");
    expect(formatClock(Number.NaN)).toBe("0:00.0");
  });

  test("formatDuration：两位小数的秒", () => {
    expect(formatDuration(78)).toBe("2.60 秒");
    expect(formatDuration(315)).toBe("10.50 秒");
  });
});
