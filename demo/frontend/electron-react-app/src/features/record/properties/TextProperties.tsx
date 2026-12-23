import React, { useState, useEffect, useRef } from "react";
import { HexColorPicker } from "react-colorful";
import {
  Record,
  MyCharacter,
  CharacterRef,
  Dialogue,
  DEFAULT_FREE_TEXT_COLOR,
  DEFAULT_FREE_TEXT_FONT_SIZE,
  DEFAULT_NAME_CARD_BG_COLOR,
  DEFAULT_NAME_CARD_TEXT_COLOR,
} from "@types";
import ApiService from "@services/ApiService";
import { AppConfig } from "@features/common/config/appConfig";
import {
  HexColorInput,
  ScreenColorPickerButton,
} from "@features/common/components/ColorPickerControls";
import {
  DEFAULT_NAME_CARD_COLORS,
  NameCardColors,
  normalizeNameCardColor,
  resolveNameCardColors,
  tempCardColorsFromSpeaker,
} from "../nameCardColors";
import {
  DEFAULT_STAY_FRAMES,
  STAY_FRAMES_MAX,
  STAY_FRAMES_MIN,
  TEXT_SPEED_MAX,
  TEXT_SPEED_MIN,
  TEXT_SPEED_STEP,
  normalizeOptionalStayFrames,
  normalizeTextSpeed,
} from "@features/common/utils/projectSettings";
import CharacterSelect, {
  CharacterSelectOption,
} from "./CharacterSelect";
import { dialogueTextStats } from "../utils";
import { PROPERTY_FOCUS_FLASH_MS } from "../preview/useFocusFlash";
import type { PropertyFocusRequest, TextFocusField } from "../preview/previewTargets";
import "../RecordEditor.css";
import "./TextProperties.css";

interface TextPropertiesProps {
  selectedRecord: Record;
  selectedRecordIndex: number;
  updateRecord: (index: number, updatedRecord: Record) => void;
  /** 设置页选的输出视频宽度（文字位置滑杆的显示基准）；缺省时回退到设计画布宽度 */
  videoWidth?: number;
  /** 设置页选的输出视频高度 */
  videoHeight?: number;
  /**
   * "显示速度"旁的"全局设置"链接：切到"全局设置"tab 并定位到
   * "文字显示速度（全局）"滑块（不传时不渲染该链接）。
   */
  onOpenGlobalSpeed?: () => void;
  /**
   * 本条记录没有单独设置「结尾停留」时，实际会用到的帧数
   * （= 工程级设置，缺省取自后端 config 的 `defaultStayFrames`）。
   * 只用于输入框的占位与说明文字，不写回记录。
   */
  defaultStayFrames?: number;
  /**
   * 从预览里点中「对话框 / 角色名片 / 地点牌」后下发的定位请求：
   * 按 `field` 滚到「对话内容 / 说话人 / 场景」并闪一下。
   */
  focusRequest?: PropertyFocusRequest | null;
}

/**
 * 说话人下拉框里"自由文本"类型的哨兵值。
 * 角色 ID 都是后端生成的 UUID，不会与这个值冲突。
 */
const FREE_TEXT_SPEAKER = "__FREE_TEXT__";

/**
 * "手动输入"说话人（输入框里的自定义名字）的哨兵值：
 * 只用于让下拉框显示 fallback 文本，不会出现在选项列表里。
 */
const MANUAL_SPEAKER = "__MANUAL__";

/** 自由文本模式下显示在记录列表里的说话人名字（说话人本身不上屏） */
const FREE_TEXT_LABEL = "自由文本";

/** 旁白说话人的名字（与后端 Dialogue.DEFAULT_NARRATOR 保持一致） */
const NARRATOR_NAME = "旁白";

/** 颜色选择器只接受 #RGB / #RRGGBB，其它格式（如 8 位带透明度）回退到默认色显示 */
const PICKER_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** 设计画布尺寸（与后端 ProjectConfig.VIDEO_WIDTH / VIDEO_HEIGHT 一致） */
const CANVAS_WIDTH = AppConfig.designCanvas.width;
const CANVAS_HEIGHT = AppConfig.designCanvas.height;

/** 自由文本字号范围（设计画布像素） */
const FREE_TEXT_FONT_SIZE_MIN = 8;
const FREE_TEXT_FONT_SIZE_MAX = 200;

/** 名片颜色两个通道：文字 / 背景 */
type NameCardColorChannel = "text" | "bg";

/** 「快速配色」下拉里"默认颜色"选项的 value（角色 ID 不会与它冲突） */
const DEFAULT_COLOR_PRESET = "__DEFAULT_COLOR__";

/**
 * @component 单个名片颜色的取色器（色块 + 十六进制 + 吸管 + 色板）
 *
 * <p>「说话人」手动改名的文字框旁有**两个**这样的取色器（文字颜色 / 背景颜色），
 * 交互与「自由文本」的文字颜色、资源管理里的角色名片颜色保持一致。
 * 拖动色板时立即写回记录（预览有防抖、撤销会合并），不另存草稿。
 */
