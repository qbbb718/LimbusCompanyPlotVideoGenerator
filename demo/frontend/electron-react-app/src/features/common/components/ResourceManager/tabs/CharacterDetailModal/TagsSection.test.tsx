import React, { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MyCharacter } from "@types";
import TagsSection from "./TagsSection";
import { getTagColor } from "@features/common/utils/tagColor";

/**
 * 角色标签输入框的交互测试。
 *
 * <p>覆盖需求里的验收点：
 * <ul>
 *   <li>聚焦且为空 → 展示全部已有标签；已添加的置灰、点不进去；</li>
 *   <li>输入 → 只显示相似标签（防抖后）；</li>
 *   <li>完全一致 → 提示"该标签已存在"，不出现"创建新标签"；</li>
 *   <li>无匹配 → 出现"创建新标签"；</li>
 *   <li>键盘：↑↓ 选择、回车确认、Esc 关闭；</li>
 *   <li>空状态提示、标签块删除、稳定配色。</li>
 * </ul>
 */

const makeCharacter = (tags: string[]): MyCharacter => ({
  characterID: "char_tag_test",
  characterName: "标签测试角色",
  height: 170,
  faction: "测试阵营",
  colorBg: "#4C361F",
  colorText: "#FBDBB3",
  tags,
  portraits: [],
});

/** 受控外壳：把 onCharacterUpdate 接到 state 上，方便断言"标签真的加进去了" */
const Harness: React.FC<{
  initialTags?: string[];
  existingTags?: string[];
}> = ({ initialTags = [], existingTags = [] }) => {
  const [character, setCharacter] = useState<MyCharacter>(
    makeCharacter(initialTags),
  );
  return (
    <div>
      <TagsSection
        character={character}
        onCharacterUpdate={setCharacter}
        existingTags={existingTags}
      />
      <output data-testid="tags-state">{character.tags.join("|")}</output>
    </div>
  );
};

const renderTags = (initialTags: string[], existingTags: string[]) =>
  render(<Harness initialTags={initialTags} existingTags={existingTags} />);

const getInput = () => screen.getByLabelText("角色标签") as HTMLInputElement;

const getListbox = () => screen.getByRole("listbox");

const getTagsState = () => screen.getByTestId("tags-state").textContent;

