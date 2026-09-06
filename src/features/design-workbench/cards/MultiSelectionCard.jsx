import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Copy,
  Trash2
} from "lucide-react";

// 多选上下文卡（F4）：extra 非空时 SelectionCard 改显示它。aria-label「已选中 N 个对象」被测试与脚本使用。
// 对齐 6 键（左 / 右 / 上 / 下 / 水平居中 / 垂直居中；上 = 北 = z−）、等距 2 键（≥ 3 项才可用）、复制所选（⌘D）、删除所选（Delete）。
// 对齐键只有图标：aria-label 冻结（测试与脚本用），title 带方位（上 = 北）；行前有可见的「对齐」标签。

export const ALIGN_ACTIONS = [
  ["left", "左对齐", AlignStartVertical, "左对齐（西）"],
  ["centerX", "水平居中", AlignCenterVertical, "水平居中"],
  ["right", "右对齐", AlignEndVertical, "右对齐（东）"],
  ["top", "上对齐", AlignStartHorizontal, "上对齐（北）"],
  ["centerZ", "垂直居中", AlignCenterHorizontal, "垂直居中"],
  ["bottom", "下对齐", AlignEndHorizontal, "下对齐（南）"]
];

export const DISTRIBUTE_ACTIONS = [
  ["x", "水平等距", AlignHorizontalDistributeCenter],
  ["z", "垂直等距", AlignVerticalDistributeCenter]
];

export function MultiSelectionCard({ count, onAlign, onDistribute, onDuplicate, onDelete, onClearExtra, onClose }) {
  return (
    <div className="selection-card multi-selection-card" aria-label={`已选中 ${count} 个对象`}>
      <div className="card-head">
        <strong>已选中 {count} 个对象</strong>
        <span className="card-kind">多选</span>
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭选中卡">✕</button>
      </div>
      <p className="card-hint">拖动其中任一对象整组移动；⌘ / Ctrl + 点击加选或取消加选；Esc 先取消加选。</p>
      <div className="card-row align-row" aria-label="对齐">
        <span className="card-label">对齐</span>
        {ALIGN_ACTIONS.map(([mode, label, Icon, title]) => (
          <button type="button" key={mode} className="icon-button" onClick={() => onAlign(mode)} aria-label={label} title={title || label}>
            <Icon size={15} />
          </button>
        ))}
      </div>
      <div className="card-row distribute-row" aria-label="等距分布">
        {DISTRIBUTE_ACTIONS.map(([axis, label, Icon]) => (
          <button
            type="button"
            key={axis}
            className="icon-button"
            onClick={() => onDistribute(axis)}
            disabled={count < 3}
            aria-label={label}
            title={count < 3 ? `${label}（至少 3 个对象）` : label}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <div className="card-row">
        <button type="button" className="icon-button" onClick={onDuplicate} aria-label="复制所选" title="复制所选（⌘D）">
          <Copy size={14} /> 复制
        </button>
        <button type="button" className="icon-button" onClick={onClearExtra} aria-label="取消加选" title="只保留主选中（Esc）">
          取消加选
        </button>
        <button type="button" className="icon-button danger" onClick={onDelete} aria-label="删除所选" title="删除所选（Delete）">
          <Trash2 size={14} /> 删除
        </button>
      </div>
    </div>
  );
}
