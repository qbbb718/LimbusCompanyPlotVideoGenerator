import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import "./RecordEditor.css";
import ApiService from "@services/ApiService";
import {
  Record,
  ProjectSettings,
  Emotion,
  DialogueAlign,
  DEFAULT_FREE_TEXT_FONT_SIZE,
} from "@types";
import RecordList from "./RecordList";
import RecordPreview from "./RecordPreview";
import PropertyTabs from "./PropertyTabs";
import TextProperties from "./properties/TextProperties";
import CharactersProperties from "./properties/CharactersProperties";
import TempImagesProperties from "./properties/TempImagesProperties";
import BackgroundProperties from "./properties/BackgroundProperties";
import CameraProperties from "./properties/CameraProperties";
import EffectsProperties from "./properties/EffectsProperties";
import AudioProperties from "./properties/AudioProperties";
import GlobalProperties from "./properties/GlobalProperties";
import BatchTextEditor from "./properties/BatchTextEditor";
import BatchEffectsEditor from "./properties/BatchEffectsEditor";
import type { BatchEditContext, RecordMutator } from "./properties/batchEdit";
import { useRecordMultiSelect } from "./useRecordMultiSelect";
import {
  normalizeTextSpeed,
  normalizeCameraFollowSpeaker,
  plotOf,
  normalizeStayFrames,
  stepRecordTextSpeeds,
  withGlobalTextSpeed,
  type RecordTextSpeedStepSummary,
} from "@features/common/utils/projectSettings";
import { useRuntimeDefaults } from "@features/common/useRuntimeDefaults";
import { askConfirm } from "@features/common/components/ConfirmDialog";
import { generateUUID } from "./utils";
import {
  createRecordGroup,
  GroupDropTarget,
  MoveTarget,
  moveGroup,
  moveRecords,
  neighborMoveTarget,
  newRecordInsertIndex,
  RecordGroup,
  syncGroupAnchors,
} from "./recordGroups";
import DockLayout from "./dock/DockLayout";
import type { DockPanelDefinition } from "./dock/DockLayout";
import ExportSuccessDialog from "./ExportSuccessDialog";
import { ProjectWorkspace } from "./useProjectWorkspace";
import {
  cameraKeyframe,
  isIdentityCamera,
} from "./preview/cameraView";
import { autoFollowSpeaker } from "./preview/cameraFollow";
import type { PreviewAudioMix } from "./preview/recordAudio";
import { buildSceneImageMap } from "./preview/previewAssets";
import { useImageSizes } from "./preview/useImageSizes";
import { useCameraEditor } from "./preview/useCameraEditor";
import {
  EditorSnapshot,
  HistoryState,
  createHistory,
  dropLastHistory,
  historyDepth,
  popHistory,
  popRedo,
  pushHistory,
  redoDepth,
} from "./recordHistory";
import {
  focusRequestForLayer,
  keepsActiveTabOnSelect,
  PreviewSelection,
  PropertyFocusRequest,
  selectionAfterRemoval,
  selectionOfLayer,
  selectionOfVisual,
} from "./preview/previewTargets";
import type { PreviewLayer, SceneLayerKind } from "./preview/previewLayout";
import type { RecordCamera } from "@types";
import { writeLayerPosition } from "./preview/previewDrag";
import type { DragPoint } from "./preview/previewDrag";
import { useRecordDuration } from "./preview/useRecordDuration";

interface RecordEditorProps {
  projectSettings: ProjectSettings;
  /** 更新项目设置：全局设置 tab 与"设置"页面改的是同一份状态（App 层持有） */
  setProjectSettings: React.Dispatch<React.SetStateAction<ProjectSettings>>;
  /**
   * 当前工程的工作区（记录、选中位置、文件关联与保存/导入操作）。
   * 由 App 层持有，所以切换到资源管理等页面再回来，编辑内容不会丢。
   * 详见 useProjectWorkspace.ts。
   */
  workspace: ProjectWorkspace;
  /**
   * 跳转到「资源管理 → 序列帧动画」。
   *
   * <p>序列帧动画的**制作**（导入帧序列、每帧时长、代表帧摆放）收口在资源管理，
   * 剧情编辑页只保留"选哪一段 + 一键跳过去"。不传则不显示跳转按钮（测试里常见）。
   */
  onOpenAnimationLibrary?: () => void;
}

