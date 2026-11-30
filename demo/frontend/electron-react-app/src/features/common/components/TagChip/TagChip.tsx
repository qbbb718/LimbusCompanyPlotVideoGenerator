import React from "react";
import { getTagChipStyle } from "@features/common/utils/tagColor";
import "./TagChip.css";

interface TagChipProps {
  /** 标签文字（颜色由它哈希决定，见 tagColor.ts） */
  tag: string;
  /** small 用于角色卡片等紧凑位置；normal 用于详情弹窗 */
  size?: "normal" | "small";
  /** 传入后显示删除按钮（×）；不传则是纯展示 */
  onRemove?: (tag: string) => void;
  className?: string;
  title?: string;
}

/**
 * @component 标签块
 *
 * <p>背景 / 文字颜色统一从 {@link getTagChipStyle} 取：同一个标签在角色卡片、
 * 详情弹窗、刷新之后颜色保持一致，这是"颜色不落库、按名称哈希"方案的展示入口。
 *
 * <p>删除按钮默认半透明常驻，鼠标悬浮或键盘聚焦时变实心（见 TagChip.css），
 * 触摸 / 触控板用户也能看见它。
 */
const TagChip: React.FC<TagChipProps> = ({
  tag,
  size = "normal",
  onRemove,
  className,
  title,
}) => {
  return (
    <span
      className={`tag-chip tag-chip--${size}${
        className ? ` ${className}` : ""
      }`}
      style={getTagChipStyle(tag)}
      title={title ?? tag}
    >
      <span className="tag-chip-label">{tag}</span>
      {onRemove && (
        <button
          type="button"
          className="tag-chip-remove"
          // 每个按钮的可访问名称都带上标签名：读屏用户能分清删的是哪一个
          aria-label={`删除标签 ${tag}`}
          title="删除该标签"
          onClick={(event) => {
            // 标签块可能放在可点击的卡片 / 行里，删除按钮不能顺带触发外层点击
            event.stopPropagation();
            onRemove(tag);
          }}
        >
          ×
        </button>
      )}
    </span>
  );
};

export default TagChip;
