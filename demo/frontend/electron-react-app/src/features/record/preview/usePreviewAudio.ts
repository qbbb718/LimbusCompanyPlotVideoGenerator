/**
 * @module 预览 - 记录声音播放器
 *
 * 把 {@link buildPreviewAudioTracks} 算出来的声音真正放出来：BGM 循环、语音 / 音效各放一次，
 * 静音只是把音量压到 0（不重建元素，取消静音能立刻接上）。
 *
 * <h2>为什么用 `HTMLAudioElement` 而不是 WebAudio</h2>
 * <ol>
 *   <li><b>不需要 CORS</b>：生产环境页面是 `file://`，媒体走 WebAudio 时必须先变成同源 / CORS
 *       资源，否则会被"静音"处理；普通 `<audio>` 播放和 `<img>` 一样不受这个限制。</li>
 *   <li>预览只要"听得到、时间对"，不需要多轨增益 / 淡入淡出。成片的混音在 FFmpeg 里做，
 *       预览重做一遍没有意义。</li>
 * </ol>
 * 代价是音量上限 100%（`HTMLMediaElement.volume ∈ [0,1]`），见 `recordAudio.previewElementVolume`。
 *
 * <h2>生命周期</h2>
 * 调用方（`RecordPreview`）只在**真的在播**（`playback.advancing`）时调 {@link PreviewAudioController.play}，
 * 停止 / 跳帧 / 切记录 / 卸载时调 {@link PreviewAudioController.stop}：
 * 元素在这里被暂停并清掉 `src`，不会留下"画面停了声音还在响"的残响。
 */
import { useCallback, useEffect, useRef, useState } from "react";

import ApiService from "@services/ApiService";
import type { PreviewAudioMix, PreviewAudioTrack } from "./recordAudio";
import { previewElementVolume } from "./recordAudio";

/**
 * 播放器实际用到的 `<audio>` 成员。
 *
 * <p>刻意只声明这几个：单测里塞一个假对象就能覆盖"建了几个 / 音量多少 / 停没停"，
 * 不用去碰 jsdom 没实现的 `HTMLMediaElement.play()`。
 */
export interface PreviewAudioElement {
  loop: boolean;
  volume: number;
  preload?: string;
  src?: string;
  play(): Promise<void> | void;
  pause(): void;
  removeAttribute?(name: string): void;
  load?(): void;
}

export interface PreviewAudioOptions {
  /** `path` → 可播放 URL（默认 {@link ApiService.getAudioPlaybackUrl}）；返回空串表示这条放不了 */
  resolveUrl?: (path: string) => string;
  /** 创建媒体元素（默认 `new Audio(url)`）；单测注入假元素用 */
  createElement?: (url: string) => PreviewAudioElement;
  /** 初始是否静音（默认不静音：用户点 ▶ 就是想听） */
  initialMuted?: boolean;
}

export interface PreviewAudioController {
  /**
   * @function 开始播放这条记录的声音
   * @param tracks 见 {@link PreviewAudioTrack}
   * @param mix    音量配置（用户音量 × 类型增益）
   */
  play: (tracks: PreviewAudioTrack[], mix: PreviewAudioMix) => void;
  /** 立刻停掉所有声音并释放元素（可重复调用） */
  stop: () => void;
  /** 当前是否静音 */
  muted: boolean;
  /** 切换静音（播放中也能切：只改音量，不重播） */
  setMuted: (muted: boolean) => void;
  /**
   * @function 改音量（工程设置里的音量 / 增益）
   * 播放中拖音量滑杆时**实时**作用到正在响的声音上，不重播、不中断。
   */
  setMix: (mix: PreviewAudioMix) => void;
}

/** 正在响的一条声音：元素 + 类型 + 它"不静音时"的音量（取消静音 / 改音量要还原） */
interface LiveAudio {
  element: PreviewAudioElement;
  kind: PreviewAudioTrack["kind"];
  volume: number;
}

