/**
 * 剧情编辑 → 预览的「声音」。
 *
 * 锁四件事：
 * 1. 点 ▶ 会真的播放这条记录的 BGM / 语音 / 音效（音量来自工程设置）；
 * 2. 本条没有新 BGM 时，沿用前面记录开始的那首（BGM 跨记录持续）；
 * 3. 停止 / 拖动进度条（跳帧）会立刻把声音停掉，不留残响；
 * 4. 预览声音可以静音（不影响成片音量）。
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import RecordPreview from "./RecordPreview";
import ApiService from "@services/ApiService";

/** 音量配置：用非默认值，断言才能确定声音走的是工程设置 */
const AUDIO_MIX = {
  bgmVolume: 0.6,
  voiceVolume: 0.5,
  sfxVolume: 0.4,
  bgmGain: 1,
  voiceGain: 1,
  sfxGain: 1,
};

/** 记录里的音频指令（前端形状） */
const cmd = (type: string, path: string): any => ({
  type,
  path,
  volume: 1,
  startTime: 0,
  duration: 5,
});

const makeRecord = (
  uuid: string,
  audioCommands: any[],
  patch: Record<string, any> = {},
): any => ({
  uuid,
  durationFrames: 30,
  dialogue: { text: "一二三四", speakerName: "旁白", speed: 3 },
  bg: [],
  chars: [],
  tempImages: [],
  effects: [],
  audioCommands,
  ...patch,
});

/**
 * 假的 `Audio` 构造器：jsdom 的 `HTMLMediaElement.play()` 没实现，直接换掉。
 * 记下每次创建的实例，断言"建了几个 / 音量多少 / 停没停"。
 */
class FakeAudio {
  static instances: FakeAudio[] = [];

  loop = false;
  volume = 1;
  preload = "";
  src = "";

  play = jest.fn(() => Promise.resolve());
  pause = jest.fn();
  removeAttribute = jest.fn();
  load = jest.fn();

  constructor(src?: string) {
    if (src) this.src = src;
    FakeAudio.instances.push(this);
  }
}

let originalAudio: typeof Audio;

beforeEach(() => {
  FakeAudio.instances = [];
  originalAudio = window.Audio;
  (window as unknown as { Audio: typeof Audio }).Audio = FakeAudio as unknown as typeof Audio;

  jest.spyOn(ApiService, "getRecordPreview").mockResolvedValue("blob:preview");
  (URL as unknown as { revokeObjectURL: (url: string) => void }).revokeObjectURL =
    jest.fn();
});

afterEach(() => {
  (window as unknown as { Audio: typeof Audio }).Audio = originalAudio;
  jest.restoreAllMocks();
});

const previewElement = (
  record: any,
  options: {
    records?: any[];
    index?: number;
    extra?: Record<string, any>;
  } = {},
) => {
  const records = options.records ?? [record];
  const index = options.index ?? 0;
  return (
    <RecordPreview
      selectedRecord={record}
      videoWidth={1920}
      videoHeight={1080}
      plot
      records={records}
      selectedRecordIndex={index}
      setSelectedRecordIndex={() => undefined}
      durationFrames={60}
      audioMix={AUDIO_MIX}
      {...options.extra}
    />
  );
};

