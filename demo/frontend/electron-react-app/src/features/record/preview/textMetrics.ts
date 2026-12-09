/**
 * @module 预览 - 台词行高
 *
 * Java 的行高是 {@code TextLineBreaker.Line} 的 `ascent + descent + leading`（字体自身度量），
 * 而 CSS 的行高是"行盒高度"。要让 DOM 台词的行间距 / 整块高度尽量贴近成片，最省事也最准的
 * 办法是**让浏览器自己算**：给一个不可见的探针元素设 `line-height: normal` 和同样的字号、
 * 字体，量出它的高度，再把量到的 px 写进台词的行内样式。
 *
 * <p>为什么量一次就要缓存：播放时每帧都在重排台词，如果在 render 里反复插探针 + 强制布局，
 * 帧率会被拖垮。字号（预览窗口缩放）与字体（是否已加载）是唯一的影响因素，用它们做 key 即可。
 *
 * <p>量不到（jsdom / 元素被卸载 / 字体还没就绪）时回退到 `fontSize × 1.2`：
 * 这是浏览器 `line-height: normal` 对中文字体的常见比例，只是近似，不影响功能。
 */

/** 量不到行高时的回退比例（≈ 中文字体 `line-height: normal` 的经验值） */
export const FALLBACK_LINE_HEIGHT_RATIO = 1.2;

/** `字体族|字号` → 行高 px（只缓存真正量到的值） */
const lineHeightCache = new Map<string, number>();

/** 回退行高：任何情况下都是正的有限数 */
export function fallbackLineHeight(fontSizePx: number): number {
  const size = Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx : 1;
  return size * FALLBACK_LINE_HEIGHT_RATIO;
}

/**
 * @function 在不可见探针上量一次 `line-height: normal`
 *
 * <p>用 `span` + `white-space: pre`：只有一行，高度就是行盒高度。
 * 探针插在 `body` 末尾并立刻移除，不参与任何布局（`position: absolute` + `left: -10000px`）。
 *
 * @param fontSizePx 字号（CSS 像素）
 * @param fontFamily 字体族（调用方传完整 font-family 栈）
 * @return 行高 px；环境不支持 / 量不出来时返回 0
 */
function measureInDom(fontSizePx: number, fontFamily: string): number {
  if (typeof document === "undefined" || !document.body) return 0;

  const probe = document.createElement("span");
  probe.textContent = "汉";
  probe.setAttribute("aria-hidden", "true");
  probe.style.position = "absolute";
  probe.style.left = "-10000px";
  probe.style.top = "0";
  probe.style.visibility = "hidden";
  probe.style.whiteSpace = "pre";
  probe.style.fontFamily = fontFamily;
  probe.style.fontSize = `${fontSizePx}px`;
  probe.style.lineHeight = "normal";
  document.body.appendChild(probe);
  try {
    // jsdom 里两者都是 0 → 交给调用方回退
    return probe.getBoundingClientRect().height || probe.offsetHeight || 0;
  } finally {
    probe.remove();
  }
}

/**
 * @function 台词行高（px）
 *
 * @param fontSizePx 当前舞台上实际使用的字号（已按舞台缩放换算过）
 * @param fontFamily 字体族（见 {@link DIALOGUE_FONT_STACK}）
 * @param fontReady  真实字体是否已经就绪；`false` 时**不测量**（此时量到的是回退字体的度量，
 *                   写进缓存会让字体加载完之后的排版仍然错着）
 * @return 行高 px（永远是正的有限数）
 */
export function measureLineHeight(
  fontSizePx: number,
  fontFamily: string,
  fontReady: boolean,
): number {
  if (!Number.isFinite(fontSizePx) || fontSizePx <= 0) return FALLBACK_LINE_HEIGHT_RATIO;
  if (!fontReady) return fallbackLineHeight(fontSizePx);

  const key = `${fontFamily}|${fontSizePx.toFixed(2)}`;
  const cached = lineHeightCache.get(key);
  if (cached !== undefined) return cached;

  const measured = measureInDom(fontSizePx, fontFamily);
  if (!(measured > 0)) return fallbackLineHeight(fontSizePx);

  lineHeightCache.set(key, measured);
  return measured;
}

/** 仅测试用：清空行高缓存（换字体的用例要重新量） */
export function resetLineHeightCache(): void {
  lineHeightCache.clear();
}
