import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Record } from "@types";
import ApiService from "@services/ApiService";
import "./RecordEditor.css";
import "./preview/preview.css";
import { buildPreviewGeometry, sceneToOutput, worldToScene, DESIGN_HEIGHT, DESIGN_WIDTH } from "./preview/previewLayout";
import { characterFaceCenter, characterHeadSize, characterScales } from "./preview/previewLayout";
import {
  tempImageHeadCenter,
  tempImageHeadSize,
  tempImageScale,
} from "./preview/previewLayout";
import type { PreviewLayer } from "./preview/previewLayout";
import { readLayerPosition } from "./preview/previewDrag";
import type { DragPoint } from "./preview/previewDrag";
import { buildSceneImageMap, UI_IMAGE_URLS } from "./preview/previewAssets";
import { useImageSizes } from "./preview/useImageSizes";
import { useElementSize } from "./preview/useElementSize";
import PreviewSceneLayer from "./preview/PreviewSceneLayer";
import type { SceneLayerItem } from "./preview/PreviewSceneLayer";
import PreviewDebugOverlay from "./preview/PreviewDebugOverlay";
import PreviewHitLayer from "./preview/PreviewHitLayer";
import CameraModeView from "./preview/CameraModeView";
import {
  cameraAt,
  cameraMoveFrames,
  cameraProgressOf,
  isAnimatedCamera,
} from "./preview/cameraView";
import type { CameraEditor } from "./preview/useCameraEditor";
import { DEFAULT_CAMERA } from "./preview/previewLayout";
import { applyCameraShake, cameraShakeConfigOf } from "./preview/cameraShake";
import { isTCorpFilterEnabled } from "./preview/tCorpFilter";
import TCorpFilterDefs from "./preview/TCorpFilterDefs";
import { useTimelinePlayback } from "./preview/useTimelinePlayback";
import { shouldRevealInWorld } from "./preview/reveal";
import { anchorOf, durationEndFrameOf, isAnimated } from "./animation/spriteAnimator";
import { evaluate as evaluateSpriteAnim } from "./animation/spriteAnimator";
import { childSpriteDomStyle, sharedTransformOrigin, spriteDomStyle } from "./preview/domTransform";
import type { EmotionAnim, SpriteAnimation } from "./animation/animationTypes";
import { isEmotionAnimUsable } from "./animation/animationTypes";
import { isSampleVisible, posterSample, sampleSequence, spriteRect } from "./animation/sequenceTiming";
import { preloadClipFrames } from "./animation/framePreloader";
import { dialogueTextSummary } from "./utils";
import PreviewDialogueText from "./preview/PreviewDialogueText";
import PreviewDurationBar from "./preview/PreviewDurationBar";
import { textFrameCount } from "./preview/dialogueText";
import type { RecordDurationBreakdown } from "./preview/useRecordDuration";
import { buildPreviewAudioTracks, normalizeAudioMix } from "./preview/recordAudio";
import type { PreviewAudioMix } from "./preview/recordAudio";
import { usePreviewAudio } from "./preview/usePreviewAudio";

interface RecordPreviewProps {
  selectedRecord: Record;
  videoWidth: number;
  videoHeight: number;
  /**
   * 是否按剧情模式渲染（全局设置里的"剧情类型"：剧情 → true，人格故事 → false）。
   * 后端 renderPre(record, plot, w, h) 用它决定是否叠加立绘/黑边与 0.8 缩放，
   * 所以切换剧情类型时预览图必须重新取一次（见下面的 useEffect 依赖）。
   */
  plot: boolean;
  records: Record[];
  selectedRecordIndex: number;
  setSelectedRecordIndex: (index: number) => void;
  /** 当前选中的元素（画选中框）；不传表示没有选中 */
  selectedElementKey?: string | null;
  /**
   * 点击预览里的元素。由 RecordEditor 决定「切到哪个页签、定位到属性面板哪一块」，
   * 预览组件本身不关心页签（见 previewTargets.ts）。
   */
  onSelectElement?: (layer: PreviewLayer) => void;
  /** 点击空白处：取消选中 */
  onClearSelection?: () => void;
  /**
   * 属性面板里点了一张素材卡片 → 让预览把它**指出来**。
   *
   * <p>与 `onSelectElement`（预览 → 属性面板）方向相反：这边只负责"看到它"。
   * `key` 是目标图层（`character:0` / `tempImage:1` / `background:0`），
   * `nonce` 每次点击都变——连点同一张卡片也要重新定位一次。
   *
   * <p>处理规则见下面 `revealRequest` 的 effect：画面里看得到就只画选中框；
   * 看不到（拖出画面 / 推镜后跑到取景框外）才临时切到世界视图。
   */
  revealRequest?: { key: string; nonce: number } | null;

  /* ===== P2 拖拽：四个都用上才开启拖动 ===== */
  /** 真正开始拖动（越过阈值）时回调一次，带上起点，供 Esc 还原 */
  onElementDragStart?: (layer: PreviewLayer, start: DragPoint) => void;
  /** 拖动中：元素的新位置（设计画布像素，已按帧合并） */
  onElementDragMove?: (layer: PreviewLayer, position: DragPoint) => void;
  /** 松手 */
  onElementDragEnd?: (layer: PreviewLayer) => void;
  /** Esc / 指针取消：调用方负责把位置还原到起点 */
  onElementDragCancel?: (layer: PreviewLayer) => void;
  /**
   * 强制重渲染令牌（每次变化都跳过后端磁盘缓存重渲一张）。
   *
   * <p>用于"撤销"这种把记录改回**旧内容**的操作：后端缓存按 `uuid + 尺寸 + plot` 存，
   * 记录变干净（isDirty=false）时会命中上一次渲的图，画面就停在撤销之前的样子。
   */
  refreshToken?: number;
  /**
   * 预览模式：`effect` = 后端渲的成片；`camera` = 摄像机世界视图。
   *
   * <p>由**页签**决定（RecordEditor 传 `activePropertyTab === "camera"`）：进「摄像机」页签
   * 就切到世界视图，离开就回到成片。原先这里是预览上的一个「🎥 摄像机」按钮，
   * 现在摄像机是独立页签，控件与说明都在那里。
   */
  viewMode?: "effect" | "camera";
  /**
   * 摄像机编辑状态（世界视图与「摄像机」页签共用同一份，由 RecordEditor 持有）。
   *
   * <p>`viewMode === "camera"` 时必须给：世界视图里的拖动、滚轮、快捷键都写回这份状态。
   */
  cameraEditor?: CameraEditor;
  /**
   * 这条记录的成片总帧数（`POST /api/records/duration` 的 `frames`，含 stayFrames）。
   *
   * <p>由 RecordEditor 统一请求后传下来（关键帧时间轴也要用同一份数据），
   * 传 null / 不传时回落到本地近似 `max(运镜时长, 动画结束帧)`。
   */
  durationFrames?: number | null;
  /**
   * 时长的**分项**（后端 `POST /api/records/duration` 出参里的那几项）。
   *
   * <p>与 `durationFrames` 来自同一次请求（由 RecordEditor 统一持有）：时长条用它解释
   * "这条为什么这么长"，并在进度轨上画出「台词打完」的刻度。
   * 不传时只有总帧数——时长条退回"本地近似"的说明。
   */
  durationBreakdown?: RecordDurationBreakdown | null;
  /**
   * 预览声音的音量（BGM / 语音 / 音效 的用户音量与类型增益）。
   *
   * <p>由 RecordEditor 从工程设置（「全局设置」里的三个音量 + 设置页的增益）传下来；
   * 不传时用前端默认值（与 `DEFAULT_PROJECT_SETTINGS` 一致）。
   * 音量只影响预览的听感，**不改记录、不入库**；成片的混音在导出时由后端做。
   */
  audioMix?: PreviewAudioMix | null;
  /**
   * 外部请求把预览跳到某一帧（关键帧时间轴点击时用）。
   *
   * <p>用 `{frame, token}` 而不是单个数字：用户可能连着点同一帧两次，
   * 只给数字时 effect 依赖不变、第二次点击不会生效；`token` 每次点击都变。
   */
  seekRequest?: { frame: number; token: number } | null;
  /**
   * 预览当前帧变化（播放 / 跳帧 / 停止都会报）。
   *
   * <p>关键帧时间轴用它画播放头——那边在右侧属性面板，拿不到播放器状态。
   * `frame = null` 表示没停在某一帧（显示的是静态栅格图）。
   */
  onFrameChange?: (frame: number | null) => void;
}

