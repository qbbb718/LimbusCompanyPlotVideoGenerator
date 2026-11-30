import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { MyCharacter } from "@types";
import TagChip from "@features/common/components/TagChip";
import {
  MAX_TAGS_PER_CHARACTER,
  MAX_TAG_LENGTH,
  buildTagSuggestions,
} from "@features/common/utils/tagSuggestions";
import { getTagColor, normalizeTagName } from "@features/common/utils/tagColor";

interface TagsSectionProps {
  character: MyCharacter;
  onCharacterUpdate: (character: MyCharacter) => void;
  /**
   * 系统中所有已存在的标签（通常由 {@code collectTagNames(全部角色)} 汇总）。
   *
   * <p>刻意从上层传入而不是组件内发请求：角色列表在进入资源管理页时已经加载好，
   * 标签候选直接从中汇总即可 —— 打开下拉不会产生任何网络请求，也就不存在
   * "打字太快把后端打爆"的问题；输入筛选仍然做了防抖，理由见下面的 effect。
   */
  existingTags?: string[];
}

/**
 * 输入筛选的防抖时长（毫秒）。
 *
 * <p>候选标签完全来自内存（见上），这里防抖不是为了减少请求，而是避免一次
 * 批量输入把可能上百条的候选列表反复重排 / 重渲染。150ms 低于人的可感知延迟，
 * 又足以把连续按键合并成一次计算。
 */
export const TAG_FILTER_DEBOUNCE_MS = 150;

/** 下拉里的一行：已有标签，或"创建新标签" */
type TagDropdownOption =
  | { kind: "existing"; name: string; selected: boolean }
  | { kind: "create"; name: string };

/**
 * @component 角色标签编辑区
 *
 * <p>交互对齐需求里的"标签选择器"：
 * <ul>
 *   <li><b>聚焦且为空</b>：下拉展示系统中全部已有标签，点击即添加；</li>
 *   <li><b>已选中</b>：仍显示在下拉里但置灰（`aria-disabled`），点击只提示、不重复添加；</li>
 *   <li><b>有输入</b>：忽略大小写做包含匹配（完全一致 / 前缀命中排前面）；</li>
 *   <li><b>完全一致</b>：提示"该标签已存在"，不再提供新建；</li>
 *   <li><b>无匹配</b>：提供"创建新标签「xxx」"；</li>
 *   <li><b>键盘</b>：↑↓ 选择、Enter 确认、Esc 关闭、Tab 离开自动收起；</li>
 *   <li><b>空状态</b>：系统里一个标签都没有时给出可操作的提示，而不是空面板。</li>
 * </ul>
 *
 * <p>注意：这里只改本地编辑状态。真正的持久化发生在弹窗右上角「保存」
 * （POST/PUT /api/characters），保存失败会在弹窗顶部就地显示后端返回的原因。
 */