/** 默认的 URL 解析：与「资源管理 → 音效」的试听同一套规则（历史绝对路径会返回空串） */
const defaultResolveUrl = (path: string): string => ApiService.getAudioPlaybackUrl(path);

/** 默认的媒体元素：`new Audio(url)` + 预加载（本地服务，几百毫秒内就能出声） */
const defaultCreateElement = (url: string): PreviewAudioElement => {
  const element = new Audio();
  element.src = url;
  element.preload = "auto";
  return element;
};

/**
 * @function 预览声音播放器
 * @param options 见 {@link PreviewAudioOptions}（一般不用传）
 * @return 播放 / 停止 / 静音控制
 */
export function usePreviewAudio(
  options: PreviewAudioOptions = {},
): PreviewAudioController {
  const initialMuted = options.initialMuted === true;
  const [muted, setMutedState] = useState(initialMuted);
  const mutedRef = useRef(initialMuted);
  const liveRef = useRef<LiveAudio[]>([]);
  // 调用方可能每次渲染都传新的内联函数，用 ref 镜像给 play 读，别让回调依赖它们
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const stop = useCallback(() => {
    const live = liveRef.current;
    liveRef.current = [];
    for (const { element } of live) {
      try {
        element.pause();
      } catch {
        // 环境不支持 / 元素已失效：停止时不需要报错
      }
      // 清掉 src 并 load()：让浏览器把正在缓冲的请求也停掉（否则切记录后还会继续下载）
      try {
        element.removeAttribute?.("src");
        element.load?.();
      } catch {
        // 同上
      }
    }
  }, []);

  const play = useCallback(
    (tracks: PreviewAudioTrack[], mix: PreviewAudioMix) => {
      // 上一轮残留先清掉：重复点播放 / 切记录都不会叠音
      stop();

      const {
        resolveUrl = defaultResolveUrl,
        createElement = defaultCreateElement,
      } = optionsRef.current;

      const live: LiveAudio[] = [];
      for (const track of tracks) {
        const url = resolveUrl(track.path);
        // 没有可播放文件（历史数据里存的是本机绝对路径等）：跳过，别的轨道照常放
        if (!url) continue;

        let element: PreviewAudioElement;
        try {
          element = createElement(url);
        } catch {
          continue;
        }

        const volume = previewElementVolume(track.kind, mix);
        element.loop = track.loop;
        element.preload = "auto";
        element.volume = mutedRef.current ? 0 : volume;
        live.push({ element, kind: track.kind, volume });

        try {
          const played = element.play();
          // 自动播放被拦 / 文件损坏都会 reject：预览画面不受影响，静默跳过
          if (played && typeof played.catch === "function") {
            played.catch(() => undefined);
          }
        } catch {
          // 同步抛错（环境没有实现 play）也当"放不了"处理
        }
      }
      liveRef.current = live;
    },
    [stop],
  );

  /**
   * @function 把"不静音时应该多大声"应用到一条正在响的声音上（静音中保持 0）
   *
   * <p>只读 ref，所以引用稳定；{@link setMuted} / {@link setMix} 都复用它，
   * 不会因为组件重渲染而拿到旧的静音状态。
   */
  const applyVolume = useCallback((live: LiveAudio) => {
    try {
      live.element.volume = mutedRef.current ? 0 : live.volume;
    } catch {
      // 忽略：元素失效时音量改不动，反正也听不见
    }
  }, []);

  const setMuted = useCallback(
    (next: boolean) => {
      mutedRef.current = next;
      setMutedState(next);
      liveRef.current.forEach(applyVolume);
    },
    [applyVolume],
  );

  const setMix = useCallback(
    (mix: PreviewAudioMix) => {
      for (const live of liveRef.current) {
        live.volume = previewElementVolume(live.kind, mix);
        // 静音中改音量只更新"备份"，取消静音时才生效
        applyVolume(live);
      }
    },
    [applyVolume],
  );

  // 卸载：把所有声音停掉（关掉预览面板 / 退出编辑器都不会留残响）
  useEffect(() => stop, [stop]);

  return { play, stop, muted, setMuted, setMix };
}