/**
 * 预览请求的防抖时间。
 *
 * <p>以前每改一个值都会立刻发一次渲染请求：拖滑杆/拖元素时一秒钟能发几十次，
 * 后端排队渲染、预览图一路闪。这里合并成"停手 150ms 之后只发一次"，
 * 既不影响"改完立刻看到结果"的手感，又把请求量压到原来的几十分之一。
 */
const PREVIEW_DEBOUNCE_MS = 150;

/**
 * 剧情记录预览。
 *
 * <p>结构分成三层，后续的交互/摄像机能力都挂在这三层上：
 * <ol>
 *   <li><b>栅格图</b>：后端 {@code POST /api/records/preview} 渲染的 PNG，画面的唯一真值；</li>
 *   <li><b>几何</b>：{@code previewLayout} 按后端同一套公式算出每个元素在图上的矩形；</li>
 *   <li><b>叠层</b>：DOM 场景层（可重绘背景/立绘/临时素材）与调试叠框。</li>
 * </ol>
 *
 * <p>第 2、3 层目前只用于「对位自检」（右下角的「▦ 框」「◧ 场景」开关）：
 * 叠框与画面严丝合缝，才说明几何是准的，之后的点击命中、拖拽、摄像机取景才有意义。
 *
 * <p><b>两种视图</b>由右侧页签决定：`viewMode` = `effect`（成片）/ `camera`（「摄像机」页签的
 * 世界视图）。顶部只有一个「▶ 播放」：最终效果里直接播成片近似；世界视图里点它会临时切到
 * **成片预览**（同一个播放头），播完/停止后自动回到世界视图——构图时不用来回切页签。
 */
