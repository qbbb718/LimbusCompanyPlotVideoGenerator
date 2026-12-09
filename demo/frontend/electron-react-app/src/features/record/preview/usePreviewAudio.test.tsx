/**
 * 预览声音播放器：建元素 / 播放 / 停止 / 静音。
 *
 * 用假的媒体元素（`createElement` 注入）来测，不碰 jsdom 没实现的 `HTMLMediaElement.play()`。
 */
import React from "react";
import { act, render } from "@testing-library/react";

import type { PreviewAudioController, PreviewAudioOptions } from "./usePreviewAudio";
import { usePreviewAudio } from "./usePreviewAudio";
import type { PreviewAudioTrack } from "./recordAudio";

const MIX = {
  bgmVolume: 0.6,
  voiceVolume: 0.5,
  sfxVolume: 0.4,
  bgmGain: 1,
  voiceGain: 1,
  sfxGain: 1,
};

const track = (patch: Partial<PreviewAudioTrack> = {}): PreviewAudioTrack => ({
  kind: "voice",
  path: "voice.wav",
  loop: false,
  source: "voice",
  startedAtRecord: 0,
  ...patch,
});

interface FakeElement {
  loop: boolean;
  volume: number;
  preload?: string;
  src?: string;
  play: jest.Mock;
  pause: jest.Mock;
  removeAttribute: jest.Mock;
  load: jest.Mock;
}

const makeElement = (
  play: () => Promise<void> | void = () => Promise.resolve(),
): FakeElement => ({
  loop: false,
  volume: 1,
  preload: "",
  src: "",
  play: jest.fn(play),
  pause: jest.fn(),
  removeAttribute: jest.fn(),
  load: jest.fn(),
});

/** 当前挂载的钩子实例（渲染时赋值） */
let controller: PreviewAudioController | null = null;

const Harness: React.FC<{ options?: PreviewAudioOptions }> = ({ options }) => {
  controller = usePreviewAudio(options);
  return null;
};

const renderAudio = (options?: PreviewAudioOptions) => {
  controller = null;
  const view = render(<Harness options={options} />);
  return { ...view, audio: () => controller! };
};

describe("play：按清单建元素并播放", () => {
  test("BGM 循环、语音/音效只放一次，音量按类型换算", () => {
    const created: FakeElement[] = [];
    const createElement = jest.fn(() => {
      const element = makeElement();
      created.push(element);
      return element;
    });
    const resolveUrl = jest.fn((path: string) => `http://local/${path}`);

    const { audio } = renderAudio({ createElement, resolveUrl });
    act(() => {
      audio().play(
        [
          track({ kind: "bgm", path: "bgm.wav", loop: true, source: "own-bgm" }),
          track({ kind: "voice", path: "voice.wav" }),
          track({ kind: "sfx", path: "sfx.wav", source: "sfx" }),
        ],
        MIX,
      );
    });

    expect(createElement).toHaveBeenCalledTimes(3);
    expect(resolveUrl).toHaveBeenCalledWith("bgm.wav");
    expect(created[0].loop).toBe(true);
    expect(created[1].loop).toBe(false);
    expect(created[0].volume).toBeCloseTo(0.6, 6); // BGM 音量 0.6 × 增益 1
    expect(created[1].volume).toBeCloseTo(0.5, 6); // 语音
    expect(created[2].volume).toBeCloseTo(0.4, 6); // 音效
    created.forEach((element) => {
      expect(element.play).toHaveBeenCalledTimes(1);
      expect(element.preload).toBe("auto");
    });
  });

  test("没有可播放 URL 的轨道会被跳过（历史绝对路径等），其余照常放", () => {
    const created: FakeElement[] = [];
    const createElement = jest.fn(() => {
      const element = makeElement();
      created.push(element);
      return element;
    });
    const { audio } = renderAudio({
      createElement,
      resolveUrl: (path) => (path === "missing.wav" ? "" : `http://local/${path}`),
    });

    act(() => {
      audio().play(
        [track({ path: "missing.wav" }), track({ kind: "sfx", path: "ok.wav", source: "sfx" })],
        MIX,
      );
    });

    expect(createElement).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(1);
  });

  test("播放被浏览器拒绝（Promise reject / 同步抛错）不会影响其它轨道", async () => {
    const created: FakeElement[] = [];
    const createElement = jest.fn(() => {
      const element = makeElement(() => Promise.reject(new Error("blocked")));
      created.push(element);
      return element;
    });
    const { audio } = renderAudio({ createElement });

    await act(async () => {
      audio().play([track(), track({ path: "two.wav" })], MIX);
      await Promise.resolve();
    });

    expect(created).toHaveLength(2);
    expect(created[1].play).toHaveBeenCalledTimes(1);
  });

  test("重复播放：先把上一轮停掉，不会叠音", () => {
    const created: FakeElement[] = [];
    const createElement = jest.fn(() => {
      const element = makeElement();
      created.push(element);
      return element;
    });
    const { audio } = renderAudio({ createElement });

    act(() => audio().play([track()], MIX));
    act(() => audio().play([track({ path: "second.wav" })], MIX));

    expect(created).toHaveLength(2);
    expect(created[0].pause).toHaveBeenCalledTimes(1);
    expect(created[0].removeAttribute).toHaveBeenCalledWith("src");
  });
});

