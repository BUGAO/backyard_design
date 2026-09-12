import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { dispatchShortcut, dispatchShortcutUp, isTypingTarget, useEditorShortcuts } from "./useEditorShortcuts.js";

function createHandlers(overrides = {}) {
  return {
    undo: vi.fn(),
    redo: vi.fn(),
    clearSelection: vi.fn(),
    deleteSelection: vi.fn(() => true),
    nudgeSelection: vi.fn(() => true),
    rotateSelection: vi.fn(() => true),
    cancelPlacement: vi.fn(() => false),
    closeLegend: vi.fn(() => false),
    toggleLegend: vi.fn(),
    ...overrides
  };
}

function press(key, init = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

describe("isTypingTarget", () => {
  test("input/textarea/select/contenteditable 为 true，button 与非元素为 false", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("select"))).toBe(true);
    const editable = document.createElement("div");
    Object.defineProperty(editable, "isContentEditable", { value: true });
    expect(isTypingTarget(editable)).toBe(true);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(document.createElement("div"))).toBe(false);
    expect(isTypingTarget(window)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("dispatchShortcut 键位表", () => {
  test("⌘Z/⌃Z 撤销，⇧⌘Z/⌃Y 重做，Alt 组合不处理", () => {
    const handlers = createHandlers();
    expect(dispatchShortcut({ key: "z", metaKey: true }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "Z", ctrlKey: true }, handlers)).toBe(true);
    expect(handlers.undo).toHaveBeenCalledTimes(2);
    expect(dispatchShortcut({ key: "z", metaKey: true, shiftKey: true }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "y", ctrlKey: true }, handlers)).toBe(true);
    expect(handlers.redo).toHaveBeenCalledTimes(2);
    expect(dispatchShortcut({ key: "z", altKey: true }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "Delete", metaKey: true }, handlers)).toBe(false);
    expect(handlers.deleteSelection).not.toHaveBeenCalled();
  });

  test("Delete/Backspace 只在真的删除了对象时拦截", () => {
    const handlers = createHandlers({ deleteSelection: vi.fn(() => false) });
    expect(dispatchShortcut({ key: "Delete" }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "Backspace" }, createHandlers())).toBe(true);
  });

  test("方向键微调：↑=北=z−、→=东=x+，Shift 为 0.5m", () => {
    const handlers = createHandlers();
    dispatchShortcut({ key: "ArrowRight" }, handlers);
    expect(handlers.nudgeSelection).toHaveBeenLastCalledWith(0.1, 0);
    dispatchShortcut({ key: "ArrowUp", shiftKey: true }, handlers);
    expect(handlers.nudgeSelection).toHaveBeenLastCalledWith(0, -0.5);
    dispatchShortcut({ key: "ArrowLeft" }, handlers);
    expect(handlers.nudgeSelection).toHaveBeenLastCalledWith(-0.1, 0);
    dispatchShortcut({ key: "ArrowDown" }, handlers);
    expect(handlers.nudgeSelection).toHaveBeenLastCalledWith(0, 0.1);
    expect(dispatchShortcut({ key: "ArrowDown" }, createHandlers({ nudgeSelection: vi.fn(() => false) }))).toBe(false);
  });

  test("R/⇧R 旋转 ±15°，按住重复时忽略", () => {
    const handlers = createHandlers();
    expect(dispatchShortcut({ key: "r" }, handlers)).toBe(true);
    expect(handlers.rotateSelection).toHaveBeenLastCalledWith(15);
    dispatchShortcut({ key: "R", shiftKey: true }, handlers);
    expect(handlers.rotateSelection).toHaveBeenLastCalledWith(-15);
    expect(dispatchShortcut({ key: "r", repeat: true }, handlers)).toBe(false);
    expect(handlers.rotateSelection).toHaveBeenCalledTimes(2);
  });

  test("Esc 顺序：取消放置 → 关闭说明 → 取消选中；? 切换说明", () => {
    const placing = createHandlers({ cancelPlacement: vi.fn(() => true) });
    dispatchShortcut({ key: "Escape" }, placing);
    expect(placing.closeLegend).not.toHaveBeenCalled();
    expect(placing.clearSelection).not.toHaveBeenCalled();

    const legend = createHandlers({ closeLegend: vi.fn(() => true) });
    dispatchShortcut({ key: "Escape" }, legend);
    expect(legend.clearSelection).not.toHaveBeenCalled();

    const plain = createHandlers();
    expect(dispatchShortcut({ key: "Escape" }, plain)).toBe(true);
    expect(plain.clearSelection).toHaveBeenCalledTimes(1);

    expect(dispatchShortcut({ key: "?", shiftKey: true }, plain)).toBe(true);
    expect(plain.toggleLegend).toHaveBeenCalledTimes(1);
    expect(dispatchShortcut({ key: "a" }, plain)).toBe(false);
  });
});