const RecordPreview: React.FC<RecordPreviewProps> = ({
  selectedRecord,
  videoWidth,
  videoHeight,
  plot,
  records,
  selectedRecordIndex,
  setSelectedRecordIndex,
  selectedElementKey = null,
  onSelectElement,
  onClearSelection,
  revealRequest = null,
  onElementDragStart,
  onElementDragMove,
  onElementDragEnd,
  onElementDragCancel,
  refreshToken = 0,
  viewMode = "effect",
  cameraEditor,
  durationFrames,
  durationBreakdown = null,
  audioMix: audioMixProp = null,
  seekRequest,
  onFrameChange,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  /** 正在向后端要新图（**旧图继续显示**，不再像以前那样先卸载再加载，避免闪一下黑） */
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 对位自检：显示几何叠框 */
  const [showRects, setShowRects] = useState(false);
  /** 对位自检：用 DOM 场景层重绘场景（栅格图同时压暗） */
  const [showScene, setShowScene] = useState(false);
  /**
   * 正在拖动元素。
   *
   * <p>拖拽期间**隐藏栅格图、改用 DOM 场景层**：栅格图是后端渲的，一次要几十上百毫秒，
   * 跟不上鼠标；DOM 场景层用同一套几何，每一帧都能立刻重画。
   * 同时**暂停预览图请求**，松手之后才重新要一张（否则拖动中会白渲十几次）。
   */
  const [isDragging, setIsDragging] = useState(false);
  /**
   * 是否显示摄像机世界视图。
   *
   * <p>两种来源：① 由**页签**决定（RecordEditor 传 `viewMode`，进「摄像机」页签 = 世界视图）；
   * ② 属性面板点了某张卡片、而它在成片画面里看不到，**临时**切过来定位（见 revealRequest）。
   * 世界视图不显示栅格图（那张图是取景后的结果，没法用来显示世界全图），
   * 也**不发预览图请求**——镜头一动记录就变，每动一下都让后端重渲一遍纯属浪费。
   * 没有摄像机编辑状态时退回最终效果。
   */
  const [revealedInWorld, setRevealedInWorld] = useState(false);
  /** 已经处理过的定位请求 nonce：同一个请求不要反复切视图 */
  const handledRevealNonceRef = useRef<number | null>(null);
  /** 这次临时世界视图是为哪个图层切的：选中态换成别的元素就退出 */
  const revealedKeyRef = useRef<string | null>(null);

  const showCamera =
    (viewMode === "camera" || revealedInWorld) && Boolean(cameraEditor);
  /** 运镜时长（帧）：预览与成片用同一个数字，这里只是把它读出来 */
  const moveFrames = cameraMoveFrames(selectedRecord.camera);
  /** 记录比运镜还短时按记录播（与导出一样会被截断） */
  const playFrames =
    (selectedRecord.durationFrames ?? 0) > 0
      ? Math.min(moveFrames, selectedRecord.durationFrames)
      : moveFrames;
  /** 摇镜预览：播放这几帧，DOM 场景层跟着重投影 */
  /**
   * 立绘 / 临时素材动画最晚结束于第几帧（0 = 没有动画）。
   *
   * <p>用与后端**同一套**"有限时长才参与"的规则（`durationEndFrameOf`）：
   * 无限循环的 clip 不参与——它跟记录一起结束，不该把预览撑长。
   */
  const animEndFrame = useMemo(() => {
    const anims: (SpriteAnimation | undefined)[] = [
      ...(selectedRecord.chars ?? []).map((character) => character.anim),
      ...(selectedRecord.tempImages ?? []).map((temp) => temp.anim),
    ];
    let end = 0;
    for (const anim of anims) {
      if (!anim || !Array.isArray(anim.clips)) continue;
      for (const clip of anim.clips) {
        const clipEnd = durationEndFrameOf(clip);
        if (clipEnd !== null && clipEnd > end) end = clipEnd;
      }
    }
    return end;
  }, [selectedRecord]);

  /**
   * 台词打字要花多少帧（= 后端时长公式里的"文字"项）。
   *
   * <p>播放时台词层按这一套规则逐帧露字（见 `preview/dialogueText.ts`），所以
   * "只有台词、没有别的动画"的记录**也**是能看出变化的：播放按钮不该再说它没得播。
   * 只有 1 帧（单字 / 极快档）时不值得为此开一个播放头。
   */
  const typedFrames = textFrameCount(
    selectedRecord.dialogue?.text,
    selectedRecord.dialogue?.speed,
  );

  /**
   * 本地近似：镜头会动按运镜时长，动画 / 台词更晚结束就按它们。
   *
   * <p>后端准数由上层（RecordEditor 里的 `useRecordDuration`）传进来：那份数据还要给
   * 关键帧时间轴用（长度 = max(语音, 文字)），只请求一次比每处各发一次划算。
   *
   * <p>**台词必须算进来**：少了它，后端没起（拿不到准数）时长台词记录只按运镜默认的 24 帧播，
   * 后半句永远打不出来——看起来就是"播放坏了"。
   */
  const approximateFrames = Math.max(playFrames, animEndFrame, typedFrames, 1);

  /**
   * 总帧数是不是后端准数（false = 还在用上面的本地近似）。
   *
   * <p>时长条据此显示 `≈`：近似值只算运镜 / 动画结束帧 / 台词打字，不含音频与结尾停留，
   * 不标注一下会被当成成片时长。
   */
  const durationIsExact = typeof durationFrames === "number" && durationFrames > 0;

  /**
   * 一个播放头同时驱动镜头、立绘动画与台词打字。
   *
   * <p>刻意不拆成多个 rAF 循环：拆开就会出现"镜头已经停了、立绘还在抖"的错位，
   * 而且播放/停止要按好几次。总帧数优先用后端的准数（与成片等长），
   * 拿不到时用运镜时长 / 动画结束帧 / 台词帧数的较大者（S3 收尾②）。
   */
  const playback = useTimelinePlayback(durationFrames ?? approximateFrames);

  /**
   * 外部请求跳帧（关键帧时间轴点击）。
   *
   * <p>依赖 `token` 而不是 `frame`：连点同一帧两次也要生效。
   * `seek` 会停在那一帧不自动继续播，正是"选中即渲染该帧"要的语义。
   */
  useEffect(() => {
    if (!seekRequest) return;
    playback.seek(seekRequest.frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.token]);

  /** 把当前帧报给上层（时间轴画播放头用）；帧没变就不报，避免无谓的重渲染 */
  useEffect(() => {
    onFrameChange?.(playback.frame);
  }, [playback.frame, onFrameChange]);

  /* ===================== 声音（BGM / 语音 / 音效） ===================== */

  /**
   * 这条记录播放时该响的声音（含从前面记录继承来的 BGM）。
   *
   * <p>只算"放什么"，怎么放（URL / 音量 / 静音）在 `usePreviewAudio` 里：
   * 规则与后端 `AudioTimelineBuilder` 一致，见 `preview/recordAudio.ts`。
   */
  const audioTracks = useMemo(
    () => buildPreviewAudioTracks(selectedRecord, records, selectedRecordIndex),
    [selectedRecord, records, selectedRecordIndex],
  );

  /**
   * 预览声音的音量（工程设置，归一化成 6 个合法数字）。
   *
   * <p>依赖写 6 个数字而不是对象：调用方可能每次渲染都传一个新对象，
   * 直接依赖对象会让下面"实时改音量"的 effect 每帧都跑。
   */
  const audioMix = useMemo(
    () => normalizeAudioMix(audioMixProp),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      audioMixProp?.bgmVolume,
      audioMixProp?.voiceVolume,
      audioMixProp?.sfxVolume,
      audioMixProp?.bgmGain,
      audioMixProp?.voiceGain,
      audioMixProp?.sfxGain,
    ],
  );

  /** 预览声音播放器（媒体元素生命周期 + 静音开关） */
  const previewAudio = usePreviewAudio();
  // 解构出稳定引用：两个 effect 只依赖这几个函数，不依赖每次渲染都新建的 controller 对象
  const playPreviewAudio = previewAudio.play;
  const stopPreviewAudio = previewAudio.stop;
  const setPreviewAudioMix = previewAudio.setMix;

  // 播 / 停只跟着"真的在播"翻转。播放中改音量 / 改音频指令**不该**重启声音，
  // 所以最新的声音清单与音量走 ref，不进依赖数组。
  const audioTracksRef = useRef(audioTracks);
  audioTracksRef.current = audioTracks;
  const audioMixRef = useRef(audioMix);
  audioMixRef.current = audioMix;

  useEffect(() => {
    if (playback.advancing) {
      playPreviewAudio(audioTracksRef.current, audioMixRef.current);
      return;
    }
    // 停止 / 跳帧 / 播完 / 切记录 / 卸载：画面停了声音也停，不留残响
    stopPreviewAudio();
  }, [playback.advancing, playPreviewAudio, stopPreviewAudio]);

  // 音量滑杆 / 增益改动：实时作用到正在响的声音上（不重播、不打断）
  useEffect(() => {
    setPreviewAudioMix(audioMix);
  }, [audioMix, setPreviewAudioMix]);

  /**
   * 镜头摇动（预设）的参数：叠到世界层相机上，也决定"这条记录能不能播"。
   *
   * <p>对话框、地点牌、名片与边框暗角都不读相机，所以它天然只晃背景/立绘/临时素材。
   * 静止（未播放、未跳帧）时按第 0 帧算 → 位移 0，预览栅格图与成片第 0 帧仍然一致。
   * 总帧数要传给求值：持续时长缺省为"整条记录"时，渐出是相对记录结尾算的。
   */
  const shakeConfig = useMemo(
    () => cameraShakeConfigOf(selectedRecord.effects),
    [selectedRecord.effects],
  );

  /**
   * T 巢滤镜是否开启（「特效」页签里的开关）。
   *
   * <p>三种画面来源都要跟着它走，缺一个就会出现"松手就变回彩色"这类不一致：
   * <ol>
   *   <li>栅格预览图：后端渲的时候已经染过，前端不用管；</li>
   *   <li>DOM 场景层（拖拽 / 播放 / 对位自检）：由 {@link PreviewSceneLayer} 的 `tone` 染色；</li>
   *   <li>摄像机视图（世界视图）：同样传 `tone`，构图时看到的配色就是成片的配色。</li>
   * </ol>
   * 染色范围只到画面层，UI 不在染色组里（见 `preview/tCorpFilter.ts` 的说明）。
   */
  const tCorpOn = useMemo(
    () => isTCorpFilterEnabled(selectedRecord.effects),
    [selectedRecord.effects],
  );

  /**
   * 有没有"能播动"的东西：镜头会动、有立绘/图片动画、开了镜头摇动、台词会打字，
   * 或者这条记录有声音（含从前面记录继承来的 BGM）。
   *（台词帧数在上面算本地近似时已经算过了，这里直接复用。）
   *
   * <p>"有声音"也算可播：以前点 ▶ 只有画面，现在会真的放 BGM / 语音，安静地听着走完
   * 这条记录也是合理的预览。
   *
   * <p>动画侧**不能**用 `animEndFrame > 0` 判断：无限循环的 clip（最常见的"弹跳·循环"）
   * 按设计不参与时长计算，`durationEndFrameOf` 返回 null，`animEndFrame` 一直是 0——
   * 以前就是这样把"只在循环动画的记录"误判成没动画、播放按钮直接禁用。
   *
   * <p>都没有时播放器其实什么也不会变：以前按钮是 `disabled`，点下去毫无反馈，
   * 很容易被当成"软件卡住了"。现在按钮保持可点，点了给一段文字说明原因。
   */
  const hasSpriteAnimation = useMemo(() => {
    const anims = [
      ...(selectedRecord.chars ?? []).map((character) => character.anim),
      ...(selectedRecord.tempImages ?? []).map((temp) => temp.anim),
    ];
    return anims.some((anim) => isAnimated(anim));
  }, [selectedRecord]);
  const hasPlayableContent =
    isAnimatedCamera(selectedRecord.camera) ||
    hasSpriteAnimation ||
    Boolean(shakeConfig) ||
    typedFrames > 1 ||
    audioTracks.length > 0;
  /**
   * 播放按钮此刻算不算"可用"（视觉 + `aria-disabled` + title）。
   *
   * <p>**播放中永远算可用**：停止是唯一出口，不能因为这一行现在算不出可播内容
   * （切换行 / 编辑中把动画删掉…）就把停止按钮画成禁用态，否则又会出现"停不下来"。
   */
  const playToggleUsable = hasPlayableContent || playback.playing;

  /**
   * 世界视图里点了「▶ 播放」/ 拖了时长条：临时切到**成片预览**（同一个播放头播镜头 +
   * 立绘动画 + 台词打字），停止（或播完）后自动回到世界视图。
   *
   * <p>为什么要它：在「摄像机」页签构图时，想直接确认"这条记录成片是什么样"，
   * 不用先切到别的页签再点播放。世界视图本身只画取景框，看不到摇动、动画与台词。
   *
   * <p>`play` / `seek` 分开记：跳帧后停在最后一帧是"看末帧"的正常操作，
   * 不该被"播完自动回世界视图"的逻辑立刻踢回去，所以只有 `play` 会触发自动收尾。
   */
  const [cameraPreviewMode, setCameraPreviewMode] = useState<"play" | "seek" | null>(null);
  const previewingFromCamera = cameraPreviewMode !== null;
  /** 只剩下世界视图时（没在预览成片）才画世界视图 */
  const showWorldView = showCamera && !previewingFromCamera;

  /** "没有动画所以播放无效"的说明；点了 ▶ 才出现，几秒后自动消失 */
  const [playHint, setPlayHint] = useState<string | null>(null);
  useEffect(() => {
    if (!playHint) return undefined;
    const timer = setTimeout(() => setPlayHint(null), 6000);
    return () => clearTimeout(timer);
  }, [playHint]);

  /**
   * @function 停止播放
   *
   * <p>「⏹ 停止」按钮与下面的「切换记录」**共用这一条路径**：播放头（rAF）、
   * "成片预览"状态一起收，少做一步就会留下"按钮写着停止、画面却还在动"的半停状态。
   * 播放实例（rAF）只在这里被取消，所以两条入口的清理结果完全一致。
   */
  const stopTimelinePlayback = playback.stop;
  const stopPlayback = useCallback(() => {
    stopTimelinePlayback();
    setCameraPreviewMode(null);
  }, [stopTimelinePlayback]);

  /**
   * @function 播放 / 停止
   *
   * <p>**播放中永远先当停止处理**：即使这一行此刻已经算不出"可播内容"（例如动画刚被删掉），
   * 也必须让用户停得下来——否则按钮会卡在"⏹ 停止 + 禁用"的死角。
   * 没有可动内容时给一段说明，而不是让按钮"点了没反应"（与改造前一致）。
   * 在世界视图里播放时先把「运镜播放」停掉：两个播放头各推一版镜头会打架。
   */
  const handlePlayToggle = () => {
    if (playback.playing) {
      stopPlayback();
      return;
    }
    if (!hasPlayableContent) {
      setPlayHint(
        "这条记录没有镜头动画、立绘动画、镜头摇动，也没有声音，台词也不会打字。" +
          "可在「立绘」「临时素材」加动画、在「音效」加 BGM / 语音、在「摄像机」设一个运镜 / 摇动，或先在「文本」里写一句台词。",
      );
      return;
    }
    setPlayHint(null);
    if (showCamera) {
      cameraEditor?.stop();
      setCameraPreviewMode("play");
    }
    playback.play();
  };

  /**
   * @function 跳帧（时长条拖动）
   *
   * <p>视图规则与「▶ 播放」一样：在世界视图里跳帧也先临时切到**成片预览**——
   * 世界视图只画取景框，台词与动画都看不到，停在那里等于什么都没发生。
   * 区别是跳帧**不会**因为停在最后一帧被自动踢回世界视图（见 `cameraPreviewMode`）。
   */
  const handleSeekFrame = useCallback(
    (frame: number) => {
      if (showCamera) {
        cameraEditor?.stop();
        setCameraPreviewMode("seek");
      }
      playback.seek(frame);
    },
    // playback.seek 是 useCallback 稳定引用，playback 对象本身每帧都是新的
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showCamera, cameraEditor],
  );

  /**
   * 上一轮渲染时的那一行（下标 + uuid）。
   *
   * <p>两者任一变化都算"换了行"：
   * <ul>
   *   <li>`uuid` 变了 = 换了一条记录（导入 / 复制 / 删除后落到相邻行…）；</li>
   *   <li>下标变了 = 列表里的"当前行"换了位置（即使某两份 fixture 复用了同一个 uuid）。</li>
   * </ul>
   * 只改同一行里的内容（打字、拖滑杆、调坐标）时两者都不变，播放不被打断——
   * 那不算切行。预览 / 时间轴 / 剧情列表 / 撤销…任何一条切行入口最终都会把新的
   * `selectedRecord` + `selectedRecordIndex` 传进来，所以在这里观察就覆盖了全部切换场景。
   */
  const playingRowRef = useRef({
    index: selectedRecordIndex,
    uuid: selectedRecord.uuid,
  });

  /**
   * 切换行 = 点一次「⏹ 停止」。
   *
   * <p>以前播放中切到别的行，播放头还挂在旧记录的时间轴上：目标行没有动画时按钮被判成
   * "不可播"（灰掉 / `aria-disabled`），用户点不到停止、播放状态卡死；目标行有动画时，
   * 它的动画又会按旧帧号接着渲染，看起来像"自动播了"。
   *
   * <p>所以这里**不看目标行有没有动画**：只要切行时还在播，就先走一遍与停止按钮完全相同的
   * 收尾（{@link stopPlayback}），再让新记录按静止帧渲染（第 0 帧 / 代表帧）。目标行即使
   * 自带动画也不自动开播，等用户自己点 ▶。
   *
   * <p>用 `useLayoutEffect`：在浏览器把新记录画出来之前就停，不会闪一帧"新记录的动画"。
   */
  useLayoutEffect(() => {
    const previous = playingRowRef.current;
    if (
      previous.index === selectedRecordIndex &&
      previous.uuid === selectedRecord.uuid
    ) {
      return;
    }
    playingRowRef.current = { index: selectedRecordIndex, uuid: selectedRecord.uuid };
    if (!playback.playing) return;
    stopPlayback();
  }, [selectedRecordIndex, selectedRecord.uuid, playback.playing, stopPlayback]);

  /**
   * 从世界视图点播放后：播完（停在最后一帧）或播放被停掉时，回到世界视图。
   *
   * <p>只看 `cameraPreviewMode === "play"`：跳帧（seek）也借用成片预览，但它是"停在某一帧看"，
   * 停在末帧也是正常操作，不能被这里的自动收尾踢回去。
   */
  useEffect(() => {
    if (cameraPreviewMode !== "play") return;
    if (playback.frame === null) {
      setCameraPreviewMode(null);
      return;
    }
    if (playback.frame >= playback.totalFrames - 1) {
      playback.stop();
      setCameraPreviewMode(null);
    }
    // playback.stop 每次渲染都是同一个引用（useCallback），这里只需要跟着帧号走
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraPreviewMode, playback.frame, playback.totalFrames]);

  /** 离开「摄像机」页签：退掉"成片预览"状态，回来时直接是世界视图 */
  useEffect(() => {
    if (!showCamera) setCameraPreviewMode(null);
  }, [showCamera]);

  /** 动画求值用的帧号：不播时按第 0 帧（与后端预览图渲的是同一帧，画面才对得上） */
  const spriteFrame = playback.frame ?? 0;

  const blobUrlRef = useRef<string | null>(null);
  // 上次渲染时用的强制刷新令牌：撤销之后记录"变回旧内容"，磁盘缓存会命中旧图，必须跳过缓存
  const lastRefreshTokenRef = useRef(refreshToken);
  // 记录上次成功渲染时的视觉内容摘要。当 record 内容变化（编辑角色/背景/说话人等）
  // 时摘要不匹配，即使 isDirty 保持 true 未翻转，也能正确触发 forceRefresh。
  const lastVisualHashRef = useRef<Map<string, string>>(new Map());

  /** 提取影响预览图渲染的视觉属性摘要 */
  const visualHash = (r: Record): string =>
    JSON.stringify({
      chars: r.chars,
      bg: r.bg,
      tempImages: r.tempImages,
      audioCommands: r.audioCommands,
      effects: r.effects,
      dialogue: {
        text: r.dialogue?.text,
        speakerC: r.dialogue?.speakerC,
        speakerName: r.dialogue?.speakerName,
        faction: r.dialogue?.faction,
        align: r.dialogue?.align,
        emotion: r.dialogue?.emotion,
        location: r.dialogue?.location,
        // 自由文本样式：任一开关变化都必须重渲染，否则后端会返回旧的缓存图
        freeText: r.dialogue?.freeText,
        bold: r.dialogue?.bold,
        italic: r.dialogue?.italic,
        hideUI: r.dialogue?.hideUI,
        freeTextColor: r.dialogue?.freeTextColor,
        freeTextFontSize: r.dialogue?.freeTextFontSize,
        freeTextX: r.dialogue?.freeTextX,
        freeTextY: r.dialogue?.freeTextY,
        // 临时名片颜色：改色后必须换摘要才能触发 forceRefresh，
        // 否则后端按 uuid 命中的旧预览图会让颜色看起来"改了没生效"
        tempCardColorText: r.dialogue?.tempCardColorText,
        tempCardColorBg: r.dialogue?.tempCardColorBg,
      },
      // 镜头也算视觉内容：改了取景必须重新取图，否则预览图停在旧构图
      camera: r.camera,
    });

  /**
   * 切换显示的预览图，并延迟释放上一张的 blob URL。
   *
   * <p>必须在**新图已经挂到 DOM 之后**才 revoke 旧 URL：以前是"先 revoke 再请求"，
   * 中途 `<img>` 的 src 指向已释放的 blob，画面会白一下。
   */
  const applyPreviewUrl = useCallback((next: string | null) => {
    const previous = blobUrlRef.current;
    blobUrlRef.current = next;
    setPreviewUrl(next);
    if (previous && previous !== next) {
      window.setTimeout(() => URL.revokeObjectURL(previous), 500);
    }
  }, []);

  useEffect(() => {
    // 拖拽期间不请求预览图：画面由 DOM 场景层实时顶上，
    // 松手后 isDragging 变 false，这个 effect 会带着最新记录重新跑一次。
    // 世界视图同理：那张图是取景后的成片，用不上；镜头一动就重渲纯属浪费。
    if (isDragging || showCamera || playback.playing) return undefined;

    let cancelled = false;

    const loadPreview = async () => {
      if (!selectedRecord) return;

      setIsRefreshing(true);
      try {
        const uuid = selectedRecord.uuid;
        const currentlyDirty = selectedRecord.isDirty === true;
        const lastHash = lastVisualHashRef.current.get(uuid);
        const currentHash = visualHash(selectedRecord);

        // 决定是否强制刷新：
        // 1. 外部要求强制刷新（撤销 / 还原）→ 跳过磁盘缓存
        // 2. record 是 dirty 且视觉内容自上次渲染后已变化 → 强制刷新
        // 3. record 是 clean 或内容未变 → 使用磁盘缓存
        const tokenChanged = lastRefreshTokenRef.current !== refreshToken;
        if (tokenChanged) lastRefreshTokenRef.current = refreshToken;
        const forceRefresh =
          tokenChanged || (currentlyDirty && lastHash !== currentHash);

        const url = await ApiService.getRecordPreview(
          selectedRecord,
          videoWidth || 1920,
          videoHeight || 1080,
          forceRefresh,
          plot,
        );

        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }

        // 渲染成功后记录本次视觉摘要
        lastVisualHashRef.current.set(uuid, currentHash);
        applyPreviewUrl(url);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          console.error("渲染预览图失败:", err);
          setError("预览图渲染失败，请检查后端是否正常运行");
          applyPreviewUrl(null);
        }
      } finally {
        if (!cancelled) setIsRefreshing(false);
      }
    };

    // 防抖：连续编辑（打字 / 拖滑杆 / 拖元素）期间只发最后一次请求
    setIsRefreshing(true);
    const timer = window.setTimeout(() => {
      void loadPreview();
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // plot 变化（切换"剧情类型"）时重新取图：后端缓存按 plot 分开存，
    // 不需要 forceRefresh，但必须重新请求一次才能拿到另一种样式的图。
    // isDragging 进依赖：松手那一刻要用最新记录补一张。
    // refreshToken 进依赖：撤销要跳过后端磁盘缓存。
    // showCamera 进依赖：从世界视图切回最终效果时要立刻补一张（成片按新镜头渲）。
  }, [selectedRecord, videoWidth, videoHeight, plot, applyPreviewUrl, isDragging, refreshToken, showCamera, playback.playing]);

  // 组件卸载时清理 blob URL
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  /* ===================== 舞台尺寸与几何 ===================== */

  const { ref: containerRef, size: containerSize } = useElementSize<HTMLDivElement>();

  /** 舞台 = 在容器里按视频宽高比居中放大的最大矩形（px 绝对定位） */
  const stage = useMemo(() => {
    const containerWidth = containerSize.width;
    const containerHeight = containerSize.height;
    const width = videoWidth || 1920;
    const height = videoHeight || 1080;
    if (containerWidth <= 0 || containerHeight <= 0) return null;

    const scale = Math.min(containerWidth / width, containerHeight / height);
    const stageWidth = Math.max(1, Math.floor(width * scale));
    const stageHeight = Math.max(1, Math.floor(height * scale));
    return {
      left: Math.floor((containerWidth - stageWidth) / 2),
      top: Math.floor((containerHeight - stageHeight) / 2),
      width: stageWidth,
      height: stageHeight,
    };
  }, [containerSize.width, containerSize.height, videoWidth, videoHeight]);

  /** 图层 key → 原图地址（背景 / 立绘 / 临时素材） */
  const sceneImages = useMemo(
    () => buildSceneImageMap(selectedRecord),
    [selectedRecord],
  );

  const imageUrls = useMemo(
    () => [
      ...Object.keys(sceneImages).map((key) => sceneImages[key]),
      UI_IMAGE_URLS.dialogBox,
      UI_IMAGE_URLS.locationPlate,
    ],
    [sceneImages],
  );

  const { sizes } = useImageSizes(imageUrls);

  /**
   * 情绪动画帧图预热。
   *
   * <p>播放时是"每帧换一次 `<img src>`"，没预热过的话开头几轮会闪白（浏览器要现拉现解码）。
   * 这里在记录变化时把挂在**立绘与临时素材**上的素材帧图都拉一遍，之后切帧只是命中 HTTP 缓存。
   */
  useEffect(() => {
    const preload = (emo: EmotionAnim | undefined) => {
      if (isEmotionAnimUsable(emo)) {
        preloadClipFrames(emo!.clipId, emo!.frameHolds.length);
      }
    };
    (selectedRecord.chars ?? []).forEach((character) => preload(character?.emotionAnim));
    // 临时素材与立绘共用同一套情绪动画（见 TempImageVisual.emotionAnim）
    (selectedRecord.tempImages ?? []).forEach((temp) => preload(temp?.emotionAnim));
  }, [selectedRecord.chars, selectedRecord.tempImages]);

  /** 播放用的镜头（t 时刻）：「最终效果」里摇镜预览就是每帧重算几何 */
  const playbackCamera =
    playback.frame !== null
      ? cameraAt(
          selectedRecord.camera,
          cameraProgressOf(playback.elapsedFrames, moveFrames),
        )
      : undefined;

  /**
   * 镜头摇动（预设）：叠加在**世界层的相机**上（参数 `shakeConfig` 在上面算好，
   * 播放按钮的可用性也要看它）。
   *
   * <p>对话框、地点牌、名片与边框暗角都不读相机，所以它天然只晃背景/立绘/临时素材。
   * 静止（未播放、未跳帧）时按第 0 帧算 → 位移 0，预览栅格图与成片第 0 帧仍然一致。
   * 总帧数要传给求值：持续时长缺省为"整条记录"时，渐出是相对记录结尾算的。
   */
  const sceneCamera = useMemo(
    () =>
      applyCameraShake(
        playbackCamera ?? selectedRecord.camera ?? DEFAULT_CAMERA,
        shakeConfig,
        playback.frame !== null ? playback.elapsedFrames : 0,
        playback.totalFrames,
      ),
    [
      playbackCamera,
      selectedRecord.camera,
      shakeConfig,
      playback.frame,
      playback.elapsedFrames,
      playback.totalFrames,
    ],
  );

  /** 一条记录在预览图上的全部几何（矩形、世界框、缺失尺寸清单） */
  const geometry = useMemo(
    () =>
      buildPreviewGeometry(selectedRecord, {
        plot,
        videoWidth: videoWidth || 1920,
        videoHeight: videoHeight || 1080,
        sizeOf: (key) => {
          const url = sceneImages[key];
          return url ? sizes[url] : undefined;
        },
        dialogBoxSize: sizes[UI_IMAGE_URLS.dialogBox],
        locationSize: sizes[UI_IMAGE_URLS.locationPlate],
        // 镜头：预览图已经按它取景，热区也要跟着一起投影，否则框和画面对不上。
        // 播放时用插值后的镜头（含摇动），DOM 场景层才会真的"摇"起来。
        // 依赖必须写 sceneCamera：只有摇动、镜头动画静止时，playbackCamera 是不变的，
        // 少写它就会出现"播放时画面不晃、热区也不晃"（摇动被整段冻住）。
        camera: sceneCamera,
      }),
    [selectedRecord, plot, videoWidth, videoHeight, sceneImages, sizes, sceneCamera],
  );

  const frameSize = { width: videoWidth || 1920, height: videoHeight || 1080 };

  /**
   * 属性面板点卡片 → 预览定位（`revealRequest`）。
   *
   * <p>先在成片里找这个图层：
   * - **看得到**（露出面积 ≥ 8%，门槛见 `preview/reveal.ts`）→ 留在成片视图，
   *   高亮交给热区层（`PreviewHitLayer` 画 `.preview-hit.selected`），这里什么都不用做；
   * - **看不到**（被拖出画面 / 推镜后跑到取景框外）→ 临时切到世界视图：那里画的是整个世界，
   *   素材才有地方显示。切之前先"适配视图"一次（`resetView`），否则可能停在上次放大的视野里，
   *   一样看不到。
   *
   * <p>原图尺寸还没量到（几何里没有这一层）时**先不处理**：`geometry.layers`
   * 一更新这个 effect 就会重跑，别让人还没看清画面就被切走。
   */
  useEffect(() => {
    if (!revealRequest || !cameraEditor) return;
    if (handledRevealNonceRef.current === revealRequest.nonce) return;
    const layer = geometry.layers.find((item) => item.key === revealRequest.key);
    if (!layer) return;

    handledRevealNonceRef.current = revealRequest.nonce;
    if (shouldRevealInWorld(layer.outRect, frameSize)) {
      cameraEditor.resetView();
      revealedKeyRef.current = revealRequest.key;
      setRevealedInWorld(true);
    } else {
      setRevealedInWorld(false);
    }
    // cameraEditor / frameSize 每次渲染都是新对象，放进依赖会让这个 effect 每帧都跑；
    // 真正的触发源只有"新的定位请求"与"几何更新"（原图尺寸到齐）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRequest, geometry.layers]);

  /**
   * 退出"临时世界视图"：选中态被清掉（点空白 / 换记录）或换成别的元素时，
   * 世界视图已经不是用户想看的东西了，回到成片。
   */
  useEffect(() => {
    if (!revealedInWorld) return;
    if (!selectedElementKey || selectedElementKey !== revealedKeyRef.current) {
      setRevealedInWorld(false);
    }
  }, [selectedElementKey, revealedInWorld]);

  /**
   * 场景框在输出图里的矩形：设计画布中间 80%（`0.8` 缩放 + (192,108) 偏移）。
   *
   * <p>成片里场景只画到这一块，四周是黑边；DOM 场景层（播放/对位/拖动）必须按它裁剪，
   * 否则镜头一摇，背景会溢出到黑边上——看起来就是"黑框没了"。
   */
  const sceneBoxRect = sceneToOutput(
    { x: 0, y: 0, w: DESIGN_WIDTH, h: DESIGN_HEIGHT },
    frameSize,
  );

  /**
   * 场景层的绘制列表。
   *
   * <p>拖拽期间栅格图会隐藏、由这一层顶上，所以必须把**整幅画面**都画出来，而不只是世界层：
   * 背景/立绘/临时素材 → 边框暗角 → 对话框/地点牌（静态 PNG）。
   * 唯一的缺口是「角色名片」——它由后端按说话人实时生成，前端没有对应图片，
   * 所以拖动的那一两秒里名片会暂时消失（松手后预览图回来就恢复）。
   */
  const sceneItems = useMemo<SceneLayerItem[]>(() => {
    const srcOf = (layer: (typeof geometry.layers)[number]): string => {
      const worldSrc = sceneImages[layer.key];
      if (worldSrc) return worldSrc;
      if (layer.kind === "dialogBox") return UI_IMAGE_URLS.dialogBox;
      if (layer.kind === "locationPlate") return UI_IMAGE_URLS.locationPlate;
      return "";
    };

    /** 取某个世界图层对应的动画装备（背景没有动画 → null） */
    const animOf = (layer: (typeof geometry.layers)[number]): SpriteAnimation | null => {
      if (layer.kind === "character") {
        return selectedRecord.chars?.[layer.index]?.anim ?? null;
      }
      if (layer.kind === "tempImage") {
        return selectedRecord.tempImages?.[layer.index]?.anim ?? null;
      }
      return null;
    };

    /**
     * 情绪动画（序列帧）子级图层：挂在某个**立绘 / 临时素材**的头部区域上、跟着它一起动的帧序列。
     *
     * <p>三件事必须与后端 `RenderOfImage`（`renderEmotionAnim` / `renderTempImageEmotionAnim`）严格一致：
     * ① 位置用 `spriteRect`（头部区域中心 + 偏移 × 头部区域长度 + 跟随元素缩放）；
     * ② 变换用**父级的同一个绝对变换**，但 `transform-origin` 换算成子元素盒子里的百分比、
     *    `translate` 的百分比基准换成**子元素自己的**宽高（见 `childSpriteDomStyle` 的说明）；
     * ③ 不透明度 = 序列自带的 alpha × 父级 alpha。
     *
     * <p>两种元素的差别只有"头部区域"怎么来（组件与数据结构完全复用）：
     * <ul>
     *   <li>立绘：裁剪框推导的脸框（`characterFaceCenter` / `characterHeadSize`）；</li>
     *   <li>临时素材：需求定义的头部正方形——边长 = 图片显示宽度 / 3、水平居中、顶部贴合图片
     *       上边缘（`tempImageHeadCenter` / `tempImageHeadSize`）。</li>
     * </ul>
     *
     * <p>**没在播放时画的是「代表帧」而不是第 0 帧**（`posterSample`），
     * 与后端静态预览（`renderPreviewStill`）同一份口径：带淡入的动画第 0 帧是全透明的，
     * 若这里画第 0 帧，拖动元素（或临时素材）的瞬间嵌图会"闪一下没了"。
     *
     * <p>返回 `null` 表示这一帧没东西可画（还没开始 / 已播完 / 淡到全透明）。
     */
    const emotionItemOf = (layer: PreviewLayer): SceneLayerItem | null => {
      const character =
        layer.kind === "character" ? selectedRecord.chars?.[layer.index] : undefined;
      const tempImage =
        layer.kind === "tempImage" ? selectedRecord.tempImages?.[layer.index] : undefined;
      const element = character ?? tempImage;
      const emo = element?.emotionAnim;
      if (!element || !isEmotionAnimUsable(emo)) return null;

      const sample =
        playback.frame === null
          ? // 静止（含拖动元素时）：代表帧，与后端栅格图一致
            posterSample(
              emo!.frameHolds,
              emo!.posterFrame ?? 0,
              emo!.loop ?? "once",
              emo!.fadeInFrames ?? 0,
              emo!.fadeOutFrames ?? 0,
              emo!.opacity ?? 1,
            )
          : sampleSequence(
              emo!.frameHolds,
              emo!.loop ?? "once",
              emo!.iterations ?? null,
              emo!.startFrame ?? 0,
              emo!.fadeInFrames ?? 0,
              emo!.fadeOutFrames ?? 0,
              emo!.opacity ?? 1,
              spriteFrame,
            );
      if (!isSampleVisible(sample)) return null;

      // ① 头部区域：立绘读裁剪框；临时素材用"图片宽度 / 3、水平居中、顶部贴合"的正方形
      const headCenter = character
        ? characterFaceCenter(character, layer.baseRect)
        : tempImageHeadCenter(layer.baseRect);
      const head = character
        ? characterHeadSize(character)
        : tempImageHeadSize(layer.baseRect);
      // 素材尺寸跟着元素一起缩放：立绘用用户滑杆那一层，临时素材用它自己的 scale
      const userScale = character
        ? characterScales(character).userScale
        : tempImageScale(tempImage!);

      const spriteWorld = spriteRect(
        headCenter.x,
        headCenter.y,
        head,
        emo!.canvasWidth,
        emo!.canvasHeight,
        emo!.scale ?? 1,
        userScale,
        emo!.offsetX ?? 0,
        emo!.offsetY ?? 0,
      );
      // 与父级同一条投影链（世界 → 场景取景 → 0.8 场景 → 输出像素）
      const outRect = sceneToOutput(worldToScene(spriteWorld, sceneCamera), frameSize);

      const transformState = evaluateSpriteAnim(element.anim, spriteFrame);
      // 锚点缺省与移动动画一致：立绘脚底、临时素材中心
      const anchor = anchorOf(element.anim, 0.5, character ? 1 : 0.5);
      // 共同原点的比例在等比投影下不变，所以直接用世界矩形算即可
      const origin = sharedTransformOrigin(layer.baseRect, anchor, spriteWorld);
      const style = childSpriteDomStyle(transformState, spriteWorld, origin, sample.alpha);

      return {
        key: `${layer.key}:emotion`,
        src: ApiService.getAnimationClipFrameUrl(emo!.clipId, sample.imageIndex),
        rect: outRect,
        dim: element.dim === true,
        clipWithScene: true,
        transform: style?.transform,
        transformOrigin: style?.transformOrigin,
        opacity: style?.opacity,
      };
    };

    const worldItems = geometry.layers
      .filter((layer) => layer.space === "world")
      .flatMap((layer) => {
        const anim = animOf(layer);
        // 锚点缺省：立绘脚底（弹跳/摇摆的自然支点）、临时素材中心
        const anchor = anchorOf(
          anim,
          0.5,
          layer.kind === "character" ? 1 : 0.5,
        );
        // 恒等时返回 null → 不加任何 style，DOM 层与栅格图逐像素一致
        const style = spriteDomStyle(
          layer.baseRect,
          evaluateSpriteAnim(anim, spriteFrame),
          anchor,
        );
        const item: SceneLayerItem = {
          key: layer.key,
          src: srcOf(layer),
          rect: layer.outRect,
          dim: layer.dim,
          // 世界层要裁到场景框；边框与 UI 不裁（见 PreviewSceneLayer 的说明）
          clipWithScene: true,
          transform: style?.transform,
          transformOrigin: style?.transformOrigin,
          opacity: style?.opacity,
        };
        // 情绪动画必须紧跟父元素（同一渲染循环内、后画 = 盖在父元素上），
        // 所以插在父图层之后而不是单独一批追加到末尾。
        const emotion = item.src ? emotionItemOf(layer) : null;
        return emotion ? [item, emotion] : [item];
      })
      .filter((item) => item.src);

    const uiItems = geometry.layers
      .filter((layer) => layer.space === "design")
      .map((layer) => ({ key: layer.key, src: srcOf(layer), rect: layer.outRect }))
      .filter((item) => item.src);

    /**
     * 边框暗角：后端是 buildBorderMask() 现画的一张 1920×1080 黑色渐隐遮罩，
     * 画在场景画布 (0,0) 再随 0.8 一起缩放 → 预览图上正好是「0.8 场景框」那一块。
     * 这里用纯 CSS 渐变复刻（见 preview.css 的 .preview-scene-border），不读任何素材。
     */
    const borderItem: SceneLayerItem = {
      key: "borderMask",
      className: "preview-scene-border",
      rect: sceneToOutput(
        { x: 0, y: 0, w: DESIGN_WIDTH, h: DESIGN_HEIGHT },
        frameSize,
      ),
    };

    return [...worldItems, borderItem, ...uiItems];
    // frameSize 由 videoWidth/videoHeight 派生，依赖里写原始值更直观
    // spriteFrame 进依赖：播放时每帧都要重算各元素的动画样式（geometry 本身不变）
    // sceneCamera 进依赖：情绪动画要按当前取景重算自己的矩形
    // playback.frame 进依赖：null ↔ 0 的切换决定"画代表帧还是画序列帧"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, sceneImages, sizes, videoWidth, videoHeight, spriteFrame, sceneCamera, playback.frame, selectedRecord]);

  return (
    <div className="preview-container">
      {/* T 巢滤镜的 <filter> 定义：关的时候不渲染任何节点 */}
      <TCorpFilterDefs enabled={tCorpOn} />
      {/*
        顶部状态条：只显示"当前在看什么" + 一个播放按钮。
        世界视图（「摄像机」页签）里点播放会临时切到成片预览，停止后自动回到世界视图。
      */}
      <div className="preview-mode-bar" role="group" aria-label="预览模式">
        <span className="preview-mode-chip active">
          {showWorldView
            ? revealedInWorld && viewMode !== "camera"
              ? "🔍 世界视图 · 定位素材"
              : "🎥 摄像机 · 世界视图"
            : previewingFromCamera
              ? "🖼 成片预览中"
              : "🖼 最终效果"}
        </span>
        <button
          type="button"
          className={`${playback.playing ? "active" : ""}${
            playToggleUsable ? "" : " is-inactive"
          }`.trim()}
          onClick={handlePlayToggle}
          aria-disabled={!playToggleUsable}
          aria-describedby={playHint ? "preview-play-hint" : undefined}
          title={
            playToggleUsable
              ? showCamera
                ? `播放一遍成片效果（共 ${playback.totalFrames} 帧，含声音）；停止后回到世界视图`
                : `播放一遍这条记录（共 ${playback.totalFrames} 帧；镜头 + 立绘/图片动画 + 台词打字 + 声音，DOM 近似）`
              : "这条记录没有可动的镜头、立绘、声音或台词：点一下会告诉你为什么"
          }
        >
          {playback.playing ? "⏹ 停止" : "▶ 播放"}
        </button>
        {/*
          预览声音开关：只影响这一次预览的听感（不改记录、不影响成片音量）。
          播放中切换也生效——只改媒体元素音量，不重播。
        */}
        <button
          type="button"
          className={`preview-audio-toggle${previewAudio.muted ? " is-muted" : ""}`.trim()}
          onClick={() => previewAudio.setMuted(!previewAudio.muted)}
          // 开关型按钮：名字固定，按下的状态表示"当前静音"
          aria-label="静音预览声音"
          aria-pressed={previewAudio.muted}
          title={
            previewAudio.muted
              ? "预览声音已关闭（点一下打开；不影响成片音量）"
              : "预览声音：开（点一下静音；不影响成片音量）"
          }
        >
          {previewAudio.muted ? "🔇" : "🔊"}
        </button>
        {/* 临时世界视图的出口：定位完就回成片，不必去切页签 */}
        {revealedInWorld && viewMode !== "camera" && (
          <button
            type="button"
            onClick={() => setRevealedInWorld(false)}
            title="素材已经定位到了：回到后端渲染的成片预览"
          >
            ↩ 回到成片
          </button>
        )}
      </div>
      {/* 没有动画时点 ▶ 的说明：写在按钮下方而不是弹窗，不打断编辑 */}
      {playHint && (
        <div className="preview-play-hint" id="preview-play-hint" role="status">
          {playHint}
        </div>
      )}
      <div
        className={`preview-image${playback.playing ? " is-playing" : ""}`}
        ref={containerRef}
      >
        {showWorldView ? (
          <CameraModeView
            layers={geometry.layers}
            worldRef={geometry.worldRef}
            worldBox={geometry.worldBox}
            sceneImages={sceneImages}
            stageSize={containerSize}
            selectedKey={selectedElementKey}
            editor={cameraEditor!}
            onSelectLayer={(layer) => onSelectElement?.(layer)}
            onClearSelection={onClearSelection}
            getLayerPosition={(layer) =>
              readLayerPosition(selectedRecord, layer.kind, layer.index)
            }
            onLayerDragStart={(layer, start) => {
              onElementDragStart?.(layer, start);
            }}
            onLayerMove={(layer, position) => onElementDragMove?.(layer, position)}
            onLayerDragEnd={(layer) => onElementDragEnd?.(layer)}
            onLayerDragCancel={(layer) => onElementDragCancel?.(layer)}
            tone={tCorpOn}
          />
        ) : (
          stage && (
          <div
            className="preview-stage"
            style={{
              left: stage.left,
              top: stage.top,
              width: stage.width,
              height: stage.height,
            }}
          >
            {previewUrl && (
              <img
                src={previewUrl}
                alt="记录预览图"
                className="preview-render"
                draggable={false}
                // 拖拽中完全隐藏（位置已经变了，旧图会"拖影"）；
                // 只是打开对位自检的「◧ 场景」时压暗，方便看出两层是否严丝合缝。
                style={{
                  opacity: isDragging || playback.playing ? 0 : showScene ? 0.35 : 1,
                }}
              />
            )}

            {(showScene || isDragging || playback.playing) && sceneItems.length > 0 && (
              <PreviewSceneLayer
                items={sceneItems}
                frame={frameSize}
                clipRect={sceneBoxRect}
                tone={tCorpOn}
              />
            )}

            {/*
              台词层：播放 / 跳帧时栅格图被隐藏，台词由 DOM 逐帧重画（打字机）。
              也覆盖"拖动元素"这一路——那时栅格图同样隐藏，不画台词的话整段文字会凭空消失，
              所以 `frame === null` 时画整段（代表帧，与栅格图里的一致）。
            */}
            {(playback.frame !== null || isDragging) && (
              <PreviewDialogueText
                dialogue={selectedRecord.dialogue}
                frame={playback.frame}
                videoWidth={videoWidth || 1920}
                videoHeight={videoHeight || 1080}
                stageWidth={stage.width}
              />
            )}

            {/* 热区：点元素 → 切页签 + 定位到属性面板；点空白 → 取消选中 */}
            <PreviewHitLayer
              layers={geometry.layers}
              frame={frameSize}
              selectedKey={selectedElementKey}
              onSelect={(layer) => onSelectElement?.(layer)}
              onClear={onClearSelection}
              // 拖拽：位置从当前记录里读（立绘读 adjX/adjY，背景与临时素材读 posX/posY）
              getLayerPosition={(layer) =>
                readLayerPosition(selectedRecord, layer.kind, layer.index)
              }
              onLayerDragStart={(layer, start) => {
                setIsDragging(true);
                onElementDragStart?.(layer, start);
              }}
              onLayerMove={(layer, position) =>
                onElementDragMove?.(layer, position)
              }
              onLayerDragEnd={(layer) => {
                setIsDragging(false);
                onElementDragEnd?.(layer);
              }}
              onLayerDragCancel={(layer) => {
                setIsDragging(false);
                onElementDragCancel?.(layer);
              }}
            />

            {showRects && (
              <PreviewDebugOverlay layers={geometry.layers} frame={frameSize} />
            )}

            {isRefreshing && previewUrl && (
              <div className="preview-refresh-chip">渲染中…</div>
            )}

            {!previewUrl && isRefreshing && (
              <div className="preview-status">
                <div className="preview-spinner" />
                <span>渲染预览中...</span>
              </div>
            )}

            {!previewUrl && !isRefreshing && error && (
              <div className="preview-status preview-error">
                <span>{error}</span>
              </div>
            )}

            {!previewUrl && !isRefreshing && !error && (
              <div className="preview-placeholder">预览图区域</div>
            )}

            {/* 对位自检开关：默认很淡，鼠标移上去才明显，不干扰正常预览 */}
            <div className="preview-debug-bar">
              {showRects && geometry.missingSizes.length > 0 && (
                <span
                  className="preview-debug-missing"
                  title={`这些图层缺少原图尺寸，未参与计算：${geometry.missingSizes.join(", ")}`}
                >
                  {geometry.missingSizes.length} 张缺尺寸
                </span>
              )}



              <button
                type="button"
                className={showRects ? "active" : ""}
                onClick={() => setShowRects((value) => !value)}
                title="显示几何计算出的元素框（对位自检：框应与画面里的立绘/背景重合）"
              >
                ▦ 框
              </button>

              <button
                type="button"
                className={showScene ? "active" : ""}
                onClick={() => setShowScene((value) => !value)}
                title="用 DOM 场景层重绘背景/立绘/临时素材（对位自检：应与画面完全重合）"
              >
                ◧ 场景
              </button>

              

            </div>
          </div>
          )
        )}
      </div>
      {/*
        时长条：这一条记录在成片里有多长（后端 max(文字, 音频, 动画) + 结尾停留），
        以及播放头现在到哪了。拖动 = 停在那一帧（世界视图里会先切到成片预览）。
      */}
      <PreviewDurationBar
        totalFrames={playback.totalFrames}
        frame={playback.frame}
        breakdown={durationBreakdown}
        exact={durationIsExact}
        frameRate={durationBreakdown?.frameRate}
        onSeek={handleSeekFrame}
        // 高亮只在"真的在播"时亮：跳帧停在某一帧时不算在播
        playing={playback.advancing}
      />
      <div className="preview-timeline">
        <div className="timeline-track">
          {records.map((record, index) => (
            <div
              key={record.uuid}
              className={`timeline-block ${index === selectedRecordIndex ? "active" : ""}`}
              title={`#${index + 1} ${record.dialogue.freeText ? "自由文本" : record.dialogue.speakerName || "旁白"}: ${dialogueTextSummary(record.dialogue.text, 20)}`}
              onClick={() => setSelectedRecordIndex(index)}
              style={{ width: `${100 / records.length}%` }}
            >
              <span className="timeline-label">{index + 1}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default RecordPreview;