describe("stop：停掉并释放元素", () => {
  test("pause + 清 src + load，可以重复调用", () => {
    const element = makeElement();
    const { audio } = renderAudio({ createElement: () => element });

    act(() => audio().play([track()], MIX));
    act(() => audio().stop());
    act(() => audio().stop()); // 幂等

    expect(element.pause).toHaveBeenCalledTimes(1);
    expect(element.removeAttribute).toHaveBeenCalledWith("src");
    expect(element.load).toHaveBeenCalledTimes(1);
  });

  test("卸载时自动停掉（关面板 / 退出编辑器不留残响）", () => {
    const element = makeElement();
    const { audio, unmount } = renderAudio({ createElement: () => element });

    act(() => audio().play([track()], MIX));
    unmount();

    expect(element.pause).toHaveBeenCalledTimes(1);
  });
});

describe("静音", () => {
  test("初始静音：新元素音量为 0", () => {
    const element = makeElement();
    const { audio } = renderAudio({
      createElement: () => element,
      initialMuted: true,
    });

    expect(audio().muted).toBe(true);
    act(() => audio().play([track()], MIX));
    expect(element.volume).toBe(0);
  });

  test("播放中静音 → 音量 0；取消静音 → 还原原本的音量（不重播）", () => {
    const element = makeElement();
    const { audio } = renderAudio({ createElement: () => element });

    act(() => audio().play([track()], MIX));
    expect(element.volume).toBeCloseTo(0.5, 6);

    act(() => audio().setMuted(true));
    expect(element.volume).toBe(0);

    act(() => audio().setMuted(false));
    expect(element.volume).toBeCloseTo(0.5, 6);
    expect(element.play).toHaveBeenCalledTimes(1); // 没有重播
  });

  test("静音状态可以在没有声音时先切（下一次播放生效）", () => {
    const element = makeElement();
    const { audio } = renderAudio({ createElement: () => element });

    act(() => audio().setMuted(true));
    act(() => audio().play([track({ kind: "sfx", path: "sfx.wav", source: "sfx" })], MIX));

    expect(element.volume).toBe(0);
  });
});

describe("播放中改音量", () => {
  test("setMix 实时作用到正在响的声音上：不重播", () => {
    const element = makeElement();
    const { audio } = renderAudio({ createElement: () => element });

    act(() => audio().play([track({ kind: "sfx", path: "sfx.wav", source: "sfx" })], MIX));
    expect(element.volume).toBeCloseTo(0.4, 6);

    act(() => audio().setMix({ ...MIX, sfxVolume: 0.9 }));
    expect(element.volume).toBeCloseTo(0.9, 6);
    expect(element.play).toHaveBeenCalledTimes(1);
  });

  test("静音中改音量：只更新备份，取消静音后才是新音量", () => {
    const element = makeElement();
    const { audio } = renderAudio({ createElement: () => element });

    act(() => audio().play([track()], MIX));
    act(() => audio().setMuted(true));
    act(() => audio().setMix({ ...MIX, voiceVolume: 0.2 }));

    expect(element.volume).toBe(0); // 静音优先

    act(() => audio().setMuted(false));
    expect(element.volume).toBeCloseTo(0.2, 6);
  });
});
