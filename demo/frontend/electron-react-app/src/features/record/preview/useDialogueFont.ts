/**
 * @module 预览 - 台词字体
 *
 * 播放预览里的台词要跟成片长得一样，就必须用**同一份字体**（后端 {@code FontLoader} 加载的
 * `fonts/ChineseFont.ttf`）。
 *
 * <h2>为什么用 CSS Font Loading API 而不是 @font-face</h2>
 * 这份字体有 23MB：写进 CSS 的话，页面一打开就会开始下载（哪怕用户从没点过播放）。
 * 这里改成"真正要画台词时才拉"，`document.fonts.add()` 之后同一个渲染进程里所有预览共用，
 * 模块级的 promise 保证只请求一次；失败也只回退到系统字体，不影响播放本身。
 *
 * <p>字体没就绪时组件先用系统字体渲染，加载完 setState 再重排一次——
 * 打字机在头一两帧的字体可能不是最终字体，但不会因此漏字或卡住。
 */
import { useEffect, useState } from "react";

import { DIALOGUE_FONT_URL } from "./previewAssets";

/**
 * 预览台词使用的 CSS 字体族名。
 *
 * <p>前面加 `LCP-` 前缀是刻意的：避免和用户系统里同名字体（或 Electron 默认字体）撞上，
 * 否则 {@code document.fonts.check()} 会把"系统碰巧有"当成已加载。
 */
export const DIALOGUE_FONT_FAMILY = "LCP-ChineseFont";

/** 完整 font-family 栈：加载失败 / 未就绪时回退到常见中文字体，宁可字形不同也要能读 */
export const DIALOGUE_FONT_STACK = `"${DIALOGUE_FONT_FAMILY}", "Microsoft YaHei", "SimHei", sans-serif`;

/** 模块级单例：只加载一次（false = 环境不支持 / 加载失败，之后不再重试） */
let fontPromise: Promise<boolean> | null = null;

/**
 * @function 确保台词字体已加载
 *
 * <p>在 Electron 渲染进程里走 `new FontFace(...).load()`；单测（jsdom 没有 `FontFace`）
 * 或 SSR 时直接返回 false，调用方按"字体未就绪"处理即可。
 *
 * @return 是否成功加载（失败不抛异常）
 */
export function ensureDialogueFont(): Promise<boolean> {
  if (fontPromise) return fontPromise;

  const fontFaces =
    typeof document !== "undefined"
      ? (document as Document & { fonts?: FontFaceSet }).fonts
      : undefined;
  if (typeof FontFace === "undefined" || !fontFaces) {
    fontPromise = Promise.resolve(false);
    return fontPromise;
  }

  try {
    const face = new FontFace(DIALOGUE_FONT_FAMILY, `url("${DIALOGUE_FONT_URL}")`, {
      // 合成粗体 / 斜体由浏览器做：字体本身只有一种字重，后端也是用描边模拟加粗
      weight: "normal",
      style: "normal",
    });
    fontPromise = face
      .load()
      .then((loaded) => {
        fontFaces.add(loaded);
        return true;
      })
      .catch(() => false); // 后端没起 / 字体缺失：静默回退
  } catch {
    fontPromise = Promise.resolve(false);
  }
  return fontPromise;
}

/** 仅测试用：清掉单例，让下一轮重新走加载逻辑 */
export function resetDialogueFont(): void {
  fontPromise = null;
}

/**
 * @function 订阅"台词字体是否就绪"
 * @return false = 还在加载（先用回退字体渲染）；true = 可以按真实字体量行高了
 */
export function useDialogueFont(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void ensureDialogueFont().then((ok) => {
      if (alive && ok) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  return ready;
}