describe("角色标签输入框", () => {
  test("聚焦且没有输入时，下拉展示全部已有标签", async () => {
    renderTags([], ["主角", "反派", "N公司"]);

    fireEvent.focus(getInput());

    const listbox = await screen.findByRole("listbox");
    const options = within(listbox).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining("反派"),
      expect.stringContaining("主角"),
      expect.stringContaining("N公司"),
    ]);
  });

  test("已添加到当前角色的标签在下拉里置灰（aria-disabled）", async () => {
    renderTags(["主角"], ["主角", "反派"]);

    fireEvent.focus(getInput());

    const listbox = await screen.findByRole("listbox");
    const selectedOption = within(listbox).getByRole("option", {
      name: /主角/,
    });
    expect(selectedOption).toHaveAttribute("aria-disabled", "true");
    expect(selectedOption).toHaveClass("tag-option--selected");

    // 点已选中的项不会重复添加，只给出提示
    fireEvent.click(selectedOption);
    expect(
      await screen.findByText(/已经在当前角色上了，不能重复添加/),
    ).toBeInTheDocument();
    expect(getTagsState()).toBe("主角");
  });

  test("输入内容后只显示相似的已有标签（防抖生效）", async () => {
    renderTags([], ["主角", "反派", "N公司"]);

    const input = getInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "反" } });

    await waitFor(() => {
      const listbox = getListbox();
      expect(
        within(listbox).queryByRole("option", { name: /主角/ }),
      ).toBeNull();
      expect(
        within(listbox).getByRole("option", { name: /反派/ }),
      ).toBeInTheDocument();
    });
  });

  test("点击已有标签即可添加，标签块出现在已选区域", async () => {
    renderTags([], ["反派"]);

    fireEvent.focus(getInput());
    const option = within(await screen.findByRole("listbox")).getByRole(
      "option",
      { name: /反派/ },
    );
    fireEvent.click(option);

    expect(getTagsState()).toBe("反派");
    // 标签块（不是下拉项）也在界面上
    expect(screen.getByLabelText("删除标签 反派")).toBeInTheDocument();
  });

  test("输入与已有标签完全一致时提示「该标签已存在」，不提供新建", async () => {
    renderTags([], ["主角"]);

    const input = getInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "主角" } });

    expect(
      await screen.findByText(/该标签已存在，直接选择即可/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /创建新标签/ }),
    ).toBeNull();
  });

  test("没有匹配结果时提供「创建新标签」，点击后即添加", async () => {
    renderTags([], ["主角"]);

    const input = getInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "全新标签" } });

    const createOption = await screen.findByRole("option", {
      name: /创建新标签「全新标签」/,
    });
    fireEvent.click(createOption);

    expect(getTagsState()).toBe("全新标签");
  });

  test("打字后立刻回车（防抖还没结束）也按当前输入新建，不会加错列表项", async () => {
    renderTags([], ["主角"]);

    const input = getInput();
    fireEvent.focus(input);
    // 输入后马上回车：此时下拉还停留在"全部标签"，回车绝不能选到第一项
    fireEvent.change(input, { target: { value: "手快新标签" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(getTagsState()).toBe("手快新标签");
  });

  test("键盘：↓ 高亮第一项，回车确认添加；Esc 关闭下拉", async () => {
    renderTags([], ["反派"]);

    const input = getInput();
    fireEvent.focus(input);
    expect(await screen.findByRole("listbox")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(
      within(getListbox()).getByRole("option", { name: /反派/ }),
    ).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(getTagsState()).toBe("反派");

    // 添加后下拉保持打开，方便连续添加；Esc 收起
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("系统里没有任何标签时给出空状态提示", async () => {
    renderTags([], []);

    fireEvent.focus(getInput());

    expect(
      await screen.findByText(/系统里还没有任何标签/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option")).toBeNull();
  });

  test("标签块可以删除", async () => {
    renderTags(["主角", "反派"], ["主角", "反派"]);

    fireEvent.click(screen.getByLabelText("删除标签 主角"));

    expect(getTagsState()).toBe("反派");
    expect(screen.queryByLabelText("删除标签 主角")).toBeNull();
  });

  test("标签块颜色由名称哈希决定，与展示位置无关", () => {
    const { container } = renderTags(["主角", "反派"], []);

    const chips = Array.from(
      container.querySelectorAll<HTMLElement>(".tag-chip"),
    );
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveStyle({
      backgroundColor: getTagColor("主角").background,
      color: getTagColor("主角").text,
    });
    expect(chips[1]).toHaveStyle({
      backgroundColor: getTagColor("反派").background,
      color: getTagColor("反派").text,
    });
    // 两个标签颜色不同，才能"一眼区分"
    expect(getTagColor("主角").background).not.toBe(
      getTagColor("反派").background,
    );
  });

  test("超长标签名不允许添加，并给出明确原因", async () => {
    renderTags([], []);

    const input = getInput();
    fireEvent.focus(input);
    const tooLong = "长".repeat(25);
    fireEvent.change(input, { target: { value: tooLong } });

    expect(
      await screen.findAllByText(/标签名最多 24 个字符/),
    ).not.toHaveLength(0);

    fireEvent.keyDown(input, { key: "Enter" });
    expect(getTagsState()).toBe("");
  });

  test("上限提示：达到每个角色最多标签数后不再提供新建", async () => {
    const existing = Array.from({ length: 30 }, (_, index) => `标签${index}`);
    renderTags(existing, existing);

    const input = getInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "第31个" } });

    expect(
      await screen.findByText(/每个角色最多 30 个标签/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /创建新标签/ }),
    ).toBeNull();
  });
});