const TagsSection: React.FC<TagsSectionProps> = ({
  character,
  onCharacterUpdate,
  existingTags = [],
}) => {
  // 输入框的原始值（含用户还没提交的空白）
  const [input, setInput] = useState("");
  // 防抖后的筛选词：下拉列表按它过滤
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState(false);
  // 键盘高亮项。-1 表示"没有高亮"（刚聚焦、还没按方向键时）
  const [activeIndex, setActiveIndex] = useState(-1);
  // 就地提示（重复添加 / 超长 / 超数量）。不用 alert：alert 会抢焦点，
  // 关掉之后输入框就"打不了字"了。
  const [notice, setNotice] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // 多个 id 由 useId 派生，避免将来同页出现第二个标签编辑器时 id 撞车
  const idPrefix = useId();
  const inputId = `${idPrefix}-tag-input`;
  const listId = `${idPrefix}-tag-list`;

  const selectedTags = useMemo(() => character.tags ?? [], [character.tags]);

  /**
   * 防抖：输入变化 150ms 后才影响筛选结果。
   *
   * <p>清空输入时立即生效（不等待）：用户点进空输入框应该马上看到全部已有标签，
   * 而不是先闪一下上次的过滤结果。
   */
  useEffect(() => {
    if (!input.trim()) {
      setFilter("");
      return;
    }
    const timer = window.setTimeout(() => {
      setFilter(input);
    }, TAG_FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [input]);

  const suggestion = useMemo(
    () =>
      buildTagSuggestions({
        allTags: existingTags,
        selectedTags,
        query: filter,
      }),
    [existingTags, selectedTags, filter],
  );

  /** 下拉里要渲染的行：已有标签在前，"创建新标签"固定在最后 */
  const options: TagDropdownOption[] = useMemo(() => {
    const rows: TagDropdownOption[] = suggestion.matches.map((match) => ({
      kind: "existing",
      name: match.name,
      selected: match.selected,
    }));
    if (suggestion.canCreate) {
      rows.push({ kind: "create", name: suggestion.query });
    }
    return rows;
  }, [suggestion]);

  // 候选变少时把高亮夹回有效范围：否则方向键 / 回车会指向一个不存在的下标
  useEffect(() => {
    setActiveIndex((previous) => {
      if (options.length === 0) return -1;
      if (previous < 0) return previous;
      return Math.min(previous, options.length - 1);
    });
  }, [options.length]);

  // 点击组件外部关闭下拉（与 CharacterSelect 的手感一致）
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open]);

  /**
   * @function 添加一个标签
   *
   * <p>校验顺序与提示文案：
   * 已有同名（忽略大小写）→ "已经在当前角色上了"；
   * 超过数量 / 长度 → 说明具体限制；
   * 通过 → 追加到列表末尾，清空输入并保持下拉打开，方便连续添加。
   *
   * @param raw 要添加的标签（可能是从下拉里选的已有标签，也可能是新输入的名字）
   */
  const addTag = (raw: string) => {
    const value = raw.trim();
    if (!value) return;

    const current = character.tags ?? [];
    const key = normalizeTagName(value);
    if (current.some((tag) => normalizeTagName(tag) === key)) {
      setNotice(`「${value}」已经在当前角色上了，不能重复添加`);
      return;
    }
    if (current.length >= MAX_TAGS_PER_CHARACTER) {
      setNotice(`每个角色最多 ${MAX_TAGS_PER_CHARACTER} 个标签`);
      return;
    }
    if (Array.from(value).length > MAX_TAG_LENGTH) {
      setNotice(`标签名最多 ${MAX_TAG_LENGTH} 个字符`);
      return;
    }

    onCharacterUpdate({ ...character, tags: [...current, value] });
    setInput("");
    setFilter("");
    setNotice(null);
    setOpen(true);
    // 焦点留在输入框：连续添加下一个标签时不用再点一次
    inputRef.current?.focus();
  };

  /** @function 删除当前角色上的某个标签（只改本地状态，点「保存」才落库） */
  const removeTag = (tagToRemove: string) => {
    onCharacterUpdate({
      ...character,
      tags: (character.tags ?? []).filter((tag) => tag !== tagToRemove),
    });
  };

  /** @function 选中下拉中的某一行（含"创建新标签"） */
  const selectOption = (index: number) => {
    const option = options[index];
    if (!option) return;
    if (option.kind === "create") {
      addTag(option.name);
      return;
    }
    if (option.selected) {
      setNotice(`「${option.name}」已经在当前角色上了，不能重复添加`);
      return;
    }
    addTag(option.name);
  };

  /**
   * @function 提交一份"建议结果"（回车 / 点「添加」共用的决策）
   *
   * <p>顺序：与已有标签完全一致 → 直接选用（已在当前角色上则提示）；
   * 可以新建 → 新建；被长度 / 数量限制 → 显示原因。
   */
  const commitSuggestion = (
    target: ReturnType<typeof buildTagSuggestions>,
  ) => {
    if (!target.query) return;
    if (target.exactMatch) {
      if (target.exactMatch.selected) {
        setNotice(
          `「${target.exactMatch.name}」已经在当前角色上了，不能重复添加`,
        );
      } else {
        addTag(target.exactMatch.name);
      }
      return;
    }
    if (target.canCreate) {
      addTag(target.query);
      return;
    }
    if (target.createBlockedReason) {
      setNotice(target.createBlockedReason);
    }
  };

  /**
   * @function 提交输入框里的文字（回车 / 点「添加」）
   *
   * <p>关键点：<b>按输入框当前内容决策，而不是按防抖后的列表</b>。
   * 手快的用户可能打完字 50ms 内就按回车，此时下拉还停在上一轮筛选结果上；
   * 若去用那个列表的高亮项，就会"明明想新建 X，结果加了列表第一项"。
   * 所以输入与筛选词不一致时，直接用当前输入重新算一次建议并提交；
   * 只有两者一致（防抖已完成）时才使用键盘高亮项。
   */
  const commitTypedQuery = () => {
    const typedQuery = input.trim();
    if (!typedQuery) {
      // 空输入：回车只确认下拉里的高亮项，不凭空造标签
      if (activeIndex >= 0) {
        selectOption(activeIndex);
      }
      return;
    }

    const filterUpToDate =
      normalizeTagName(typedQuery) === normalizeTagName(suggestion.query);
    if (!filterUpToDate) {
      commitSuggestion(
        buildTagSuggestions({
          allTags: existingTags,
          selectedTags,
          query: input,
        }),
      );
      return;
    }

    if (activeIndex >= 0 && options[activeIndex]) {
      selectOption(activeIndex);
      return;
    }
    commitSuggestion(suggestion);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(options.length > 0 ? 0 : -1);
          return;
        }
        if (options.length > 0) {
          setActiveIndex((previous) =>
            previous < 0 ? 0 : (previous + 1) % options.length,
          );
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(options.length > 0 ? options.length - 1 : -1);
          return;
        }
        if (options.length > 0) {
          setActiveIndex((previous) =>
            previous < 0
              ? options.length - 1
              : (previous - 1 + options.length) % options.length,
          );
        }
        break;
      case "Enter":
        event.preventDefault();
        if (!open) {
          setOpen(true);
          return;
        }
        commitTypedQuery();
        break;
      case "Escape":
        // Esc 只收下拉，不清空已输入内容（用户可能只是想先看看列表）
        if (open) {
          event.preventDefault();
          setOpen(false);
          setActiveIndex(-1);
        }
        break;
      case "Tab":
        // 不拦默认行为：焦点照常离开，下拉顺手收起
        setOpen(false);
        break;
      default:
        break;
    }
  };

  /** 下拉为空时的说明文案（分"系统没标签"和"输入没匹配"两种情况） */
  const emptyHint = suggestion.query
    ? suggestion.exactMatch?.selected
      ? "该标签已添加到当前角色。"
      : suggestion.exactMatch
        ? "该标签已存在，直接选择即可。"
        : suggestion.createBlockedReason ?? "没有匹配的已有标签。"
    : existingTags.length === 0
      ? "系统里还没有任何标签：输入文字后按回车即可创建第一个标签。"
      : "没有匹配的已有标签。";

  const exactMatchSelected =
    !!suggestion.exactMatch && suggestion.exactMatch.selected;

  return (
    <div className="tags-section">
      <label htmlFor={inputId}>角色标签</label>

      {/* 已添加的标签：圆角块 + 稳定配色 + 删除按钮 */}
      <div className="tags-container">
        {selectedTags.length === 0 ? (
          <span className="tags-empty">还没有标签</span>
        ) : (
          selectedTags.map((tag) => (
            <TagChip key={tag} tag={tag} onRemove={removeTag} />
          ))
        )}
      </div>

      <div className="tag-combobox" ref={rootRef}>
        <div className="tag-input-container">
          <input
            id={inputId}
            ref={inputRef}
            type="text"
            className="tag-input"
            // combobox 语义：输入框自己拥有焦点，活动项通过 aria-activedescendant 指出去，
            // 这样方向键不会把焦点搬进列表、Esc 后也不用抢回焦点
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={
              open && activeIndex >= 0
                ? `${idPrefix}-tag-option-${activeIndex}`
                : undefined
            }
            placeholder="输入标签，或从已有标签中选择"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setOpen(true);
              // 输入一变化就把高亮落在第一条匹配上：打完字直接回车即可
              setActiveIndex(0);
              setNotice(null);
            }}
            onFocus={() => {
              setOpen(true);
              // 只是聚焦、还没打字：不高亮任何项，避免误按回车加错标签
              if (!input.trim()) {
                setActiveIndex(-1);
              }
            }}
            onKeyDown={handleKeyDown}
          />
          <button
            type="button"
            className="tag-add-button"
            onClick={() => {
              setOpen(true);
              commitTypedQuery();
            }}
          >
            添加
          </button>
        </div>

        {open && (
          <div className="tag-dropdown">
            {options.length > 0 ? (
              <div
                id={listId}
                role="listbox"
                aria-label="已有标签"
                className="tag-option-list"
              >
                {options.map((option, index) => {
                  const isActive = index === activeIndex;
                  const isSelected =
                    option.kind === "existing" && option.selected;
                  return (
                    <button
                      // 创建项与已有标签用不同的 key 前缀，避免标签刚好叫"__create__"时撞车
                      key={
                        option.kind === "create"
                          ? "__create__"
                          : `existing:${option.name}`
                      }
                      id={`${idPrefix}-tag-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      aria-disabled={isSelected || undefined}
                      // 选项不进 Tab 序：Tab 应该直接离开整个下拉（见 handleKeyDown）
                      tabIndex={-1}
                      className={`tag-option${
                        isActive ? " tag-option--active" : ""
                      }${isSelected ? " tag-option--selected" : ""}${
                        option.kind === "create" ? " tag-option--create" : ""
                      }`}
                      // 按下时不要抢走输入框焦点：焦点留在 input 上，
                      // 点完一项还能继续用键盘挑选（下拉滚动条不受影响）
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectOption(index)}
                    >
                      {option.kind === "create" ? (
                        <>
                          <span className="tag-option-create-icon">＋</span>
                          <span className="tag-option-label">
                            创建新标签「{option.name}」
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            className="tag-option-dot"
                            // 与标签块同一套哈希配色：下拉里的圆点就是添加后的颜色
                            style={{
                              backgroundColor: getTagColor(option.name).background,
                              borderColor: getTagColor(option.name).text,
                            }}
                            aria-hidden="true"
                          />
                          <span className="tag-option-label">{option.name}</span>
                          {isSelected && (
                            <span className="tag-option-check">已添加</span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="tag-dropdown-empty">{emptyHint}</div>
            )}

            {/* 提示条：完全一致 / 已在当前角色 / 超长等。
                下拉为空时 emptyHint 里已经写了原因，这里不重复一遍 */}
            {suggestion.exactMatch && (
              <div className="tag-dropdown-note" role="status">
                {exactMatchSelected
                  ? `「${suggestion.exactMatch.name}」已经在当前角色上了，不能重复添加`
                  : "该标签已存在，直接选择即可（不会新建重复标签）"}
              </div>
            )}
            {!suggestion.exactMatch &&
              suggestion.createBlockedReason &&
              options.length > 0 && (
                <div className="tag-dropdown-note tag-dropdown-note--warn">
                  {suggestion.createBlockedReason}
                </div>
              )}
            {suggestion.query && suggestion.matches.length === 0 && suggestion.canCreate && (
              <div className="tag-dropdown-note">
                没有匹配的已有标签，可按回车创建「{suggestion.query}」。
              </div>
            )}
          </div>
        )}
      </div>

      {/* 重复添加等操作反馈：就地显示，输入框保持焦点 */}
      {notice && (
        <p className="tag-notice" role="alert">
          <span>{notice}</span>
          <button
            type="button"
            className="tag-notice-close"
            aria-label="关闭提示"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </p>
      )}

      <p className="crop-hint-text">
        搜索角色时标签可作筛选条件
      </p>
    </div>
  );
};

export default TagsSection;
