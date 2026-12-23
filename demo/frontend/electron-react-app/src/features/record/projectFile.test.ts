/**
 * 工程文件的 `settings` 段落（S2c-2）。
 *
 * <p>要锁住的是**格式兼容性**，不是序列化细节：
 * 1. 给了 settings 才写 `{version, settings, records}`；不给仍是裸数组
 *    （后端 RecordsIO 的导入格式就是裸数组，测试里直接读它的那条断言不能破）；
 * 2. 往返后 `stayFrames` 原样回来，越界值按 [0,300] 收敛（与后端归一化同口径）；
 * 3. 旧工程（裸数组 / 只有 records 包装）没有 settings → 不覆盖用户当前设置。
 */
import { parseProjectText, serializeProject } from "./projectFile";
import { DEFAULT_PROJECT_SETTINGS } from "@types";

const record = (uuid: string): any => ({
  uuid,
  durationFrames: 30,
  dialogue: { text: `记录 ${uuid}` },
});

describe("工程文件 settings 段落", () => {
  test("给了 settings 就写成 {version, settings, records}", () => {
    const text = serializeProject([record("a")], [], { stayFrames: 120 });
    const parsed = JSON.parse(text);

    expect(Array.isArray(parsed)).toBe(false);
    expect(parsed.version).toBe(1);
    expect(parsed.settings).toEqual({ stayFrames: 120 });
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0].uuid).toBe("a");
  });

  test("不给 settings 仍是裸数组（后端 RecordsIO 导入格式不变）", () => {
    const parsed = JSON.parse(serializeProject([record("a")], []));
    expect(Array.isArray(parsed)).toBe(true);
  });

  test("保存 → 导入往返：stayFrames 不丢", () => {
    const parsed = parseProjectText(serializeProject([record("a")], [], { stayFrames: 42 }));
    expect(parsed.settings).toEqual({ stayFrames: 42 });
    expect(parsed.records).toHaveLength(1);
  });

  test("越界 / 非法值按 [0,300] 收敛（负数、超上限、非数字）", () => {
    expect(parseProjectText(serializeProject([record("a")], [], { stayFrames: 999 })).settings)
      .toEqual({ stayFrames: 300 });
    expect(parseProjectText(serializeProject([record("a")], [], { stayFrames: -5 })).settings)
      .toEqual({ stayFrames: 0 });
    expect(
      parseProjectText(
        JSON.stringify({ version: 1, settings: { stayFrames: "abc" }, records: [record("a")] }),
      ).settings,
    ).toEqual({ stayFrames: 75 });
  });

  test("旧工程没有 settings 段：parsed.settings 为 undefined（不覆盖当前设置）", () => {
    expect(
      parseProjectText(JSON.stringify([record("a")])).settings,
    ).toBeUndefined();
    expect(
      parseProjectText(JSON.stringify({ records: [record("a")] })).settings,
    ).toBeUndefined();
  });

  test("带 settings 但记录为空也照常解析（settings 与记录数无关）", () => {
    const parsed = parseProjectText(
      JSON.stringify({ version: 1, settings: { stayFrames: 30 }, records: [] }),
    );
    expect(parsed.records).toEqual([]);
    expect(parsed.settings).toEqual({ stayFrames: 30 });
  });
});

/**
 * 工程文件 → 记录的结尾停留帧数
 */
describe("工程文件 → 记录的结尾停留帧数", () => {
  test("保存 → 导入往返：记录自己的 stayFrames 不丢", () => {
    const withStay = { ...record("a"), stayFrames: 150 };
    const parsed = parseProjectText(serializeProject([withStay], []));

    expect(parsed.records[0].stayFrames).toBe(150);
  });

  test("没有设置 / 显式空值 → undefined（跟随全局，而不是变成 0）", () => {
    expect(
      parseProjectText(serializeProject([record("a")], [])).records[0].stayFrames,
    ).toBeUndefined();

    const parsed = parseProjectText(
      JSON.stringify([{ ...record("a"), stayFrames: null }]),
    );
    expect(parsed.records[0].stayFrames).toBeUndefined();
  });

  test("0 是合法值（播完立刻切），不能被当成\"没设置\"", () => {
    const parsed = parseProjectText(
      JSON.stringify([{ ...record("a"), stayFrames: 0 }]),
    );
    expect(parsed.records[0].stayFrames).toBe(0);
  });

  test("越界 / 字符串值按 [0,300] 收敛（手写工程文件也能用）", () => {
    const parsed = parseProjectText(
      JSON.stringify([
        { ...record("a"), stayFrames: "120" },
        { ...record("b"), stayFrames: 9999 },
        { ...record("c"), stayFrames: -5 },
      ]),
    );

    expect(parsed.records.map((r) => r.stayFrames)).toEqual([120, 300, 0]);
  });
});

/**
 * 工程级 `settings.stayFrames` 的"没设过"状态。
 *
 * <p>默认值由后端 config 说了算（`GET /api/config/defaults`），所以前端不能在自己这边
 * 把它写死成 75 —— 一旦写死，改后端默认值就永远不生效了。没设过就是 undefined，
 * 保存 / 导入都保持这个语义。
 */
describe("工程文件 → settings.stayFrames 未设置时留空", () => {
  test("DEFAULT_PROJECT_SETTINGS 里不再写死 stayFrames", () => {
    expect(DEFAULT_PROJECT_SETTINGS.stayFrames).toBeUndefined();
  });

  test("settings 里没有 stayFrames 时，保存出去也不写死一个数", () => {
    const parsed = JSON.parse(serializeProject([record("a")], [], {}));

    expect(parsed.settings).toBeTruthy();
    expect(parsed.settings.stayFrames).toBeUndefined();
  });

  test("导入只带空 settings 的工程：仍然是 undefined（继续跟随后端默认）", () => {
    const parsed = parseProjectText(
      JSON.stringify({ version: 1, settings: {}, records: [record("a")] }),
    );

    expect(parsed.settings?.stayFrames).toBeUndefined();
  });
});

/**
 * 临时名片（手填说话人名字）的自定义颜色：导入时规范成 #RRGGBB，非法值当没设置。
 */
describe("工程文件 → 说话人临时名片颜色", () => {
  test("合法颜色规范成大写 #RRGGBB 并往返保留", () => {
    const input = {
      ...record("a"),
      dialogue: {
        text: "台词",
        speakerName: "临时角色",
        tempCardColorText: "#fdb",
        tempCardColorBg: "#112233",
      },
    };

    const parsed = parseProjectText(serializeProject([input], []));
    expect(parsed.records[0].dialogue.tempCardColorText).toBe("#FFDDBB");
    expect(parsed.records[0].dialogue.tempCardColorBg).toBe("#112233");
  });

  test("非法 / 缺失的颜色为 undefined（渲染与取色器回退默认色）", () => {
    const parsed = parseProjectText(
      JSON.stringify([
        {
          ...record("a"),
          dialogue: {
            text: "台词",
            speakerName: "临时角色",
            tempCardColorText: "红色",
            tempCardColorBg: "#12345",
          },
        },
        record("b"),
      ]),
    );

    expect(parsed.records[0].dialogue.tempCardColorText).toBeUndefined();
    expect(parsed.records[0].dialogue.tempCardColorBg).toBeUndefined();
    expect(parsed.records[1].dialogue.tempCardColorText).toBeUndefined();
    expect(parsed.records[1].dialogue.tempCardColorBg).toBeUndefined();
  });
});
