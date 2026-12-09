/**
 * @module 后端运行期默认值
 *
 * 有些默认值只应该由后端说了算：`project.defaultStayFrames` 可以在 application*.yml 里改，
 * 前端若再抄一份常量，界面上的"默认值"就会和成片实际用的值对不上。这个 hook 在挂载时
 * 读一次 `GET /api/config/defaults`：
 *
 * - 拿到 → 用后端的值（yml 改过也立刻对上）；
 * - 拿不到（后端没起 / 离线）→ 回落到 {@link FALLBACK_RUNTIME_DEFAULTS}，编辑照常可用。
 *
 * 只请求一次、失败不重试：默认值不会在运行中变化，重试只会刷日志。
 */
import { useEffect, useRef, useState } from "react";

import ApiService from "@services/ApiService";
import { DEFAULT_STAY_FRAMES } from "./utils/projectSettings";

/** 后端 config 里前端也需要的默认值 */
export interface RuntimeDefaults {
  /** 结尾停留帧数默认值（帧） */
  defaultStayFrames: number;
  /** 新建记录的默认显示速度档位（1~6） */
  defaultDialogueSpeed: number;
  /** 帧率（帧 ↔ 秒换算用） */
  frameRate: number;
}

/**
 * 后端没起时用的兜底值。
 *
 * <p>与后端 `ProjectConfig` 的常量保持一致（75 帧 / 3 档 / 30fps）；
 * 只是"后端读不到"时的临时值，不是权威值。
 */
export const FALLBACK_RUNTIME_DEFAULTS: RuntimeDefaults = {
  defaultStayFrames: DEFAULT_STAY_FRAMES,
  defaultDialogueSpeed: 3,
  frameRate: 30,
};

/** 只接受非负整数（0 是合法的：说完立刻切） */
const asNonNegativeInt = (value: unknown, fallback: number): number => {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return fallback;
  return Math.round(numeric);
};

/** 只接受正整数 */
const asPositiveInt = (value: unknown, fallback: number): number => {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.round(numeric);
};

/** 把接口返回的原始 JSON 收敛成 {@link RuntimeDefaults}（字段缺失/脏值逐个回落） */
export const sanitizeRuntimeDefaults = (raw: any): RuntimeDefaults => ({
  defaultStayFrames: asNonNegativeInt(
    raw?.defaultStayFrames,
    FALLBACK_RUNTIME_DEFAULTS.defaultStayFrames,
  ),
  defaultDialogueSpeed: asPositiveInt(
    raw?.defaultDialogueSpeed,
    FALLBACK_RUNTIME_DEFAULTS.defaultDialogueSpeed,
  ),
  frameRate: asPositiveInt(raw?.frameRate, FALLBACK_RUNTIME_DEFAULTS.frameRate),
});

export interface UseRuntimeDefaultsOptions {
  /** false 时不发请求（测试 / 不需要默认值的地方） */
  enabled?: boolean;
  /**
   * 取默认值的实现（默认 `ApiService.getConfigDefaults`）。
   *
   * <p>留这个口子是为了测试：不用 mock 整个 ApiService 单例，也能造出"拿到脏值 / 请求失败"。
   */
  fetchDefaults?: () => Promise<Partial<RuntimeDefaults> | null | undefined>;
}

/**
 * @param options 见 {@link UseRuntimeDefaultsOptions}
 * @return 当前生效的默认值（请求回来之前先是兜底值）
 */
export function useRuntimeDefaults(
  options: UseRuntimeDefaultsOptions = {},
): RuntimeDefaults {
  const enabled = options.enabled !== false;
  // 调用方每次渲染都可能传新闭包：用 ref 镜像，避免 effect 反复重跑
  const fetchRef = useRef(options.fetchDefaults);
  fetchRef.current = options.fetchDefaults;

  const [defaults, setDefaults] = useState<RuntimeDefaults>(FALLBACK_RUNTIME_DEFAULTS);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const request =
      fetchRef.current ?? (() => ApiService.getConfigDefaults());

    request()
      .then((raw) => {
        if (cancelled || !raw) return;
        setDefaults(sanitizeRuntimeDefaults(raw));
      })
      .catch(() => {
        // 拿不到就用兜底值：这只是"默认值显示得准不准"，不该影响编辑
      });

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return defaults;
}
