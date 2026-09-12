// 快捷键说明弹层：? 或顶栏按钮切换，Esc 关闭。

const SHORTCUTS = [
  ["⌘S / Ctrl+S", "立即保存（每次改动后本来也会自动保存）"],
  ["⌘Z / Ctrl+Z", "撤销"],
  ["⇧⌘Z / Ctrl+Y", "重做"],
  ["⌘D / Ctrl+D", "复制所选（副本向东南偏移 0.5 m）"],
  ["⌘A / Ctrl+A", "全选（种植模式：全部植物组；建造模式：全部模板项）"],
  ["⌘ / Ctrl + 点击", "加选 / 取消加选（画布对象或植物列表行）"],
  ["Shift + 左键拖（平面）", "框选；环绕视角用工具条「框选模式」"],
  ["M", "切换框选模式"],
  ["B（按住）", "植物刷：选中植物组后沿种植床拖动按株距落株；面板「刷种」为粘性模式，再点或 Esc 退出"],
  ["Delete / ⌫", "删除选中（单株 / 整组 / 结构 / 区域 / 多边形顶点；多选时全部删除）"],
  ["Esc", "取消放置 → 关闭本说明 → 退出植物刷 → 取消加选 → 取消选中"],
  ["↑ ↓ ← →", "微调 0.1 m，按住 Shift 为 0.5 m"],
  ["Alt（拖动中）", "临时反转吸附"],
  ["R / ⇧R", "结构顺时针 / 逆时针旋转 15°"],
  ["Enter / ⌫ / Esc（绘制中）", "闭合多边形 / 退一个顶点 / 取消绘制"],
  ["?", "显示 / 隐藏本说明"]
];

export function ShortcutLegend({ open, onClose }) {
  if (!open) return null;
  return (
    <section className="shortcut-legend" role="dialog" aria-label="快捷键说明">
      <div className="shortcut-legend-head">
        <strong>快捷键</strong>
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭快捷键说明">✕</button>
      </div>
      <dl>
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys}>
            <dt><kbd>{keys}</kbd></dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <p className="card-hint">焦点在输入框内时交给浏览器处理；拖拽或多边形绘制进行中其余快捷键暂停。</p>
    </section>
  );
}
