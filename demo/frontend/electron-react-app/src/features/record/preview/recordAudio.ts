/**
 * @module 预览 - 记录声音（纯计算）
 *
 * 「▶ 播放」现在会把这条记录的声音一起放出来：BGM、语音、音效。本模块负责"放什么、放多久、
 * 多大声"，与后端导出时的音频时间线逐条对齐：
 *
 * | 后端（`AudioTimelineBuilder` + `FFmpegAudioProcessor`） | 这里的对应 |
 * | --- | --- |
 * | `BGM_ACTIVE` 从该记录的**起始帧**开始，`aloop` 循环铺满，直到换 BGM / 视频结束 | {@link resolveActiveBgm} 找到"本条记录生效的那一首"，`loop: true` |
 * | 同一条记录里多个 BGM：后面的把前面的结束在记录起点（等于只有最后一首听得见） | 只取最后一条 `BGM_ACTIVE` |
 * | `audioId` 以 `-` 开头 = 停止伪指令（`-STOP`），只结束旧 BGM | 视为"没有 BGM" |
 * | BGM 在记录之间**持续**：本条没有新 BGM 就沿用前面正在放的那首 | 从当前记录往前扫，取最近的一条 BGM 指令 |
 * | `SFX_PLAY` / `VOICE_PLAY` 都从记录起始帧开始、只放一次 | 一律 `loop: false`、立即播放 |
 * | 音量 = 用户音量 × 类型增益（`VolumeConfig.getNormalizedVolume`，夹在 0~4） | {@link normalizedAudioVolume}，实际给 `<audio>.volume` 时再夹到 0~1 |
 *
 * <h2>为什么预览是"一条记录"而不是整段</h2>
 * 预览一次只播一条记录（播放头 = 该记录的帧数），所以：
 * <ul>
 *   <li>BGM 从**这首曲子的开头**放（整段成片里它可能已经放到中段了）——没有前面各条记录的
 *       准确时长，硬算偏移只会更错；</li>
 *   <li>记录结束（预览停止）时所有声音一起停。</li>
 * </ul>
 * 这两点是刻意的近似，不影响"有没有声音 / 声音对不对"。
 *
 * <h2>音量</h2>
 * 用「全局设置」里的 BGM / 语音 / 音效音量 × 对应增益（与后端的公式一致）。
 * 注意 `audioCommands[].volume` 后端**不读**（它用的是类型级音量），这里同样不读，
 * 避免"预览按每条指令的音量、成片按类型音量"两边不一致。
 */
import type { AudioCommand, Record as PlotRecord } from "@types";

/* ============================ 类型 ============================ */

/** 预览里区分三种声音：BGM / 语音 / 音效（对应后端 BGM_ACTIVE / VOICE_PLAY / SFX_PLAY） */
export type PreviewAudioKind = "bgm" | "voice" | "sfx";

/**
 * 预览声音的音量配置（来自工程设置）。
 *
 * <p>与后端 `VolumeConfig` 的两层结构一致：`volume` 是用户音量（0~1，全局设置里的滑杆），
 * `gain` 是类型增益（0.5~2，设置页的"增益"）。
 */
export interface PreviewAudioMix {
  bgmVolume: number;
  voiceVolume: number;
  sfxVolume: number;
  bgmGain: number;
  voiceGain: number;
  sfxGain: number;
}

/**
 * 一条要播放的声音。
 *
 * <p>只带记录里的 `path`，**不拼 URL**：URL 规则（`/assets/audios/...`、纯文件名、历史绝对路径）
 * 在 `ApiService.getAudioPlaybackUrl` 里，纯计算模块不碰它，单测也好写。
 */
export interface PreviewAudioTrack {
  kind: PreviewAudioKind;
  /** 记录里的音频 path（也可能是 `-STOP` 这类伪指令，但伪指令不会被放进来） */
  path: string;
  /** BGM 循环铺满整条记录；语音 / 音效只放一次 */
  loop: boolean;
  /**
   * 这条声音是从哪来的：
   * - `own-bgm`：本条记录自己声明的 BGM（从记录起点开始放）
   * - `inherited-bgm`：前面某条记录开始、一直持续到本条的 BGM
   * - `voice` / `sfx`：本条的语音 / 音效
   */
  source: "own-bgm" | "inherited-bgm" | "voice" | "sfx";
  /** 这条声音从第几条记录开始（0 起）：继承来的 BGM 会小于当前下标 */
  startedAtRecord: number;
}

/** 与前端 `DEFAULT_PROJECT_SETTINGS` 一致：工程设置缺字段时用它，预览不会突然没声 */
export const DEFAULT_PREVIEW_AUDIO_MIX: PreviewAudioMix = {
  bgmVolume: 0.7,
  voiceVolume: 0.8,
  sfxVolume: 0.7,
  bgmGain: 1,
  voiceGain: 1,
  sfxGain: 1,
};

