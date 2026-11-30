import {
  MAX_TAGS_PER_CHARACTER,
  MAX_TAG_LENGTH,
  buildTagSuggestions,
  collectTagNames,
} from "./tagSuggestions";

/**
 * 标签建议逻辑的单测。
 *
 * <p>这些规则直接决定下拉里出现什么、回车会做什么，所以逐条钉住：
 * 全量展示、忽略大小写的模糊匹配、完全一致时不许新建、已选置灰、超限原因。
 */
describe("标签建议", () => {
  describe("collectTagNames", () => {
    test("汇总所有资源的标签：去空白、忽略大小写去重、保留首次写法", () => {
      const tags = collectTagNames([
        { tags: [" 主角 ", "N公司"] },
        { tags: ["主角", "n公司", "", "   "] },
        { tags: null },
        {},
        { tags: ["反派"] },
      ]);

      expect(tags).toContain("主角");
      expect(tags).toContain("N公司");
      expect(tags).toContain("反派");
      // "主角" / "n公司" 只是大小写 / 空格不同的重复项，不应重复出现
      expect(tags).toHaveLength(3);
    });

    test("排序稳定（按中文拼音），与资源加载顺序无关", () => {
      const first = collectTagNames([{ tags: ["反派", "主角", "N公司"] }]);
      const second = collectTagNames([{ tags: ["N公司", "反派", "主角"] }]);
      expect(first).toEqual(second);
    });

    test("没有资源 / tags 缺失时返回空数组", () => {
      expect(collectTagNames(undefined)).toEqual([]);
      expect(collectTagNames(null)).toEqual([]);
      expect(collectTagNames([{}])).toEqual([]);
    });
  });

  describe("buildTagSuggestions", () => {
    const allTags = ["主角", "反派", "N公司", "图书馆", "主营"];

    test("无输入时展示全部已有标签，并把已添加的标记为 selected", () => {
      const result = buildTagSuggestions({
        allTags,
        selectedTags: ["反派"],
        query: "",
      });

      expect(result.matches).toHaveLength(allTags.length);
      expect(result.exactMatch).toBeNull();
      expect(result.canCreate).toBe(false);
      expect(
        result.matches.find((match) => match.name === "反派")?.selected,
      ).toBe(true);
      expect(
        result.matches.find((match) => match.name === "主角")?.selected,
      ).toBe(false);
    });

    test("输入后做忽略大小写的包含匹配，前缀命中排在包含命中前面", () => {
      const result = buildTagSuggestions({
        allTags: ["公司介绍", "N公司", "主角"],
        selectedTags: [],
        query: "公司",
      });

      expect(result.matches.map((match) => match.name)).toEqual([
        "公司介绍",
        "N公司",
      ]);
    });

    test("大小写不敏感：输入 n 能命中 N公司", () => {
      const result = buildTagSuggestions({
        allTags,
        selectedTags: [],
        query: "n",
      });
      expect(result.matches.map((match) => match.name)).toEqual(["N公司"]);
    });

    test("完全一致（忽略大小写 / 空白）时提示已存在，且不提供新建", () => {
      const result = buildTagSuggestions({
        allTags,
        selectedTags: [],
        query: " n公司 ",
      });

      expect(result.query).toBe("n公司");
      expect(result.exactMatch?.name).toBe("N公司");
      expect(result.exactMatch?.selected).toBe(false);
      expect(result.canCreate).toBe(false);
      expect(result.createBlockedReason).toBeNull();
    });

    test("完全一致且已在当前角色上 → exactMatch.selected 为 true", () => {
      const result = buildTagSuggestions({
        allTags,
        selectedTags: ["N公司"],
        query: "N公司",
      });
      expect(result.exactMatch?.selected).toBe(true);
    });

    test("只挂在当前角色上的历史标签也能被识别为已存在", () => {
      // 系统标签列表里已经被删掉、但当前角色还留着的标签
      const result = buildTagSuggestions({
        allTags: ["主角"],
        selectedTags: ["旧标签"],
        query: "旧标签",
      });
      expect(result.exactMatch).toEqual({ name: "旧标签", selected: true });
      expect(result.canCreate).toBe(false);
    });

    test("无匹配时允许新建，query 已去掉首尾空白", () => {
      const result = buildTagSuggestions({
        allTags,
        selectedTags: [],
        query: "  新标签  ",
      });

      expect(result.matches).toHaveLength(0);
      expect(result.canCreate).toBe(true);
      expect(result.query).toBe("新标签");
    });

    test("部分匹配时仍然允许新建（用户想要的不是那几个相似标签）", () => {
      const result = buildTagSuggestions({
        allTags: ["男主角"],
        selectedTags: [],
        query: "主角",
      });
      expect(result.matches.map((match) => match.name)).toEqual(["男主角"]);
      expect(result.exactMatch).toBeNull();
      expect(result.canCreate).toBe(true);
    });

    test("超长标签不允许新建，并给出具体原因", () => {
      const result = buildTagSuggestions({
        allTags: [],
        selectedTags: [],
        query: "长".repeat(MAX_TAG_LENGTH + 1),
      });
      expect(result.canCreate).toBe(false);
      expect(result.createBlockedReason).toContain(
        `${MAX_TAG_LENGTH} 个字符`,
      );
    });

    test("标签数量达到上限后不允许新建", () => {
      const selectedTags = Array.from(
        { length: MAX_TAGS_PER_CHARACTER },
        (_, index) => `标签${index}`,
      );
      const result = buildTagSuggestions({
        allTags: [],
        selectedTags,
        query: "新标签",
      });
      expect(result.canCreate).toBe(false);
      expect(result.createBlockedReason).toContain(
        `${MAX_TAGS_PER_CHARACTER}`,
      );
    });

    test("已选中的排在下拉最后（它们不可点，放前面只会挡手）", () => {
      const result = buildTagSuggestions({
        allTags: ["主角", "反派"],
        selectedTags: ["主角"],
        query: "",
      });
      expect(result.matches.map((match) => match.name)).toEqual([
        "反派",
        "主角",
      ]);
    });

    test("空输入不会提示新建", () => {
      const result = buildTagSuggestions({
        allTags: [],
        selectedTags: [],
        query: "   ",
      });
      expect(result.query).toBe("");
      expect(result.canCreate).toBe(false);
      expect(result.matches).toEqual([]);
    });
  });
});