describe("点 ▶ 会放出这条记录的声音", () => {
  test("BGM 循环 + 语音 / 音效各放一次，音量来自工程设置", () => {
    const record = makeRecord("r1", [
      cmd("bgm", "bgm.wav"),
      cmd("voice", "voice.wav"),
      cmd("sfx", "sfx.wav"),
    ]);
    render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));

    expect(FakeAudio.instances).toHaveLength(3);
    const [bgm, voice, sfx] = FakeAudio.instances;
    expect(bgm.loop).toBe(true);
    expect(bgm.volume).toBeCloseTo(0.6, 6);
    expect(voice).toMatchObject({ loop: false });
    expect(voice.volume).toBeCloseTo(0.5, 6);
    expect(sfx.volume).toBeCloseTo(0.4, 6);
    [bgm, voice, sfx].forEach((element) => {
      expect(element.play).toHaveBeenCalledTimes(1);
    });
  });

  test("本条没有 BGM 时，沿用前面记录开始的那首（BGM 跨记录持续）", () => {
    const opening = makeRecord("r1", [cmd("bgm", "opening.wav")]);
    const dialogue = makeRecord("r2", [cmd("voice", "line.wav")]);
    render(previewElement(dialogue, { records: [opening, dialogue], index: 1 }));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));

    expect(FakeAudio.instances).toHaveLength(2);
    expect(FakeAudio.instances[0].loop).toBe(true); // 继承来的 BGM 一样循环
    expect(FakeAudio.instances[0].volume).toBeCloseTo(0.6, 6);
    expect(FakeAudio.instances[1].volume).toBeCloseTo(0.5, 6);
  });

  test("没有声音的记录不会创建任何播放器", () => {
    const record = makeRecord("r1", []);
    render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));

    expect(FakeAudio.instances).toHaveLength(0);
    expect(screen.getByRole("button", { name: /停止/ })).toBeTruthy();
  });
});

describe("停止与跳帧会把声音停掉", () => {
  test("点「⏹ 停止」→ 所有声音暂停并释放", () => {
    const record = makeRecord("r1", [cmd("bgm", "bgm.wav"), cmd("voice", "voice.wav")]);
    render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));
    expect(FakeAudio.instances).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: /停止/ }));

    FakeAudio.instances.forEach((element) => {
      expect(element.pause).toHaveBeenCalledTimes(1);
      expect(element.removeAttribute).toHaveBeenCalledWith("src");
    });
  });

  test("拖动时长条（跳帧）→ 声音立刻停，且不会重新开始", () => {
    const record = makeRecord("r1", [cmd("voice", "voice.wav")]);
    render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));
    const [voice] = FakeAudio.instances;

    fireEvent.change(screen.getByRole("slider"), { target: { value: "10" } });

    expect(voice.pause).toHaveBeenCalledTimes(1);
    expect(FakeAudio.instances).toHaveLength(1); // 没有新建播放器
  });

  test("切到另一条记录（列表换行）也会先停声", () => {
    const first = makeRecord("r1", [cmd("voice", "a.wav")]);
    const second = makeRecord("r2", [cmd("voice", "b.wav")]);
    const { rerender } = render(previewElement(first));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));
    const [firstAudio] = FakeAudio.instances;

    rerender(previewElement(second, { records: [first, second], index: 1 }));

    expect(firstAudio.pause).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /▶ 播放/ })).toBeTruthy();
  });
});

describe("预览声音开关", () => {
  /** 开关型按钮：名字固定「静音预览声音」，按下的状态 = 当前静音 */
  const muteButton = (): HTMLElement =>
    screen.getByRole("button", { name: "静音预览声音" });

  test("静音后播放：音量是 0（但仍然在播放）", () => {
    const record = makeRecord("r1", [cmd("voice", "voice.wav")]);
    render(previewElement(record));

    expect(muteButton().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(muteButton());
    expect(muteButton().getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));

    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].volume).toBe(0);
    expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(1);
  });

  test("播放中静音 / 取消静音：只改音量，不重播", () => {
    const record = makeRecord("r1", [cmd("voice", "voice.wav")]);
    render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));
    const [voice] = FakeAudio.instances;

    fireEvent.click(muteButton());
    expect(voice.volume).toBe(0);

    fireEvent.click(muteButton());
    expect(voice.volume).toBeCloseTo(0.5, 6);
    expect(voice.play).toHaveBeenCalledTimes(1);
  });

  test("播放中改工程音量：正在响的声音立刻按新音量，不重播", () => {
    const record = makeRecord("r1", [cmd("voice", "voice.wav")]);
    const { rerender } = render(previewElement(record));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));
    const [voice] = FakeAudio.instances;
    expect(voice.volume).toBeCloseTo(0.5, 6);

    rerender(
      previewElement(record, {
        extra: { audioMix: { ...AUDIO_MIX, voiceVolume: 0.2 } },
      }),
    );

    expect(voice.volume).toBeCloseTo(0.2, 6);
    expect(voice.play).toHaveBeenCalledTimes(1); // 没有重播
  });
});