const RecordEditor: React.FC<RecordEditorProps> = ({
  projectSettings,
  setProjectSettings,
  workspace,
  onOpenAnimationLibrary,
}) => {
  const {
    records,
    setRecords,
    groups,
    setGroups,
    selectedRecordIndex,
    setSelectedRecordIndex,
    activePropertyTab,
    setActivePropertyTab,
    isLoadingProject,
    projectGeneration,
    saveProject,
    importProject,
    newProject,
    fileName: projectFileName,
  } = workspace;

  /**
   * 预览里选中的元素。
   *
   * <p>放在编辑器层而不是预览组件里：切页签 / 切记录都可能需要清掉它，
   * 且属性面板的高亮请求也由这里下发（见 handlePreviewSelect）。
   */
  const [previewSelection, setPreviewSelection] =
    useState<PreviewSelection | null>(null);
  /**
   * 「滚到属性面板哪一块并闪一下」的一次性请求。
   * `nonce` 用时间戳，保证同一个元素连点两次也会重新滚动 + 闪烁。
   */
  const [propertyFocus, setPropertyFocus] =
    useState<PropertyFocusRequest | null>(null);
  /**
   * 属性面板点卡片 → 预览定位的一次性请求。
   *
   * <p>与 `propertyFocus` 方向相反：那个是"预览 → 面板"，这个是"面板 → 预览"。
   * `nonce` 用自增计数器（同一毫秒连点同一张卡片也要重新定位一次）。
   * 预览收到后会保证这个元素在画面里可见——必要时临时切到世界视图。
   */
  const [previewReveal, setPreviewReveal] = useState<{
    key: string;
    nonce: number;
  } | null>(null);
  const revealNonceRef = useRef(0);

  // 视频生成进度状态
  const [videoProgress, setVideoProgress] = useState<{
    taskId: string;
    stage: number;
    current: number;
    total: number;
    message: string;
    percent: number;
    completed: boolean;
    error: boolean;
    outputPath?: string;
    elapsedMs?: number;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // 视频导出成功弹窗数据（替代原来的 alert，含"打开输出文件夹"按钮与素材来源提示）
  const [exportSuccess, setExportSuccess] = useState<{
    outputPath?: string;
    elapsedMs?: number;
  } | null>(null);

  // Refs so the stable createNewRecord callback can read current visual context
  // (chars, bg, speaker) without being recreated on every state change.
  const recordsRef = useRef<Record[]>(records || []);
  recordsRef.current = records || [];
  const selectedIndexRef = useRef(selectedRecordIndex);
  selectedIndexRef.current = selectedRecordIndex;
  // 分组定义（名称/折叠）也镜像到 ref：创建分组、解散分组等回调要保持稳定引用
  const groupsRef = useRef<RecordGroup[]>(groups);
  groupsRef.current = groups;
  // 新记录的初始"显示速度"取全局设置（不做成依赖，避免改设置就重建回调）
  const projectSettingsRef = useRef(projectSettings);
  projectSettingsRef.current = projectSettings;

  /* ===================== 撤销（Ctrl+Z） ===================== */

  /** 撤销栈：每项是"某次改动之前的记录 + 分组" */
  const historyRef = useRef<HistoryState>(createHistory());
  /** 拖拽期间挂起压栈：一次拖动只算一步，过程中的每帧回写不单独入栈 */
  const undoSuspendedRef = useRef(false);
  /** 撤销后要求预览跳过后端磁盘缓存重渲一张 */
  const [previewRefreshToken, setPreviewRefreshToken] = useState(0);
  /**
   * 关键帧时间轴 → 预览的跳帧请求（S4 收尾：时间轴）。
   *
   * <p>`token` 用自增计数器而不是时间戳：同一毫秒内连点两下也要各自生效。
   */
  const [previewSeek, setPreviewSeek] = useState<{ frame: number; token: number } | null>(null);
  const seekTokenRef = useRef(0);
  /** 预览当前帧（由 RecordPreview 上报）：右侧关键帧时间轴用它画播放头 */
  const [previewFrame, setPreviewFrame] = useState<number | null>(null);

  /**
   * 时长请求用的"当前记录"。
   *
   * <p>必须在这层算：`selectedRecord` 定义在渲染函数靠后的位置（后面还有 early return），
   * hook 不能放在 early return 之后。这里取同一个表达式，null 时 hook 自己会跳过请求。
   */
  const durationRecord = records?.[selectedRecordIndex] ?? records?.[0] ?? null;

  /**
   * 后端 config 里的运行期默认值（结尾停留帧数等）。
   *
   * <p>为什么不在前端再抄一份常量：`project.defaultStayFrames` 可以在 application*.yml 里改，
   * 抄一份就会"界面显示 75、成片按 90 渲"。读不到（后端没起）时 hook 自己回落
   * 到与后端常量一致的兜底值，编辑照常可用。
   */
  const runtimeDefaults = useRuntimeDefaults();

  /**
   * 工程级的结尾停留帧数（生效值）。
   *
   * <p>工程设置里没写时用后端 config 的默认值，然后才轮流到前端镜像常量 —— 与后端
   * {@code RecordDurationCalculator.effectiveStayFrames} 的"记录 > 工程级 > config 默认"一致。
   * 「文本」页单条记录的覆盖值不在这里，由后端按记录自身字段优先。
   */
  const projectStayFrames = normalizeStayFrames(
    projectSettings.stayFrames,
    runtimeDefaults.defaultStayFrames,
  );

  /**
   * 当前记录的时长（后端准数）。
   *
   * <p>提到这里请求一次、两处共用：预览播放头要总帧数，关键帧时间轴要
   * **max(语音时长, 文字时长)**（动画默认铺满整句台词）。各发一次请求纯属浪费。
   */
  const durationInfo = useRecordDuration(
    durationRecord,
    plotOf(projectSettings),
    projectStayFrames,
  );
  /** 一句台词"自己的"长度（不含结尾停留）：关键帧动画默认按它铺满 */
  const lineFrames = Math.max(
    durationInfo.breakdown?.audioFrames ?? 0,
    durationInfo.breakdown?.textFrames ?? 0,
  );

  /**
   * 预览声音的音量（「全局设置」里的三个音量 + 设置页的类型增益）。
   *
   * <p>预览播放会真的放 BGM / 语音 / 音效，音量在 `RecordPreview` 里按后端的公式
   * （用户音量 × 类型增益）换算；这里只负责把工程设置传下去。
   */
  const previewAudioMix: PreviewAudioMix = useMemo(
    () => ({
      bgmVolume: projectSettings.bgmVolume,
      voiceVolume: projectSettings.voiceVolume,
      sfxVolume: projectSettings.sfxVolume,
      bgmGain: projectSettings.bgmGain,
      voiceGain: projectSettings.voiceGain,
      sfxGain: projectSettings.sfxGain,
    }),
    [
      projectSettings.bgmVolume,
      projectSettings.voiceVolume,
      projectSettings.sfxVolume,
      projectSettings.bgmGain,
      projectSettings.voiceGain,
      projectSettings.sfxGain,
    ],
  );

  /**
   * 当前记录里"世界场景"素材的原图尺寸（背景 / 立绘 / 临时素材）。
   *
   * <p>「镜头自动跟随说话人」要算背景的实际范围与立绘的矩形，都需要原图像素尺寸；
   * `useImageSizes` 里是模块级缓存，预览与「摄像机」页签加载过的图这里能直接命中，
   * 所以通常不会多发请求。尺寸还没到时按"拿不到"的兜底路径走（见 cameraFollow）。
   */
  const sceneImages = useMemo(
    () => buildSceneImageMap(durationRecord),
    [durationRecord],
  );
  const sceneImageSizes = useImageSizes(
    useMemo(() => Object.values(sceneImages), [sceneImages]),
  ).sizes;
  const sceneImagesRef = useRef(sceneImages);
  sceneImagesRef.current = sceneImages;
  const sceneImageSizesRef = useRef(sceneImageSizes);
  sceneImageSizesRef.current = sceneImageSizes;
  /**
   * 图层 key（`background:0` / `character:1`）→ 原图尺寸。
   * 引用保持稳定（内部只读 ref），这样 {@link updateRecord} 的依赖数组不会每次渲染都变。
   */
  const sceneSizeOf = useCallback(
    (key: string) => {
      const url = sceneImagesRef.current[key];
      return url ? sceneImageSizesRef.current[url] : undefined;
    },
    [],
  );

  /** 选中某一帧 → 让预览渲染那一帧（时间轴点击/关键帧点击都走这里） */
  const handleSeekPreview = useCallback((frame: number) => {
    seekTokenRef.current += 1;
    setPreviewSeek({ frame, token: seekTokenRef.current });
  }, []);

  /**
   * @function 压入一份"改动前"的快照
   * @param coalesce true = 允许与上一次合并（打字/拖滑杆这类连续编辑）
   */
  const pushUndo = useCallback((coalesce = false) => {
    if (undoSuspendedRef.current) return;
    historyRef.current = pushHistory(
      historyRef.current,
      { records: recordsRef.current, groups: groupsRef.current },
      Date.now(),
      coalesce,
    );
  }, []);

  /** 当前工程快照（撤销/重做时用来把"反方向"的那一步存起来） */
  const currentSnapshot = useCallback(
    (): EditorSnapshot => ({
      records: recordsRef.current,
      groups: groupsRef.current,
    }),
    [],
  );

  /**
   * @function 把一份快照写回工程（撤销与重做共用）
   *
   * <p>恢复记录与分组、清掉预览选中态，并让预览图跳过后端缓存重渲一次——
   * 撤销/重做都是把记录改成**旧内容**，后端缓存按 uuid 存，直接用缓存会停在改之前的画面。
   */
  const applySnapshot = useCallback(
    (snapshot: EditorSnapshot) => {
      setRecords(snapshot.records);
      recordsRef.current = snapshot.records;
      setGroups(snapshot.groups);
      groupsRef.current = snapshot.groups;
      setPreviewSelection(null);
      // 撤销可能把刚删掉的素材又变回来：旧的定位请求已经对不上了，一并作废
      setPreviewReveal(null);
      setPreviewRefreshToken((value) => value + 1);
    },
    [setRecords, setGroups],
  );

  /**
   * @function 撤销一步（Ctrl+Z）
   * 撤销前先把当前状态推进重做栈，这样 Ctrl+Y 能原样回来。
   */
  const undo = useCallback(() => {
    const { state, snapshot } = popHistory(historyRef.current, currentSnapshot());
    historyRef.current = state;
    if (!snapshot) {
      workspace.showToast("info", "没有可撤销的操作");
      return;
    }

    applySnapshot(snapshot);
    workspace.showToast(
      "info",
      historyDepth(state) > 0
        ? `已撤销（还可撤销 ${historyDepth(state)} 步）`
        : "已撤销到最早的状态",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applySnapshot, currentSnapshot]);

  /**
   * @function 重做一步（Ctrl+Y / Ctrl+Shift+Z）
   * 把最近撤销掉的那一步恢复回来，同时把当前状态放回撤销栈（之后还能再 Ctrl+Z）。
   */
  const redo = useCallback(() => {
    const { state, snapshot } = popRedo(historyRef.current, currentSnapshot());
    historyRef.current = state;
    if (!snapshot) {
      workspace.showToast("info", "没有可重做的操作");
      return;
    }

    applySnapshot(snapshot);
    workspace.showToast(
      "info",
      redoDepth(state) > 0
        ? `已重做（还可重做 ${redoDepth(state)} 步）`
        : "已重做到最新",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applySnapshot, currentSnapshot]);

  // Ctrl/⌘+Z 撤销、Ctrl+Y（或 Ctrl+Shift+Z）重做。
  // 捕获阶段注册，避免被输入框里的原生撤销/重做抢走。
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key?.toLowerCase();

      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        undo();
        return;
      }
      if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
        redo();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [undo, redo]);

  /**
   * @function 应用一次记录数组变更
   * 选中项改用 uuid 追踪：拖动记录、分组重排后下标都会变，
   * 按 uuid 找回新下标，预览图与属性面板就不会跳到别的记录上。
   * 同时同步空分组位置：分组变空时留在原地，填入记录后清掉空分组锚点。
   * @param nextRecords 新的记录数组
   * @param nextGroups 可选：分组定义也被这次操作改过时直接传入（如拖动分组）
   */
  const applyRecords = useCallback(
    (nextRecords: Record[], nextGroups?: RecordGroup[]) => {
      // 结构性改动（增删/排序/分组）各自成一步，不与打字合并
      pushUndo(false);
      const previousRecords = recordsRef.current;
      const selectedUuid = previousRecords[selectedIndexRef.current]?.uuid;

      setRecords(nextRecords);
      if (nextGroups) {
        setGroups(nextGroups);
      } else {
        setGroups((prevGroups) =>
          syncGroupAnchors(previousRecords, nextRecords, prevGroups),
        );
      }

      if (!selectedUuid) return;
      const nextIndex = nextRecords.findIndex(
        (record) => record.uuid === selectedUuid,
      );
      if (nextIndex >= 0 && nextIndex !== selectedIndexRef.current) {
        setSelectedRecordIndex(nextIndex);
      }
    },
    [pushUndo, setRecords, setSelectedRecordIndex, setGroups],
  );

  const createNewRecord = useCallback(() => {
    console.log("[RecordEditor] createNewRecord 开始执行");

    // 从当前选中的 record 继承视觉上下文（角色立绘、背景、说话人、音频指令），
    // 这样预览图立即显示角色名片与角色立绘，用户再按需修改。
    const currentRecords = recordsRef.current;
    const currentIndex = selectedIndexRef.current;
    const inherit = currentRecords.length > 0 ? currentRecords[currentIndex] : null;

    const inheritedChars = inherit?.chars ? JSON.parse(JSON.stringify(inherit.chars)) : [];
    const inheritedBg = inherit?.bg ? JSON.parse(JSON.stringify(inherit.bg)) : [];
    const inheritedAudioCommands = inherit?.audioCommands
      ? JSON.parse(JSON.stringify(inherit.audioCommands))
      : [];
    const inheritedSpeakerC = inherit?.dialogue?.speakerC
      ? JSON.parse(JSON.stringify(inherit.dialogue.speakerC))
      : [];
    const inheritedTempImages = inherit?.tempImages
      ? JSON.parse(JSON.stringify(inherit.tempImages))
      : [];

    // 摄像机：新记录的**起点**接上一条的终点（有运镜就取终点，没有就取它当前的镜头），
    // 这样连续两条记录之间镜头不会跳。上一条缺失/没有镜头时留空 = 默认位置。
    const inheritedCameraFrame = inherit
      ? cameraKeyframe(inherit.camera, "end")
      : undefined;
    const inheritedCamera =
      inheritedCameraFrame && !isIdentityCamera(inheritedCameraFrame)
        ? inheritedCameraFrame
        : undefined;

    // 在分组里按"+"新增 → 新记录留在同一分组；分组已被解散则按未分组处理
    const inheritGroupId =
      inherit?.groupId &&
      groupsRef.current.some((group) => group.id === inherit.groupId)
        ? inherit.groupId
        : undefined;

    const newRecord: Record = {
      uuid: generateUUID(),
      durationFrames: inherit?.durationFrames ?? 30,
      groupId: inheritGroupId,
      dialogue: {
        text: "",
        location: inherit?.dialogue?.location || "default",
        speakerC: inheritedSpeakerC,
        speakerName: inherit?.dialogue?.speakerName || "",
        faction: inherit?.dialogue?.faction || "",
        align: inherit?.dialogue?.align || DialogueAlign.LEFT,
        // 新记录沿用"全局设置 → 文字显示速度（全局）"，保证"全局"对新建记录同样生效
        speed: normalizeTextSpeed(projectSettingsRef.current?.textSpeed),
        emotion: Emotion.NORMAL,
        // 自由文本（说话人类型）与样式：新建记录沿用上一条的选择，避免每条都要重设
        freeText: inherit?.dialogue?.freeText === true,
        bold: inherit?.dialogue?.bold === true,
        italic: inherit?.dialogue?.italic === true,
        hideUI: inherit?.dialogue?.hideUI !== false,
        freeTextColor: inherit?.dialogue?.freeTextColor || "",
        freeTextFontSize:
          inherit?.dialogue?.freeTextFontSize || DEFAULT_FREE_TEXT_FONT_SIZE,
        freeTextX: inherit?.dialogue?.freeTextX ?? 0,
        freeTextY: inherit?.dialogue?.freeTextY ?? 0,
        // 临时名片的颜色也沿用上一条（手填名字的记录没有 speakerC，颜色只存在这两个字段里）
        tempCardColorText: inherit?.dialogue?.tempCardColorText,
        tempCardColorBg: inherit?.dialogue?.tempCardColorBg,
      },
      bg: inheritedBg,
      chars: inheritedChars,
      tempImages: inheritedTempImages,
      effects: [],
      audioCommands: inheritedAudioCommands,
      // 起点接上一条的终点（见 inheritedCamera 处的注释）
      camera: inheritedCamera,
      isDirty: true,
    };

    console.log("[RecordEditor] 创建新记录，UUID:", newRecord.uuid,
      "| 继承 chars:", inheritedChars.length,
      "| bg:", inheritedBg.length,
      "| audioCommands:", inheritedAudioCommands.length);

    // 分组内新增：插到组内最后一条之后（分组成员在数组里必须连续）；
    // 未分组时沿用原行为，追加到列表末尾
    const insertIndex = newRecordInsertIndex(
      currentRecords,
      inheritGroupId,
      groupsRef.current,
    );
    const newRecords = [
      ...currentRecords.slice(0, insertIndex),
      newRecord,
      ...currentRecords.slice(insertIndex),
    ];

    applyRecords(newRecords);
    setSelectedRecordIndex(insertIndex);
    // 当前记录在折叠的分组里时，展开这个分组，保证新增的记录立刻可见
    if (inheritGroupId) {
      setGroups((prev) =>
        prev.map((group) =>
          group.id === inheritGroupId && group.collapsed
            ? { ...group, collapsed: false }
            : group,
        ),
      );
    }
    console.log(`[RecordEditor] 新记录已添加，当前记录总数: ${newRecords.length}`);
  }, [applyRecords, setSelectedRecordIndex, setGroups]);

  // 工程记录由 App 层持有（useProjectWorkspace 负责首次从后端加载）。
  // 空工程自动补一条空白记录，让用户点完「新建工程」就能直接编辑：
  // - 首次加载完成时工程是空的（第一次启动 / 新建工程后重启）；
  // - 点了「新建工程」，记录刚被清空（见 useProjectWorkspace.newProject）。
  //
  // 记的是"已经为哪一代工程补过"，而不是简单的 true/false：
  // StrictMode 下 effect 会跑两遍、新建工程时"代次 +1"与"清空列表"又在同一轮更新，
  // 用代次既能挡住重复补，又能在下一次新建时重新补一条。
  const autoFilledGenerationRef = useRef<number | null>(null);
  useEffect(() => {
    if (isLoadingProject) return;
    if (!records || records.length > 0) {
      // 已经有内容了：解除标记，下次再变空（新建工程）时可以再补一条
      autoFilledGenerationRef.current = null;
      return;
    }
    if (autoFilledGenerationRef.current === projectGeneration) return;
    autoFilledGenerationRef.current = projectGeneration;
    console.log("[RecordEditor] 工程为空，自动创建第一条记录");
    createNewRecord();
  }, [isLoadingProject, records, createNewRecord, projectGeneration]);

  /**
   * 新建工程 = 换了一份文档：撤销栈与预览选中态都从零开始。
   *
   * <p>撤销栈必须清空：新工程里只有一条刚补的空白记录，栈里如果还留着旧工程那几十步，
   * Ctrl+Z 就会把旧工程的记录一步步撤回到新工程里（而文件关联已经是新工程的），
   * 既没有意义，也容易让人以为"新建工程把上一个工程弄坏了"。
   */
  const appliedGenerationRef = useRef(projectGeneration);
  useEffect(() => {
    if (projectGeneration === appliedGenerationRef.current) return;
    appliedGenerationRef.current = projectGeneration;
    historyRef.current = createHistory();
    setPreviewSelection(null);
    setPropertyFocus(null);
    setPreviewReveal(null);
  }, [projectGeneration]);

  /**
   * @function 更新单条记录
   * 压撤销快照用 `coalesce = true`：连续打字/拖滑杆合并成一步（见 recordHistory.ts）。
   *
   * <p>用 useCallback 固定引用：下面 {@link updateCamera} 与摄像机页签都依赖它，
   * 属性面板每次渲染都换一个新函数会让下游的 effect 反复重挂。
   *
   * <h3>镜头自动跟随说话人（工程级开关）</h3>
   * 记录写回之后顺手判断一次"这是不是移动说话人立绘 / 切换说话人"（见
   * {@link autoFollowSpeaker}）。是的话，按需求重新算镜头位置再一起写回；不是的话原样写回。
   *
   * <p>放在**所有面板共用的写入口**上，而不是各处调用方里：预览拖立绘、立绘页签推滑杆、
   * 文本页签换说话人…都能覆盖到，且只有这一个地方会动镜头，不会两处逻辑打架。
   * 反过来，"手动改镜头"走的是 {@link updateCamera} → `updateRecord(只改了 camera)`，
   * 不满足触发时机，所以**永远不会被自动逻辑覆盖**（手动优先）。
   */
  const updateRecord = useCallback(
    (index: number, updatedRecord: Record) => {
      pushUndo(true);
      const previous = recordsRef.current[index];
      const settings = projectSettingsRef.current;
      const outcome = autoFollowSpeaker({
        record: updatedRecord,
        previous,
        enabled: normalizeCameraFollowSpeaker(settings?.cameraFollowSpeaker),
        plot: plotOf(settings),
        sizeOf: sceneSizeOf,
      });
      const nextRecord = outcome.applied ? outcome.record : updatedRecord;
      // 只在"切换说话人"时打一行日志：拖立绘时每帧都会走到这里，
      // electron-log 的 console 传输是同步写，逐帧打日志会让拖动明显变卡。
      if (outcome.applied && outcome.trigger === "speaker") {
        console.log(
          `[RecordEditor] 镜头自动跟随说话人（切换说话人）→ 镜头 ${Math.round(
            nextRecord.camera?.centerX ?? 0,
          )}, ${Math.round(nextRecord.camera?.centerY ?? 0)} · ${(
            nextRecord.camera?.zoom ?? 1
          ).toFixed(2)}×`,
        );
      }
      setRecords((prev) => {
        const newRecords = [...(prev || [])];
        newRecords[index] = { ...nextRecord, isDirty: true };
        return newRecords;
      });
    },
    [pushUndo, setRecords, sceneSizeOf],
  );

  /**
   * @function 写回当前记录的镜头
   *
   * <p>「摄像机」页签与世界视图（拖动/滚轮/快捷键）都走这里，所以两处改的是同一条记录，
   * 也共用同一条撤销栈（一次拖动 ≈ 1 步，见 updateRecord 的 coalesce）。
   */
  const updateCamera = useCallback(
    (camera: RecordCamera) => {
      const current = recordsRef.current[selectedIndexRef.current];
      if (!current) return;
      updateRecord(selectedIndexRef.current, { ...current, camera });
    },
    [updateRecord],
  );

  /* ===================== 剧情列表多选 → 批量编辑 ===================== */

  /**
   * 剧情列表的多选集合。
   *
   * <p>选中态放在编辑器层而不是列表里：同一份集合有两个消费方——列表（画多选态、决定一次拖几条）
   * 与「文本」「特效」页签的批量面板（决定改哪几条）。点选规则（Ctrl 追加 / Shift 连选 / 跟随当前记录）
   * 都在 {@link useRecordMultiSelect} 里，列表只负责把点击转过去。
   */
  const multiSelection = useRecordMultiSelect(
    records || [],
    selectedRecordIndex,
    setSelectedRecordIndex,
  );
  /** 每次渲染同步一份到 ref：批量写回是事件回调，要读到最新的选中集合 */
  const multiSelectionRef = useRef(multiSelection);
  multiSelectionRef.current = multiSelection;

  /**
   * @function 把一次批量改动写到所有选中的记录上
   *
   * <p>三条约定：
   * 1. **整批只压一次撤销快照**：否则"批量改 30 条"要按 30 次 Ctrl+Z；
   * 2. **没有改动就不压栈**：改写器（见 properties/batchEdit）没改东西时原样返回记录，
   *    这里数不到改动就直接返回 0，不会留下一堆空撤销；
   * 3. **不走"镜头自动跟随说话人"**：那个逻辑按**当前记录**的背景尺寸算构图
   *    （见 {@link autoFollowSpeaker} 的 `sizeOf`），一次改几十条、每条背景都不一样，
   *    拿当前记录去推别人的镜头只会更错，所以批量改说话人时镜头一律不动。
   *
   * @param mutate 逐条改写器
   * @return 真正被改写的记录条数（0 = 一条都没变）
   */
  const applyBatchEdit = useCallback(
    (mutate: RecordMutator): number => {
      const selected = new Set(multiSelectionRef.current.uuids);
      if (selected.size === 0) return 0;

      const current = recordsRef.current;
      let changed = 0;
      const nextRecords = current.map((record) => {
        if (!selected.has(record.uuid)) return record;
        const updated = mutate(record);
        // 改写器"没变化时返回原对象"是整套批量编辑的契约，见 properties/batchEdit
        if (!updated || updated === record) return record;
        changed += 1;
        return { ...updated, isDirty: true };
      });
      if (changed === 0) return 0;

      pushUndo(false);
      setRecords(nextRecords);
      return changed;
    },
    [pushUndo, setRecords],
  );

  /**
   * 批量编辑上下文：选中 **2 条以上**时才有值（1 条 = 原来的单条编辑）。
   *
   * <p>`records` / `indexes` 都按列表顺序给出：面板靠前者算"共同值"与三态，
   * 靠后者判断"选中的记录里有没有第 1 条"（交叉溶解对第一条不生效，要提示）。
   */
  const batchContext = useMemo<BatchEditContext | null>(() => {
    const selected = new Set(multiSelection.uuids);
    if (selected.size < 2) return null;

    const selectedRecords: Record[] = [];
    const indexes: number[] = [];
    (records || []).forEach((record, index) => {
      if (!selected.has(record.uuid)) return;
      selectedRecords.push(record);
      indexes.push(index);
    });
    if (selectedRecords.length < 2) return null;

    return {
      records: selectedRecords,
      indexes,
      apply: applyBatchEdit,
      // 「只编辑当前记录」：把选中集合收成当前这一条，页签就回到单条面板
      exit: () => {
        const uuid = recordsRef.current[selectedIndexRef.current]?.uuid;
        if (uuid) multiSelectionRef.current.selectOnly(uuid);
      },
    };
  }, [multiSelection.uuids, records, applyBatchEdit]);

  /**
   * 摄像机编辑状态（起止帧 / 工具 / 视图缩放 / 播放头）。
   *
   * <p>提到编辑器这一层持有：右侧「摄像机」页签与预览里的世界视图是两个兄弟组件，
   * 必须看到同一份状态，否则"页签里选终点、画布里拖起点"这类错位会反复出现。
   * 记录换人时由 `resetKey`（uuid）把"编辑终点"复位回起点并停播。
   */
  const cameraEditor = useCameraEditor(
    durationRecord?.camera,
    durationRecord?.durationFrames ?? 0,
    updateCamera,
    durationRecord?.uuid,
  );

  /** 当前是不是「摄像机」页签：预览该显示世界视图，而不是后端渲的成片 */
  const cameraTabActive = activePropertyTab === "camera";

  /**
   * 离开「摄像机」页签就停下运镜播放。
   *
   * <p>播放头在编辑器这一层，世界视图卸载后它还会继续空转（每帧 setState 却没人看）；
   * 切回来时也从"编辑中的那一帧"重新开始，而不是停在上一次播完的终点。
   */
  const stopCameraPlayback = cameraEditor.stop;
  useEffect(() => {
    if (!cameraTabActive) stopCameraPlayback();
  }, [cameraTabActive, stopCameraPlayback]);

  /**
   * @function 预览里点中一个元素
   *
   * 三件事一起做：记下选中态（画选中框）→ 切到对应页签 → 下发一次定位请求
   * （属性面板收到后会滚到该条目并闪一下，见 useFocusFlash）。
   * 页签与定位目标的映射集中在 previewTargets.ts，这里只管调用。
   *
   * <p>「摄像机」页签下**只选中不切页签**（见 keepsActiveTabOnSelect）：世界视图是那个页签
   * 的画布，切走会把它卸载掉，正在拖的手势会断在半路。
   */
  const handlePreviewSelect = useCallback(
    (layer: PreviewLayer) => {
      setPreviewSelection(selectionOfLayer(layer));
      if (keepsActiveTabOnSelect(activePropertyTab)) return;
      const target = focusRequestForLayer(layer, Date.now());
      if (!target) return;
      setActivePropertyTab(target.tab);
      setPropertyFocus(target.focus);
    },
    [activePropertyTab, setActivePropertyTab],
  );

  /** 点空白处取消选中：保留页签与面板内容，只去掉选中框 */
  const clearPreviewSelection = useCallback(() => {
    setPreviewSelection(null);
  }, []);

  /**
   * @function 属性面板里点了一张素材卡片（立绘 / 临时素材 / 背景）
   *
   * <p>和 {@link handlePreviewSelect} 相反方向：这里不动页签（用户本来就在那个页签里），
   * 只做两件事——记下预览选中态（预览里画出选中框），并下发一次定位请求，
   * 让预览在"它不在画面里"时自动切到世界视图（见 RecordPreview 的 revealRequest）。
   *
   * <p>选中态与批量删除的勾选态是**两套状态**：这里只改预览，不碰任何页签内部的批量选择。
   */
  const handleVisualCardSelect = useCallback(
    (kind: SceneLayerKind, index: number) => {
      const selection = selectionOfVisual(kind, index);
      setPreviewSelection(selection);
      revealNonceRef.current += 1;
      setPreviewReveal({ key: selection.key, nonce: revealNonceRef.current });
    },
    [],
  );

  /**
   * @function 素材被删除（单条删除与批量删除都走这里）
   *
   * <p>属性面板删除的是**记录里的条目**，下标会整体前移，所以预览选中态必须跟着改：
   * 删掉的正是选中项 → 清空；删的是它前面的若干条 → 下标前移（key 重新拼），
   * 否则选中框会画到"下一张"上。规则见 {@link selectionAfterRemoval}。
   *
   * <p>顺手清掉面板里的一次性高亮：那个下标可能已经不存在了。
   */
  const handleVisualsRemoved = useCallback(
    (kind: SceneLayerKind, removed: number[]) => {
      setPreviewSelection((current) =>
        selectionAfterRemoval(kind, current, removed),
      );
      setPreviewReveal(null);
      setPropertyFocus(null);
    },
    [],
  );

  /* ===================== 预览里拖动元素 ===================== */

  /** 本次拖动的起点（Esc / 指针取消时还原）；null 表示没在拖 */
  const dragStartRef = useRef<{ layer: PreviewLayer; start: DragPoint } | null>(
    null,
  );

  /**
   * @function 开始拖动
   * 压一次撤销快照（整段拖动算一步），并挂起拖拽过程中的压栈。
   */
  const handleElementDragStart = (layer: PreviewLayer, start: DragPoint) => {
    dragStartRef.current = { layer, start };
    pushUndo(false);
    undoSuspendedRef.current = true;
  };

  /**
   * @function 拖动中：把新位置写回记录
   *
   * <p>这里已经是"设计画布像素的绝对位置"，语义差异（立绘是偏移、背景/临时素材是坐标）
   * 由 {@link writeLayerPosition} 统一处理。用 ref 读最新记录，避免闭包里的旧快照。
   */
  const handleElementDragMove = (layer: PreviewLayer, position: DragPoint) => {
    const current = recordsRef.current[selectedIndexRef.current];
    if (!current) return;
    const next = writeLayerPosition(current, layer.kind, layer.index, position);
    if (next) updateRecord(selectedIndexRef.current, next);
  };

  const handleElementDragEnd = () => {
    dragStartRef.current = null;
    undoSuspendedRef.current = false;
  };

  /** Esc / 指针取消：把元素放回拖动起点 */
  const handleElementDragCancel = (layer: PreviewLayer) => {
    const session = dragStartRef.current;
    dragStartRef.current = null;
    undoSuspendedRef.current = false;
    if (!session) return;
    const current = recordsRef.current[selectedIndexRef.current];
    if (!current) return;
    const restored = writeLayerPosition(
      current,
      layer.kind,
      layer.index,
      session.start,
    );
    if (restored) updateRecord(selectedIndexRef.current, restored);
    // 已经手动还原到起点：那次"拖动前"的快照 == 当前状态，弹掉它，
    // 否则下一次 Ctrl+Z 会变成一次空操作。
    historyRef.current = dropLastHistory(historyRef.current);
  };

  /**
   * 切换记录时清掉选中态与定位请求：
   * 否则会留着上一条记录的元素 key，选中框画到别的记录上、面板还停在旧的高亮里。
   */
  const selectedUuid = records?.[selectedRecordIndex]?.uuid;
  useEffect(() => {
    setPreviewSelection(null);
    setPropertyFocus(null);
    // 换记录：上一张卡片下发的定位请求对新记录毫无意义（key 会指到别的元素上）
    setPreviewReveal(null);
  }, [selectedUuid]);

  /**
   * @function 更新项目设置（全局设置 tab 用）
   * 与"设置"页面写入的是同一份 projectSettings，所以两侧互相同步、
   * 也会立刻作用到预览图与导出视频上。
   */
  const handleProjectSettingsChange = useCallback(
    (field: keyof ProjectSettings, value: any) => {
      setProjectSettings((prev) => ({ ...prev, [field]: value }));
    },
    [setProjectSettings],
  );

  // "文本"tab 的"全局设置"链接点进来时，高亮一下全局速度滑块（1.6s 后自动清掉）
  const [focusGlobalTextSpeed, setFocusGlobalTextSpeed] = useState(false);
  const clearGlobalTextSpeedFocus = useCallback(
    () => setFocusGlobalTextSpeed(false),
    [],
  );
  const openGlobalTextSpeed = useCallback(() => {
    setActivePropertyTab("global");
    setFocusGlobalTextSpeed(true);
  }, [setActivePropertyTab]);

  /**
   * @function 修改"文字显示速度（全局）"
   * 除了写进 projectSettings（之后新增的记录用它），还要把这一档速度统一覆盖到
   * 所有已有记录上 —— 这就是"全局"：单条记录在"文本"tab 里调过的速度会被覆盖。
   */
  const handleGlobalTextSpeedChange = useCallback(
    (speed: number) => {
      const normalized = normalizeTextSpeed(speed);
      pushUndo(false);
      setProjectSettings((prev) => ({ ...prev, textSpeed: normalized }));
      setRecords((prev) => withGlobalTextSpeed(prev || [], normalized));
    },
    [pushUndo, setProjectSettings, setRecords],
  );

  /**
   * @function 所有记录的文字速度各自 ±1（全局设置 tab 的「−1 / +1」按钮）
   *
   * <p>与 {@link handleGlobalTextSpeedChange} 刻意区分开：那个是**绝对**改法
   * （把所有记录统一设成某一档），这里是**相对**改法 —— 每条记录在**自己**的档位上加 / 减一档，
   * 互不影响：1 / 3 / 4 → +1 → 2 / 4 / 5，-1 → 1 / 2 / 3（1 已经在下限，保持不动）。</p>
   *
   * <p>全局档位 `projectSettings.textSpeed` 故意**不动**：它只是滑块的取值与新增记录的初始速度，
   * 逐条加减不该悄悄改掉"全局默认值"（否则用户会分不清这两个操作）。</p>
   *
   * <p>一条都没变（全部已经到顶 / 到底）时不压撤销，也不写 records，
   * 只把结果摘要交回给全局设置页写提示条。</p>
   *
   * @param delta 步进方向：+1 / -1
   * @return 本次结果摘要（变了几条 / 几条被边界挡住 / 共几条）
   */
  const handleRecordTextSpeedStep = useCallback(
    (delta: number): RecordTextSpeedStepSummary => {
      const plan = stepRecordTextSpeeds(recordsRef.current, delta);
      if (plan.changed > 0) {
        pushUndo(false);
        setRecords(plan.records);
      }
      return {
        changed: plan.changed,
        clamped: plan.clamped,
        total: plan.total,
      };
    },
    [pushUndo, setRecords],
  );

  /**
   * @function 修改"镜头自动跟随说话人"（工程级开关，控件在「摄像机」页签的「构图辅助」里）
   *
   * <p>只写 projectSettings（与别的全局选项一样随设置持久化，见
   * `loadSettings` / `saveSettings`）。已经排好的镜头不会被追溯修改：开关只在
   * "移动说话人立绘 / 切换说话人"这两个动作发生时被 {@link updateRecord} 读到。
   */
  const handleCameraFollowSpeakerChange = useCallback(
    (enabled: boolean) => {
      setProjectSettings((prev) => ({
        ...prev,
        cameraFollowSpeaker: normalizeCameraFollowSpeaker(enabled),
      }));
    },
    [setProjectSettings],
  );

  /** 当前开关状态（旧工程 / 旧 localStorage 里没有这个字段时按关处理） */
  const cameraFollowSpeaker = normalizeCameraFollowSpeaker(
    projectSettings.cameraFollowSpeaker,
  );

  const deleteRecord = (index: number) => {
    const currentRecords = recordsRef.current;
    if (currentRecords.length <= 1) {
      alert("至少需要保留一条记录");
      return;
    }

    // 删除后选中项可能前移：按 uuid 找回；删的就是当前记录时落到相邻的一条
    const selectedUuid = currentRecords[selectedIndexRef.current]?.uuid;
    const deletingSelected = currentRecords[index]?.uuid === selectedUuid;
    const newRecords = currentRecords.filter((_, i) => i !== index);

    applyRecords(newRecords);
    if (deletingSelected) {
      setSelectedRecordIndex(Math.min(index, newRecords.length - 1));
    }
  };

  /**
   * @function 上移 / 下移一条记录
   * 等同把它拖到相邻记录的前面/后面：跨过分组边界时会加入相邻记录所在的分组
   * （相邻记录未分组则一起移出分组），保证分组成员始终在数组里连续。
   */
  const moveRecord = (index: number, direction: "up" | "down") => {
    const currentRecords = recordsRef.current;
    const record = currentRecords[index];
    const target = neighborMoveTarget(currentRecords, index, direction);
    if (!record || !target) return;

    const nextRecords = moveRecords(
      currentRecords,
      [record.uuid],
      target,
      groupsRef.current,
    );
    if (nextRecords === currentRecords) return;
    applyRecords(nextRecords);
  };

  const duplicateRecord = (index: number) => {
    const currentRecords = recordsRef.current;
    const recordToDuplicate = currentRecords[index];
    if (!recordToDuplicate) return;
    // 复制出来的记录保留分组（插在原记录后面，仍在同一分组块内）
    const newRecord = {
      ...recordToDuplicate,
      uuid: generateUUID(),
      isDirty: true,
    };

    const newRecords = [...currentRecords];
    newRecords.splice(index + 1, 0, newRecord);
    applyRecords(newRecords);
    setSelectedRecordIndex(index + 1);
  };

  /**
   * @function 新建分组
   * 名称先按"分组 N"自动生成；返回新分组对象，列表拿到后立刻进入重命名状态。
   */
  const createGroup = useCallback((): RecordGroup => {
    const group = createRecordGroup(groupsRef.current);
    setGroups((prev) => [...prev, group]);
    return group;
  }, [setGroups]);

  const renameGroup = useCallback(
    (groupId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setGroups((prev) =>
        prev.map((group) =>
          group.id === groupId ? { ...group, name: trimmed } : group,
        ),
      );
    },
    [setGroups],
  );

  const toggleGroup = useCallback(
    (groupId: string) => {
      setGroups((prev) =>
        prev.map((group) =>
          group.id === groupId
            ? { ...group, collapsed: !group.collapsed }
            : group,
        ),
      );
    },
    [setGroups],
  );

  /**
   * @function 解散分组
   * 组内记录保留，只是变成未分组（位置不变，播放顺序也不变）。
   *
   * <p>确认框走应用内的 {@link askConfirm}：Electron 的原生 `window.confirm` 关掉之后
   * 窗口拿不回键盘焦点，回到「对话内容」会发现点不进、打不了字（只能重启）。
   */
  const dissolveGroup = useCallback(
    async (groupId: string) => {
      const group = groupsRef.current.find((item) => item.id === groupId);
      if (!group) return;
      const count = recordsRef.current.filter(
        (record) => record.groupId === groupId,
      ).length;

      if (count > 0) {
        const confirmed = await askConfirm({
          title: "解散分组",
          message: `解散分组「${group.name}」？`,
          detail: `组内 ${count} 条记录会保留并变为未分组。`,
          confirmLabel: "解散",
        });
        if (!confirmed) return;
      }

      const nextGroups = groupsRef.current.filter(
        (item) => item.id !== groupId,
      );
      const nextRecords = recordsRef.current.map((record) =>
        record.groupId === groupId
          ? { ...record, groupId: undefined }
          : record,
      );
      applyRecords(nextRecords, nextGroups);
    },
    [applyRecords],
  );

  /**
   * @function 拖动记录（支持多选后一起拖）
   * 目标可以是某条记录的前/后、某个分组、或列表末尾（移出分组）；
   * 移动时一并处理分组归属，见 recordGroups.moveRecords。
   */
  const handleMoveRecords = useCallback(
    (uuids: string[], target: MoveTarget) => {
      const currentRecords = recordsRef.current;
      const nextRecords = moveRecords(
        currentRecords,
        uuids,
        target,
        groupsRef.current,
      );
      if (nextRecords === currentRecords) return;
      applyRecords(nextRecords);

      // 拖进折叠的分组时自动展开，方便确认结果
      if (target.kind === "group") {
        setGroups((prev) =>
          prev.map((group) =>
            group.id === target.groupId
              ? { ...group, collapsed: false }
              : group,
          ),
        );
      }
    },
    [applyRecords, setGroups],
  );

  /**
   * @function 拖动整个分组（含空分组）
   * 有记录的分组会连记录一起移动；空分组只改显示位置，
   * 具体规则见 recordGroups.moveGroup。
   */
  const handleMoveGroup = useCallback(
    (groupId: string, target: GroupDropTarget) => {
      const currentRecords = recordsRef.current;
      const currentGroups = groupsRef.current;
      const result = moveGroup(currentRecords, currentGroups, groupId, target);
      if (
        result.records === currentRecords &&
        result.groups === currentGroups
      ) {
        return;
      }
      // 记录顺序与分组定义可能同时变化，直接应用 mover 的结果
      applyRecords(result.records, result.groups);
    },
    [applyRecords],
  );

  const generateVideo = async (layerTypes: string[] = ["FULL"], keepTempFiles: boolean = false) => {
    const currentRecords = recordsRef.current;
    if (currentRecords.length === 0) {
      alert("没有可生成的记录");
      return;
    }

    // 传出去的是导出目录（不是文件名）：设置里选的/填的就是文件夹，
    // 目录不存在时由后端创建，视频文件名（项目名称_video_<时间戳>_<分层>.mp4）也由后端生成。
    const outputPath = projectSettings.outputPath?.trim() || "./output";

    try {
      setIsGenerating(true);
      // 异步启动视频生成，立即返回 taskId
      const result = await ApiService.generateVideo(
        currentRecords,
        outputPath,
        projectSettings.videoWidth || 1920,
        projectSettings.videoHeight || 1080,
        30,
        layerTypes,
        keepTempFiles,
        // 项目名称 → 导出视频文件名前缀；剧情类型 → 后端 plot（决定是否叠加立绘/黑边）
        projectSettings.name,
        plotOf(projectSettings),
        // 工程级结尾停留帧数：记录没单独设时用它（记录自己设了的话后端优先用记录的），
        // 它也进片段缓存指纹，所以必须与时长请求里的值是同一个
        projectStayFrames,
      );

      const taskId = result.taskId || result.outputPath; // 兼容旧格式
      if (!taskId) {
        throw new Error("未获取到任务ID");
      }

      setVideoProgress({
        taskId,
        stage: 1,
        current: 0,
        total: currentRecords.length,
        message: "视频生成已启动...",
        percent: 0,
        completed: false,
        error: false,
      });

      // 轮询进度
      const pollInterval = setInterval(async () => {
        try {
          const progress = await ApiService.getVideoProgress(taskId);
          setVideoProgress({
            taskId,
            stage: progress.stage,
            current: progress.current,
            total: progress.total,
            message: progress.message,
            percent: progress.percent,
            completed: progress.completed,
            error: progress.error,
            outputPath: progress.outputPath,
            elapsedMs: progress.elapsedMs,
          });

          if (progress.completed || progress.error) {
            clearInterval(pollInterval);
            setIsGenerating(false);
            if (progress.completed) {
              // 用自定义弹窗展示成功信息：醒目提示素材来源，并提供打开输出文件夹的入口
              setExportSuccess({
                outputPath: progress.outputPath,
                elapsedMs: progress.elapsedMs,
              });
            } else {
              alert(`视频生成失败: ${progress.message}`);
            }
          }
        } catch (err) {
          console.error("查询进度失败:", err);
        }
      }, 1000); // 每秒轮询

      // 安全清理：最多轮询 30 分钟
      setTimeout(() => {
        clearInterval(pollInterval);
        if (isGenerating) {
          setIsGenerating(false);
          setVideoProgress(null);
        }
      }, 30 * 60 * 1000);
    } catch (error) {
      console.error("生成视频失败:", error);
      alert("生成视频失败，请检查控制台日志");
      setIsGenerating(false);
    }
  };

  // Resizing handled by ResizablePanel; removed unused handler to avoid lint warnings.

  const isLoading = isLoadingProject || records === undefined;
  if (isLoading) return <div className="loading">加载中...</div>;

  const currentRecords = records || [];
  const selectedRecord =
    currentRecords[selectedRecordIndex] ||
    (currentRecords.length > 0 ? currentRecords[0] : null);
  if (!selectedRecord) {
    return (
      <div className="record-editor">
        <div className="editor-top">
          <div className="record-list-container">
            <div className="record-list-header">
              <div className="record-list-title">
                <h3>剧情记录</h3>
                <button
                  className="add-record-btn"
                  onClick={createNewRecord}
                  title="添加记录"
                  aria-label="添加记录"
                >
                  +
                </button>
              </div>
            </div>
            <div className="empty-state">
              <p>暂无剧情记录，请点击"+"按钮创建新记录</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const renderPropertyContent = () => {
    switch (activePropertyTab) {
      case "text":
        // 选中 2 条以上 → 批量面板（一次改多条）；否则还是单条记录的表单。
        // key = 选中集合：换一批记录就重挂，输入框的初值（"共同值"）才不会停在上一批的草稿上
        return batchContext ? (
          <BatchTextEditor
            key={batchContext.indexes.join("-")}
            batch={batchContext}
            onOpenGlobalSpeed={openGlobalTextSpeed}
          />
        ) : (
          <TextProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
            videoWidth={projectSettings.videoWidth}
            videoHeight={projectSettings.videoHeight}
            onOpenGlobalSpeed={openGlobalTextSpeed}
            /* 「结尾停留（帧）」留空时显示/生效的默认值（工程级，缺省取自后端 config） */
            defaultStayFrames={projectStayFrames}
            focusRequest={propertyFocus}
          />
        );
      case "characters":
        return (
          <CharactersProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
            videoWidth={projectSettings.videoWidth}
            videoHeight={projectSettings.videoHeight}
            focusRequest={propertyFocus}
            // 点击卡片 → 预览选中 / 定位（与页签内的批量勾选互不影响）
            activeIndex={
              previewSelection?.kind === "character"
                ? previewSelection.index
                : null
            }
            onSelectVisual={(index) =>
              handleVisualCardSelect("character", index)
            }
            onVisualsRemoved={(removed) =>
              handleVisualsRemoved("character", removed)
            }
            // 人格故事模式下立绘不参与渲染 → 动画区置灰（S4 收尾②）
            plot={plotOf(projectSettings)}
            // 关键帧时间轴：播放头 + 点击跳帧 + 轴长按语音/文字时长
            previewFrame={previewFrame}
            onSeekFrame={handleSeekPreview}
            lineFrames={lineFrames}
            // 情绪动画的制作入口在资源管理，这里只给一个跳转
            onOpenAnimationLibrary={onOpenAnimationLibrary}
          />
        );
      case "tempImages":
        return (
          <TempImagesProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
            videoWidth={projectSettings.videoWidth}
            videoHeight={projectSettings.videoHeight}
            focusRequest={propertyFocus}
            activeIndex={
              previewSelection?.kind === "tempImage"
                ? previewSelection.index
                : null
            }
            onSelectVisual={(index) =>
              handleVisualCardSelect("tempImage", index)
            }
            onVisualsRemoved={(removed) =>
              handleVisualsRemoved("tempImage", removed)
            }
            plot={plotOf(projectSettings)}
            previewFrame={previewFrame}
            onSeekFrame={handleSeekPreview}
            lineFrames={lineFrames}
            // 情绪动画的制作入口与「立绘」页签是同一个（资源管理 → 序列帧动画）
            onOpenAnimationLibrary={onOpenAnimationLibrary}
          />
        );
      case "background":
        return (
          <BackgroundProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
            videoWidth={projectSettings.videoWidth}
            videoHeight={projectSettings.videoHeight}
            focusRequest={propertyFocus}
            activeIndex={
              previewSelection?.kind === "background"
                ? previewSelection.index
                : null
            }
            onSelectVisual={(index) =>
              handleVisualCardSelect("background", index)
            }
            onVisualsRemoved={(removed) =>
              handleVisualsRemoved("background", removed)
            }
          />
        );
      case "camera":
        // 镜头控件（起止 / 缓动 / 运镜时长 / 播放 / 复位 / 铺满背景 / 预设 / 拖动工具）；
        // 状态与预览里的世界视图共用同一份（见 useCameraEditor）。
        // 末尾的「构图辅助」是工程级开关「镜头自动跟随说话人」：控件在这里，
        // 但它写的是 projectSettings（作用于整个工程），所以从编辑器层传下去。
        return (
          <CameraProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
            editor={cameraEditor}
            cameraFollowSpeaker={cameraFollowSpeaker}
            onCameraFollowSpeakerChange={handleCameraFollowSpeakerChange}
          />
        );
      case "effects":
        // 与「文本」一样：选中 2 条以上改成批量勾选（三态复选框）
        return batchContext ? (
          <BatchEffectsEditor batch={batchContext} />
        ) : (
          <EffectsProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
          />
        );
      case "audio":
        return (
          <AudioProperties
            selectedRecord={selectedRecord}
            selectedRecordIndex={selectedRecordIndex}
            updateRecord={updateRecord}
          />
        );
      case "global":
        return (
          <GlobalProperties
            projectSettings={projectSettings}
            onChange={handleProjectSettingsChange}
            /* 滑块：绝对改法（所有记录统一设成这一档） */
            onTextSpeedChange={handleGlobalTextSpeedChange}
            /* −1 / +1：相对改法（每条记录各自 ±1，返回摘要给提示条用） */
            onTextSpeedStep={handleRecordTextSpeedStep}
            /* 「结尾停留时长（帧）」没填时用后端 config 的默认值 */
            defaultStayFrames={runtimeDefaults.defaultStayFrames}
            highlightTextSpeed={focusGlobalTextSpeed}
            onHighlightEnd={clearGlobalTextSpeedFocus}
          />
        );
      default:
        return null;
    }
  };

  /**
   * 三块可停靠面板。
   *
   * <p>「预览 / 属性 / 剧情记录」原来靠 ResizablePanel 固定分栏，现在交给 DockLayout：
   * 面板可以拖出成独立窗口、按四边分割停靠、或合并成页签，布局会记在 localStorage。
   *
   * <p>内容元素由这里创建、作为 props 传进 DockLayout；布局变化时 DockLayout 只移动
   * 面板的 host 容器，所以这三块组件的内部状态（滚动位置、选中的页签等）不会丢。
   */
  const dockPanels: DockPanelDefinition[] = [
    {
      id: "preview",
      title: "预览",
      icon: "🖼️",
      content: (
        <RecordPreview
          selectedRecord={selectedRecord}
          videoWidth={projectSettings.videoWidth}
          videoHeight={projectSettings.videoHeight}
          plot={plotOf(projectSettings)}
          records={currentRecords}
          selectedRecordIndex={selectedRecordIndex}
          setSelectedRecordIndex={setSelectedRecordIndex}
          selectedElementKey={previewSelection?.key ?? null}
          onSelectElement={handlePreviewSelect}
          onClearSelection={clearPreviewSelection}
          // 属性面板点卡片 → 定位到预览：画面里看不到就临时切世界视图（见 RecordPreview）
          revealRequest={previewReveal}
          onElementDragStart={handleElementDragStart}
          onElementDragMove={handleElementDragMove}
          onElementDragEnd={handleElementDragEnd}
          onElementDragCancel={handleElementDragCancel}
          refreshToken={previewRefreshToken}
          // 总帧数用上面统一请求到的后端准数（含 stayFrames）；拿不到时预览自己回落近似值
          durationFrames={durationInfo.frames}
          // 同一次请求的分项：预览下方的时长条用它解释时长构成 + 画「台词打完」刻度
          durationBreakdown={durationInfo.breakdown}
          // 预览声音的音量（工程设置）：点 ▶ 会真的放 BGM / 语音 / 音效
          audioMix={previewAudioMix}
          // 关键帧时间轴 ↔ 预览：点轴上的帧 → 渲染该帧；反向把当前帧报给时间轴画播放头
          seekRequest={previewSeek}
          onFrameChange={setPreviewFrame}
          // 预览模式跟着页签走：进「摄像机」页签 = 世界视图（可移镜/拖元素），
          // 其它页签 = 后端渲的成片。镜头与「铺满背景」的控件都在那个页签里，
          // 两边共用 cameraEditor 这一份状态。
          viewMode={cameraTabActive ? "camera" : "effect"}
          cameraEditor={cameraEditor}
        />
      ),
    },
    {
      id: "properties",
      title: "属性",
      icon: "🎛️",
      content: (
        <div className="properties-container">
          <PropertyTabs
            activePropertyTab={activePropertyTab}
            setActivePropertyTab={setActivePropertyTab}
          />
          <div className="property-content">{renderPropertyContent()}</div>
        </div>
      ),
    },
    {
      id: "records",
      title: "剧情记录",
      icon: "📋",
      content: (
        <RecordList
          records={currentRecords}
          groups={groups}
          selectedRecordIndex={selectedRecordIndex}
          multiSelection={multiSelection}
          createNewRecord={createNewRecord}
          onCreateGroup={createGroup}
          onRenameGroup={renameGroup}
          onToggleGroup={toggleGroup}
          onDissolveGroup={dissolveGroup}
          onMoveRecords={handleMoveRecords}
          onMoveGroup={handleMoveGroup}
          generateVideo={generateVideo}
          moveRecord={moveRecord}
          duplicateRecord={duplicateRecord}
          deleteRecord={deleteRecord}
          onNewProject={newProject}
          onSaveProject={saveProject}
          onImportProject={importProject}
          projectFileName={projectFileName}
          isGenerating={isGenerating}
        />
      ),
    },
  ];

  return (
    <div className="record-editor">
      <DockLayout
        panels={dockPanels}
        onNotice={(message) => workspace.showToast("info", message)}
      />

      {isGenerating && videoProgress && (
        <div className="video-progress-bar-container video-progress-overlay">
          <div className="video-progress-bar">
            <div className="progress-header">
              <span className="progress-stage">
                {videoProgress.stage === 1 && "渲染Record视频"}
                {videoProgress.stage === 2 && "连接无声视频"}
                {videoProgress.stage === 3 && "处理音频"}
                {videoProgress.stage === 4 && "合并音视频"}
              </span>
              <span className="progress-percent">{videoProgress.percent}%</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${videoProgress.percent}%` }}
              />
            </div>
            <div className="progress-message">{videoProgress.message}</div>
          </div>
        </div>
      )}

      {exportSuccess && (
        <ExportSuccessDialog
          outputPath={exportSuccess.outputPath}
          elapsedMs={exportSuccess.elapsedMs}
          onClose={() => setExportSuccess(null)}
        />
      )}
    </div>
  );
};

export default RecordEditor;

