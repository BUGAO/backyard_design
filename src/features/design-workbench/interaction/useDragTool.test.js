import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { CANVAS_RECT, clientOf, orbitCamera } from "./cameras.testkit.js";
import { resetCursorLayers } from "./cursor.js";
import { interactionStore, resetInteraction } from "./interactionStore.js";
import { shouldIgnorePointerMissed, useDragTool } from "./useDragTool.js";

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const plantsById = { hydrangea: { spacingM: 1.25, matureHeightM: 1.2, matureSpreadM: 1.2 } };
const terrace = template.terraces[0];
const hydrangea = state.plants.find((plant) => plant.plantId === "hydrangea");
const specimen0 = hydrangea.specimens[0];

function pointerEvent(type, init = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: 7, clientX: 0, clientY: 0, button: 0, ...init });
  return event;
}

function setup({ bridgeControls } = {}) {
  // 正面视角：画面顶边在地平线以上，方便构造「射线朝天」的移动
  const camera = orbitCamera(template, "front");
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ ...CANVAS_RECT, right: CANVAS_RECT.width, bottom: CANVAS_RECT.height });
  document.body.appendChild(canvas);
  const bridgeRef = {
    current: { get: () => ({ camera, gl: { domElement: canvas }, size: { width: 1440, height: 900 }, controls: bridgeControls }) }
  };
  const controlsRef = { current: { enabled: true } };
  const frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const tick = () => frames.splice(0).forEach((callback) => callback());
  const callbacks = {
    onMovePlant: vi.fn(),
    onMoveTemplateItem: vi.fn(),
    onSelect: vi.fn(),
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    setDragging: vi.fn()
  };
  const hook = renderHook(() =>
    useDragTool({
      bridgeRef,
      controlsRef,
      templateRef: { current: template },
      stateRef: { current: state },
      plantsById,
      sceneElementRef: { current: canvas },
      ...callbacks
    })
  );
  const at = (point) => clientOf(camera, point);
  const downEvent = (point, extra = {}) => ({
    button: 0,
    pointerId: 7,
    ...at(point),
    point: { x: point[0], y: point[1], z: point[2] },
    stopPropagation: vi.fn(),
    ...extra
  });
  return { tool: hook.result.current, unmount: hook.unmount, camera, canvas, controlsRef, tick, callbacks, at, downEvent };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  resetInteraction();
  resetCursorLayers();
  document.body.innerHTML = "";
  // 现实里 Esc 之后总会有一次松手 + click；这里补上，清掉点空守卫的一次性监听。
  window.dispatchEvent(pointerEvent("pointerup"));
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("useDragTool", () => {
  test("按住拖：同步关 OrbitControls、选中、rAF 节流求解、松手同步落地并恢复", () => {
    const { tool, controlsRef, tick, callbacks, at, downEvent } = setup();
    const start = [specimen0.x, terrace.elevation, specimen0.z];
    const target = { kind: "plant", id: "hydrangea", index: 0, scope: "single" };
    const event = downEvent(start);

    let began;
    act(() => {
      began = tool.beginDrag(event, target);
    });
    expect(began).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(controlsRef.current.enabled).toBe(false);
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "plant", id: "hydrangea", index: 0 });
    expect(callbacks.setDragging).toHaveBeenCalledWith(target);
    expect(callbacks.onDragStart).toHaveBeenCalledWith(target, { mode: "pointer" });
    expect(interactionStore.getState().drag).toMatchObject({ mode: "pointer", pointerId: 7, target });
    expect(document.body.style.cursor).toBe("grabbing");

    // 一帧内两次 move 只求解一次；落点跨标高（台地 → 草坪）精确到指针处
    const mid = at([0, terrace.elevation, -1]);
    const lawn = at([2, 0, 3]);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", mid));
      window.dispatchEvent(pointerEvent("pointermove", lawn));
    });
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();
    act(() => tick());
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);
    const [id, x, z, options] = callbacks.onMovePlant.mock.calls[0];
    expect(id).toBe("hydrangea");
    expect(x).toBeCloseTo(2, 2);
    expect(z).toBeCloseTo(3, 2);
    expect(options).toEqual({ specimenIndex: 0 });
    expect(interactionStore.getState().drag.last.y).toBe(0);

    // 其他 pointerId 的移动忽略
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", { ...mid, pointerId: 9 }));
      tick();
    });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);

    // 射线朝天：粘住上一有效点，不分发
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", { clientX: 700, clientY: 0 }));
      tick();
    });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);

    // 松手：未落地的最后一步同步 flush，再恢复一切
    const final = at([-3, terrace.elevation, -0.5]);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", final));
      window.dispatchEvent(pointerEvent("pointerup", final));
    });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(2);
    expect(callbacks.onMovePlant.mock.calls[1][1]).toBeCloseTo(-3, 2);
    expect(callbacks.onMovePlant.mock.calls[1][2]).toBeCloseTo(-0.5, 2);
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: false, mode: "pointer" });
    expect(controlsRef.current.enabled).toBe(true);
    expect(interactionStore.getState().drag).toBeNull();
    expect(callbacks.setDragging).toHaveBeenLastCalledWith(null);
    expect(document.body.style.cursor).toBe("");

    // 拖动超过 3px 后紧随的 click 不算点空
    expect(shouldIgnorePointerMissed()).toBe(true);
    window.dispatchEvent(new Event("click", { bubbles: true }));
    expect(shouldIgnorePointerMissed()).toBe(false);
  });

  test("抓取偏移：抓在花头上跨标高拖动，花头留在指针下", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    const grabHeight = 1.2;
    const head = [specimen0.x, terrace.elevation + grabHeight, specimen0.z];
    act(() => {
      tool.beginDrag(downEvent(head), { kind: "plant", id: "hydrangea", index: 0, scope: "single" });
    });
    expect(interactionStore.getState().drag.grabHeight).toBeCloseTo(grabHeight, 6);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, grabHeight, 3])));
      tick();
    });
    const [, x, z] = callbacks.onMovePlant.mock.calls[0];
    expect(x).toBeCloseTo(2, 2);
    expect(z).toBeCloseTo(3, 2);
  });

  test("Escape 取消：不再落地，onDragEnd(cancelled: true)", () => {
    const { tool, controlsRef, callbacks, at, downEvent } = setup();
    const target = { kind: "plant", id: "hydrangea", index: 0, scope: "single" };
    act(() => {
      tool.beginDrag(downEvent([specimen0.x, terrace.elevation, specimen0.z]), target);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: true, mode: "pointer" });
    expect(controlsRef.current.enabled).toBe(true);
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("右键不开始；拖拽中再次按下不开新拖拽；整组拖动选中 index=null 并 moveSpecimens；≤3px 不守卫点空", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    const start = [specimen0.x, terrace.elevation, specimen0.z];
    expect(tool.beginDrag(downEvent(start, { button: 2 }), { kind: "plant", id: "hydrangea", index: 0, scope: "single" })).toBe(false);
    expect(interactionStore.getState().drag).toBeNull();

    act(() => {
      tool.beginDrag(downEvent(start), { kind: "plant", id: "hydrangea", index: 1, scope: "cluster" });
    });
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "plant", id: "hydrangea", index: null });
    const second = downEvent(start);
    expect(tool.beginDrag(second, { kind: "plant", id: "rose", index: 0, scope: "single" })).toBe(false);
    expect(second.stopPropagation).toHaveBeenCalled();
    expect(interactionStore.getState().drag.target.id).toBe("hydrangea");

    const nudge = { clientX: at(start).clientX + 1, clientY: at(start).clientY + 1 };
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", nudge));
      tick();
    });
    expect(callbacks.onMovePlant).toHaveBeenCalledWith("hydrangea", expect.any(Number), expect.any(Number), { moveSpecimens: true });
    act(() => window.dispatchEvent(pointerEvent("pointerup", nudge)));
    expect(shouldIgnorePointerMissed()).toBe(false);
  });

  test("拖台地 / 结构：排除自身求解、抓取偏移 + 0.05 取整", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    const grabPoint = [0.5, terrace.elevation, -1.0];
    act(() => {
      tool.beginDrag(downEvent(grabPoint), { kind: "terrace", id: terrace.id });
    });
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "terrace", id: terrace.id });
    const drag = interactionStore.getState().drag;
    expect(drag.grabHeight).toBeCloseTo(terrace.elevation, 6);
    expect(drag.offset.dx).toBeCloseTo(terrace.x - 0.5, 3);
    expect(drag.offset.dz).toBeCloseTo(terrace.z + 1.0, 3);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, terrace.elevation, 3])));
      tick();
    });
    expect(callbacks.onMoveTemplateItem).toHaveBeenCalledTimes(1);
    const [kind, id, x, z] = callbacks.onMoveTemplateItem.mock.calls[0];
    expect(kind).toBe("terrace");
    expect(id).toBe(terrace.id);
    expect(x).toBeCloseTo(1.5, 6);
    expect(z).toBeCloseTo(1.9, 6);
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([2, terrace.elevation, 3]))));

    const stairs = template.structures.find((structure) => structure.kind === "stairs");
    act(() => {
      tool.beginDrag(downEvent([stairs.x, 0.3, stairs.z + 0.5]), { kind: "structure", id: stairs.id });
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([3, 0.3, 2.5])));
      tick();
    });
    const [kind2, id2, x2, z2] = callbacks.onMoveTemplateItem.mock.calls[1];
    expect(kind2).toBe("structure");
    expect(id2).toBe(stairs.id);
    expect(x2).toBeCloseTo(3, 6);
    expect(z2).toBeCloseTo(2, 6);
  });

  test("attach 模式：只在画布上跟随，画布内按下被吞掉、松开落下，不触发 onDragStart", () => {
    const { tool, canvas, controlsRef, tick, callbacks, at } = setup();
    const target = { kind: "plant", id: "hydrangea", index: null, scope: "cluster" };
    act(() => {
      tool.beginAttach(target);
    });
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(callbacks.setDragging).toHaveBeenCalledWith(target);
    expect(controlsRef.current.enabled).toBe(false);
    expect(interactionStore.getState().drag).toMatchObject({ mode: "attach", pointerId: null });
    expect(shouldIgnorePointerMissed()).toBe(true);

    const lawn = at([2, 0, 3]);
    act(() => {
      document.body.dispatchEvent(pointerEvent("pointermove", lawn));
      tick();
    });
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointermove", lawn));
      tick();
    });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);
    expect(callbacks.onMovePlant.mock.calls[0][1]).toBeCloseTo(2, 2);
    expect(callbacks.onMovePlant.mock.calls[0][3]).toEqual({ moveSpecimens: true });

    const bodyDown = vi.fn();
    document.body.addEventListener("pointerdown", bodyDown);
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointerdown", lawn));
    });
    expect(bodyDown).not.toHaveBeenCalled();
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointerup", lawn));
    });
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: false, mode: "attach" });
    expect(interactionStore.getState().drag).toBeNull();
    expect(controlsRef.current.enabled).toBe(true);
  });

  test("attach 模式：画布外按下原地放下（事件照常传递）；Escape 取消", () => {
    const { tool, callbacks } = setup();
    const target = { kind: "structure", id: "stair-landing" };
    act(() => tool.beginAttach(target));
    const bodyDown = vi.fn();
    document.body.addEventListener("pointerdown", bodyDown);
    act(() => {
      document.body.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    });
    expect(bodyDown).toHaveBeenCalled();
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: false, mode: "attach" });

    act(() => tool.beginAttach(target));
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(callbacks.onDragEnd).toHaveBeenLastCalledWith(target, { cancelled: true, mode: "attach" });
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("卸载时结束进行中的拖拽", () => {
    const { tool, unmount, callbacks, downEvent } = setup();
    act(() => {
      tool.beginDrag(downEvent([specimen0.x, terrace.elevation, specimen0.z]), { kind: "plant", id: "hydrangea", index: 0, scope: "single" });
    });
    unmount();
    expect(callbacks.onDragEnd).toHaveBeenCalledTimes(1);
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("相机桥暴露的默认 controls 与 ref 不是同一实例时也同步禁用 / 恢复（相机切换后 ref 短暂指向旧实例）", () => {
    const bridgeControls = { enabled: true };
    const { tool, controlsRef, at, downEvent } = setup({ bridgeControls });
    const start = [specimen0.x, terrace.elevation, specimen0.z];

    act(() => {
      tool.beginDrag(downEvent(start), { kind: "plant", id: "hydrangea", index: 0, scope: "single" });
    });
    expect(controlsRef.current.enabled).toBe(false);
    expect(bridgeControls.enabled).toBe(false);

    act(() => {
      window.dispatchEvent(pointerEvent("pointerup", at(start)));
    });
    expect(controlsRef.current.enabled).toBe(true);
    expect(bridgeControls.enabled).toBe(true);
  });
});