describe("useEditorShortcuts 守卫", () => {
  test("window keydown 触发并 preventDefault；卸载后不再响应", () => {
    const handlers = createHandlers();
    const { unmount } = renderHook(() => useEditorShortcuts(handlers));
    const event = press("z", { metaKey: true });
    expect(handlers.undo).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);

    const untouched = press("Delete");
    expect(handlers.deleteSelection).toHaveBeenCalledTimes(1);
    expect(untouched.defaultPrevented).toBe(true);

    unmount();
    press("z", { metaKey: true });
    expect(handlers.undo).toHaveBeenCalledTimes(1);
  });

  test("⌘S / ⌃S 立即保存：输入框里、拖拽中也拦截（浏览器「存储网页」无意义），enabled=false 时放行", () => {
    const handlers = createHandlers({ save: vi.fn(), isDragging: () => true });
    const { unmount } = renderHook(() => useEditorShortcuts(handlers));
    const input = document.createElement("input");
    document.body.appendChild(input);
    const inInput = new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(inInput);
    expect(handlers.save).toHaveBeenCalledTimes(1);
    expect(inInput.defaultPrevented).toBe(true);
    const ctrl = press("S", { ctrlKey: true });
    expect(handlers.save).toHaveBeenCalledTimes(2);
    expect(ctrl.defaultPrevented).toBe(true);
    // 拖拽中其它键仍放行
    const escape = press("Escape");
    expect(handlers.clearSelection).not.toHaveBeenCalled();
    expect(escape.defaultPrevented).toBe(false);
    input.remove();
    unmount();

    const disabled = createHandlers({ save: vi.fn(), enabled: false });
    const disabledHook = renderHook(() => useEditorShortcuts(disabled));
    press("s", { metaKey: true });
    expect(disabled.save).not.toHaveBeenCalled();
    disabledHook.unmount();
  });

  test("isComposing、isDragging()、enabled=false 时全部放行", () => {
    const composing = createHandlers();
    const composingHook = renderHook(() => useEditorShortcuts(composing));
    press("z", { metaKey: true, isComposing: true });
    expect(composing.undo).not.toHaveBeenCalled();
    composingHook.unmount();

    const dragging = createHandlers({ isDragging: () => true });
    const draggingHook = renderHook(() => useEditorShortcuts(dragging));
    const escape = press("Escape");
    expect(dragging.clearSelection).not.toHaveBeenCalled();
    expect(escape.defaultPrevented).toBe(false);
    draggingHook.unmount();

    const disabled = createHandlers({ enabled: false });
    const disabledHook = renderHook(() => useEditorShortcuts(disabled));
    press("Delete");
    expect(disabled.deleteSelection).not.toHaveBeenCalled();
    disabledHook.unmount();

    // 多边形绘制中：Enter / Esc / ⌫ 归绘制工具，⌘Z 等也不处理
    const drawing = createHandlers({ isDrawing: () => true });
    renderHook(() => useEditorShortcuts(drawing));
    const backspace = press("Backspace");
    expect(drawing.deleteSelection).not.toHaveBeenCalled();
    expect(backspace.defaultPrevented).toBe(false);
    press("Escape");
    expect(drawing.clearSelection).not.toHaveBeenCalled();
    press("z", { metaKey: true });
    expect(drawing.undo).not.toHaveBeenCalled();
  });

  test("焦点在输入控件时交给浏览器（Delete 只删字符，⌘Z 原生撤销）", () => {
    const handlers = createHandlers();
    renderHook(() => useEditorShortcuts(handlers));
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "Delete" });
    fireEvent.keyDown(input, { key: "z", metaKey: true });
    fireEvent.keyDown(input, { key: "ArrowRight" });
    expect(handlers.deleteSelection).not.toHaveBeenCalled();
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(handlers.nudgeSelection).not.toHaveBeenCalled();
    input.remove();

    const button = document.createElement("button");
    document.body.appendChild(button);
    fireEvent.keyDown(button, { key: "ArrowRight" });
    expect(handlers.nudgeSelection).toHaveBeenCalledWith(0.1, 0);
    button.remove();
  });

  test("回调每次渲染更新，监听器不重绑", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const first = createHandlers();
    const { rerender } = renderHook((props) => useEditorShortcuts(props), { initialProps: first });
    const bindings = addSpy.mock.calls.filter(([type]) => type === "keydown").length;
    const second = createHandlers();
    rerender(second);
    press("?");
    expect(first.toggleLegend).not.toHaveBeenCalled();
    expect(second.toggleLegend).toHaveBeenCalledTimes(1);
    expect(addSpy.mock.calls.filter(([type]) => type === "keydown").length).toBe(bindings);
    addSpy.mockRestore();
  });
});

