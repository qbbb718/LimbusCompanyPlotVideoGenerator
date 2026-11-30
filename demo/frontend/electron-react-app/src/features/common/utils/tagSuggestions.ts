/**
 * @module 标签建议
 *
 * <p>角色标签输入框（{@code TagsSection}）背后的纯逻辑：
 * 「系统里已经有哪些标签」「输入的内容命中了哪些」「能不能新建」。
 *
 * <p>把这些规则从组件里抽出来单独测，是因为它们直接决定用户看到什么：
 * 已选标签必须置灰、输入与已有标签完全一致时不能再新建、超长 / 超数量要给出原因。
 * 组件只负责渲染和键盘事件，规则都在这里。
 */

import { normalizeTagName } from "./tagColor";

/** 单条标签最大长度（按 Unicode 码点计，emoji 算 1 个） */
export const MAX_TAG_LENGTH = 24;

/** 单个角色最多能挂多少个标签（防止把下拉框 / 卡片撑爆） */
export const MAX_TAGS_PER_CHARACTER = 30;

/** 任何带标签的资源（角色；以后背景 / 音频也能复用这套建议逻辑） */
export interface TaggedResource {
  tags?: string[] | null;
}

/**
 * @function 汇总系统里出现过的全部标签
 *
 * <p>规则：去首尾空白、丢弃空串、忽略大小写去重（保留第一次出现的写法）、
 * 最后按名称排序（中文按拼音，`localeCompare` 的 zh 排序）。
 * 排序让下拉框的顺序稳定 —— 同一批数据不管加载顺序如何，看到的列表都一样。
 *
 * @param resources 资源列表（角色数组）；null / 缺 tags 都按"没有标签"处理
 */
export const collectTagNames = (
  resources?: readonly TaggedResource[] | null,
): string[] => {
  const unique = new Map<string, string>();

  for (const resource of resources ?? []) {
    for (const tag of resource?.tags ?? []) {
      if (typeof tag !== "string") continue;
      const trimmed = tag.trim();
      if (!trimmed) continue;
      const key = normalizeTagName(trimmed);
      if (!unique.has(key)) {
        unique.set(key, trimmed);
      }
    }
  }

  return Array.from(unique.values()).sort((left, right) =>
    left.localeCompare(right, "zh-Hans-CN"),
  );
};

/** 下拉列表里的一行：已有标签 + 它是否已经在当前资源上 */
export interface TagMatch {
  /** 标签的展示写法（保留数据库里第一次出现的写法） */
  name: string;
  /** 是否已经在当前资源上（界面置灰 / 不可重复添加） */
  selected: boolean;
}

/** {@link buildTagSuggestions} 的入参 */
export interface TagSuggestionInput {
  /** 系统里已有的全部标签（通常来自 {@link collectTagNames}） */
  allTags?: readonly string[] | null;
  /** 当前资源已经挂上的标签 */
  selectedTags?: readonly string[] | null;
  /** 输入框里的原始内容（含未提交的空白） */
  query?: string | null;
}

/** {@link buildTagSuggestions} 的结果 */
export interface TagSuggestionResult {
  /** 去掉首尾空白后的输入内容（新建标签时用这个值） */
  query: string;
  /** 过滤后的已有标签（包含已选中的，`selected` 标记哪些不能重复添加） */
  matches: TagMatch[];
  /**
   * 与输入完全一致（忽略大小写）的已有标签。
   *
   * <p>可能来自系统标签列表，也可能只存在于当前资源上（历史数据/别处删掉的标签），
   * 后一种情况是 `selected: true` 的合成项，用来提示"已经在当前角色上了"。
   */
  exactMatch: TagMatch | null;
  /** 是否可以创建新标签（false 时看 {@link createBlockedReason}） */
  canCreate: boolean;
  /** 不能创建的原因（可直接展示给用户）；不适用时为 null */
  createBlockedReason: string | null;
}

