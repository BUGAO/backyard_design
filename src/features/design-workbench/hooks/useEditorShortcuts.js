import { useEffect, useRef } from "react";

import { isTypingTarget } from "../interaction/dom.js";

// 编辑器快捷键（window 级 keydown）。挂在 Workbench 而不是 GardenScene：指针悬停在面板上
// 时也应生效，而且 <canvas> 不获焦点。
//
// 键位：⌘Z/⌃Z 撤销；⇧⌘Z/⌃Y/⌃⇧Z 重做；⌘D/⌃D 复制所选；⌘A/⌃A 全选；M 切换框选模式；
// B（按住，无修饰键、不重复）armBrush 装上植物刷、松开 keyup disarmBrush（F5）；
// Delete/Backspace 删除选中；Esc 取消放置 → 关说明 → 退出植物刷（exitBrush）→ 取消加选（extra）→ 取消选中；
// 方向键微调 0.1m（Shift 0.5m，↑=北=z−，→=东=x+）；R/⇧R 结构 ±15°；? 切换快捷键说明。
// 守卫：enabled=false、输入法合成中、拖拽进行中（Esc 交给拖拽工具）、多边形绘制中（Enter / Esc / ⌫ 交给绘制工具）、
// 焦点在输入控件时全部放行。B 的 keyup 不受「拖拽进行中」守卫：一笔刷到一半松开 B 也要能收刷（非粘性）。

// isTypingTarget 住在 interaction/dom.js（绘制工具也用，且不依赖本模块）；这里保留导出给测试与调用方。
export { isTypingTarget };

const NUDGE_DIRECTIONS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0]
};

export function isSaveShortcut(event) {
  const key = typeof event.key === "string" && event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return (event.metaKey || event.ctrlKey) && key === "s";
}

// keyup：松开 B → disarmBrush（只在没有修饰键时；返回是否处理）。
export function dispatchShortcutUp(event, handlers) {
  const key = event.key;
  const lower = typeof key === "string" && key.length === 1 ? key.toLowerCase() : key;
  if (lower !== "b" || event.metaKey || event.ctrlKey || event.altKey) return false;
  return !!handlers.disarmBrush?.();
}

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
  // ⌘D / ⌘A 总是拦截（浏览器的「加书签」/「全选页面」在编辑器里没有意义）
  if (modifier && lower === "d") {
    handlers.duplicateSelection?.();
    return true;
  }
  if (modifier && lower === "a") {
    handlers.selectAll?.();
    return true;
  }
  // ⌘S 立即保存（平时每次改动后自动保存）：总是拦截，浏览器的「存储网页」在编辑器里没有意义（hook 层在输入框里也拦）
  if (isSaveShortcut(event)) {
    handlers.save?.();
    return true;
  }
  if (modifier || event.altKey) return false;

  if (key === "Delete" || key === "Backspace") return !!handlers.deleteSelection?.();
  if (key === "Escape") {
    if (handlers.cancelPlacement?.()) return true;
    if (handlers.closeLegend?.()) return true;
    if (handlers.exitBrush?.()) return true;
    if (handlers.clearExtra?.()) return true;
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
  if (lower === "m") {
    if (event.repeat) return false;
    return !!handlers.toggleMarquee?.();
  }
  if (lower === "b") {
    if (event.repeat) return false;
    return !!handlers.armBrush?.();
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
      if (current.enabled === false || event.isComposing) return;
      // ⌘S / ⌃S 在输入框里、拖拽 / 绘制中也拦截：浏览器的「存储网页」在编辑器里没有意义，立即保存总是安全的
      if (isSaveShortcut(event)) {
        current.save?.();
        event.preventDefault();
        return;
      }
      if (current.isDragging?.() || current.isDrawing?.()) return;
      if (isTypingTarget(event.target)) return;
      if (dispatchShortcut(event, current)) event.preventDefault();
    }
    function onKeyUp(event) {
      const current = handlersRef.current;
      if (current.enabled === false || event.isComposing) return;
      if (isTypingTarget(event.target)) return;
      if (dispatchShortcutUp(event, current)) event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);
}
