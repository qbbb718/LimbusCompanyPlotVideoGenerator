/**
 * @module 标签配色
 *
 * <p>角色标签（以及后续任何用到「标签块」的地方）需要一个<b>稳定</b>的颜色：
 * 同一个标签在角色卡片、角色详情弹窗、刷新页面之后都必须一模一样，
 * 否则用户会把"颜色变了"误读成"标签变了"。
 *
 * <h2>方案：按名称哈希取色，不落库</h2>
 * 这里刻意<b>不</b>把颜色存进数据库（不给 characters 表加 color 列）：
 * <ul>
 *   <li>标签本身已经随角色持久化在 {@code characters.tags} 里，颜色完全由名称决定，
 *       刷新 / 换机 / 导入导出后天然一致，不会出现"颜色字段丢了就换色"的情况；</li>
 *   <li>不碰持久化链路，也就不会和"标签保存失败"那个 bug 互相影响；</li>
 *   <li>同一个标签在不同角色、不同页面出现时，算出来的颜色必然相同。</li>
 * </ul>
 * 代价是不同标签可能撞色（12 色板、哈希取模），但这是可接受的：
 * 标签的识别主要靠文字，颜色只是辅助区分。
 *
 * <h2>可读性</h2>
 * 色板统一采用「浅色底 + 深色字」，每一对的前景/背景对比度都 ≥ 6.7:1
 * （WCAG AA 要求普通文字 4.5:1），有单测 {@code tagColor.test.ts} 兜底。
 */

/** 一个标签配色：背景色 + 文字色（十六进制，可直接用于内联样式） */
export interface TagPaletteEntry {
  /** 标签块背景色 */
  background: string;
  /** 标签文字色（同时用作删除按钮、边框基色） */
  text: string;
}

/**
 * 预设色板：12 组区分度较高的浅底深字配色。
 *
 * <p>顺序就是取色顺序（哈希值 % 长度），调整顺序会改变已有标签的颜色 ——
 * 除非确实要重新分配，否则只在末尾追加。
 */
export const TAG_PALETTE: readonly TagPaletteEntry[] = Object.freeze([
  { background: "#FCE4E4", text: "#8A1C1C" }, // 红
  { background: "#E3EDFB", text: "#1B3F7A" }, // 蓝
  { background: "#E0F2E6", text: "#1E5132" }, // 绿
  { background: "#FFF1D6", text: "#7A4A00" }, // 琥珀
  { background: "#EEE4FA", text: "#4B2380" }, // 紫
  { background: "#DDF1F3", text: "#0E4A52" }, // 青
  { background: "#FBE6D8", text: "#7C3A12" }, // 橙
  { background: "#E8E8F7", text: "#33336E" }, // 靛
  { background: "#F0EADB", text: "#51401C" }, // 卡其
  { background: "#E8F1D7", text: "#3E4F00" }, // 橄榄
  { background: "#F9E2F0", text: "#74205C" }, // 玫红
  { background: "#E1EDF0", text: "#1E4350" }, // 石板灰蓝
]);

/** 空标签 / 异常输入时使用的兜底色（不在色板里，保证永远有效） */
export const FALLBACK_TAG_COLOR: TagPaletteEntry = Object.freeze({
  background: "#EEEEEE",
  text: "#333333",
});

/**
 * @function 归一化标签名称（用于比较与取色）
 *
 * <p>去首尾空白 + 转小写：`" 主角 "`、`"主角"`、`"MAIN"` 与 `"main"`
 * 在业务上视为同一个标签，颜色也必须相同。
 */
export const normalizeTagName = (tag: string | null | undefined): string =>
  (tag ?? "").trim().toLowerCase();

/**
 * @function 计算标签名称的 32 位哈希（FNV-1a）
 *
 * <p>选 FNV-1a 的原因：实现短、分布均匀，且"输入相同 → 输出恒定"，
 * 不依赖浏览器 / 平台（`String.prototype.hashCode` 那种实现并不存在，
 * 而 `Math.random()` 会导致每次渲染都换色）。
 *
 * <p>按 Unicode 码点遍历（`Array.from`）而不是 `charCodeAt`，
 * 这样 emoji 之类的代理对不会被拆成两个半字符、导致不同名称撞哈希。
 *
 * @param tag 标签名称（内部会先归一化）
 * @returns 0 ~ 2^32-1 的无符号整数
 */
export const hashTagName = (tag: string | null | undefined): number => {
  const normalized = normalizeTagName(tag);
  let hash = 0x811c9dc5; // FNV offset basis
  for (const char of Array.from(normalized)) {
    hash ^= char.codePointAt(0) ?? 0;
    // Math.imul 保证 32 位溢出行为与 C 实现一致；>>> 0 转成无符号数
    hash = Math.imul(hash, 0x01000193) >>> 0; // FNV prime
  }
  return hash >>> 0;
};

/**
 * @function 取某个标签的配色
 *
 * <p>纯函数，只依赖标签名称。同一标签在任何组件、任何页面、刷新后都是同一组颜色。
 *
 * @param tag 标签名称
 */
export const getTagColor = (tag: string | null | undefined): TagPaletteEntry => {
  const normalized = normalizeTagName(tag);
  if (!normalized) {
    // 空名称没有"身份"可言，给固定的兜底色而不是随机色
    return FALLBACK_TAG_COLOR;
  }
  return TAG_PALETTE[hashTagName(normalized) % TAG_PALETTE.length];
};

/**
 * @function 生成标签块的 CSS 样式
 *
 * <p>边框用文字色加透明度（`#RRGGBB33`）得到，避免再维护一份边框色板；
 * 浅底 + 同色系深边框让相邻标签块之间的边界更清楚。
 *
 * @param tag 标签名称
 */
export const getTagChipStyle = (
  tag: string | null | undefined,
): { backgroundColor: string; color: string; borderColor: string } => {
  const color = getTagColor(tag);
  return {
    backgroundColor: color.background,
    color: color.text,
    borderColor: `${color.text}33`,
  };
};