/** 匹配优先级：完全一致 > 前缀命中 > 包含命中；数字越小越靠前 */
const rankOf = (name: string, queryKey: string): number => {
  const key = normalizeTagName(name);
  if (!queryKey) return 2;
  if (key === queryKey) return 0;
  if (key.startsWith(queryKey)) return 1;
  return 2;
};

/**
 * @function 根据输入计算下拉建议
 *
 * <p>匹配规则：忽略大小写 + 去首尾空白的包含匹配（`includes`），
 * 所以输入 "N" 能命中 "N公司"，输入 "公司" 也能命中；
 * 完全一致 / 前缀命中的排在前面，已选中的排在最后（它们不可点，放前面会挡手）。
 *
 * <p>新建规则：输入为空、与已有标签完全一致、超长、超过数量上限时都不提供"新建"。
 *
 * @param input 见 {@link TagSuggestionInput}
 */
export const buildTagSuggestions = ({
  allTags,
  selectedTags,
  query,
}: TagSuggestionInput): TagSuggestionResult => {
  const rawQuery = query ?? "";
  const trimmedQuery = rawQuery.trim();
  const queryKey = normalizeTagName(trimmedQuery);

  // 当前资源上已有的标签：按 key 去重，保留第一处写法
  const selectedByKey = new Map<string, string>();
  for (const tag of selectedTags ?? []) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const key = normalizeTagName(trimmed);
    if (!selectedByKey.has(key)) {
      selectedByKey.set(key, trimmed);
    }
  }

  // 已有标签也按 key 去重：两个角色上的标签可能只差大小写 / 空格
  const existingByKey = new Map<string, string>();
  for (const tag of allTags ?? []) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const key = normalizeTagName(trimmed);
    if (!existingByKey.has(key)) {
      existingByKey.set(key, trimmed);
    }
  }

  const matches: TagMatch[] = [];
  // 用 forEach 而不是 for...of Map.entries()：本项目的 tsconfig 目标较低（es5），
  // 直接迭代 Map 需要 downlevelIteration，换成 forEach 不需要改编译配置
  existingByKey.forEach((name, key) => {
    if (queryKey && !key.includes(queryKey)) return;
    matches.push({ name, selected: selectedByKey.has(key) });
  });

  matches.sort((left, right) => {
    const rankDiff = rankOf(left.name, queryKey) - rankOf(right.name, queryKey);
    if (rankDiff !== 0) return rankDiff;
    // 未选中的排在前面：已选中的项不可点，放前面只会让用户白按几次方向键
    if (left.selected !== right.selected) return left.selected ? 1 : -1;
    return left.name.localeCompare(right.name, "zh-Hans-CN");
  });

  // 完全一致：先找系统标签列表，再找"只挂在当前资源上"的历史标签
  let exactMatch =
    matches.find((match) => normalizeTagName(match.name) === queryKey) ?? null;
  if (!exactMatch && queryKey && selectedByKey.has(queryKey)) {
    exactMatch = { name: selectedByKey.get(queryKey) as string, selected: true };
  }

  let canCreate = false;
  let createBlockedReason: string | null = null;

  if (trimmedQuery) {
    if (exactMatch) {
      // 已有同名标签：引导用户直接选用，而不是造一个只差大小写 / 空格的新标签
      canCreate = false;
    } else if (Array.from(trimmedQuery).length > MAX_TAG_LENGTH) {
      canCreate = false;
      createBlockedReason = `标签名最多 ${MAX_TAG_LENGTH} 个字符`;
    } else if (selectedByKey.size >= MAX_TAGS_PER_CHARACTER) {
      canCreate = false;
      createBlockedReason = `每个角色最多 ${MAX_TAGS_PER_CHARACTER} 个标签`;
    } else {
      canCreate = true;
    }
  }

  return {
    query: trimmedQuery,
    matches,
    exactMatch,
    canCreate,
    createBlockedReason,
  };
};
