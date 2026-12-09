/**
 * @component 全局设置（剧情编辑 → 全局设置 tab）
 *
 * 这里改的是 App 层持有的 projectSettings（与"设置"页面同一份对象），
 * 所以任何一项改动都会立刻影响预览图、导出视频与工程文件名：
 * - 项目名称：导出视频文件名前缀（"项目名称_"）与默认工程文件名；
 * - 剧情类型：剧情 → 后端 plot = true，人格故事 → plot = false（见 isPlotMode）；
 * - 视频尺寸：预览图与导出视频的分辨率（候选项与设置页共用 VIDEO_SIZE_OPTIONS）；
 * - 文字显示速度（全局）：档位与"文本"tab 的"显示速度"完全一致（见 TEXT_SPEED_MIN / TEXT_SPEED_MAX）；
 *   两种改法刻意区分开：
 *   - 滑块 = **绝对**：把所有记录统一设成这一档（一次性覆盖 dialogue.speed）；
 *   - 「−1 / +1」按钮 = **相对**：每条记录在**自己**的档位上加 / 减一档
 *     （如 1 / 3 / 4 → +1 → 2 / 4 / 5），到 1 / 6 的记录保持不动；
 *     每次点击都在下方闪一条提示说明变了几条、几条已到顶（见 handleTextSpeedStep）；
 * - 输出路径：与"设置"页面的输出路径完全一致（同一个字段、同一个目录选择对话框）；
 * - 三档音量：随导出请求使用。
 */
import React, { useEffect, useRef, useState } from "react";
import { ProjectSettings } from "@types";
import {
  type RecordTextSpeedStepSummary,
  DEFAULT_STAY_FRAMES,
  STORY_TYPE_PERSONALITY,
  STORY_TYPE_STORY,
  STAY_FRAMES_MAX,
  STAY_FRAMES_MIN,
  TEXT_SPEED_MAX,
  TEXT_SPEED_MIN,
  TEXT_SPEED_STEP,
  VIDEO_SIZE_OPTIONS,
  normalizeStayFrames,
  normalizeTextSpeed,
  parseVideoSizeKey,
  pickOutputDirectory,
  stepTextSpeed,
  videoSizeKey,
} from "@features/common/utils/projectSettings";
import "./GlobalProperties.css";

interface GlobalPropertiesProps {
  projectSettings: ProjectSettings;
  /** 更新项目设置（与"设置"页面共用 App 层的同一份状态） */
  onChange: (field: keyof ProjectSettings, value: any) => void;
  /**
   * 全局文字显示速度变化（拖滑块，**绝对**改法）：除了写入 projectSettings，调用方还要把
   * 新速度统一同步到所有记录上（见 RecordEditor.handleGlobalTextSpeedChange）。
   */
  onTextSpeedChange?: (speed: number) => void;
  /**
   * 「−1 / +1」按钮（**相对**改法）：把每条记录**自己的**文字速度调 delta 档。
   *
   * <p>与 {@link onTextSpeedChange} 不是一回事：滑块把所有记录统一设成同一个值，
   * 这里只在每条记录原有的档位上加 / 减（1 / 3 / 4 → +1 → 2 / 4 / 5），到 1 / 6 的不动。</p>
   *
   * <p>返回值用来写提示条（变了几条 / 几条已到顶 / 共几条）；不返回时（组件单独使用、
   * 没接入记录）退化为只改全局档位。</p>
   */
  onTextSpeedStep?: (delta: number) => RecordTextSpeedStepSummary | void;
  /**
   * 「结尾停留时长（帧）」的默认值（后端 config 的 `defaultStayFrames`）。
   *
   * <p>工程设置里没有这个字段（旧工程 / 旧 localStorage）时用它 —— 默认值只保留后端一份来源，
   * 前端不再抄常量。不传时回落到镜像常量 {@link DEFAULT_STAY_FRAMES}。
   */
  defaultStayFrames?: number;
  /** 从"文本"tab 的链接跳转过来时，滚动到并高亮"文字显示速度（全局）" */
  highlightTextSpeed?: boolean;
  /** 高亮动画结束（清掉标记，避免下次进入全局设置又闪一下） */
  onHighlightEnd?: () => void;
}

