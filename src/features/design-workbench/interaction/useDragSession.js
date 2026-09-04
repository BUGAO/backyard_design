import { useEffect } from "react";

// 指针在对象上按下 → 选中并开始拖拽；OrbitControls 在拖拽期间暂停，
// 松开立即恢复 —— 视角与编辑不再互斥。
export function useDragSession({ dragging, setDragging, onSelect }) {
  function beginDrag(event, drag, sel) {
    event.stopPropagation();
    onSelect(sel);
    setDragging(drag);
  }

  function endDrag() {
    setDragging(null);
  }

  useEffect(() => {
    if (!dragging) return undefined;
    window.addEventListener("pointerup", endDrag);
    return () => window.removeEventListener("pointerup", endDrag);
  }, [dragging]);

  return { beginDrag, endDrag };
}
