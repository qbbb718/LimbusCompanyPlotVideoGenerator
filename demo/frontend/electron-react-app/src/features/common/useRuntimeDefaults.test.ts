/**
 * 后端运行期默认值（`GET /api/config/defaults`）。
 *
 * <p>锁两件事：
 * 1. 拿到后端值时用它 —— 默认值只保留后端一份来源（yml 改了也立刻对上）；
 * 2. 拿不到（后端没起 / 脏值）时回落到与后端常量一致的兜底值，且不抛错、不阻塞编辑。
 */
import { renderHook, waitFor } from "@testing-library/react";

import {
  FALLBACK_RUNTIME_DEFAULTS,
  sanitizeRuntimeDefaults,
  useRuntimeDefaults,
} from "./useRuntimeDefaults";
import { DEFAULT_STAY_FRAMES } from "./utils/projectSettings";

describe("useRuntimeDefaults：后端默认值", () => {
  test("兜底值与后端 ProjectConfig 的常量一致（75 帧 / 3 档 / 30fps）", () => {
    expect(FALLBACK_RUNTIME_DEFAULTS.defaultStayFrames).toBe(DEFAULT_STAY_FRAMES);
    expect(FALLBACK_RUNTIME_DEFAULTS.defaultDialogueSpeed).toBe(3);
    expect(FALLBACK_RUNTIME_DEFAULTS.frameRate).toBe(30);
  });

  test("请求回来之前先用兜底值", () => {
    const { result } = renderHook(() =>
      useRuntimeDefaults({ fetchDefaults: () => new Promise(() => {}) }),
    );

    expect(result.current).toEqual(FALLBACK_RUNTIME_DEFAULTS);
  });

  test("拿到后端值就替换（yml 把默认停留改成 90 时界面也显示 90）", async () => {
    const { result } = renderHook(() =>
      useRuntimeDefaults({
        fetchDefaults: async () => ({
          defaultStayFrames: 90,
          defaultDialogueSpeed: 4,
          frameRate: 30,
        }),
      }),
    );

    await waitFor(() => expect(result.current.defaultStayFrames).toBe(90));
    expect(result.current.defaultDialogueSpeed).toBe(4);
    expect(result.current.frameRate).toBe(30);
  });

  test("请求失败时保持兜底值，不抛错", async () => {
    const { result } = renderHook(() =>
      useRuntimeDefaults({
        fetchDefaults: () => Promise.reject(new Error("后端没起")),
      }),
    );

    await waitFor(() => expect(result.current).toEqual(FALLBACK_RUNTIME_DEFAULTS));
  });

  test("enabled=false 时不发请求", () => {
    const fetchDefaults = jest.fn();
    renderHook(() => useRuntimeDefaults({ enabled: false, fetchDefaults }));

    expect(fetchDefaults).not.toHaveBeenCalled();
  });

  test("脏值逐个回落（0 帧是合法值，不能被当成缺失）", () => {
    expect(
      sanitizeRuntimeDefaults({
        defaultStayFrames: 0,
        defaultDialogueSpeed: 0,
        frameRate: "abc",
      }),
    ).toEqual({ defaultStayFrames: 0, defaultDialogueSpeed: 3, frameRate: 30 });

    expect(sanitizeRuntimeDefaults(null)).toEqual(FALLBACK_RUNTIME_DEFAULTS);
    expect(
      sanitizeRuntimeDefaults({ defaultStayFrames: -5, frameRate: 24 }),
    ).toEqual({ defaultStayFrames: 75, defaultDialogueSpeed: 3, frameRate: 24 });
  });
});
