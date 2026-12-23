/**
 * @module 说话人名片颜色
 *
 * <p>剧情编辑「文本」页签里，说话人名片颜色有两个来源：
 * <ul>
 *   <li>说话人还是角色资源（`speakerC[0]` 存在）时，颜色跟着角色走（记录里的角色引用快照）；</li>
 *   <li>手填名字把 `speakerC` 清空后（临时名片），颜色改由 `tempCardColorText / tempCardColorBg` 决定。</li>
 * </ul>
 *
 * <p>后端渲染与前端取色器必须用同一套兜底规则：没设置或不是合法十六进制时，
 * 分别回退到 {@link DEFAULT_NAME_CARD_TEXT_COLOR} / {@link DEFAULT_NAME_CARD_BG_COLOR}
 * （与后端 `ProjectConfig.DEFAULT_TEXT_COLOR` / `DEFAULT_BG_COLOR` 一致）。
 */
import type { Dialogue } from "@types";
import {
  DEFAULT_NAME_CARD_BG_COLOR,
  DEFAULT_NAME_CARD_TEXT_COLOR,
} from "@types";
import { normalizeHexColor } from "@features/common/utils/color";

/** 一张名片的两个颜色（十六进制，大写 #RRGGBB） */
export interface NameCardColors {
  colorText: string;
  colorBg: string;
}

/** 「默认颜色」组合 */
export const DEFAULT_NAME_CARD_COLORS: NameCardColors = {
  colorText: DEFAULT_NAME_CARD_TEXT_COLOR,
  colorBg: DEFAULT_NAME_CARD_BG_COLOR,
};

/**
 * @function 把颜色收敛成取色器能显示、渲染能使用的值
 *
 * <p>旧数据里可能出现带透明度的 `#RRGGBBAA`，取色器只支持 `#RRGGBB`：
 * 这里截掉 alpha 保留 RGB（与资源管理里的名片颜色面板同一口径），
 * 仍不合法时回退到默认色。
 */
export function normalizeNameCardColor(
  raw: string | null | undefined,
  fallback: string,
): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  const direct = normalizeHexColor(text);
  if (direct) return direct;
  // 后端 ColorSerializer 在 alpha < 255 时写 #RRGGBBAA；没有 # 的写成 RRGGBBAA
  if (text.startsWith("#") && text.length === 9) {
    return normalizeHexColor(text.slice(0, 7)) ?? fallback;
  }
  if (!text.startsWith("#") && text.length === 8) {
    return normalizeHexColor(text.slice(0, 6)) ?? fallback;
  }
  return fallback;
}

/**
 * @function 取一条对话"当前生效"的名片颜色
 *
 * <p>与后端 `RenderOfImage.addUILayers` 的分支保持一致：
 * - `speakerC` 有角色 → 用角色的文字 / 背景颜色（记录里的引用快照）；
 * - 否则（临时名片 / 旁白残留数据）→ 用临时名片颜色字段；
 * - 都没有 → 默认颜色。
 */
export function resolveNameCardColors(
  dialogue:
    | Pick<Dialogue, "speakerC" | "tempCardColorBg" | "tempCardColorText">
    | null
    | undefined,
): NameCardColors {
  const speaker = dialogue?.speakerC?.[0];
  if (speaker) {
    return {
      colorText: normalizeNameCardColor(
        speaker.colorText,
        DEFAULT_NAME_CARD_TEXT_COLOR,
      ),
      colorBg: normalizeNameCardColor(speaker.colorBg, DEFAULT_NAME_CARD_BG_COLOR),
    };
  }
  return {
    colorText: normalizeNameCardColor(
      dialogue?.tempCardColorText,
      DEFAULT_NAME_CARD_TEXT_COLOR,
    ),
    colorBg: normalizeNameCardColor(
      dialogue?.tempCardColorBg,
      DEFAULT_NAME_CARD_BG_COLOR,
    ),
  };
}

/**
 * @function 手填名字（清空 `speakerC`）时要抄给临时名片的颜色
 *
 * <p>**只有原本有角色引用时才返回字段**：旧工程里本来就是临时名片的记录，
 * 继续沿用已保存的 `tempCardColor*`（或默认色），不会凭空写出新的颜色字段。
 *
 * @return 可直接合并进 dialogue 的 `tempCardColorText / tempCardColorBg`；
 *         没有角色引用时返回空对象。
 */
export function tempCardColorsFromSpeaker(
  dialogue:
    | Pick<Dialogue, "speakerC" | "tempCardColorBg" | "tempCardColorText">
    | null
    | undefined,
): Pick<Dialogue, "tempCardColorBg" | "tempCardColorText"> {
  if (!dialogue?.speakerC?.[0]) return {};
  const { colorText, colorBg } = resolveNameCardColors(dialogue);
  return { tempCardColorText: colorText, tempCardColorBg: colorBg };
}