describe("多选快捷键（F4）", () => {
  test("⌘D / ⌃D 复制所选、⌘A / ⌃A 全选：总是拦截；M 切换框选模式（按住重复忽略、无处理器不拦截）", () => {
    const handlers = createHandlers({ duplicateSelection: vi.fn(() => false), selectAll: vi.fn(() => true), toggleMarquee: vi.fn(() => true) });
    expect(dispatchShortcut({ key: "d", metaKey: true }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "D", ctrlKey: true }, handlers)).toBe(true);
    expect(handlers.duplicateSelection).toHaveBeenCalledTimes(2);
    expect(dispatchShortcut({ key: "a", metaKey: true }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "A", ctrlKey: true }, handlers)).toBe(true);
    expect(handlers.selectAll).toHaveBeenCalledTimes(2);
    expect(handlers.undo).not.toHaveBeenCalled();

    expect(dispatchShortcut({ key: "m" }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "M" }, handlers)).toBe(true);
    expect(handlers.toggleMarquee).toHaveBeenCalledTimes(2);
    expect(dispatchShortcut({ key: "m", repeat: true }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "m", metaKey: true }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "m" }, createHandlers())).toBe(false);
    // 没接 ⌘D / ⌘A 处理器时也拦截（浏览器的书签 / 全选页面在编辑器里没有意义）
    expect(dispatchShortcut({ key: "d", metaKey: true }, createHandlers())).toBe(true);
  });

  test("Esc 顺序：取消放置 → 关闭说明 → 取消加选 → 取消选中", () => {
    const withExtra = createHandlers({ clearExtra: vi.fn(() => true) });
    expect(dispatchShortcut({ key: "Escape" }, withExtra)).toBe(true);
    expect(withExtra.clearExtra).toHaveBeenCalledTimes(1);
    expect(withExtra.clearSelection).not.toHaveBeenCalled();

    const legendFirst = createHandlers({ closeLegend: vi.fn(() => true), clearExtra: vi.fn(() => true) });
    dispatchShortcut({ key: "Escape" }, legendFirst);
    expect(legendFirst.clearExtra).not.toHaveBeenCalled();

    const noExtra = createHandlers({ clearExtra: vi.fn(() => false) });
    dispatchShortcut({ key: "Escape" }, noExtra);
    expect(noExtra.clearExtra).toHaveBeenCalledTimes(1);
    expect(noExtra.clearSelection).toHaveBeenCalledTimes(1);
  });

  test("window 级 ⌘D 触发 duplicateSelection 并 preventDefault", () => {
    const handlers = createHandlers({ duplicateSelection: vi.fn(() => true) });
    const { unmount } = renderHook(() => useEditorShortcuts(handlers));
    const event = press("d", { metaKey: true });
    expect(handlers.duplicateSelection).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    unmount();
  });
});

