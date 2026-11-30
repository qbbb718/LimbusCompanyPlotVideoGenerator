import {
  FALLBACK_TAG_COLOR,
  TAG_PALETTE,
  getTagChipStyle,
  getTagColor,
  hashTagName,
  normalizeTagName,
} from "./tagColor";

/**
 * 标签配色工具的单测。
 *
 * <p>验收标准里有两条是靠测试兜底的：
 * <ul>
 *   <li>「同一 Tag 在任意位置、刷新后颜色保持一致」——纯函数 + 固定哈希；</li>
 *   <li>「标签文字与背景对比度可读」——对色板里每一对颜色算 WCAG 对比度。</li>
 * </ul>
 */

/** 把 #RRGGBB 解析成 [r, g, b]（0~255） */
const parseHex = (hex: string): [number, number, number] => {
  const normalized = hex.replace("#", "");
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
};

/** sRGB 相对亮度（WCAG 2.x 的定义） */
const relativeLuminance = (hex: string): number => {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** 两色对比度（1 ~ 21） */
const contrastRatio = (background: string, text: string): number => {
  const first = relativeLuminance(background);
  const second = relativeLuminance(text);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
};

describe("标签配色", () => {
  test("归一化：去首尾空白 + 转小写", () => {
    expect(normalizeTagName("  主角 ")).toBe("主角");
    expect(normalizeTagName("Main")).toBe("main");
    expect(normalizeTagName(null)).toBe("");
    expect(normalizeTagName(undefined)).toBe("");
  });

  test("同一标签（含大小写 / 空格差异）永远得到同一个颜色", () => {
    expect(getTagColor("主角")).toEqual(getTagColor(" 主角 "));
    expect(getTagColor("Main")).toEqual(getTagColor("main"));
    // 刷新 = 重新执行一次纯函数，结果必须相同
    expect(getTagColor("反派")).toEqual(getTagColor("反派"));
  });

  test("哈希算法固定：同一个名称在任何环境算出同一个值", () => {
    // 锁住算法：改动这里等于让所有已有标签换色，必须是有意为之
    expect(hashTagName("主角")).toBe(989867928);
    expect(hashTagName("反派")).toBe(2296768082);
    // 注意：取色前会先归一化成小写，所以 "N公司" 与 "n公司" 共用这个值
    expect(hashTagName("N公司")).toBe(560685133);
    expect(hashTagName("n公司")).toBe(560685133);
    expect(hashTagName("")).toBe(2166136261);
  });

  test("不同标签能分到多种颜色（不是清一色）", () => {
    const names = [
      "主角",
      "反派",
      "N公司",
      "图书馆",
      "色彩",
      "旁白",
      "实验体",
      "经理",
      "hacker",
      "Boss",
      "路人甲",
      "机械",
    ];
    const backgrounds = new Set(
      names.map((name) => getTagColor(name).background),
    );
    // 12 个标签至少落进 6 种颜色：够用来"一眼区分"，又不至于要求哈希零碰撞
    expect(backgrounds.size).toBeGreaterThanOrEqual(6);
  });

  test("色板是 8~12 组浅底深字，且每一组对比度都达到 WCAG AA（4.5:1）", () => {
    expect(TAG_PALETTE.length).toBeGreaterThanOrEqual(8);
    expect(TAG_PALETTE.length).toBeLessThanOrEqual(12);

    TAG_PALETTE.forEach((entry) => {
      expect(entry.background).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(entry.text).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(contrastRatio(entry.background, entry.text)).toBeGreaterThanOrEqual(
        4.5,
      );
      // 浅底深字：文字亮度必须低于背景，避免出现深底深字
      expect(relativeLuminance(entry.text)).toBeLessThan(
        relativeLuminance(entry.background),
      );
    });
  });

  test("标签块样式带背景 / 文字 / 同色系边框", () => {
    const style = getTagChipStyle("主角");
    expect(style.backgroundColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(style.color).toMatch(/^#[0-9a-fA-F]{6}$/);
    // 边框色由文字色 + 透明度拼成，保证与文字同色系
    expect(style.borderColor.startsWith(style.color)).toBe(true);
    expect(style.borderColor).toHaveLength(9);
  });

  test("空名称 / 非字符串走兜底色，绝不返回 undefined", () => {
    expect(getTagColor("")).toEqual(FALLBACK_TAG_COLOR);
    expect(getTagColor("   ")).toEqual(FALLBACK_TAG_COLOR);
    expect(getTagColor(null)).toEqual(FALLBACK_TAG_COLOR);
    expect(getTagColor(undefined)).toEqual(FALLBACK_TAG_COLOR);
    expect(getTagChipStyle("").backgroundColor).toBe(
      FALLBACK_TAG_COLOR.background,
    );
  });
});