/* ============================ 归一化 ============================ */

const asFinite = (value: unknown, fallback: number): number => {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/**
 * @function 补齐音量配置
 *
 * <p>旧工程 / 旧 localStorage 里可能没有增益字段，归一化后一律有 6 个有限值，
 * 下游算音量时不用每个地方都判断一次。
 *
 * @param mix 任意来源的音量配置（可为空）
 * @return 6 个字段都合法的配置
 */
export function normalizeAudioMix(
  mix: Partial<PreviewAudioMix> | null | undefined,
): PreviewAudioMix {
  const source = mix ?? {};
  return {
    bgmVolume: clamp(asFinite(source.bgmVolume, DEFAULT_PREVIEW_AUDIO_MIX.bgmVolume), 0, 2),
    voiceVolume: clamp(asFinite(source.voiceVolume, DEFAULT_PREVIEW_AUDIO_MIX.voiceVolume), 0, 2),
    sfxVolume: clamp(asFinite(source.sfxVolume, DEFAULT_PREVIEW_AUDIO_MIX.sfxVolume), 0, 2),
    bgmGain: clamp(asFinite(source.bgmGain, DEFAULT_PREVIEW_AUDIO_MIX.bgmGain), 0.1, 4),
    voiceGain: clamp(asFinite(source.voiceGain, DEFAULT_PREVIEW_AUDIO_MIX.voiceGain), 0.1, 4),
    sfxGain: clamp(asFinite(source.sfxGain, DEFAULT_PREVIEW_AUDIO_MIX.sfxGain), 0.1, 4),
  };
}

/**
 * @function 音频指令属于哪一类声音
 *
 * <p>逐条镜像后端 `AudioCommandType.fromString`：
 * `bgm` / `BGM_ACTIVE` → BGM，`voice` / `VOICE_PLAY` → 语音，`sfx` / `SFX_PLAY` → 音效，
 * 其它（含 null）→ **BGM**（后端的兜底就是 BGM_ACTIVE）。
 *
 * <p>为什么要兼容两种写法：前端存的 `type` 是 `bgm/voice/sfx`，而后端 `RecordsIO` 读写的
 * `audioCommands` 用的是 `BGM_ACTIVE/...`，同一条记录可能来自任意一边。
 */
export function audioCommandKind(
  command: AudioCommand | null | undefined,
): PreviewAudioKind {
  const raw = String((command as { type?: unknown } | null | undefined)?.type ?? "")
    .trim()
    .toUpperCase();
  switch (raw) {
    case "VOICE":
    case "VOICE_PLAY":
      return "voice";
    case "SFX":
    case "SFX_PLAY":
      return "sfx";
    case "BGM":
    case "BGM_ACTIVE":
    default:
      // 未知类型按后端兜底处理（AudioCommandType.fromString 的 default 分支）
      return "bgm";
  }
}

/**
 * @function 取音频指令里的文件标识
 *
 * <p>前端字段是 `path`，后端 `AudioCommand` 的字段是 `audioId`（Jackson 用 `@JsonAlias("path")`
 * 兼容前端），所以从后端读回来的记录可能是 `audioId`。
 */
export function audioPathOf(
  command: AudioCommand | null | undefined,
): string {
  const source = (command ?? {}) as { path?: unknown; audioId?: unknown };
  const path = typeof source.path === "string" ? source.path : "";
  if (path.trim()) return path.trim();
  const audioId = typeof source.audioId === "string" ? source.audioId : "";
  return audioId.trim();
}

/** 停止 BGM 的伪指令（后端：`audioId.startsWith("-")`，例如 `-STOP`） */
export function isBgmStopCommand(command: AudioCommand | null | undefined): boolean {
  if (audioCommandKind(command) !== "bgm") return false;
  const path = audioPathOf(command);
  return path.startsWith("-");
}

/* ============================ 当前 BGM ============================ */

/** 当前生效的 BGM：指令 + 它从哪条记录开始 */
export interface ActiveBgm {
  command: AudioCommand;
  /** 起始记录下标（0 起） */
  recordIndex: number;
}

/**
 * @function 第 `index` 条记录播放时，正在响的 BGM 是哪一首
 *
 * <p>规则与后端 `AudioTimelineBuilder` 完全一致：
 * <ol>
 *   <li>从当前记录往前找**最近一条带 BGM 指令的记录**；</li>
 *   <li>那条记录里有多条 BGM → 只有最后一条生效（前面的在同一起点被立刻结束）；</li>
 *   <li>最后一条是 `-STOP` 之类（`-` 开头）或者空路径 → 到这里 BGM 就停了，返回 null；</li>
 *   <li>一条都没有 → 没有 BGM。</li>
 * </ol>
 *
 * @param records 整个剧情序列（顺序 = 播放顺序）
 * @param index   当前记录下标
 * @return 生效的 BGM；没有则 null
 */
export function resolveActiveBgm(
  records: PlotRecord[] | null | undefined,
  index: number,
): ActiveBgm | null {
  const list = Array.isArray(records) ? records : [];
  if (list.length === 0) return null;

  const safeIndex = clamp(Math.round(asFinite(index, 0)), 0, list.length - 1);

  for (let i = safeIndex; i >= 0; i -= 1) {
    const commands = list[i]?.audioCommands ?? [];
    const bgmCommands = commands.filter(
      (command) => audioCommandKind(command) === "bgm",
    );
    if (bgmCommands.length === 0) continue;

    const last = bgmCommands[bgmCommands.length - 1];
    const path = audioPathOf(last);
    // 停止伪指令 / 空路径：BGM 到此为止（后端也会结束上一首、然后跳过这个假文件）
    if (!path || path.startsWith("-")) return null;
    return { command: last, recordIndex: i };
  }
  return null;
}

/**
 * @function 这条记录播放时应该响哪些声音
 *
 * <p>顺序：BGM（最多一首）→ 本条记录自己的语音 / 音效（按记录里的顺序）。
 * 调用方负责把 `path` 转成可播放 URL，并在播放结束时停掉它们。
 *
 * @param record  当前记录
 * @param records 整个剧情序列（用来继承前面开始的 BGM；不传就只看当前记录）
 * @param index   当前记录在序列里的下标
 * @return 要播放的声音清单（可能为空 = 这条记录没声音）
 */
export function buildPreviewAudioTracks(
  record: PlotRecord | null | undefined,
  records: PlotRecord[] | null | undefined,
  index: number,
): PreviewAudioTrack[] {
  const tracks: PreviewAudioTrack[] = [];
  if (!record) return tracks;

  const list = Array.isArray(records) && records.length > 0 ? records : [record];
  const safeIndex = clamp(Math.round(asFinite(index, 0)), 0, list.length - 1);

  const bgm = resolveActiveBgm(list, safeIndex);
  if (bgm) {
    tracks.push({
      kind: "bgm",
      path: audioPathOf(bgm.command),
      loop: true,
      source: bgm.recordIndex === safeIndex ? "own-bgm" : "inherited-bgm",
      startedAtRecord: bgm.recordIndex,
    });
  }

  for (const command of record.audioCommands ?? []) {
    const kind = audioCommandKind(command);
    // BGM 已经在上面按"当前生效的那一首"统一处理（同一条记录里的多首只取最后一首）
    if (kind === "bgm") continue;

    const path = audioPathOf(command);
    // 停止伪指令只对 BGM 有意义；空路径没有可放的文件
    if (!path || path.startsWith("-")) continue;

    tracks.push({
      kind,
      path,
      loop: false,
      source: kind,
      startedAtRecord: safeIndex,
    });
  }

  return tracks;
}

/* ============================ 音量 ============================ */

/**
 * @function 类型音量（与后端 `VolumeConfig.getNormalizedVolume` 同一公式）
 *
 * <p>`用户音量 × 类型增益`，最后夹在 0~4（后端也是这么夹的）。
 *
 * @param kind 声音类型
 * @param mix  归一化后的音量配置
 */
export function normalizedAudioVolume(
  kind: PreviewAudioKind,
  mix: PreviewAudioMix,
): number {
  const normalized = normalizeAudioMix(mix);
  const volume =
    kind === "bgm"
      ? normalized.bgmVolume
      : kind === "voice"
        ? normalized.voiceVolume
        : normalized.sfxVolume;
  const gain =
    kind === "bgm"
      ? normalized.bgmGain
      : kind === "voice"
        ? normalized.voiceGain
        : normalized.sfxGain;
  return clamp(volume * gain, 0, 4);
}

/**
 * @function 真正写进 `<audio>.volume` 的值
 *
 * <p>`HTMLMediaElement.volume` 只有 0~1，而成片的音量可以到 4 倍（增益），所以预览里
 * **超过 100% 的部分会被夹掉**：音量滑杆 0~1 × 增益 0.5~2 的正常范围里只有
 * "音量 1 + 增益 >1"会碰到这个上限。用 WebAudio 增益链能超过 1，但要在 `file://` 页面上
 * 给媒体加 CORS（跨源媒体会被静音），代价比这点音量差异大得多，所以选择夹取。
 */
export function previewElementVolume(
  kind: PreviewAudioKind,
  mix: PreviewAudioMix,
): number {
  return clamp(normalizedAudioVolume(kind, mix), 0, 1);
}
