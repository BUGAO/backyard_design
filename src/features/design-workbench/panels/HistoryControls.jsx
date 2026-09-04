import { Keyboard, Redo2, Undo2 } from "lucide-react";

import { ShortcutLegend } from "./ShortcutLegend.jsx";

// 顶栏撤销/重做/快捷键按钮组；快捷键说明作为按钮下方的弹层挂在同一容器里。

export function HistoryControls({ canUndo, canRedo, undoLabel, redoLabel, onUndo, onRedo, legendOpen, setLegendOpen }) {
  return (
    <div className="history-controls" role="group" aria-label="历史操作">
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label="撤销"
        aria-keyshortcuts="Meta+Z Control+Z"
        title={canUndo ? `撤销：${undoLabel}（⌘Z）` : "撤销（⌘Z）"}
      >
        <Undo2 size={15} />
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        aria-label="重做"
        aria-keyshortcuts="Meta+Shift+Z Control+Y"
        title={canRedo ? `重做：${redoLabel}（⇧⌘Z）` : "重做（⇧⌘Z）"}
      >
        <Redo2 size={15} />
      </button>
      <button
        type="button"
        className={legendOpen ? "active" : ""}
        onClick={() => setLegendOpen(!legendOpen)}
        aria-label="快捷键"
        aria-pressed={legendOpen}
        title="快捷键（?）"
      >
        <Keyboard size={15} />
      </button>
      <ShortcutLegend open={legendOpen} onClose={() => setLegendOpen(false)} />
    </div>
  );
}