describe("植物刷快捷键（F5）", () => {
  test("B 按下 armBrush（按住重复 / 带修饰键 / 无处理器不拦截），keyup 松开 disarmBrush；Esc 在关说明之后、取消加选之前退出刷子", () => {
    const handlers = createHandlers({ armBrush: vi.fn(() => true), disarmBrush: vi.fn(() => true), clearExtra: vi.fn(() => true), exitBrush: vi.fn(() => true) });
    expect(dispatchShortcut({ key: "b" }, handlers)).toBe(true);
    expect(dispatchShortcut({ key: "B" }, handlers)).toBe(true);
    expect(handlers.armBrush).toHaveBeenCalledTimes(2);
    expect(dispatchShortcut({ key: "b", repeat: true }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "b", metaKey: true }, handlers)).toBe(false);
    expect(dispatchShortcut({ key: "b" }, createHandlers())).toBe(false);
    expect(dispatchShortcut({ key: "b" }, createHandlers({ armBrush: vi.fn(() => false) }))).toBe(false);

    expect(dispatchShortcutUp({ key: "b" }, handlers)).toBe(true);
    expect(dispatchShortcutUp({ key: "B", shiftKey: true }, handlers)).toBe(true);
    expect(handlers.disarmBrush).toHaveBeenCalledTimes(2);
    expect(dispatchShortcutUp({ key: "b", ctrlKey: true }, handlers)).toBe(false);
    expect(dispatchShortcutUp({ key: "m" }, handlers)).toBe(false);
    expect(dispatchShortcutUp({ key: "b" }, createHandlers())).toBe(false);

    expect(dispatchShortcut({ key: "Escape" }, handlers)).toBe(true);
    expect(handlers.exitBrush).toHaveBeenCalledTimes(1);
    expect(handlers.clearExtra).not.toHaveBeenCalled();
    const legendFirst = createHandlers({ closeLegend: vi.fn(() => true), exitBrush: vi.fn(() => true) });
    dispatchShortcut({ key: "Escape" }, legendFirst);
    expect(legendFirst.exitBrush).not.toHaveBeenCalled();
  });

  test("window 级：keydown B 装刷并 preventDefault，keyup B 收刷；焦点在输入框内两者都不处理；拖拽中 keyup 仍收刷", () => {
    const handlers = createHandlers({ armBrush: vi.fn(() => true), disarmBrush: vi.fn(() => true) });
    const { unmount } = renderHook(() => useEditorShortcuts(handlers));
    const down = press("b");
    expect(handlers.armBrush).toHaveBeenCalledTimes(1);
    expect(down.defaultPrevented).toBe(true);
    const up = new KeyboardEvent("keyup", { key: "b", bubbles: true, cancelable: true });
    window.dispatchEvent(up);
    expect(handlers.disarmBrush).toHaveBeenCalledTimes(1);
    expect(up.defaultPrevented).toBe(true);

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "b" });
    fireEvent.keyUp(input, { key: "b" });
    expect(handlers.armBrush).toHaveBeenCalledTimes(1);
    expect(handlers.disarmBrush).toHaveBeenCalledTimes(1);
    input.remove();
    unmount();

    // 一笔刷到一半松开 B：keydown 被「拖拽中」守卫放行，keyup 仍要能收刷
    const dragging = createHandlers({ isDragging: () => true, armBrush: vi.fn(() => true), disarmBrush: vi.fn(() => true) });
    const draggingHook = renderHook(() => useEditorShortcuts(dragging));
    press("b");
    expect(dragging.armBrush).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "b", bubbles: true, cancelable: true }));
    expect(dragging.disarmBrush).toHaveBeenCalledTimes(1);
    draggingHook.unmount();
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "b", bubbles: true, cancelable: true }));
    expect(dragging.disarmBrush).toHaveBeenCalledTimes(1);
  });
});
