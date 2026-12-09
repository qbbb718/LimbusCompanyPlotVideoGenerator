/**
 * 预览声音的纯计算：音频指令归一化 / 当前 BGM 继承 / 音量。
 *
 * 期望值全部对照后端：
 * - 类型识别 → `AudioCommandType.fromString`（bgm/voice/sfx 与 BGM_ACTIVE/... 都认，未知按 BGM）；
 * - BGM 继承与切换 → `AudioTimelineBuilder`（本条没有新 BGM 就沿用前一首；`-STOP` 结束；
 *   同一条记录里的多首只有最后一首听得见）；
 * - 音量 → `VolumeConfig.getNormalizedVolume`（用户音量 × 类型增益，夹 0~4）。
 */
import {
  DEFAULT_PREVIEW_AUDIO_MIX,
  audioCommandKind,
  audioPathOf,
  buildPreviewAudioTracks,
  isBgmStopCommand,
  normalizeAudioMix,
  normalizedAudioVolume,
  previewElementVolume,
  resolveActiveBgm,
} from "./recordAudio";

/** 一条记录（音频指令之外都无所谓） */
const makeRecord = (audioCommands: any[] = [], patch: Record<string, unknown> = {}): any => ({
  uuid: `r-${Math.random().toString(16).slice(2)}`,
  durationFrames: 30,
  dialogue: { text: "", speakerName: "旁白" },
  bg: [],
  chars: [],
  tempImages: [],
  effects: [],
  audioCommands,
  ...patch,
});

/** 前端形状的音频指令（type 小写 + path） */
const cmd = (type: string, path: string): any => ({
  type,
  path,
  volume: 1,
  startTime: 0,
  duration: 5,
});

const MIX = {
  bgmVolume: 0.6,
  voiceVolume: 0.5,
  sfxVolume: 0.4,
  bgmGain: 1,
  voiceGain: 1,
  sfxGain: 1,
};

describe("audioCommandKind：三种声音的识别（与后端 fromString 一致）", () => {
  test("前端写法：bgm / voice / sfx", () => {
    expect(audioCommandKind(cmd("bgm", "a.wav"))).toBe("bgm");
    expect(audioCommandKind(cmd("voice", "a.wav"))).toBe("voice");
    expect(audioCommandKind(cmd("sfx", "a.wav"))).toBe("sfx");
  });

  test("后端写法：BGM_ACTIVE / VOICE_PLAY / SFX_PLAY（大小写不敏感）", () => {
    expect(audioCommandKind(cmd("BGM_ACTIVE", "a.wav"))).toBe("bgm");
    expect(audioCommandKind(cmd("VOICE_PLAY", "a.wav"))).toBe("voice");
    expect(audioCommandKind(cmd("Sfx_Play", "a.wav"))).toBe("sfx");
  });

  test("未知 / 缺失类型按 BGM 兜底（后端也是这个兜底）", () => {
    expect(audioCommandKind(cmd("unknown", "a.wav"))).toBe("bgm");
    expect(audioCommandKind({} as any)).toBe("bgm");
    expect(audioCommandKind(null)).toBe("bgm");
  });
});

describe("audioPathOf / isBgmStopCommand", () => {
  test("优先 path，其次后端字段 audioId", () => {
    expect(audioPathOf({ path: "/assets/audios/a.wav" } as any)).toBe("/assets/audios/a.wav");
    expect(audioPathOf({ path: "  ", audioId: "b.wav" } as any)).toBe("b.wav");
    expect(audioPathOf({} as any)).toBe("");
    expect(audioPathOf(null)).toBe("");
  });

  test("只有 BGM 的 '-' 开头指令算停止伪指令", () => {
    expect(isBgmStopCommand(cmd("bgm", "-STOP"))).toBe(true);
    expect(isBgmStopCommand(cmd("BGM_ACTIVE", "-STOP"))).toBe(true);
    expect(isBgmStopCommand(cmd("bgm", "a.wav"))).toBe(false);
    // 语音 / 音效即使叫 "-STOP" 也不是 BGM 停止指令
    expect(isBgmStopCommand(cmd("voice", "-STOP"))).toBe(false);
  });
});

