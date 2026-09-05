import { useEffect, useRef } from "react";

// 编辑器快捷键（window 级 keydown）。挂在 Workbench 而不是 GardenScene：指针悬停在面板上
// 时也应生效，而且 <canvas> 不获焦点。
//
// 键位：⌘Z/⌃Z 撤销；⇧⌘Z/⌃Y/⌃⇧Z 重做；Delete/Backspace 删除选中；Esc 取消放置 → 关说明 → 取消选中；
// 方向键微调 0.1m（Shift 0.5m，↑=北=z−，→=东=x+）；R/⇧R 结构 ±15°；? 切换快捷键说明。
// 守卫：enabled=false、输入法合成中、拖拽进行中（Esc 交给拖拽工具）、多边形绘制中（Enter / Esc / ⌫ 交给绘制工具）、
// 焦点在输入控件时全部放行。

export function isTypingTarget(target) {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

const NUDGE_DIRECTIONS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0]
};

// 返回 true 表示已处理（调用方 preventDefault）。各动作回调返回 boolean 表示是否真的作用于某个对象，
// 没有选中时方向键/Delete 不拦截，页面保持原生行为。
export function dispatchShortcut(event, handlers) {
  const key = event.key;
  const lower = typeof key === "string" && key.length === 1 ? key.toLowerCase() : key;
  const modifier = event.metaKey || event.ctrlKey;

  if (modifier && lower === "z") {
    if (event.shiftKey) handlers.redo?.();
    else handlers.undo?.();
    return true;
  }
  if (modifier && lower === "y") {
    handlers.redo?.();
    return true;
  }
  if (modifier || event.altKey) return false;

  if (key === "Delete" || key === "Backspace") return !!handlers.deleteSelection?.();
  if (key === "Escape") {
    if (handlers.cancelPlacement?.()) return true;
    if (handlers.closeLegend?.()) return true;
    handlers.clearSelection?.();
    return true;
  }
  const direction = NUDGE_DIRECTIONS[key];
  if (direction) {
    const step = event.shiftKey ? 0.5 : 0.1;
    return !!handlers.nudgeSelection?.(direction[0] * step, direction[1] * step);
  }
  if (lower === "r") {
    if (event.repeat) return false;
    return !!handlers.rotateSelection?.(event.shiftKey ? -15 : 15);
  }
  if (key === "?") {
    handlers.toggleLegend?.();
    return true;
  }
  return false;
}

export function useEditorShortcuts(handlers) {
  // 每次渲染存最新回调，监听器只绑定一次。
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    function onKeyDown(event) {
      const current = handlersRef.current;
      if (current.enabled === false || event.isComposing || current.isDragging?.() || current.isDrawing?.()) return;
      if (isTypingTarget(event.target)) return;
      if (dispatchShortcut(event, current)) event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
