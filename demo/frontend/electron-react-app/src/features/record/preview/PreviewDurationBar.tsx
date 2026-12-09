/**
 * @component 预览时长条（本记录播多久、现在到哪了）
 *
 * 一条记录在成片里有多长由后端算（`max(文字, 音频, 动画) + 结尾停留`），播放预览的播放头
 * 也按这个总帧数走。这个组件把"该条记录的持续时长"直接摆出来，并提供一个可以拖的进度：
 *
 * - 左 / 右：当前时间与总时长（`分:秒.十分位`，与成片同一个帧率）；
 * - 轨道：拖动 = 把预览停到那一帧（与关键帧时间轴点击同一套 `seek` 语义）；
 * - 右侧标签：总时长 + 总帧数，`≈` 表示后端准数还没拿到（调用方用的是本地近似）；
 * - 轨道上的橙色刻度：台词打完的那一帧（只有拿到后端分项时才有）——
 *   "记录还没结束、但字已经打完了"这件事只能靠它看出来。
 *
 * <p>为什么不用后端再问一次：时长数据由 {@code RecordEditor} 统一请求（关键帧时间轴也要用），
 * 这里只负责展示，避免同一条记录发两次请求、两处数字还可能不一致。
 */
import React from "react";

import { FRAME_RATE } from "./useCameraPlayback";
import type { RecordDurationBreakdown } from "./useRecordDuration";
import { formatClock, formatDuration, framesToSeconds } from "./dialogueText";

export interface PreviewDurationBarProps {
  /** 要播的总帧数（与播放头一致；至少 1） */
  totalFrames: number;
  /** 当前帧（0 起）；`null` = 没停在某一帧（画面是静止的栅格图） */
  frame: number | null;
  /** 后端给的分项（文字 / 音频 / 动画 / 停留）；拿不到时传 null */
  breakdown?: RecordDurationBreakdown | null;
  /**
   * `totalFrames` 是否是后端准数。
   *
   * <p>false = 还在用本地近似（`max(运镜, 动画结束帧)`），标签前面会加 `≈`，
   * 免得用户把近似值当成成片时长。
   */
  exact?: boolean;
  /** 帧率（缺省与成片一致：30） */
  frameRate?: number;
  /** 拖动进度：跳到某一帧（不传 = 进度条只读） */
  onSeek?: (frame: number) => void;
  /** 是否正在播放（只影响配色） */
  playing?: boolean;
}

/**
 * @function 拼时长构成说明（鼠标悬停时的 title）
 *
 * <p>分项就是"这条为什么这么长"的答案：音频 240 / 文字 180 / 动画 315 / 停留 75。
 * 排查"记录莫名变长"时这是唯一能看到构成的地方（与后端 `/records/duration` 的出参一致）。
 *
 * @param exact 总帧数是不是后端准数：不是的话要说明这只是本地近似，别让用户当成片时长
 */
function breakdownTitle(
  total: number,
  fps: number,
  breakdown: RecordDurationBreakdown | null | undefined,
  exact: boolean,
): string {
  if (breakdown) {
    return [
      `时长构成：文字 ${breakdown.textFrames} 帧`,
      `音频 ${breakdown.audioFrames} 帧`,
      `动画 ${breakdown.animationFrames} 帧`,
      `结尾停留 ${breakdown.stayFrames} 帧`,
      `共 ${total} 帧 @ ${fps}fps`,
    ].join(" · ");
  }
  if (exact) {
    // 拿得到总帧数、但没带分项（例如调用方只传了 durationFrames）
    return `时长构成未知（这次只拿到了总帧数）：共 ${total} 帧 @ ${fps}fps`;
  }
  return `后端时长还没拿到：暂按本地近似（运镜 / 台词打字 / 动画结束帧）播，共 ${total} 帧 @ ${fps}fps`;
}

const PreviewDurationBar: React.FC<PreviewDurationBarProps> = ({
  totalFrames,
  frame,
  breakdown = null,
  exact = true,
  frameRate,
  onSeek,
  playing = false,
}) => {
  const fps = Number.isFinite(frameRate) && (frameRate as number) > 0
    ? (frameRate as number)
    : FRAME_RATE;
  const total = Math.max(1, Math.round(totalFrames || 0));
  const current =
    frame === null ? 0 : Math.max(0, Math.min(total - 1, Math.round(frame)));

  /** 进度按"最后可停的那一帧"归一：到结尾时正好是 100% */
  const progress = total <= 1 ? (frame === null ? 0 : 1) : current / (total - 1);
  const percent = `${Math.round(progress * 1000) / 10}%`;

  const currentSeconds = framesToSeconds(current, fps);
  const totalSeconds = framesToSeconds(total, fps);

  /**
   * 台词打完的帧号：分项里的 `textFrames`。
   *
   * <p>只在"确实比整条记录短"时才画刻度——相等时它就在最右边，和"记录结束"没有区别。
   */
  const textEnd =
    breakdown && breakdown.textFrames > 0 && breakdown.textFrames < total
      ? breakdown.textFrames
      : null;

  return (
    <div
      className={`preview-duration-bar${playing ? " is-playing" : ""}`.trim()}
      role="group"
      aria-label="记录时长"
    >
      <span className="preview-duration-clock" title="当前时间">
        {formatClock(currentSeconds)}
      </span>

      <div className="preview-duration-track-wrap">
        <span className="preview-duration-rail" aria-hidden="true" />
        <span
          className="preview-duration-fill"
          style={{ width: percent }}
          aria-hidden="true"
        />
        {textEnd !== null && total > 1 && (
          <span
            className="preview-duration-marker"
            style={{ left: `${(textEnd / (total - 1)) * 100}%` }}
            title={`台词打完：第 ${textEnd} 帧（${formatClock(
              framesToSeconds(textEnd, fps),
            )}）`}
            aria-hidden="true"
          />
        )}
        <input
          type="range"
          className="preview-duration-input"
          min={0}
          max={total - 1}
          step={1}
          value={current}
          disabled={!onSeek}
          onChange={(event) => onSeek?.(Number(event.currentTarget.value))}
          // 拖动 = 停在那一帧（seek 会取消 rAF，所以播放中拖动会先停下）
          title="拖动跳到某一帧（播放中拖动会先停下）"
          aria-label="播放进度，可拖到任意一帧"
        />
      </div>

      <span className="preview-duration-clock" title="本条记录总时长">
        {formatClock(totalSeconds)}
      </span>

      <span
        className={`preview-duration-chip${exact ? "" : " is-approx"}`}
        title={breakdownTitle(total, fps, breakdown, exact)}
      >
        {!exact && <span className="preview-duration-approx">≈</span>}
        <span className="preview-duration-total">{formatDuration(total, fps)}</span>
        <span className="preview-duration-frames">{total} 帧</span>
      </span>
    </div>
  );
};

export default PreviewDurationBar;