/** 音量滑块的取值范围：0 ~ 1 */
const VOLUME_RANGE = { min: 0, max: 1, step: 0.1 };

/** 跳转高亮持续时间（与 GlobalProperties.css 的 text-speed-flash 动画时长一致） */
const HIGHLIGHT_DURATION_MS = 1600;

/**
 * 一次「−1 / +1」之后的提示。
 *
 * <p>`id` 每次点击都会 +1：同一个按钮连按时（尤其在全部到顶时）文案完全一样，
 * React 会认为什么都没变、不重渲染，CSS 动画也就不会重播 —— 用它当 key
 * 让提示条重新挂载，用户每次都能看见"确实又按了一下"。
 */
interface TextSpeedStepFeedback {
  id: number;
  /** applied = 真的有记录变了档位；limit = 一条都没动（黄色提示） */
  kind: "applied" | "limit";
  text: string;
}

const GlobalProperties: React.FC<GlobalPropertiesProps> = ({
  projectSettings,
  onChange,
  onTextSpeedChange,
  onTextSpeedStep,
  defaultStayFrames = DEFAULT_STAY_FRAMES,
  highlightTextSpeed = false,
  onHighlightEnd,
}) => {
  const currentSizeKey = videoSizeKey(
    projectSettings.videoWidth,
    projectSettings.videoHeight,
  );

  // 全局文字显示速度：settings 里可能没有这个字段（旧工程 / 旧 localStorage），统一走归一化兜底
  const globalTextSpeed = normalizeTextSpeed(projectSettings.textSpeed);

  // 结尾停留帧数同理：旧工程没有该字段时用后端 config 的默认值（传不进来时用镜像常量）
  const stayFrames = normalizeStayFrames(projectSettings.stayFrames, defaultStayFrames);

  const textSpeedGroupRef = useRef<HTMLDivElement | null>(null);
  // 回调只用于高亮结束后清标记，用 ref 存一份，避免父组件每次渲染都重启动画
  const onHighlightEndRef = useRef(onHighlightEnd);
  onHighlightEndRef.current = onHighlightEnd;

  // 上一次「−1 / +1」的提示（null = 还没按过 / 已被滑块清掉）
  const [speedFeedback, setSpeedFeedback] = useState<TextSpeedStepFeedback | null>(
    null,
  );
  // 提示条的 key：只增不减，连按同一个按钮也能让提示条重新挂载、动画重播
  const speedFeedbackIdRef = useRef(0);
  // 连按计数：只有"按了却一条记录都没动"（全部到顶）时才累计，
  // 同方向 = 同一个 key；真的改了记录时不累计（每次点击本来就是不同的结果）
  const speedRepeatRef = useRef<{ key: string; count: number }>({
    key: "",
    count: 0,
  });

  // 从"文本"tab 跳过来：滚动到速度滑块并闪一下边框，让用户一眼看到改在哪
  useEffect(() => {
    if (!highlightTextSpeed) return;
    textSpeedGroupRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
    const timer = setTimeout(() => {
      onHighlightEndRef.current?.();
    }, HIGHLIGHT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [highlightTextSpeed]);

  /**
   * @function 选择输出路径
   * 与"设置 → 输出路径"的浏览按钮同一条路径：Electron 里弹原生目录选择框，
   * 浏览器里退化为输入框；取消时不改动现有值。
   */
  const handleOutputPathBrowse = async () => {
    try {
      const path = await pickOutputDirectory(projectSettings.outputPath);
      if (path) {
        onChange("outputPath", path);
      }
    } catch (error) {
      console.error("选择输出路径失败:", error);
      alert("无法打开目录选择对话框，请手动输入路径");
    }
  };

  /**
   * @function 切换视频尺寸
   * 同时改写 videoWidth / videoHeight，预览图与导出视频都按这个尺寸渲染。
   */
  const handleVideoSizeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const size = parseVideoSizeKey(e.target.value);
    if (!size) return;
    onChange("videoWidth", size.width);
    onChange("videoHeight", size.height);
  };

  /**
   * @function 把新的全局档位交给上层（滑块这条"绝对"路径）
   * 写 projectSettings（之后新增的记录用它），并由上层把这个档位覆盖到所有已有记录
   * （见 RecordEditor.handleGlobalTextSpeedChange）。没有回调时退化为只改设置，
   * 保证组件单独使用时也不会报错。
   */
  const applyTextSpeed = (speed: number) => {
    if (onTextSpeedChange) {
      onTextSpeedChange(speed);
    } else {
      onChange("textSpeed", speed);
    }
  };

  /**
   * @function 修改全局文字显示速度（拖滑块）
   * 手动拖过滑块之后，上一次 ±1 的提示就过时了（它说的是"每条记录各自 ±1"的结果）。
   */
  const handleTextSpeedChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSpeedFeedback(null);
    speedRepeatRef.current = { key: "", count: 0 };
    applyTextSpeed(normalizeTextSpeed(e.target.value));
  };

  /**
   * @function 弹出一条"这次 ±1 的结果"提示
   *
   * <p>两条要求：</p>
   * 1. **每次点击都要看得见**：全部到顶时再按，文案一模一样，普通 setState 不会触发重渲染、
   *    CSS 动画也不会重播，所以每次点击都换一个自增 id（提示条的 key）重新挂载；
   * 2. **连按要说清楚**：只有"按了却一条都没动"才累计次数（传 repeatKey），文案末尾补上
   *    "已连按 N 次"；真的改了记录时不累计 —— 每次点击本来就是一次新的调整。
   *
   * @param kind      applied = 真的有记录变了；limit = 一条都没动
   * @param text      提示正文（不含连按次数）
   * @param repeatKey 判定"是否是同一次无效操作"的键（方向）；传 null 表示不累计
   */
  const showSpeedFeedback = (
    kind: TextSpeedStepFeedback["kind"],
    text: string,
    repeatKey: string | null,
  ) => {
    const previous = speedRepeatRef.current;
    const count =
      repeatKey !== null && previous.key === repeatKey ? previous.count + 1 : 1;
    speedRepeatRef.current =
      repeatKey === null ? { key: "", count: 0 } : { key: repeatKey, count };
    speedFeedbackIdRef.current += 1;
    setSpeedFeedback({
      id: speedFeedbackIdRef.current,
      kind,
      // 用逗号接在正文后面而不是"·"：面板窄，换行时句首不会孤零零挂一个分隔符
      text: count >= 2 ? `${text}，已连按 ${count} 次` : text,
    });
  };

  /**
   * @function 所有记录的文字速度各自 ±1（"全局设置"里的「−1 / +1」按钮）
   *
   * <p>和滑块刻意区分开：滑块是**绝对**改法（把所有记录统一设成某一档），
   * 这里只把每条记录在**自己**的档位上加 / 减一档，互不影响 ——
   * 例：1 / 3 / 4 → +1 → 2 / 4 / 5，-1 → 1 / 2 / 3（1 已经在下限，保持不动）。</p>
   *
   * <p>改动的落实在上层（{@link onTextSpeedStep} → RecordEditor.handleRecordTextSpeedStep
   * → stepRecordTextSpeeds），这里拿回"变了几条 / 几条已到顶 / 共几条"写提示条；
   * 一条都没动时上层不写 records、也不压撤销，但这里一定要给提示（连按也要），
   * 否则用户会以为按钮坏了。</p>
   *
   * @param delta 步进方向：+1 = 各自变快一档、-1 = 各自变慢一档
   */
  const handleTextSpeedStep = (delta: number) => {
    const verb = delta > 0 ? "+1" : "-1";
    const direction = delta > 0 ? "升" : "降";

    // 接入了记录：按"每条记录各自 ±1"的真实结果提示
    if (onTextSpeedStep) {
      const summary = onTextSpeedStep(delta);

      // 上层没回摘要（按约定不该发生）：至少说清"逐条调了"，别误退化成"改全局档位"
      if (!summary) {
        showSpeedFeedback(
          "applied",
          `已全部 ${verb}：每条记录各${direction}一档`,
          null,
        );
        return;
      }

      const { changed, clamped, total } = summary;

      if (total === 0) {
        showSpeedFeedback(
          "limit",
          "工程里还没有记录，没法逐条调整（先拖滑块定个默认速度）",
          null,
        );
        return;
      }

      if (changed === 0) {
        showSpeedFeedback(
          "limit",
          delta > 0
            ? `${total} 条记录都已经是最快档 ${TEXT_SPEED_MAX}，不能再 +1（没有变化）`
            : `${total} 条记录都已经是最慢档 ${TEXT_SPEED_MIN}，不能再 -1（没有变化）`,
          delta > 0 ? "limit:max" : "limit:min",
        );
        return;
      }

      // 部分到顶：把"变了几条 / 几条保持不动"都说清楚，用户不用逐条核对
      const clampedHint =
        clamped > 0
          ? delta > 0
            ? `；${clamped} 条已经最快（保持 ${TEXT_SPEED_MAX}）`
            : `；${clamped} 条已经最慢（保持 ${TEXT_SPEED_MIN}）`
          : "";
      showSpeedFeedback(
        "applied",
        `已全部 ${verb}：${changed} 条记录各${direction}一档${clampedHint}`,
        null,
      );
      return;
    }

    // 没接入记录（组件单独使用时）：只能改全局档位，与滑块同一条路径
    const { current, next, boundary } = stepTextSpeed(
      projectSettings.textSpeed,
      delta,
    );
    if (boundary) {
      showSpeedFeedback(
        "limit",
        boundary === "max"
          ? `已经是最快档 ${TEXT_SPEED_MAX}，不能再 ${verb}（设置没有变化）`
          : `已经是最慢档 ${TEXT_SPEED_MIN}，不能再 ${verb}（设置没有变化）`,
        delta > 0 ? "limit:max" : "limit:min",
      );
      return;
    }
    applyTextSpeed(next);
    showSpeedFeedback("applied", `已全部 ${verb}：${current} → ${next}`, null);
  };

  /**
   * 音量滑块：同一套结构渲染三档音量，避免复制三遍。
   *
   * <p>标签在上、滑块 + 百分比在下，与面板其它字段同一套节奏；
   * 三档音量在宽面板里并排一行（见 return 里的 .global-row）。
   */
  const renderVolumeSlider = (
    label: string,
    field: "bgmVolume" | "voiceVolume" | "sfxVolume",
  ) => (
    <div className="global-field" key={field}>
      <label htmlFor={`global-${field}`}>{label}</label>
      <div className="global-slider-row">
        <input
          id={`global-${field}`}
          type="range"
          min={VOLUME_RANGE.min}
          max={VOLUME_RANGE.max}
          step={VOLUME_RANGE.step}
          value={projectSettings[field]}
          aria-label={label}
          onChange={(e) => onChange(field, Number(e.target.value))}
        />
        <span className="global-slider-value">
          {Math.round((projectSettings[field] ?? 0) * 100)}%
        </span>
      </div>
    </div>
  );

  return (
    <div className="global-properties">
      <h4>全局设置</h4>

      {/* ===== 基本：项目名称 / 剧情类型 / 视频尺寸 ===== */}
      <div className="global-row">
        <div className="global-field">
          <label htmlFor="global-project-name">项目名称</label>
          <input
            id="global-project-name"
            type="text"
            value={projectSettings.name}
            onChange={(e) => onChange("name", e.target.value)}
            placeholder="导出文件名会加“项目名称_”前缀"
          />
        </div>

        <div className="global-field">
          <label htmlFor="global-story-type">剧情类型</label>
          <select
            id="global-story-type"
            value={projectSettings.storyType}
            onChange={(e) => onChange("storyType", e.target.value)}
          >
            <option value={STORY_TYPE_STORY}>剧情</option>
            <option value={STORY_TYPE_PERSONALITY}>人格故事</option>
          </select>
        </div>

        <div className="global-field">
          <label htmlFor="global-video-size">视频尺寸</label>
          <select
            id="global-video-size"
            value={currentSizeKey}
            onChange={handleVideoSizeChange}
          >
            {VIDEO_SIZE_OPTIONS.map((opt) => (
              <option key={opt.label} value={`${opt.width}x${opt.height}`}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ===== 时长：文字显示速度（全局）+ 结尾停留时长 ===== */}
      <div className="global-row global-row-split">
        <div
          ref={textSpeedGroupRef}
          className={`global-field global-speed-group${
            highlightTextSpeed ? " highlight" : ""
          }`}
        >
          <label htmlFor="global-text-speed">文字显示速度（全局）</label>

          <div className="global-slider-row">
            <input
              id="global-text-speed"
              type="range"
              min={TEXT_SPEED_MIN}
              max={TEXT_SPEED_MAX}
              step={TEXT_SPEED_STEP}
              value={globalTextSpeed}
              onChange={handleTextSpeedChange}
              aria-label="文字显示速度（全局）"
            />
            {/* 滑块的档位（= 统一设成几档 / 新增记录的初始速度），不是每条记录的当前值 */}
            <span className="global-slider-value">{globalTextSpeed}</span>
            {/* 与滑块刻意不同：这两个按钮改的是每条记录自己的档位（相对 ±1），
                所以滑块旁边的数字不会跟着动 —— 结果写在下面的提示条里。 */}
            <button
              type="button"
              className="global-step-button"
              onClick={() => handleTextSpeedStep(-1)}
              aria-label="所有记录文字速度-1"
              title={`每条记录各自降一档；已经 ${TEXT_SPEED_MIN} 档的保持不动`}
            >
              −1
            </button>
            <button
              type="button"
              className="global-step-button"
              onClick={() => handleTextSpeedStep(1)}
              aria-label="所有记录文字速度+1"
              title={`每条记录各自升一档；已经 ${TEXT_SPEED_MAX} 档的保持不动`}
            >
              +1
            </button>
          </div>

          {/* 每次点击都换 key 重新挂载：连按同一个按钮时动画也会重播（见 showSpeedFeedback）。
              提示放在滑块正下方（说明文字之前），按完不用往下找。 */}
          {speedFeedback && (
            <div
              key={speedFeedback.id}
              className={`speed-step-feedback speed-step-feedback-${speedFeedback.kind}`}
              role="status"
              data-feedback-id={speedFeedback.id}
            >
              {speedFeedback.text}
            </div>
          )}

          <p className="global-hint">
            1 最慢、6 最快。滑块 = 把所有记录统一设成这一档；−1 / +1 = 每条记录各自 ±1（到 1 / 6 为止）。
          </p>
        </div>

        <div className="global-field">
          <label htmlFor="global-stay-frames">结尾停留时长（帧）</label>
          <div className="global-number-row">
            <input
              id="global-stay-frames"
              type="number"
              className="global-number-input"
              min={STAY_FRAMES_MIN}
              max={STAY_FRAMES_MAX}
              step={1}
              value={stayFrames}
              onChange={(e) =>
                onChange("stayFrames", normalizeStayFrames(e.target.value))
              }
              aria-label="结尾停留时长（帧）"
              title="30fps：75 帧 = 2.5 秒；改动后导出会重渲受影响的缓存片段"
            />
            <span className="global-unit">帧</span>
          </div>
          <p className="global-hint">
            随本工程保存；单条记录可在「文本」页单独设置（没设才用这里）。
          </p>
        </div>
      </div>

      {/* ===== 音量：三档并排 ===== */}
      <div className="global-row">
        {renderVolumeSlider("BGM音量", "bgmVolume")}
        {renderVolumeSlider("语音音量", "voiceVolume")}
        {renderVolumeSlider("音效音量", "sfxVolume")}
      </div>

      {/* ===== 输出路径 ===== */}
      <div className="global-field">
        <label htmlFor="global-output-path">输出路径</label>
        <div className="global-path-row">
          <input
            id="global-output-path"
            type="text"
            value={projectSettings.outputPath}
            onChange={(e) => onChange("outputPath", e.target.value)}
            placeholder="选择或输入视频导出目录..."
          />
          <button type="button" onClick={handleOutputPathBrowse}>
            浏览
          </button>
        </div>
      </div>
    </div>
  );
};

export default GlobalProperties;
