/**
 * @module 预览用图片地址
 *
 * 把「图层 key」（`background:0` / `character:1` / `tempImage:0`）映射成可以直接
 * 给 `<img>` 或 `new Image()` 用的绝对地址。几何模块只认 key、不碰 URL，
 * URL 的拼装规则（中文文件名、按角色分目录、临时素材的绝对路径截断）都留在 ApiService /
 * portraitUtils 里，避免同一个坑踩两遍。
 *
 * @see ApiService.getBackgroundUrl
 * @see buildPortraitImageUrl
 * @see ApiService.getTempImageUrl
 */
import type { Record as PlotRecord } from "@types";
import ApiService from "@services/ApiService";
import { buildPortraitImageUrl } from "@features/common/utils/portraitUtils";
import { SceneLayerKind, sceneLayerKey } from "./previewLayout";

/**
 * UI 素材地址：对话框 / 地点牌。
 *
 * <p>注意边框**不是**素材：后端用 {@code RenderOfImage.buildBorderMask()} 现画一张
 * 1920×1080 的黑色渐隐遮罩（`alpha(d) = 1/(1+(d/81.25)^3)`，横向半衰 81.25、纵向 63.75，
 * 画布正中间全透明），所以 DOM 场景层用 CSS 渐变复刻它，见 preview.css 的
 * `.preview-scene-border`——不要再去读 `border.png`（那是另一张 1536×864 的旧素材，
 * 贴上去会出现一个错位的小黑框）。
 */
export const UI_IMAGE_URLS = {
  dialogBox: ApiService.getUiAssetUrl("dialogBox.png"),
  locationPlate: ApiService.getUiAssetUrl("location.png"),
} as const;

/**
 * 台词字体地址：{@code {assets}/fonts/ChineseFont.ttf}（= 后端 FontLoader 加载的同一份字体）。
 *
 * <p>播放时台词由 DOM 逐帧重画（见 `PreviewDialogueText`），字体必须与成片一致，
 * 否则打字机在预览里与导出的字宽/换行都不一样。字体由 `useDialogueFont` 用 CSS Font Loading
 * API 显式加载，**不写进 CSS 的 @font-face**：这份字体有 23MB，只在实际要画台词时才拉。
 */
export const DIALOGUE_FONT_URL = ApiService.getFontAssetUrl("ChineseFont.ttf");

/**
 * 收集一条记录里所有「世界场景」图层的原图地址。
 *
 * <p>注意立绘必须用**原图**（{@link buildPortraitImageUrl}）而不是缩略图：缩略图是裁剪后的
 * 图片，宽高比与渲染用的原图不同，拿它的尺寸算出来的矩形会整体偏小/偏扁。
 *
 * @param record 当前记录
 * @returns key → 绝对 URL；拿不到地址的图层不会出现在结果里（几何模块会记进 missingSizes）
 */
export function buildSceneImageMap(
  record: PlotRecord | null | undefined,
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!record) return map;

  const put = (kind: SceneLayerKind, index: number, url: string) => {
    if (url) map[sceneLayerKey(kind, index)] = url;
  };

  (record.bg ?? []).forEach((background, index) => {
    put("background", index, ApiService.getBackgroundUrl(background?.background?.path ?? ""));
  });
  (record.chars ?? []).forEach((character, index) => {
    put("character", index, buildPortraitImageUrl(character?.portrait?.imagePath));
  });
  (record.tempImages ?? []).forEach((temp, index) => {
    put("tempImage", index, ApiService.getTempImageUrl(temp?.imagePath ?? ""));
  });

  return map;
}
