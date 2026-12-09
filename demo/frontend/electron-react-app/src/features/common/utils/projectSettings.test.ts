import {
  DEFAULT_CAMERA_FOLLOW_SPEAKER,
  DEFAULT_STAY_FRAMES,
  STORY_TYPE_PERSONALITY,
  STORY_TYPE_STORY,
  TEXT_SPEED_MAX,
  TEXT_SPEED_MIN,
  VIDEO_SIZE_OPTIONS,
  effectiveStayFrames,
  isPlotMode,
  normalizeCameraFollowSpeaker,
  normalizeOptionalStayFrames,
  normalizeStayFrames,
  normalizeTextSpeed,
  parseVideoSizeKey,
  pickOutputDirectory,
  plotOf,
  stepRecordTextSpeeds,
  stepTextSpeed,
  videoSizeKey,
  withGlobalTextSpeed,
} from "./projectSettings";
import { DEFAULT_PROJECT_SETTINGS } from "@types";

/**
 * 全局设置 tab 与设置页共用的这几条逻辑，直接决定"剧情类型"能不能作用到后端
 * （plot 布尔值）以及输出路径/视频尺寸的行为是否与设置页一致，所以单独锁一遍。
 */
describe("projectSettings 共用逻辑", () => {
  afterEach(() => {
    delete (window as any).electronAPI;
    jest.restoreAllMocks();
  });

  describe("剧情类型 → plot", () => {
    test("选“剧情”时为 true", () => {
      expect(isPlotMode(STORY_TYPE_STORY)).toBe(true);
      expect(plotOf({ storyType: STORY_TYPE_STORY })).toBe(true);
    });

    test("选“人格故事”时为 false", () => {
      expect(isPlotMode(STORY_TYPE_PERSONALITY)).toBe(false);
      expect(plotOf({ storyType: STORY_TYPE_PERSONALITY })).toBe(false);
    });

    test("设置里没有剧情类型时按默认的“剧情”处理", () => {
      expect(plotOf({} as any)).toBe(true);
      expect(plotOf({ storyType: undefined } as any)).toBe(true);
    });

    test("无法识别的剧情类型按非剧情处理（只有“剧情”才是 plot）", () => {
      expect(isPlotMode("SOMETHING_ELSE")).toBe(false);
    });
  });

  describe("视频尺寸", () => {
    test("候选项覆盖 360p ~ 1080p，且与设置页共用同一份列表", () => {
      expect(VIDEO_SIZE_OPTIONS.map((opt) => `${opt.width}x${opt.height}`)).toEqual([
        "640x360",
        "854x480",
        "1280x720",
        "1920x1080",
      ]);
    });

    test("尺寸键可来回转换", () => {
      expect(videoSizeKey(1920, 1080)).toBe("1920x1080");
      expect(parseVideoSizeKey("1920x1080")).toEqual({ width: 1920, height: 1080 });
    });

    test("非法取值返回 null（调用方忽略这次改动，不会把尺寸写成 NaN）", () => {
      expect(parseVideoSizeKey("")).toBeNull();
      expect(parseVideoSizeKey("abc")).toBeNull();
      expect(parseVideoSizeKey("0x0")).toBeNull();
    });
  });

  describe("文字显示速度（全局）", () => {
    test("归一化：字符串 / 越界 / 小数都收敛到 1~6 的整数档位", () => {
      expect(normalizeTextSpeed(3)).toBe(3);
      expect(normalizeTextSpeed("5")).toBe(5);
      expect(normalizeTextSpeed(0)).toBe(TEXT_SPEED_MIN);
      expect(normalizeTextSpeed(99)).toBe(TEXT_SPEED_MAX);
      expect(normalizeTextSpeed(3.7)).toBe(4);
    });

    test("缺失或非法取值回退到默认档位（旧工程没有全局速度字段）", () => {
      expect(normalizeTextSpeed(undefined)).toBe(3);
      expect(normalizeTextSpeed(null)).toBe(3);
      expect(normalizeTextSpeed("abc")).toBe(3);
      expect(normalizeTextSpeed(undefined, 5)).toBe(5);
    });

    test("全局速度统一覆盖所有记录的 dialogue.speed，其余字段不动", () => {
      const records: any[] = [
        { uuid: "a", dialogue: { text: "一", speed: 1 }, bg: [] },
        { uuid: "b", dialogue: { text: "二", speed: 6 }, bg: [] },
      ];

      const next = withGlobalTextSpeed(records, 4);

      expect(next.map((r) => r.dialogue.speed)).toEqual([4, 4]);
      expect(next.map((r) => r.dialogue.text)).toEqual(["一", "二"]);
      // 改过速度的记录要标脏，工程才会被视为有未保存改动
      expect(next.every((r) => r.isDirty === true)).toBe(true);
      // 不原地修改：原记录数组里的速度保持不变
      expect(records.map((r) => r.dialogue.speed)).toEqual([1, 6]);
      expect(next).not.toBe(records);
    });

    test("记录为空时返回空数组（工程刚建、还没有记录）", () => {
      expect(withGlobalTextSpeed([], 2)).toEqual([]);
      expect(withGlobalTextSpeed(undefined as any, 2)).toEqual([]);
    });

    test("±1：正常档位上一档 / 下一档，不算撞边界", () => {
      expect(stepTextSpeed(3, 1)).toEqual({
        current: 3,
        next: 4,
        delta: 1,
        boundary: null,
      });
      expect(stepTextSpeed(3, -1)).toEqual({
        current: 3,
        next: 2,
        delta: -1,
        boundary: null,
      });
    });

    test("±1：不越界，撞到哪一端由 boundary 说清楚（用于按钮提示）", () => {
      expect(stepTextSpeed(TEXT_SPEED_MAX, 1)).toEqual({
        current: TEXT_SPEED_MAX,
        next: TEXT_SPEED_MAX,
        delta: 0,
        boundary: "max",
      });
      expect(stepTextSpeed(TEXT_SPEED_MIN, -1)).toEqual({
        current: TEXT_SPEED_MIN,
        next: TEXT_SPEED_MIN,
        delta: 0,
        boundary: "min",
      });
      // 从边界往回走是正常步进，不该报"到头了"
      expect(stepTextSpeed(TEXT_SPEED_MAX, -1).boundary).toBeNull();
      expect(stepTextSpeed(TEXT_SPEED_MIN, 1).boundary).toBeNull();
    });

    test("±1：旧工程里的脏档位先归一化再步进", () => {
      // "5" → 5 → 6
      expect(stepTextSpeed("5", 1)).toEqual({
        current: 5,
        next: 6,
        delta: 1,
        boundary: null,
      });
      // 缺失 → 默认 3 → 2
      expect(stepTextSpeed(undefined, -1)).toEqual({
        current: 3,
        next: 2,
        delta: -1,
        boundary: null,
      });
      // 越界值 99 → 6，往上一档就撞边界
      expect(stepTextSpeed(99, 1).boundary).toBe("max");
    });
  });

  /**
   * 「−1 / +1」按钮的语义：每条记录在**自己**的档位上加 / 减，与滑块的"统一设成某一档"不同。
   * 这一组用例直接对着需求里的例子写：1 / 3 / 4 → +1 → 2 / 4 / 5，-1 → 1 / 2 / 3。
   */
  describe("记录文字速度 ±1（每条记录各自加减，与全局滑块不同）", () => {
    /** 造几条记录：只需要 uuid + dialogue.speed */
    const recordsAt = (...speeds: number[]): any[] =>
      speeds.map((speed, index) => ({
        uuid: `r${index}`,
        dialogue: { text: `第${index + 1}条`, speed },
      }));

    const speedsOf = (records: any[]): number[] =>
      records.map((record) => record.dialogue.speed);

    test("+1：1 / 3 / 4 → 2 / 4 / 5（各自 +1，互不影响）", () => {
      const plan = stepRecordTextSpeeds(recordsAt(1, 3, 4), 1);

      expect(speedsOf(plan.records)).toEqual([2, 4, 5]);
      expect(plan).toMatchObject({ changed: 3, clamped: 0, total: 3 });
    });

    test("-1：1 / 3 / 4 → 1 / 2 / 3（1 已经在下限，保持不动）", () => {
      const plan = stepRecordTextSpeeds(recordsAt(1, 3, 4), -1);

      expect(speedsOf(plan.records)).toEqual([1, 2, 3]);
      expect(plan).toMatchObject({ changed: 2, clamped: 1, total: 3 });
    });

    test("+1 到顶：已经 6 的不动，其余照升（5 / 6 / 3 → 6 / 6 / 4）", () => {
      const plan = stepRecordTextSpeeds(recordsAt(5, 6, 3), 1);

      expect(speedsOf(plan.records)).toEqual([6, 6, 4]);
      expect(plan).toMatchObject({ changed: 2, clamped: 1, total: 3 });
    });

    test("全部到顶：一条都不改（changed = 0），记录对象原样沿用、不标脏", () => {
      const records = recordsAt(6, 6);
      const plan = stepRecordTextSpeeds(records, 1);

      expect(plan.changed).toBe(0);
      expect(plan.clamped).toBe(2);
      expect(plan.records[0]).toBe(records[0]);
      expect(records.every((record) => record.isDirty === undefined)).toBe(true);
    });

    test("只有真的变了的记录才换对象、才标脏（没变的不该让工程变成'有改动'）", () => {
      const records = recordsAt(1, 3);
      const plan = stepRecordTextSpeeds(records, -1);

      // 第 1 条在下限：原样返回
      expect(plan.records[0]).toBe(records[0]);
      // 第 2 条真的降了一档：新对象 + 标脏
      expect(plan.records[1]).not.toBe(records[1]);
      expect(plan.records[1].isDirty).toBe(true);
      // 不原地修改入参
      expect(speedsOf(records)).toEqual([1, 3]);
    });

    test("与全局改法对照：全局把所有记录设成同一个值，±1 保留各自的差", () => {
      const records = recordsAt(1, 3, 4);

      expect(speedsOf(withGlobalTextSpeed(records, 4))).toEqual([4, 4, 4]);
      expect(speedsOf(stepRecordTextSpeeds(records, 1).records)).toEqual([2, 4, 5]);
    });

    test("空工程 / 缺失记录：什么都不改，total = 0", () => {
      expect(stepRecordTextSpeeds([], 1)).toMatchObject({
        changed: 0,
        clamped: 0,
        total: 0,
      });
      expect(stepRecordTextSpeeds(undefined as any, 1)).toMatchObject({
        changed: 0,
        clamped: 0,
        total: 0,
      });
    });

    test("旧工程里的脏档位（字符串 / 缺失）先归一化再加减", () => {
      const plan = stepRecordTextSpeeds(
        [{ dialogue: { speed: "5" } }, { dialogue: {} }, {} as any] as any,
        1,
      );

      // "5" → 6；缺失 → 默认 3 → 4；连 dialogue 都没有的按默认 3 → 4
      expect(speedsOf(plan.records)).toEqual([6, 4, 4]);
      expect(plan.changed).toBe(3);
    });
  });

  /**
   * 结尾停留帧数有两级：单条记录的覆盖值 + 工程级设置（都没有时用后端 config 的默认值）。
   * 优先级必须与后端 RecordDurationCalculator.effectiveStayFrames 完全一致，
   * 否则"界面说停 150 帧、成片只停 75"。
   */
  describe("结尾停留帧数（记录级 / 工程级）", () => {
    test("归一化：字符串 / 越界 / 小数都收敛到 0~300 的整数", () => {
      expect(normalizeStayFrames(75)).toBe(75);
      expect(normalizeStayFrames("120")).toBe(120);
      expect(normalizeStayFrames(-5)).toBe(0);
      expect(normalizeStayFrames(9999)).toBe(300);
      expect(normalizeStayFrames(75.6)).toBe(76);
    });

    test("可空归一化：空 / 非法 = null（= 没有单独设置），数字照常收敛", () => {
      expect(normalizeOptionalStayFrames(undefined)).toBeNull();
      expect(normalizeOptionalStayFrames(null)).toBeNull();
      expect(normalizeOptionalStayFrames("")).toBeNull();
      expect(normalizeOptionalStayFrames("abc")).toBeNull();
      expect(normalizeOptionalStayFrames(0)).toBe(0);
      expect(normalizeOptionalStayFrames("150")).toBe(150);
      expect(normalizeOptionalStayFrames(9999)).toBe(300);
      expect(normalizeOptionalStayFrames(-5)).toBe(0);
    });

    test("生效值：记录自己的优先于工程级", () => {
      expect(effectiveStayFrames(150, 75)).toBe(150);
      // 0 是合法值（播完立刻切），不能被当成"没设置"
      expect(effectiveStayFrames(0, 75)).toBe(0);
    });

    test("生效值：记录没设置时用工程级，工程级也没有时用后端默认值", () => {
      expect(effectiveStayFrames(undefined, 120)).toBe(120);
      expect(effectiveStayFrames(null, "120")).toBe(120);
      expect(effectiveStayFrames(undefined, undefined, 90)).toBe(90);
      expect(effectiveStayFrames(undefined, undefined)).toBe(DEFAULT_STAY_FRAMES);
    });
  });

  describe("镜头自动跟随说话人（工程级开关）", () => {
    test("默认关：与默认设置一致，老工程不会被它改掉构图", () => {
      expect(DEFAULT_CAMERA_FOLLOW_SPEAKER).toBe(false);
      expect(DEFAULT_PROJECT_SETTINGS.cameraFollowSpeaker).toBe(false);
    });

    test("只认明确的真值，其余（含缺失 / 脏值）一律按关处理", () => {
      expect(normalizeCameraFollowSpeaker(true)).toBe(true);
      expect(normalizeCameraFollowSpeaker("true")).toBe(true);
      expect(normalizeCameraFollowSpeaker(" TRUE ")).toBe(true);
      expect(normalizeCameraFollowSpeaker(1)).toBe(true);
      expect(normalizeCameraFollowSpeaker("1")).toBe(true);

      expect(normalizeCameraFollowSpeaker(false)).toBe(false);
      expect(normalizeCameraFollowSpeaker("false")).toBe(false);
      expect(normalizeCameraFollowSpeaker(0)).toBe(false);
      expect(normalizeCameraFollowSpeaker(undefined)).toBe(false);
      expect(normalizeCameraFollowSpeaker(null)).toBe(false);
      expect(normalizeCameraFollowSpeaker("")).toBe(false);
      expect(normalizeCameraFollowSpeaker("maybe")).toBe(false);
    });
  });

  describe("输出路径选择", () => {
    test("Electron 环境返回原生对话框选中的目录", async () => {
      (window as any).electronAPI = {
        selectDirectory: jest
          .fn()
          .mockResolvedValue({ canceled: false, path: "E:\\导出" }),
      };

      await expect(pickOutputDirectory("E:\\旧路径")).resolves.toBe("E:\\导出");
    });

    test("用户取消时返回 null，不覆盖已有路径", async () => {
      (window as any).electronAPI = {
        selectDirectory: jest.fn().mockResolvedValue({ canceled: true }),
      };

      await expect(pickOutputDirectory("E:\\旧路径")).resolves.toBeNull();
    });

    test("浏览器环境退化为手动输入，空白输入视为取消", async () => {
      const promptSpy = jest.spyOn(window, "prompt").mockReturnValue("  E:\\手填  ");
      await expect(pickOutputDirectory("E:\\旧路径")).resolves.toBe("E:\\手填");
      expect(promptSpy).toHaveBeenCalledWith("请输入视频输出路径:", "E:\\旧路径");

      promptSpy.mockReturnValue("   ");
      await expect(pickOutputDirectory("E:\\旧路径")).resolves.toBeNull();
    });
  });
});