describe("resolveActiveBgm：这条记录播放时响的是哪首 BGM", () => {
  test("本条记录自己声明了 BGM → 就是它", () => {
    const records = [makeRecord([cmd("bgm", "bgm-a.wav")])];
    expect(resolveActiveBgm(records, 0)).toMatchObject({
      recordIndex: 0,
      command: { path: "bgm-a.wav" },
    });
  });

  test("本条没有 BGM → 沿用前面最近的一首（BGM 跨记录持续）", () => {
    const records = [
      makeRecord([cmd("bgm", "bgm-a.wav")]),
      makeRecord([]),
      makeRecord([cmd("voice", "voice-1.wav")]),
    ];
    expect(resolveActiveBgm(records, 2)).toMatchObject({
      recordIndex: 0,
      command: { path: "bgm-a.wav" },
    });
  });

  test("中间换过 BGM → 取最近那首", () => {
    const records = [
      makeRecord([cmd("bgm", "bgm-a.wav")]),
      makeRecord([]),
      makeRecord([cmd("bgm", "bgm-b.wav")]),
      makeRecord([]),
    ];
    expect(resolveActiveBgm(records, 3)?.command.path).toBe("bgm-b.wav");
    expect(resolveActiveBgm(records, 3)?.recordIndex).toBe(2);
  });

  test("同一条记录里有多首 BGM → 最后一首生效（前面的在同一帧被结束）", () => {
    const records = [
      makeRecord([cmd("bgm", "bgm-a.wav"), cmd("bgm", "bgm-b.wav")]),
    ];
    expect(resolveActiveBgm(records, 0)?.command.path).toBe("bgm-b.wav");
  });

  test("-STOP / 空路径 → 没有 BGM（后续记录也保持安静）", () => {
    const stopped = [makeRecord([cmd("bgm", "bgm-a.wav")]), makeRecord([cmd("bgm", "-STOP")]), makeRecord([])];
    expect(resolveActiveBgm(stopped, 1)).toBeNull();
    expect(resolveActiveBgm(stopped, 2)).toBeNull();

    const empty = [makeRecord([cmd("bgm", "bgm-a.wav")]), makeRecord([cmd("bgm", "  ")])];
    expect(resolveActiveBgm(empty, 1)).toBeNull();
  });

  test("越界下标 / 空序列不崩", () => {
    expect(resolveActiveBgm([], 0)).toBeNull();
    expect(resolveActiveBgm(null, 0)).toBeNull();
    const records = [makeRecord([]), makeRecord([cmd("bgm", "bgm-a.wav")])];
    // 下标超出 → 夹到最后一条
    expect(resolveActiveBgm(records, 99)?.command.path).toBe("bgm-a.wav");
    expect(resolveActiveBgm(records, -3)).toBeNull();
  });
});