const NameCardColorField: React.FC<{
  label: string;
  color: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onChange: (color: string) => void;
  onReset: () => void;
}> = ({ label, color, open, onToggle, onClose, onChange, onReset }) => (
  <div className="text-card-color-row">
    <span className="text-color-label">{label}</span>
    <button
      type="button"
      className="text-color-swatch"
      style={{ backgroundColor: color }}
      title={`打开${label}面板`}
      aria-label={`打开${label}面板`}
      onClick={onToggle}
    />
    <HexColorInput
      className="text-color-hex"
      value={color}
      onCommit={onChange}
      ariaLabel={`${label}的十六进制编码`}
      title="输入十六进制颜色，如 #FF8800（支持 #RGB / #RRGGBB）"
    />
    <ScreenColorPickerButton
      onPicked={onChange}
      title={`屏幕取色：吸取屏幕上任意位置的颜色作为${label}（包括软件窗口以外）`}
    />
    {open && (
      <div className="text-color-popover text-card-color-popover">
        <HexColorPicker color={color} onChange={onChange} />
        <div className="text-color-actions">
          <button type="button" onClick={onReset}>
            恢复默认
          </button>
          <button type="button" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    )}
  </div>
);

const TextProperties: React.FC<TextPropertiesProps> = ({
  selectedRecord,
  selectedRecordIndex,
  updateRecord,
  videoWidth,
  videoHeight,
  onOpenGlobalSpeed,
  defaultStayFrames = DEFAULT_STAY_FRAMES,
  focusRequest,
}) => {
  const [characters, setCharacters] = useState<MyCharacter[]>([]);
  const [showColorPicker, setShowColorPicker] = useState(false);
  // 说话人名片（临时名片）当前打开的是哪个颜色的面板：null = 都收起
  const [cardColorPicker, setCardColorPicker] =
    useState<NameCardColorChannel | null>(null);
  // 「快速配色」下拉是否展开
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  // 取色器里正在挑的颜色：拖动时只更新本地草稿，点"完成"/点面板外部才写回记录，
  // 避免拖动过程中不断触发预览图重新渲染。
  const [colorDraft, setColorDraft] = useState<string | null>(null);
  // 位置数值框的输入草稿：允许输入 "-" 这类中间状态，避免受控输入把负号吞掉
  const [freeTextXInput, setFreeTextXInput] = useState<string | null>(null);
  const [freeTextYInput, setFreeTextYInput] = useState<string | null>(null);
  // 字号数值框的输入草稿（允许暂时为空，避免输入过程被强制回填）
  const [freeTextFontSizeInput, setFreeTextFontSizeInput] = useState<
    string | null
  >(null);
  // "结尾停留（帧）"输入框草稿：允许暂时为空（= 跟随全局），避免输入过程被强制回填
  const [stayFramesInput, setStayFramesInput] = useState<string | null>(null);

  const colorControlRef = useRef<HTMLDivElement | null>(null);
  const commitColorRef = useRef<() => void>(() => {});
  // 名片颜色区（两个取色器 + 快速配色）：点击它以外的地方收起色板
  const nameCardColorsRef = useRef<HTMLDivElement | null>(null);
  // 快速配色下拉的根节点：点击它以外的地方收起菜单
  const cardColorPresetRef = useRef<HTMLDivElement | null>(null);

  /* ===== 从预览点选 UI 元素后的定位（说话人 / 对话内容 / 场景）===== */
  const speakerBlockRef = useRef<HTMLDivElement | null>(null);
  const dialogueBlockRef = useRef<HTMLDivElement | null>(null);
  const locationBlockRef = useRef<HTMLDivElement | null>(null);
  const [flashingField, setFlashingField] = useState<TextFocusField | null>(null);

  useEffect(() => {
    if (!focusRequest || focusRequest.kind !== "text") return;
    const field: TextFocusField = focusRequest.field ?? "dialogue";
    const target =
      field === "speaker"
        ? speakerBlockRef.current
        : field === "location"
          ? locationBlockRef.current
          : dialogueBlockRef.current;
    target?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });

    setFlashingField(field);
    const timer = window.setTimeout(
      () => setFlashingField(null),
      PROPERTY_FOCUS_FLASH_MS,
    );
    return () => window.clearTimeout(timer);
  }, [focusRequest]);

  /** 该字段是否正在闪烁（从预览跳转过来时闪一下，与其它面板同一套视觉） */
  const flashClass = (field: TextFocusField) =>
    flashingField === field ? " property-focus-flash" : "";

  useEffect(() => {
    ApiService.getCharacters()
      .then(setCharacters)
      .catch(() => setCharacters([]));
  }, []);

  const dialogue = selectedRecord.dialogue;
  const isFreeText = dialogue.freeText === true;
  const currentSpeaker = dialogue.speakerC?.[0];
  // 对话内容支持换行：提示里显示当前行数 / 字数（去掉末尾空白后再数，与后端保存口径一致）
  const dialogueStats = dialogueTextStats(dialogue.text);

  // 本条记录自己的「结尾停留帧数」：null = 没有单独设置（跟随全局设置）
  const stayFramesOverride = normalizeOptionalStayFrames(selectedRecord.stayFrames);

  // 旁白：说话人不上屏（即使 speakerC 里残留角色），也不显示阵营与说话人名字输入框。
  // 判断必须与后端 Dialogue.isNarrator() 一致（按 speakerName），不能只看 speakerC。
  const isNarrator =
    !isFreeText &&
    (dialogue.speakerName === NARRATOR_NAME ||
      (!dialogue.speakerName && !currentSpeaker));

  // ===== 文字位置：记录里存设计画布像素，界面按当前输出分辨率显示 =====
  const uiWidth = videoWidth && videoWidth > 0 ? videoWidth : CANVAS_WIDTH;
  const uiHeight = videoHeight && videoHeight > 0 ? videoHeight : CANVAS_HEIGHT;
  const toUiX = (designX: number) =>
    Math.round((designX * uiWidth) / CANVAS_WIDTH);
  const toUiY = (designY: number) =>
    Math.round((designY * uiHeight) / CANVAS_HEIGHT);
  const toDesignX = (uiX: number) =>
    Math.round((uiX * CANVAS_WIDTH) / uiWidth);
  const toDesignY = (uiY: number) =>
    Math.round((uiY * CANVAS_HEIGHT) / uiHeight);

  const freeTextX = dialogue.freeTextX ?? 0;
  const freeTextY = dialogue.freeTextY ?? 0;
  const freeTextUiX = toUiX(freeTextX);
  const freeTextUiY = toUiY(freeTextY);
  // 自由文本字号：记录里存设计画布像素；<=0/未填时用默认字号（与旁白一致）
  const freeTextFontSize =
    dialogue.freeTextFontSize && dialogue.freeTextFontSize > 0
      ? dialogue.freeTextFontSize
      : DEFAULT_FREE_TEXT_FONT_SIZE;

  // 切换记录 / 切换说话人类型时关闭取色器、清空位置与字号输入草稿
  useEffect(() => {
    setShowColorPicker(false);
    setColorDraft(null);
    setCardColorPicker(null);
    setPresetMenuOpen(false);
    setFreeTextXInput(null);
    setFreeTextYInput(null);
    setFreeTextFontSizeInput(null);
    setStayFramesInput(null);
  }, [selectedRecordIndex, isFreeText, isNarrator]);

  // 点击名片颜色区以外的区域：收起色板（颜色本身已即时写回，无需提交草稿）
  useEffect(() => {
    if (!cardColorPicker) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        nameCardColorsRef.current &&
        !nameCardColorsRef.current.contains(event.target as Node)
      ) {
        setCardColorPicker(null);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [cardColorPicker]);

  // 点击「快速配色」下拉以外的区域 / 按 Esc：收起菜单
  useEffect(() => {
    if (!presetMenuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        cardColorPresetRef.current &&
        !cardColorPresetRef.current.contains(event.target as Node)
      ) {
        setPresetMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPresetMenuOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [presetMenuOpen]);

  // 点击取色器面板以外的区域：提交颜色更改并自动关闭
  useEffect(() => {
    if (!showColorPicker) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        colorControlRef.current &&
        !colorControlRef.current.contains(event.target as Node)
      ) {
        commitColorRef.current();
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [showColorPicker]);

  // 自由文本的实际文字颜色：空/非法时用默认色（与旁白一致）
  const freeTextColor = PICKER_COLOR_PATTERN.test(dialogue.freeTextColor || "")
    ? (dialogue.freeTextColor as string)
    : DEFAULT_FREE_TEXT_COLOR;
  // 取色器显示的颜色（拖动中的草稿优先）
  const displayColor = colorDraft || freeTextColor;

  const updateDialogue = (
    field: keyof typeof selectedRecord.dialogue,
    value: any,
  ) => {
    const updatedDialogue = { ...selectedRecord.dialogue, [field]: value };
    // 手动编辑 speakerName 或 faction 时清除 speakerC，
    // 让后端根据 Dialogue 的 speakerName/faction 生成临时名片。
    // 清空前把原角色名片的颜色抄给临时名片：改名只该改名字，颜色应保持角色原本的设置，
    // 不能因为 speakerC 被清空就回退成「默认颜色」（见 tempCardColorsFromSpeaker）。
    if (field === "speakerName" || field === "faction") {
      Object.assign(
        updatedDialogue,
        tempCardColorsFromSpeaker(selectedRecord.dialogue),
      );
      updatedDialogue.speakerC = [];
      console.log(
        `[TextProperties] 手动更改 ${field}="${value}"，已清除 speakerC 并保留名片颜色 → 后端将使用临时名片`,
      );
    }
    const updatedRecord = {
      ...selectedRecord,
      dialogue: updatedDialogue,
    };
    console.log(
      `[TextProperties] updateDialogue: ${field}=${value}`,
      `speakerC.length=${updatedDialogue.speakerC?.length ?? 0}`,
    );
    updateRecord(selectedRecordIndex, updatedRecord);
  };

  /** 一次性修改多个 Dialogue 字段（切换说话人类型 / 文本样式时用） */
  const updateDialogueFields = (updates: Partial<Dialogue>) => {
    const updatedRecord = {
      ...selectedRecord,
      dialogue: { ...selectedRecord.dialogue, ...updates },
    };
    console.log("[TextProperties] updateDialogueFields:", updates);
    updateRecord(selectedRecordIndex, updatedRecord);
  };

  /**
   * @function 修改本条记录说话人名片（文字 / 背景）的颜色
   *
   * <p>写到哪里取决于这张名片现在由谁渲染（必须与后端 addUILayers 的分支一致）：
   * - 说话人仍是角色资源（`speakerC[0]` 存在）：改记录里的角色引用快照（`colorText / colorBg`），
   *   只影响这条记录，不会改资源库里的角色；
   * - 说话人是手填名字的临时名片（`speakerC` 为空）：改 `tempCardColorText / tempCardColorBg`。
   *
   * <p>两种写法都只写当前记录；之后手填名字清空 `speakerC` 时，
   * {@link tempCardColorsFromSpeaker} 会把这里的颜色抄给临时名片。
   */
  const applyNameCardColors = (patch: Partial<NameCardColors>) => {
    if (patch.colorText === undefined && patch.colorBg === undefined) return;

    // 统一收敛成大写 #RRGGBB，保证界面显示、工程文件与后端解析三方一致
    const colorText =
      patch.colorText !== undefined
        ? normalizeNameCardColor(patch.colorText, DEFAULT_NAME_CARD_TEXT_COLOR)
        : undefined;
    const colorBg =
      patch.colorBg !== undefined
        ? normalizeNameCardColor(patch.colorBg, DEFAULT_NAME_CARD_BG_COLOR)
        : undefined;

    const speaker = selectedRecord.dialogue.speakerC?.[0];
    if (speaker) {
      const updatedSpeaker: CharacterRef = {
        ...speaker,
        ...(colorText !== undefined ? { colorText } : {}),
        ...(colorBg !== undefined ? { colorBg } : {}),
      };
      updateDialogueFields({
        speakerC: [
          updatedSpeaker,
          ...selectedRecord.dialogue.speakerC.slice(1),
        ],
      });
      return;
    }

    const updates: Partial<Dialogue> = {};
    if (colorText !== undefined) updates.tempCardColorText = colorText;
    if (colorBg !== undefined) updates.tempCardColorBg = colorBg;
    updateDialogueFields(updates);
  };

  /** 关闭取色器并丢弃未提交的颜色草稿 */
  const closeColorPicker = () => {
    setShowColorPicker(false);
    setColorDraft(null);
  };

  /** 把取色器里挑好的颜色写回记录 */
  const commitColorPicker = () => {
    if (colorDraft && colorDraft !== dialogue.freeTextColor) {
      updateDialogue("freeTextColor", colorDraft);
    }
    closeColorPicker();
  };
  // 供"点击面板外部"的 document 监听器调用，保证拿到最新的 commit 逻辑
  useEffect(() => {
    commitColorRef.current = commitColorPicker;
  });

  /**
   * @function 立即应用一个自由文字颜色
   * 十六进制输入框与吸管取色都走这里：不经过 colorDraft 草稿，
   * 因为这两个操作本身就是"确定的最终值"，用户不需要再点一次"完成"。
   */
  const applyFreeTextColor = (color: string) => {
    setColorDraft(null);
    updateDialogue("freeTextColor", color);
  };

  const handleCharacterSelect = (characterID: string) => {
    if (!characterID) return;
    const chara = characters.find((c) => c.characterID === characterID);
    if (!chara) return;

    const ref: CharacterRef = {
      characterID: chara.characterID,
      characterName: chara.characterName,
      height: chara.height,
      faction: chara.faction,
      colorBg: chara.colorBg,
      colorText: chara.colorText,
    };

    console.log(
      `[TextProperties] 下拉选择角色: ${chara.characterName} (${chara.characterID})`,
      `faction=${chara.faction}, speakerC=[${ref.characterName}]`,
    );

    const updatedRecord = {
      ...selectedRecord,
      dialogue: {
        ...selectedRecord.dialogue,
        // 选回角色时退出自由文本模式
        freeText: false,
        speakerName: chara.characterName,
        faction: chara.faction,
        speakerC: [ref],
        // 角色名片的颜色跟角色资源走：清掉之前临时名片留下的自定义颜色
        tempCardColorText: undefined,
        tempCardColorBg: undefined,
      },
    };
    updateRecord(selectedRecordIndex, updatedRecord);
  };

  /**
   * 说话人下拉框切换：
   * - 旁白：说话人不上屏（不渲染角色名/阵营名片），也不显示阵营与说话人名字输入框
   * - 自由文本：说话人不上屏，对话内容以旁白字体/字号显示；可调样式、颜色与位置
   * - 具体角色：回到原有"角色名片"逻辑
   */
  const handleSpeakerSelect = (value: string) => {
    if (value === FREE_TEXT_SPEAKER) {
      console.log("[TextProperties] 说话人类型切换为自由文本");
      updateDialogueFields({
        freeText: true,
        // 自由文本没有角色名片，清掉说话人引用与临时名片颜色
        speakerC: [],
        tempCardColorText: undefined,
        tempCardColorBg: undefined,
        speakerName: FREE_TEXT_LABEL,
        // 隐藏UI默认勾选；加粗/斜体/颜色/位置保留用户之前的选择
        bold: dialogue.bold === true,
        italic: dialogue.italic === true,
        hideUI: dialogue.hideUI !== false,
        freeTextColor: dialogue.freeTextColor || DEFAULT_FREE_TEXT_COLOR,
        freeTextFontSize:
          dialogue.freeTextFontSize || DEFAULT_FREE_TEXT_FONT_SIZE,
        freeTextX: dialogue.freeTextX ?? 0,
        freeTextY: dialogue.freeTextY ?? 0,
      });
      return;
    }

    if (value) {
      handleCharacterSelect(value);
      return;
    }

    // 旁白：说话人固定为旁白，清掉角色引用（后端据此不渲染说话人名片）
    updateDialogueFields({
      freeText: false,
      speakerC: [],
      tempCardColorText: undefined,
      tempCardColorBg: undefined,
      speakerName: NARRATOR_NAME,
    });
  };

  // 说话人下拉选项：旁白 / 自由文本 / 角色（角色项带默认立绘小头像）。
  // 角色多时列表要翻很久，所以菜单里带检索：名字之外，阵营与标签也参与匹配
  // （`searchKeywords` 就是"名字以外"的来源）。
  const speakerOptions: CharacterSelectOption[] = [
    { value: "", label: "旁白", badge: "旁" },
    { value: FREE_TEXT_SPEAKER, label: "自由文本", badge: "文" },
    ...characters.map((chara, index) => ({
      value: chara.characterID,
      label: chara.characterName,
      avatarCharacter: chara,
      dividerBefore: index === 0,
      searchKeywords: [chara.faction ?? "", ...(chara.tags ?? [])],
    })),
  ];

  // 当前值：自由文本 / 旁白 / 角色 ID；手动输入的自定义名字用 fallback 显示
  const speakerValue = isFreeText
    ? FREE_TEXT_SPEAKER
    : isNarrator
      ? ""
      : currentSpeaker?.characterID ||
        (dialogue.speakerName ? MANUAL_SPEAKER : "");
  const speakerFallbackLabel = dialogue.speakerName || "未命名";

  /**
   * 本条记录说话人名片当前生效的颜色。
   *
   * <p>用户没有手动改过颜色时，它显示的就是当前角色名片的颜色（`speakerC[0]` 的快照）；
   * 手填名字后 `speakerC` 为空，读的是临时名片的颜色字段（由改名时从原角色抄过来），
   * 只有两边都没有时才回退到「默认颜色」。所以改名不会让颜色突然变回默认色。
   */
  const nameCardColors = resolveNameCardColors(dialogue);

  /** 「快速配色」里的角色颜色组合（顺序与素材库一致；旧数据缺颜色时按默认色显示） */
  const cardColorPresets = characters.map((chara) => ({
    key: `char:${chara.characterID}`,
    label: chara.characterName || "未命名",
    colors: {
      colorText: normalizeNameCardColor(
        chara.colorText,
        DEFAULT_NAME_CARD_TEXT_COLOR,
      ),
      colorBg: normalizeNameCardColor(chara.colorBg, DEFAULT_NAME_CARD_BG_COLOR),
    } as NameCardColors,
  }));

  const isSameCardColors = (a: NameCardColors, b: NameCardColors) =>
    a.colorText === b.colorText && a.colorBg === b.colorBg;

  /** 下拉当前选中哪一项：默认色优先，其次匹配到的角色组合，都不匹配 = 自定义颜色 */
  const defaultCardColorActive = isSameCardColors(
    nameCardColors,
    DEFAULT_NAME_CARD_COLORS,
  );
  const matchedCardColorPreset = defaultCardColorActive
    ? undefined
    : cardColorPresets.find((preset) =>
        isSameCardColors(preset.colors, nameCardColors),
      );
  const activeCardColorPreset = defaultCardColorActive
    ? DEFAULT_COLOR_PRESET
    : matchedCardColorPreset?.key ?? "";
  const activeCardColorPresetLabel = defaultCardColorActive
    ? "默认颜色"
    : matchedCardColorPreset?.label ?? "自定义颜色";

  /** 选择「快速配色」：一次写回文字 + 背景两个颜色，并收起色板 / 菜单 */
  const handleCardColorPresetChange = (value: string) => {
    setPresetMenuOpen(false);
    setCardColorPicker(null);
    if (value === DEFAULT_COLOR_PRESET) {
      applyNameCardColors(DEFAULT_NAME_CARD_COLORS);
      return;
    }
    const preset = cardColorPresets.find((item) => item.key === value);
    if (preset) applyNameCardColors(preset.colors);
  };

  /** 位置复位：把偏移改回 0（画面中心） */
  const resetFreeTextPosition = (axis: "x" | "y") => {
    if (axis === "x") {
      setFreeTextXInput(null);
    } else {
      setFreeTextYInput(null);
    }
    updateDialogue(axis === "x" ? "freeTextX" : "freeTextY", 0);
  };

  /** 位置输入框：允许负号等中间输入，能解析成数字时立即写回 */
  const handlePositionInput = (axis: "x" | "y", raw: string) => {
    if (axis === "x") {
      setFreeTextXInput(raw);
    } else {
      setFreeTextYInput(raw);
    }
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      updateDialogue(
        axis === "x" ? "freeTextX" : "freeTextY",
        axis === "x" ? toDesignX(parsed) : toDesignY(parsed),
      );
    }
  };

  const handlePositionSlider = (axis: "x" | "y", raw: string) => {
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    if (axis === "x") {
      setFreeTextXInput(null);
    } else {
      setFreeTextYInput(null);
    }
    updateDialogue(
      axis === "x" ? "freeTextX" : "freeTextY",
      axis === "x" ? toDesignX(parsed) : toDesignY(parsed),
    );
  };

  /** 字号输入框：允许暂时为空/中间状态，能解析成正数时立即写回 */
  const handleFontSizeInput = (raw: string) => {
    setFreeTextFontSizeInput(raw);
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      updateDialogue("freeTextFontSize", parsed);
    }
  };

  /**
   * 结尾停留（本条记录）输入框。
   *
   * <p>能解析成帧数就立即写回记录（预览时长会跟着变）；清空 = 去掉本条记录的覆盖值，
   * 改回跟随「全局设置」。中间态（"-" / 只输入了符号）先不改记录，保留草稿。
   * 写的是 {@code record.stayFrames}（不是 dialogue），后端按"记录自己的 > 工程级"解析。
   */
  const handleStayFramesInput = (raw: string) => {
    setStayFramesInput(raw);
    if (raw.trim() === "") {
      updateRecord(selectedRecordIndex, { ...selectedRecord, stayFrames: undefined });
      return;
    }
    const parsed = normalizeOptionalStayFrames(raw);
    if (parsed === null) return;
    updateRecord(selectedRecordIndex, { ...selectedRecord, stayFrames: parsed });
  };

  /** 去掉本条记录的「结尾停留」覆盖值：改回跟随「全局设置」 */
  const clearStayFramesOverride = () => {
    setStayFramesInput(null);
    updateRecord(selectedRecordIndex, { ...selectedRecord, stayFrames: undefined });
  };

  const handleFontSizeSlider = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    setFreeTextFontSizeInput(null);
    updateDialogue("freeTextFontSize", parsed);
  };

  return (
    <div className="text-properties">
      {/*
        说话人 + 阵营 / 文本样式。
        这两块用面板自己的 .text-field，**不套全局 .form-group**：那套类名同时被
        「设置」页用着（`.form-group` 在 Settings.css 里是"90px 标签 + 横排"），
        借过来会被对方的规则改成居中错位的布局，窄面板下还会互相挤压（见 TextProperties.css 顶部说明）。
      */}
      <div className="text-row">
        <div
          ref={speakerBlockRef}
          className={"text-field" + flashClass("speaker")}
        >
          <label>说话人</label>
          <CharacterSelect
            value={speakerValue}
            options={speakerOptions}
            onChange={handleSpeakerSelect}
            fallbackLabel={speakerFallbackLabel}
            ariaLabel="说话人"
            searchable
            searchPlaceholder="搜索角色名 / 阵营 / 标签…"
          />
          {!isFreeText && !isNarrator && (
            <>
              <input
                type="text"
                value={dialogue.speakerName}
                onChange={(e) => updateDialogue("speakerName", e.target.value)}
                placeholder="或手动输入名字（临时名片）"
                aria-label="说话人名称"
              />
              {/*
                临时名片 / 本条记录名牌的颜色：两个取色器紧挨着手动改名输入框。
                没有手动改过时显示当前角色名片的颜色；手填名字清空 speakerC 时
                会把这套颜色抄给临时名片（见 updateDialogue），不会掉回默认色。
              */}
              <div className="text-name-card-colors" ref={nameCardColorsRef}>
                <div className="text-name-card-preset" ref={cardColorPresetRef}>
                  <span className="text-color-label">名片配色</span>
                  <div className="text-card-color-preset">
                    <button
                      type="button"
                      className="text-card-color-preset-trigger"
                      aria-haspopup="menu"
                      aria-expanded={presetMenuOpen}
                      aria-label="选择名片颜色组合"
                      title="快速选择已有角色资源的颜色组合，或恢复默认颜色"
                      onClick={() => setPresetMenuOpen((open) => !open)}
                    >
                      <span className="text-card-color-preset-label">
                        {activeCardColorPresetLabel}
                      </span>
                      <span
                        className="text-card-color-pair"
                        aria-hidden="true"
                      >
                        <span
                          style={{ backgroundColor: nameCardColors.colorText }}
                        />
                        <span
                          style={{ backgroundColor: nameCardColors.colorBg }}
                        />
                      </span>
                      <span
                        className="character-select-arrow"
                        aria-hidden="true"
                      >
                        ▾
                      </span>
                    </button>
                    {presetMenuOpen && (
                      <div
                        className="text-card-color-preset-menu"
                        role="menu"
                        aria-label="名片颜色组合"
                      >
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={defaultCardColorActive}
                          className={
                            "text-card-color-preset-item" +
                            (defaultCardColorActive ? " selected" : "")
                          }
                          title="恢复默认颜色组合"
                          onClick={() =>
                            handleCardColorPresetChange(DEFAULT_COLOR_PRESET)
                          }
                        >
                          <span
                            className="text-card-color-pair"
                            aria-hidden="true"
                          >
                            <span
                              style={{
                                backgroundColor: DEFAULT_NAME_CARD_TEXT_COLOR,
                              }}
                            />
                            <span
                              style={{
                                backgroundColor: DEFAULT_NAME_CARD_BG_COLOR,
                              }}
                            />
                          </span>
                          <span className="text-card-color-preset-item-text">
                            <span className="text-card-color-preset-item-name">
                              默认颜色
                            </span>
                            <span className="text-card-color-preset-item-hex">
                              文字 {DEFAULT_NAME_CARD_TEXT_COLOR} / 背景{" "}
                              {DEFAULT_NAME_CARD_BG_COLOR}
                            </span>
                          </span>
                        </button>
                        {cardColorPresets.map((preset) => {
                          const selected =
                            activeCardColorPreset === preset.key;
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              className={
                                "text-card-color-preset-item" +
                                (selected ? " selected" : "")
                              }
                              title={`使用「${preset.label}」的颜色组合`}
                              onClick={() =>
                                handleCardColorPresetChange(preset.key)
                              }
                            >
                              <span
                                className="text-card-color-pair"
                                aria-hidden="true"
                              >
                                <span
                                  style={{
                                    backgroundColor: preset.colors.colorText,
                                  }}
                                />
                                <span
                                  style={{
                                    backgroundColor: preset.colors.colorBg,
                                  }}
                                />
                              </span>
                              <span className="text-card-color-preset-item-text">
                                <span className="text-card-color-preset-item-name">
                                  {preset.label}
                                </span>
                                <span className="text-card-color-preset-item-hex">
                                  文字 {preset.colors.colorText} / 背景{" "}
                                  {preset.colors.colorBg}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <NameCardColorField
                  label="名片文字颜色"
                  color={nameCardColors.colorText}
                  open={cardColorPicker === "text"}
                  onToggle={() =>
                    setCardColorPicker((current) =>
                      current === "text" ? null : "text",
                    )
                  }
                  onClose={() => setCardColorPicker(null)}
                  onChange={(color) =>
                    applyNameCardColors({ colorText: color })
                  }
                  onReset={() => {
                    applyNameCardColors({
                      colorText: DEFAULT_NAME_CARD_TEXT_COLOR,
                    });
                    setCardColorPicker(null);
                  }}
                />
                <NameCardColorField
                  label="名片背景颜色"
                  color={nameCardColors.colorBg}
                  open={cardColorPicker === "bg"}
                  onToggle={() =>
                    setCardColorPicker((current) =>
                      current === "bg" ? null : "bg",
                    )
                  }
                  onClose={() => setCardColorPicker(null)}
                  onChange={(color) => applyNameCardColors({ colorBg: color })}
                  onReset={() => {
                    applyNameCardColors({
                      colorBg: DEFAULT_NAME_CARD_BG_COLOR,
                    });
                    setCardColorPicker(null);
                  }}
                />

              </div>
            </>
          )}
          {isFreeText && (
            <p className="text-hint">以旁白字体显示；样式、颜色、位置在下方调。</p>
          )}
        </div>

        {!isNarrator && (
          <div className="text-field">
            {isFreeText ? (
              <>
                <label>文本样式</label>
                <div className="text-check-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={dialogue.bold === true}
                      onChange={(e) => updateDialogue("bold", e.target.checked)}
                    />
                    加粗
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={dialogue.italic === true}
                      onChange={(e) =>
                        updateDialogue("italic", e.target.checked)
                      }
                    />
                    斜体
                  </label>
                  <label title="勾选后不渲染对话框、说话人名片与地点牌">
                    <input
                      type="checkbox"
                      checked={dialogue.hideUI !== false}
                      onChange={(e) =>
                        updateDialogue("hideUI", e.target.checked)
                      }
                    />
                    隐藏UI
                  </label>
                </div>

                {/* 文字颜色：色块打开取色器，右侧可直接填十六进制或吸管取色 */}
                <div className="text-color" ref={colorControlRef}>
                  <div className="text-color-row">
                    <span className="text-color-label">颜色</span>
                    <button
                      type="button"
                      className="text-color-swatch"
                      style={{ backgroundColor: displayColor }}
                      title="打开颜色面板"
                      aria-label="打开颜色面板"
                      onClick={() => {
                        if (showColorPicker) {
                          commitColorPicker();
                        } else {
                          setShowColorPicker(true);
                        }
                      }}
                    />
                    <HexColorInput
                      className="text-color-hex"
                      value={displayColor}
                      onCommit={applyFreeTextColor}
                      ariaLabel="文字颜色的十六进制编码"
                      title="输入十六进制颜色，如 #FF8800（支持 #RGB / #RRGGBB）"
                    />
                    <ScreenColorPickerButton
                      onPicked={applyFreeTextColor}
                      title="屏幕取色：吸取屏幕上任意位置的颜色（包括软件窗口以外）"
                    />
                  </div>
                  {showColorPicker && (
                    <div className="text-color-popover">
                      <HexColorPicker
                        color={displayColor}
                        onChange={(color) => setColorDraft(color)}
                      />
                      <div className="text-color-actions">
                        <button
                          type="button"
                          onClick={() => {
                            updateDialogue(
                              "freeTextColor",
                              DEFAULT_FREE_TEXT_COLOR,
                            );
                            closeColorPicker();
                          }}
                        >
                          恢复默认
                        </button>
                        <button type="button" onClick={commitColorPicker}>
                          完成
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <label>阵营</label>
                <input
                  type="text"
                  value={dialogue.faction}
                  onChange={(e) => updateDialogue("faction", e.target.value)}
                />
              </>
            )}
          </div>
        )}
      </div>

      <div
        ref={dialogueBlockRef}
        className={"text-field" + flashClass("dialogue")}
      >
        <label>对话内容</label>
        {/* 台词支持换行：Enter 换行，预览图与成片都会按换行分段（后端 TextLineBreaker 排版）。
            所以这里原样写回 text，不做 trim / 替换 —— 换行是有效内容。 */}
        <textarea
          value={dialogue.text}
          onChange={(e) => updateDialogue("text", e.target.value)}
          rows={4}
          aria-label="对话内容"
          placeholder="输入台词；按 Enter 换行"
        />
        <p className="text-hint">
          支持换行：Enter 换行，预览与成片按换行分段
          {dialogueStats.chars > 0 &&
            `（共 ${dialogueStats.lines} 行 / ${dialogueStats.chars} 字）`}
        </p>
      </div>

      {isFreeText && (
        <div className="text-row">
          {/* 字号 */}
          <div className="text-field">
            <div className="text-field-head">
              <label>文字字号</label>
            </div>
            <div className="text-axis-row">
              <input
                type="number"
                className="text-axis-input"
                min={FREE_TEXT_FONT_SIZE_MIN}
                max={FREE_TEXT_FONT_SIZE_MAX}
                value={freeTextFontSizeInput ?? String(freeTextFontSize)}
                onChange={(e) => handleFontSizeInput(e.target.value)}
                onBlur={() => setFreeTextFontSizeInput(null)}
                aria-label="文字字号"
              />
              <input
                type="range"
                className="text-slider"
                min={FREE_TEXT_FONT_SIZE_MIN}
                max={FREE_TEXT_FONT_SIZE_MAX}
                step={1}
                value={freeTextFontSize}
                aria-label="文字字号滑块"
                onChange={(e) => handleFontSizeSlider(e.target.value)}
              />
            </div>
            <p className="text-hint">
              设计画布像素（1080p），默认 {DEFAULT_FREE_TEXT_FONT_SIZE}
            </p>
          </div>

          {/* 位置 */}
          <div className="text-field">
            <div className="text-field-head">
              <label>文字位置</label>
              <span className="text-field-note">以画面中心为原点</span>
            </div>
            <div className="text-axis-row">
              <span className="text-axis-label">X</span>
              <input
                type="number"
                className="text-axis-input"
                value={freeTextXInput ?? String(freeTextUiX)}
                onChange={(e) => handlePositionInput("x", e.target.value)}
                onBlur={() => setFreeTextXInput(null)}
                aria-label="文字位置 X"
              />
              <input
                type="range"
                className="text-slider"
                min={-Math.round(uiWidth / 2)}
                max={Math.round(uiWidth / 2)}
                value={freeTextUiX}
                aria-label="文字位置 X 滑块"
                onChange={(e) => handlePositionSlider("x", e.target.value)}
              />
              <button
                type="button"
                className="text-axis-reset"
                title="X 坐标归零（回到画面水平中心）"
                aria-label="X 坐标归零"
                onClick={() => resetFreeTextPosition("x")}
              >
                ↺
              </button>
            </div>
            <div className="text-axis-row">
              <span className="text-axis-label">Y</span>
              <input
                type="number"
                className="text-axis-input"
                value={freeTextYInput ?? String(freeTextUiY)}
                onChange={(e) => handlePositionInput("y", e.target.value)}
                onBlur={() => setFreeTextYInput(null)}
                aria-label="文字位置 Y"
              />
              <input
                type="range"
                className="text-slider"
                min={-Math.round(uiHeight / 2)}
                max={Math.round(uiHeight / 2)}
                value={freeTextUiY}
                aria-label="文字位置 Y 滑块"
                onChange={(e) => handlePositionSlider("y", e.target.value)}
              />
              <button
                type="button"
                className="text-axis-reset"
                title="Y 坐标归零（回到画面垂直中心）"
                aria-label="Y 坐标归零"
                onClick={() => resetFreeTextPosition("y")}
              >
                ↺
              </button>
            </div>
          </div>
        </div>
      )}

      {/*
        「场景 / 显示速度 / 结尾停留」放同一行：都是"这条记录多长、长什么样"的短字段，
        宽面板并排（一行看完），窄面板自动退成一列。
      */}
      <div className="text-row">
        <div
          ref={locationBlockRef}
          className={"text-field" + flashClass("location")}
        >
          <label>场景</label>
          <input
            type="text"
            value={dialogue.location}
            onChange={(e) => updateDialogue("location", e.target.value)}
            aria-label="场景"
          />
        </div>
        <div className="text-field">
          <label htmlFor="text-speed">显示速度</label>
          <div className="text-slider-row">
            <input
              id="text-speed"
              type="range"
              className="text-slider"
              min={TEXT_SPEED_MIN}
              max={TEXT_SPEED_MAX}
              step={TEXT_SPEED_STEP}
              value={normalizeTextSpeed(dialogue.speed)}
              aria-label="文字显示速度"
              onChange={(e) =>
                updateDialogue("speed", normalizeTextSpeed(e.target.value))
              }
            />
            <span className="text-field-value">
              {normalizeTextSpeed(dialogue.speed)}
            </span>
          </div>
          {onOpenGlobalSpeed && (
            <button
              type="button"
              className="text-link"
              onClick={onOpenGlobalSpeed}
              title="前往“全局设置”统一修改所有文本的显示速度"
            >
              ⚙️ 全局显示速度设置
            </button>
          )}
        </div>

        {/*
          结尾停留（本条记录）：紧挨着"显示速度"，因为两者一起决定这条记录"看起来多长"。
          留空 = 不覆盖，跟随「全局设置 → 结尾停留时长」（它的默认值来自后端 config）。
        */}
        <div className="text-field">
          <div className="text-field-head">
            <label htmlFor="text-stay-frames">结尾停留（帧）</label>
            {stayFramesOverride !== null && (
              <button
                type="button"
                className="text-link"
                onClick={clearStayFramesOverride}
                title={`去掉本条记录的单独设置，改回跟随“全局设置”（当前 ${defaultStayFrames} 帧）`}
              >
                ↺ 跟随全局
              </button>
            )}
          </div>
          <input
            id="text-stay-frames"
            type="number"
            className="text-number-input"
            min={STAY_FRAMES_MIN}
            max={STAY_FRAMES_MAX}
            step={1}
            value={
              stayFramesInput ??
              (stayFramesOverride === null ? "" : String(stayFramesOverride))
            }
            placeholder={String(defaultStayFrames)}
            onChange={(e) => handleStayFramesInput(e.target.value)}
            onBlur={() => setStayFramesInput(null)}
            aria-label="结尾停留帧数"
            title="语音与动画播完后，本条再多停这么多帧（30fps，75 帧 = 2.5 秒）"
          />
          <p className="text-hint">
            {stayFramesOverride === null
              ? `留空 = 跟随全局设置（${defaultStayFrames} 帧）。`
              : `只对本条记录生效：多停 ${stayFramesOverride} 帧（全局是 ${defaultStayFrames} 帧）。`}
          </p>
        </div>
      </div>
    </div>
  );
};

export default TextProperties;
