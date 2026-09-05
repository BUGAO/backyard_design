import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { CANVAS_RECT, clientOf, orthoTopCamera } from "./cameras.testkit.js";
import { resetCursorLayers } from "./cursor.js";
import { interactionStore, isDrawing, resetInteraction, selectDraw } from "./interactionStore.js";
import { shouldIgnorePointerMissed } from "./useDragTool.js";
import { CLOSE_RADIUS_M, CLOSE_RADIUS_PX, DRAW_HINT, DRAW_REJECTIONS, closeRadiusFor, normalizeDrawSpec, usePolygonDraw } from "./usePolygonDraw.js";

// 多边形绘制工具：正交俯视相机（zoom 60 → 1m = 60px），画布 1440×900，点击 = 同一点的 pointerdown + pointerup。

const template = createBuiltinTemplate();

function pointerEvent(type, init = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: 7, clientX: 0, clientY: 0, button: 0, ...init });
  return event;
}

function keyEvent(key) {
  return new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
}

function setup() {
  const camera = orthoTopCamera({ zoom: 60 });
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ ...CANVAS_RECT, right: CANVAS_RECT.width, bottom: CANVAS_RECT.height });
  document.body.appendChild(canvas);
  const bridgeRef = { current: { get: () => ({ camera, gl: { domElement: canvas } }) } };
  const frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const tick = () => frames.splice(0).forEach((callback) => callback());
  const callbacks = { onCommit: vi.fn(), onCancel: vi.fn(), onReject: vi.fn() };
  const hook = renderHook(() => usePolygonDraw({ bridgeRef, templateRef: { current: template }, sceneElementRef: { current: canvas }, ...callbacks }));
  const at = (x, z) => clientOf(camera, [x, 0, z]);
  const click = (x, z, target = canvas, extra = {}) => {
    const point = at(x, z);
    target.dispatchEvent(pointerEvent("pointerdown", { ...point, ...extra }));
    target.dispatchEvent(pointerEvent("pointerup", { ...point, ...extra }));
  };
  return { tool: hook.result.current, unmount: hook.unmount, canvas, tick, callbacks, at, click };
}

const draw = () => selectDraw(interactionStore.getState());