describe("buildPreviewAudioTracks：这条记录要放哪些声音", () => {
  test("自己的 BGM + 语音 + 音效：BGM 循环，语音/音效只放一次", () => {
    const record = makeRecord([
      cmd("bgm", "bgm-a.wav"),
      cmd("voice", "voice-1.wav"),
      cmd("sfx", "sfx-1.wav"),
    ]);
    const tracks = buildPreviewAudioTracks(record, [record], 0);

    expect(tracks).toHaveLength(3);
    expect(tracks[0]).toMatchObject({
      kind: "bgm",
      path: "bgm-a.wav",
      loop: true,
      source: "own-bgm",
      startedAtRecord: 0,
    });
    expect(tracks[1]).toMatchObject({ kind: "voice", path: "voice-1.wav", loop: false, source: "voice" });
    expect(tracks[2]).toMatchObject({ kind: "sfx", path: "sfx-1.wav", loop: false, source: "sfx" });
  });

  test("继承的 BGM：标出它是从前面第几条记录开始的", () => {
    const records = [
      makeRecord([cmd("bgm", "bgm-a.wav")]),
      makeRecord([]),
      makeRecord([cmd("voice", "voice-1.wav")]),
    ];
    const tracks = buildPreviewAudioTracks(records[2], records, 2);

    expect(tracks[0]).toMatchObject({
      kind: "bgm",
      path: "bgm-a.wav",
      loop: true,
      source: "inherited-bgm",
      startedAtRecord: 0,
    });
    expect(tracks[1]).toMatchObject({ kind: "voice", source: "voice", startedAtRecord: 2 });
  });

  test("没有声音的记录 → 空清单", () => {
    const record = makeRecord([]);
    expect(buildPreviewAudioTracks(record, [record], 0)).toEqual([]);
    expect(buildPreviewAudioTracks(null, [record], 0)).toEqual([]);
  });

  test("停止伪指令 / 空路径 / '-' 开头的语音都不放", () => {
    const record = makeRecord([
      cmd("bgm", "-STOP"),
      cmd("voice", ""),
      cmd("sfx", "-SFX_STOP"),
    ]);
    expect(buildPreviewAudioTracks(record, [record], 0)).toEqual([]);
  });

  test("同一条记录里重复声明同一首 BGM / 多条 BGM 也只会有一条 BGM 轨道", () => {
    const record = makeRecord([
      cmd("bgm", "bgm-a.wav"),
      cmd("bgm", "bgm-a.wav"),
      cmd("bgm", "bgm-b.wav"),
      cmd("voice", "voice-1.wav"),
    ]);
    const tracks = buildPreviewAudioTracks(record, [record], 0);
    expect(tracks.filter((track) => track.kind === "bgm")).toHaveLength(1);
    expect(tracks[0].path).toBe("bgm-b.wav");
  });
});

describe("音量（用户音量 × 类型增益，与后端一致）", () => {
  test("normalizeAudioMix：缺字段 / 脏值回默认，越界夹取", () => {
    expect(normalizeAudioMix(null)).toEqual(DEFAULT_PREVIEW_AUDIO_MIX);
    expect(normalizeAudioMix({ bgmVolume: Number.NaN, bgmGain: 0 })).toMatchObject({
      bgmVolume: DEFAULT_PREVIEW_AUDIO_MIX.bgmVolume,
      bgmGain: 0.1, // 增益下限
    });
    expect(normalizeAudioMix({ voiceVolume: 5, voiceGain: 99 })).toMatchObject({
      voiceVolume: 2,
      voiceGain: 4,
    });
  });

  test("normalizedAudioVolume：三种类型各乘自己的增益，夹在 0~4", () => {
    expect(normalizedAudioVolume("bgm", MIX)).toBeCloseTo(0.6, 6);
    expect(normalizedAudioVolume("voice", MIX)).toBeCloseTo(0.5, 6);
    expect(normalizedAudioVolume("sfx", MIX)).toBeCloseTo(0.4, 6);
    expect(
      normalizedAudioVolume("bgm", { ...MIX, bgmVolume: 2, bgmGain: 4 }),
    ).toBe(4);
  });

  test("previewElementVolume：<audio>.volume 只能到 1，超出部分夹掉", () => {
    expect(previewElementVolume("bgm", MIX)).toBeCloseTo(0.6, 6);
    // 音量 1 × 增益 1.5 = 1.5 → 预览只能到 1（成片可以到 1.5）
    expect(
      previewElementVolume("sfx", { ...MIX, sfxVolume: 1, sfxGain: 1.5 }),
    ).toBe(1);
    expect(previewElementVolume("voice", { ...MIX, voiceVolume: 0 })).toBe(0);
  });
});