afterEach(async () => {
  vi.unstubAllGlobals();
  resetInteraction();
  resetCursorLayers();
  document.body.innerHTML = "";
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("usePolygonDraw", () => {
  test("规格校验与闭合半径", () => {
    expect(normalizeDrawSpec({ areaKind: "area", extra: 1 })).toEqual({ areaKind: "area" });
    expect(normalizeDrawSpec({ areaKind: "surface", surface: "deck" })).toEqual({ areaKind: "surface", surface: "deck" });
    expect(normalizeDrawSpec({ areaKind: "surface", surface: "marble" })).toBeNull();
    expect(normalizeDrawSpec({ areaKind: "plant" })).toBeNull();
    expect(normalizeDrawSpec(null)).toBeNull();
    expect(closeRadiusFor(orthoTopCamera({ zoom: 60 }))).toBeCloseTo(CLOSE_RADIUS_PX / 60);
    expect(closeRadiusFor({ isPerspectiveCamera: true })).toBe(CLOSE_RADIUS_M);
    expect(closeRadiusFor(null)).toBe(CLOSE_RADIUS_M);
    expect(DRAW_HINT).toMatch(/Enter/);
    expect(DRAW_HINT).toMatch(/Esc/);
  });

  test("beginDraw → 点击加顶点（吸 0.1 网格）、>3px 的按下不加点、指针移动更新橡皮筋、Backspace 退一步、Enter 不足 3 点拒绝、3 点后 Enter 闭合并提交", () => {
    const { tool, canvas, tick, callbacks, at, click } = setup();
    let began;
    act(() => {
      began = tool.beginDraw({ areaKind: "surface", surface: "path" });
    });
    expect(began).toBe(true);
    expect(tool.isDrawing()).toBe(true);
    expect(isDrawing()).toBe(true);
    expect(draw()).toEqual({ spec: { areaKind: "surface", surface: "path" }, points: [], cursor: null, closable: false });
    expect(document.body.style.cursor).toBe("crosshair");
    expect(shouldIgnorePointerMissed()).toBe(true);

    act(() => click(1.03, 2.02));
    expect(draw().points).toEqual([[1, 2]]);

    // 平移（按下后移动 40px 再松开）：不是点击
    act(() => {
      const from = at(3, 2);
      canvas.dispatchEvent(pointerEvent("pointerdown", from));
      canvas.dispatchEvent(pointerEvent("pointermove", { clientX: from.clientX + 40, clientY: from.clientY }));
      canvas.dispatchEvent(pointerEvent("pointerup", { clientX: from.clientX + 40, clientY: from.clientY }));
    });
    expect(draw().points).toEqual([[1, 2]]);

    // 指针移动：rAF 节流后更新 cursor（吸网格）
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointermove", at(3.04, 2.01)));
      canvas.dispatchEvent(pointerEvent("pointermove", at(3.06, 1.98)));
    });
    expect(draw().cursor).toBeNull();
    act(() => tick());
    expect(draw().cursor).toEqual({ x: 3.1, z: 2 });
    expect(draw().closable).toBe(false);

    act(() => click(3, 2));
    act(() => click(3, 4));
    expect(draw().points).toEqual([[1, 2], [3, 2], [3, 4]]);

    // Backspace 退一步；不足 3 点时 Enter 拒绝并保持会话
    act(() => window.dispatchEvent(keyEvent("Backspace")));
    expect(draw().points).toEqual([[1, 2], [3, 2]]);
    let enter = keyEvent("Enter");
    act(() => window.dispatchEvent(enter));
    expect(callbacks.onReject).toHaveBeenLastCalledWith(DRAW_REJECTIONS.tooFew);
    expect(callbacks.onCommit).not.toHaveBeenCalled();
    expect(enter.defaultPrevented).toBe(true);
    expect(tool.isDrawing()).toBe(true);

    act(() => click(3, 4));
    act(() => click(1, 4));
    enter = keyEvent("Enter");
    act(() => window.dispatchEvent(enter));
    expect(callbacks.onCommit).toHaveBeenCalledWith({ areaKind: "surface", surface: "path" }, [[1, 2], [3, 2], [3, 4], [1, 4]]);
    expect(tool.isDrawing()).toBe(false);
    expect(draw()).toBeNull();
    expect(document.body.style.cursor).toBe("");
    // 闭合后的那一次 click 不算点空（刚建好的区域不被取消选中）
    expect(shouldIgnorePointerMissed()).toBe(true);
    window.dispatchEvent(new Event("click", { bubbles: true }));
    expect(shouldIgnorePointerMissed()).toBe(false);
    // 会话结束后的点击不再落点
    act(() => click(5, 5));
    expect(draw()).toBeNull();
    expect(callbacks.onCommit).toHaveBeenCalledTimes(1);
  });

  test("靠近首顶点点击即闭合（正交 12px / zoom）；closable 随指针进出首顶点半径变化", () => {
    const { tool, canvas, tick, callbacks, at, click } = setup();
    act(() => tool.beginDraw({ areaKind: "area" }));
    act(() => click(0, 0));
    act(() => click(2, 0));
    act(() => click(2, 2));
    // 12px / 60 = 0.2m：0.1m 处可闭合，0.5m 处不可
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointermove", at(0.1, 0.1)));
      tick();
    });
    expect(draw().closable).toBe(true);
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointermove", at(0.5, 0)));
      tick();
    });
    expect(draw().closable).toBe(false);
    act(() => click(0.1, 0.1));
    expect(callbacks.onCommit).toHaveBeenCalledWith({ areaKind: "area" }, [[0, 0], [2, 0], [2, 2]]);
    expect(callbacks.onReject).not.toHaveBeenCalled();
    expect(draw()).toBeNull();
  });

  test("自交的边被拒绝、重复顶点被拒绝、画布外的点击不落点、右键不落点、Esc 取消并回调", () => {
    const { tool, callbacks, click } = setup();
    act(() => tool.beginDraw({ areaKind: "exclusion" }));
    act(() => click(0, 0));
    act(() => click(2, 0));
    act(() => click(2, 2));
    act(() => click(1, -1));
    expect(callbacks.onReject).toHaveBeenLastCalledWith(DRAW_REJECTIONS.crossing);
    expect(draw().points).toHaveLength(3);
    act(() => click(2.02, 2.01));
    expect(callbacks.onReject).toHaveBeenLastCalledWith(DRAW_REJECTIONS.duplicate);
    expect(draw().points).toHaveLength(3);
    act(() => click(0, 3, document.body));
    act(() => click(0, 3, undefined, { button: 2 }));
    expect(draw().points).toHaveLength(3);

    const escape = keyEvent("Escape");
    act(() => window.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(callbacks.onCancel).toHaveBeenCalledWith({ areaKind: "exclusion" }, [[0, 0], [2, 0], [2, 2]]);
    expect(callbacks.onCommit).not.toHaveBeenCalled();
    expect(draw()).toBeNull();
    expect(tool.isDrawing()).toBe(false);
    expect(document.body.style.cursor).toBe("");
  });

  test("焦点在输入框里时 Enter / Backspace / Esc 放行给浏览器；非法规格不开始；再次 beginDraw 先取消上一段；卸载时取消", () => {
    const { tool, unmount, callbacks, click } = setup();
    expect(tool.beginDraw({ areaKind: "surface", surface: "marble" })).toBe(false);
    expect(draw()).toBeNull();

    act(() => tool.beginDraw({ areaKind: "area" }));
    act(() => click(0, 0));
    act(() => click(2, 0));
    act(() => click(2, 2));
    const input = document.createElement("input");
    document.body.appendChild(input);
    const enter = keyEvent("Enter");
    act(() => input.dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(false);
    expect(callbacks.onCommit).not.toHaveBeenCalled();
    act(() => input.dispatchEvent(keyEvent("Backspace")));
    expect(draw().points).toHaveLength(3);
    act(() => input.dispatchEvent(keyEvent("Escape")));
    expect(tool.isDrawing()).toBe(true);

    act(() => tool.beginDraw({ areaKind: "surface", surface: "deck" }));
    expect(callbacks.onCancel).toHaveBeenCalledTimes(1);
    expect(draw()).toEqual({ spec: { areaKind: "surface", surface: "deck" }, points: [], cursor: null, closable: false });

    unmount();
    expect(callbacks.onCancel).toHaveBeenCalledTimes(2);
    expect(draw()).toBeNull();
    expect(isDrawing()).toBe(false);
  });

  test("只有两个顶点时点回首顶点：按「顶点不足」拒绝、不落成与首顶点重合的第三点；三个点后同一点击即闭合", () => {
    const { tool, callbacks, click } = setup();
    act(() => tool.beginDraw({ areaKind: "area" }));
    act(() => click(0, 0));
    act(() => click(2, 0));
    act(() => click(0.02, 0.01));
    expect(callbacks.onReject).toHaveBeenLastCalledWith(DRAW_REJECTIONS.tooFew);
    expect(draw().points).toEqual([[0, 0], [2, 0]]);
    expect(callbacks.onCommit).not.toHaveBeenCalled();
    act(() => click(2, 2));
    act(() => click(0.02, 0.01));
    expect(callbacks.onCommit).toHaveBeenCalledWith({ areaKind: "area" }, [[0, 0], [2, 0], [2, 2]]);
    expect(callbacks.onReject).toHaveBeenCalledTimes(1);
  });

  test("addVertex / undoVertex / finishDraw 也可由场景 API 直接调用（Playwright / 门面）", () => {
    const { tool, callbacks } = setup();
    expect(tool.addVertex(1, 1)).toBe(false);
    expect(tool.finishDraw()).toBe(false);
    expect(tool.cancelDraw()).toBe(false);
    act(() => tool.beginDraw({ areaKind: "area" }));
    expect(tool.addVertex(0, 0)).toBe(true);
    expect(tool.addVertex(2, 0)).toBe(true);
    expect(tool.addVertex(2, 2)).toBe(true);
    expect(tool.addVertex(99, 99)).toBe(true); // 夹到花园边界（templateBounds 外扩 0.2m）
    expect(draw().points.at(-1)).toEqual([6.4, 4.3]);
    expect(tool.undoVertex()).toBe(true);
    expect(tool.finishDraw()).toBe(true);
    expect(callbacks.onCommit).toHaveBeenCalledWith({ areaKind: "area" }, [[0, 0], [2, 0], [2, 2]]);
  });
});
