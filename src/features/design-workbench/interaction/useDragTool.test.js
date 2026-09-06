import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { areaPoints, areaTopY, withNormalizedState } from "../geometry.js";
import { CANVAS_RECT, clientOf, orbitCamera } from "./cameras.testkit.js";
import { resetCursorLayers } from "./cursor.js";
import { handleTopY } from "./handleMath.js";
import { interactionStore, resetInteraction } from "./interactionStore.js";
import { BRUSH_CURSOR, shouldIgnorePointerMissed, useDragTool } from "./useDragTool.js";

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

function setup({ bridgeControls, snapper } = {}) {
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
  // 多选接缝（F4）：selected.items 是测试可改的选择集
  const selected = { items: [] };
  const callbacks = {
    onMovePlant: vi.fn(),
    onMoveTemplateItem: vi.fn(),
    onResizeTemplateItem: vi.fn(),
    onMoveVertex: vi.fn(),
    onInsertVertex: vi.fn(),
    onSelect: vi.fn(),
    onToggleSelect: vi.fn(),
    onMoveItems: vi.fn(),
    onBrushStamp: vi.fn(),
    getSelectedItems: () => selected.items,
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
      snapper,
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
  return { tool: hook.result.current, unmount: hook.unmount, camera, canvas, controlsRef, tick, callbacks, selected, at, downEvent };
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

describe("useDragTool：手柄缩放 / 旋转与吸附接缝", () => {
  const bed = template.plantableAreas[0]; // 西侧向阳花床 (−3.9, −0.55) 3.4 × 1.9，在台地上
  const bedY = handleTopY(template, "area", bed);
  const eastHandle = { kind: "handle", itemKind: "area", id: bed.id, handle: "e" };
  const east = [bed.x + bed.width / 2, bedY, bed.z];
  const platform = template.structures.find((structure) => structure.kind === "platform");
  const platformY = handleTopY(template, "structure", platform);
  const altKey = (type, altKey) => new KeyboardEvent(type, { key: "Alt", altKey, bubbles: true, cancelable: true });

  test("手柄会话：不选中、onDragStart 一次、每帧 onResizeTemplateItem（对边固定）、朝天粘住、松手同步落地并 onDragEnd；不碰移动回调", () => {
    const { tool, controlsRef, tick, callbacks, at, downEvent } = setup();
    const event = downEvent(east);
    let began;
    act(() => {
      began = tool.beginDrag(event, eastHandle);
    });
    expect(began).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(controlsRef.current.enabled).toBe(false);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).toHaveBeenCalledTimes(1);
    expect(callbacks.onDragStart).toHaveBeenCalledWith(eastHandle, { mode: "pointer" });
    expect(callbacks.setDragging).toHaveBeenCalledWith(eastHandle);
    expect(interactionStore.getState().drag).toMatchObject({ mode: "pointer", pointerId: 7, target: eastHandle, handle: "e" });
    expect(interactionStore.getState().drag.last.y).toBeCloseTo(bedY, 9);
    expect(document.body.style.cursor).toBe("ew-resize");

    // 向东 1 m：宽 +1、中心东移 0.5（西边不动），只出 width 补丁
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([east[0] + 1, bedY, bed.z])));
      tick();
    });
    expect(callbacks.onResizeTemplateItem).toHaveBeenCalledTimes(1);
    const [kind, id, patch] = callbacks.onResizeTemplateItem.mock.calls[0];
    expect(kind).toBe("area");
    expect(id).toBe(bed.id);
    expect(patch.width).toBeCloseTo(4.4, 9);
    expect(patch.x).toBeCloseTo(-3.4, 9);
    expect(patch.z).toBeCloseTo(bed.z, 9);
    expect(patch).not.toHaveProperty("depth");
    expect(interactionStore.getState().drag.last.x).toBeCloseTo(east[0] + 1, 6);
    expect(callbacks.onMoveTemplateItem).not.toHaveBeenCalled();
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();

    // 射线朝天：粘住，不分发
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", { clientX: 700, clientY: 0 }));
      tick();
    });
    expect(callbacks.onResizeTemplateItem).toHaveBeenCalledTimes(1);

    // 松手：未落地的最后一步同步 flush，再恢复一切
    const final = at([east[0] - 0.5, bedY, bed.z]);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", final));
      window.dispatchEvent(pointerEvent("pointerup", final));
    });
    expect(callbacks.onResizeTemplateItem).toHaveBeenCalledTimes(2);
    expect(callbacks.onResizeTemplateItem.mock.calls[1][2].width).toBeCloseTo(2.9, 9);
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(eastHandle, { cancelled: false, mode: "pointer" });
    expect(controlsRef.current.enabled).toBe(true);
    expect(interactionStore.getState().drag).toBeNull();
    expect(callbacks.setDragging).toHaveBeenLastCalledWith(null);
    expect(document.body.style.cursor).toBe("");
    expect(shouldIgnorePointerMissed()).toBe(true);
  });

  test("旋转手柄：光标 grabbing，角度按指针方位；Escape 取消后不再变更", () => {
    const target = { kind: "handle", itemKind: "structure", id: platform.id, handle: "rotate" };
    const { tool, tick, callbacks, at, downEvent } = setup();
    act(() => {
      tool.beginDrag(downEvent([platform.x, platformY, platform.z - platform.depth / 2 - 0.6]), target);
    });
    expect(document.body.style.cursor).toBe("grabbing");
    expect(interactionStore.getState().drag).toMatchObject({ handle: "rotate" });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([platform.x + 2, platformY, platform.z])));
      tick();
    });
    expect(callbacks.onResizeTemplateItem).toHaveBeenLastCalledWith("structure", platform.id, { rotationDeg: 90 });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([platform.x, platformY, platform.z + 2])));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(callbacks.onResizeTemplateItem).toHaveBeenCalledTimes(1);
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: true, mode: "pointer" });
    expect(interactionStore.getState().drag).toBeNull();
    expect(document.body.style.cursor).toBe("");
  });

  test("找不到手柄对应的模板项：不开始、不关 controls、不开批次", () => {
    const { tool, controlsRef, callbacks, downEvent } = setup();
    expect(tool.beginDrag(downEvent(east), { kind: "handle", itemKind: "area", id: "missing", handle: "e" })).toBe(false);
    expect(controlsRef.current.enabled).toBe(true);
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("snapper 接缝：移动走 move(target, point, modifiers) 并采用返回值；Alt 按下 / 松开各重解一次；finish 调 end 一次", () => {
    const snapper = {
      move: vi.fn((target, point) => ({ x: point.x + 0.07, z: point.z })),
      edge: vi.fn((target, axis, value) => value),
      size: vi.fn((value) => value),
      angle: vi.fn((deg) => deg),
      end: vi.fn()
    };
    const { tool, tick, callbacks, at, downEvent } = setup({ snapper });
    const target = { kind: "plant", id: "hydrangea", index: 0, scope: "single" };
    act(() => {
      tool.beginDrag(downEvent([specimen0.x, terrace.elevation, specimen0.z]), target);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(1);
    const [moveTarget, movePoint, modifiers] = snapper.move.mock.calls[0];
    expect(moveTarget).toBe(target);
    expect(movePoint.x).toBeCloseTo(2, 2);
    expect(movePoint.z).toBeCloseTo(3, 2);
    expect(modifiers).toEqual({ alt: false, shift: false, meta: false });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);
    expect(callbacks.onMovePlant.mock.calls[0][1]).toBeCloseTo(2.07, 2);
    expect(callbacks.onMovePlant.mock.calls[0][2]).toBeCloseTo(3, 2);

    // Alt 按下：指针不动也重解一次，modifiers.alt = true；同状态的重复键不重解；松开再重解一次
    act(() => {
      window.dispatchEvent(altKey("keydown", true));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(2);
    expect(snapper.move.mock.calls[1][2]).toEqual({ alt: true, shift: false, meta: false });
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(2);
    act(() => {
      window.dispatchEvent(altKey("keydown", true));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(2);
    act(() => {
      window.dispatchEvent(altKey("keyup", false));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(3);
    expect(snapper.move.mock.calls[2][2].alt).toBe(false);

    // 指针事件自带修饰键
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", { ...at([2, 0, 3]), shiftKey: true }));
      tick();
    });
    expect(snapper.move.mock.calls[3][2]).toEqual({ alt: false, shift: true, meta: false });
    expect(snapper.end).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([2, 0, 3]))));
    expect(snapper.end).toHaveBeenCalledTimes(1);
    expect(callbacks.onDragEnd).toHaveBeenCalledTimes(1);

    // move 返回无效值 → 原样使用
    snapper.move.mockImplementation(() => null);
    act(() => {
      tool.beginDrag(downEvent([specimen0.x, terrace.elevation, specimen0.z]), target);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      tick();
    });
    expect(callbacks.onMovePlant.mock.calls.at(-1)[1]).toBeCloseTo(2, 2);
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([2, 0, 3]))));
    expect(snapper.end).toHaveBeenCalledTimes(2);
  });

  test("手柄 + snapper：运动边走 edge(target, axis, value, modifiers)，返回值原样进补丁，Alt 重解；旋转走 angle；不调 move", () => {
    const snapper = {
      move: vi.fn(),
      edge: vi.fn((target, axis, value) => value + 0.05),
      size: vi.fn((value) => value),
      angle: vi.fn(() => 45),
      end: vi.fn()
    };
    const { tool, tick, callbacks, at, downEvent } = setup({ snapper });
    act(() => {
      tool.beginDrag(downEvent(east), eastHandle);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([east[0] + 1, bedY, bed.z])));
      tick();
    });
    expect(snapper.move).not.toHaveBeenCalled();
    expect(snapper.edge).toHaveBeenCalledTimes(1);
    const [edgeTarget, axis, value, modifiers] = snapper.edge.mock.calls[0];
    expect(edgeTarget).toBe(eastHandle);
    expect(axis).toBe("x");
    expect(value).toBeCloseTo(-1.2, 6);
    expect(modifiers).toEqual({ alt: false, shift: false, meta: false });
    const patch = callbacks.onResizeTemplateItem.mock.calls[0][2];
    expect(patch.width).toBeCloseTo(4.45, 9);
    expect(patch.x).toBeCloseTo(-3.375, 9);
    act(() => {
      window.dispatchEvent(altKey("keydown", true));
      tick();
    });
    expect(snapper.edge).toHaveBeenCalledTimes(2);
    expect(snapper.edge.mock.calls[1][3]).toEqual({ alt: true, shift: false, meta: false });
    expect(callbacks.onResizeTemplateItem).toHaveBeenCalledTimes(2);
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([east[0] + 1, bedY, bed.z]))));
    expect(snapper.end).toHaveBeenCalledTimes(1);

    const rotateTarget = { kind: "handle", itemKind: "structure", id: platform.id, handle: "rotate" };
    act(() => {
      tool.beginDrag(downEvent([platform.x, platformY, platform.z - platform.depth / 2 - 0.6]), rotateTarget);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([platform.x + 2, platformY, platform.z])));
      tick();
    });
    expect(snapper.angle).toHaveBeenCalledWith(expect.closeTo(90, 6), { alt: false, shift: false, meta: false });
    expect(callbacks.onResizeTemplateItem).toHaveBeenLastCalledWith("structure", platform.id, { rotationDeg: 45 });
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([platform.x + 2, platformY, platform.z]))));
    expect(snapper.end).toHaveBeenCalledTimes(2);
  });

  test("移动模板项：snapper 返回新点时按吸附值原样提交（半宽 1.125 的平台不被 0.05 取整推离吸附边）；返回同一点时仍按 0.05 取整", () => {
    const snapper = {
      move: vi.fn((target, point) => ({ ...point, x: -3.375, z: -0.52 })),
      edge: vi.fn((target, axis, value) => value),
      size: vi.fn((value) => value),
      angle: vi.fn((deg) => deg),
      end: vi.fn()
    };
    const { tool, tick, callbacks, at, downEvent } = setup({ snapper });
    const target = { kind: "structure", id: platform.id };
    act(() => {
      tool.beginDrag(downEvent([platform.x, platform.height, platform.z]), target);
    });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([1, platform.height, 2.5])));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(1);
    expect(snapper.move.mock.calls[0][0]).toBe(target);
    expect(callbacks.onMoveTemplateItem).toHaveBeenLastCalledWith("structure", platform.id, -3.375, -0.52);

    // 吸附关闭 / 不适用：snapper 原样返回同一个点 → 沿用 0.05 取整
    snapper.move.mockImplementation((_, point) => point);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([1.03, platform.height, 2.57])));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(2);
    const [, , x, z] = callbacks.onMoveTemplateItem.mock.calls.at(-1);
    expect(Math.abs(x / 0.05 - Math.round(x / 0.05))).toBeLessThan(1e-6);
    expect(Math.abs(z / 0.05 - Math.round(z / 0.05))).toBeLessThan(1e-6);
    // 抓取偏移 + 取整后仍落在指针附近（不再是上一帧的吸附值）
    expect(Math.abs(x - 1.03)).toBeLessThan(0.1);
    expect(Math.abs(z - 2.57)).toBeLessThan(0.1);
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([1.03, platform.height, 2.57]))));
    expect(snapper.end).toHaveBeenCalledTimes(1);
  });
});

describe("useDragTool：多边形顶点与绘制守卫", () => {
  const path = template.surfaces.find((surface) => surface.id === "stair-path");
  const pathY = areaTopY(template, "surface", path);
  // 第 2 个顶点 (0.95, 1.5) 在下层草坪上：正面视角的射线不会先撞到台地侧壁（台地南缘 z=0.145）
  const vertex2 = areaPoints(path)[2];
  const vertexTarget = { kind: "vertex", areaKind: "surface", id: "stair-path", index: 2 };

  test("顶点手柄：选中该顶点、开批次、每帧经 snapper.move → onMoveVertex（不碰 onMoveTemplateItem），松手同步落地", () => {
    const snapper = {
      move: vi.fn((target, point) => ({ ...point, x: point.x + 0.07 })),
      edge: vi.fn((target, axis, value) => value),
      size: vi.fn((value) => value),
      angle: vi.fn((deg) => deg),
      end: vi.fn()
    };
    const { tool, controlsRef, tick, callbacks, at, downEvent } = setup({ snapper });
    // 手柄柱心在区域顶面之上 0.04
    const event = downEvent([vertex2[0], pathY + 0.04, vertex2[1]]);
    let began;
    act(() => {
      began = tool.beginDrag(event, vertexTarget);
    });
    expect(began).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(controlsRef.current.enabled).toBe(false);
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "surface", id: "stair-path", vertexIndex: 2 });
    expect(callbacks.onDragStart).toHaveBeenCalledWith(vertexTarget, { mode: "pointer" });
    expect(callbacks.onInsertVertex).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toMatchObject({ mode: "pointer", target: vertexTarget });
    expect(interactionStore.getState().drag.grabHeight).toBeCloseTo(0.04, 6);
    expect(document.body.style.cursor).toBe("grabbing");

    // 指针指向「与抓取点同高（手柄顶）」的世界点：抓取偏移让顶点正好落在指针下
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, pathY + 0.04, 3])));
      tick();
    });
    expect(snapper.move).toHaveBeenCalledTimes(1);
    expect(snapper.move.mock.calls[0][0]).toBe(vertexTarget);
    expect(callbacks.onMoveVertex).toHaveBeenCalledTimes(1);
    const [areaKind, id, index, x, z] = callbacks.onMoveVertex.mock.calls[0];
    expect([areaKind, id, index]).toEqual(["surface", "stair-path", 2]);
    // 吸附器的 +0.07 原样带上（透视下两条射线的斜率略有差异，容差 0.05）
    expect(x).toBeCloseTo(2.07, 1);
    expect(z).toBeCloseTo(3, 1);
    expect(callbacks.onMoveTemplateItem).not.toHaveBeenCalled();
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();

    const final = at([-3, pathY + 0.04, 2]);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", final));
      window.dispatchEvent(pointerEvent("pointerup", final));
    });
    expect(callbacks.onMoveVertex).toHaveBeenCalledTimes(2);
    expect(callbacks.onMoveVertex.mock.calls[1][3]).toBeCloseTo(-2.93, 1);
    expect(callbacks.onMoveVertex.mock.calls[1][4]).toBeCloseTo(2, 1);
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(vertexTarget, { cancelled: false, mode: "pointer" });
    expect(snapper.end).toHaveBeenCalledTimes(1);
    expect(controlsRef.current.enabled).toBe(true);
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("边中点手柄（insert）：批次开启后先 onInsertVertex 再逐帧 onMoveVertex；没有 snapper 时原样分发", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    const order = [];
    callbacks.onDragStart.mockImplementation(() => order.push("dragStart"));
    callbacks.onInsertVertex.mockImplementation(() => order.push("insert"));
    callbacks.onMoveVertex.mockImplementation(() => order.push("move"));
    // 第 2 → 3 条边（草坪上）的中点：插入后成为第 3 个顶点
    const midpoint = { x: 0.85, z: 1.65 };
    const insertTarget = { kind: "vertex", areaKind: "surface", id: "stair-path", index: 3, insert: true, at: midpoint };
    act(() => {
      tool.beginDrag(downEvent([midpoint.x, pathY + 0.04, midpoint.z]), insertTarget);
    });
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "surface", id: "stair-path", vertexIndex: 3 });
    expect(callbacks.onInsertVertex).toHaveBeenCalledWith("surface", "stair-path", 3, midpoint);
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([0, pathY + 0.04, 2.5])));
      tick();
    });
    expect(order).toEqual(["dragStart", "insert", "move"]);
    const [, , index, x, z] = callbacks.onMoveVertex.mock.calls[0];
    expect(index).toBe(3);
    expect(x).toBeCloseTo(0, 1);
    expect(z).toBeCloseTo(2.5, 1);
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([0, pathY + 0.04, 2.5]))));
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(insertTarget, { cancelled: false, mode: "pointer" });
  });

  test("边中点手柄插入后 store 里的目标只剩顶点本身（尺寸标注按活顶点显示），会话目标仍是插入目标", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    const midpoint = { x: 0.85, z: 1.65 };
    const insertTarget = { kind: "vertex", areaKind: "surface", id: "stair-path", index: 3, insert: true, at: midpoint };
    act(() => {
      tool.beginDrag(downEvent([midpoint.x, pathY + 0.04, midpoint.z]), insertTarget);
    });
    expect(interactionStore.getState().drag.target).toEqual({ kind: "vertex", areaKind: "surface", id: "stair-path", index: 3 });
    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([0, pathY + 0.04, 2.5])));
      tick();
    });
    // 每帧写回的 drag 只换 last，目标不带 insert / at
    expect(interactionStore.getState().drag.target).toEqual({ kind: "vertex", areaKind: "surface", id: "stair-path", index: 3 });
    expect(interactionStore.getState().drag.last).not.toBeNull();
    act(() => window.dispatchEvent(pointerEvent("pointerup", at([0, pathY + 0.04, 2.5]))));
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(insertTarget, { cancelled: false, mode: "pointer" });
  });

  test("未知手柄种类：beginDrag 拒绝，不开批次、不关 controls", () => {
    const { tool, controlsRef, callbacks, downEvent } = setup();
    expect(tool.beginDrag(downEvent([-2.2, 1, -0.55]), { kind: "handle", itemKind: "area", id: "sunny-west-bed", handle: "diag" })).toBe(false);
    expect(controlsRef.current.enabled).toBe(true);
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("找不到多边形 / 非多边形区域 / 越界索引：不开始、不关 controls", () => {
    const { tool, controlsRef, callbacks, downEvent } = setup();
    expect(tool.beginDrag(downEvent([0, 0, 0]), { kind: "vertex", areaKind: "area", id: "sunny-west-bed", index: 0 })).toBe(false);
    expect(tool.beginDrag(downEvent([0, 0, 0]), { kind: "vertex", areaKind: "surface", id: "missing", index: 0 })).toBe(false);
    expect(tool.beginDrag(downEvent([0, 0, 0]), { kind: "vertex", areaKind: "surface", id: "stair-path", index: 9 })).toBe(false);
    expect(controlsRef.current.enabled).toBe(true);
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("绘制守卫：interactionStore.draw 非空时 beginDrag 返回 false 且不吞事件（OrbitControls 照常），点空被忽略", () => {
    const { tool, controlsRef, callbacks, downEvent } = setup();
    interactionStore.setState({ draw: { spec: { areaKind: "area" }, points: [], cursor: null, closable: false } });
    expect(shouldIgnorePointerMissed()).toBe(true);
    const event = downEvent([specimen0.x, terrace.elevation, specimen0.z]);
    expect(tool.beginDrag(event, { kind: "plant", id: "hydrangea", index: 0, scope: "single" })).toBe(false);
    expect(tool.beginDrag(downEvent([vertex2[0], pathY, vertex2[1]]), vertexTarget)).toBe(false);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(controlsRef.current.enabled).toBe(true);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
    interactionStore.setState({ draw: null });
    expect(shouldIgnorePointerMissed()).toBe(false);
  });

  test("绘制守卫：interactionStore.draw 非空时 beginAttach 返回 false（不叠会话、不关 controls）；绘制结束后照常", () => {
    const { tool, controlsRef, callbacks } = setup();
    interactionStore.setState({ draw: { spec: { areaKind: "surface", surface: "path" }, points: [[1, 2]], cursor: null, closable: false } });
    const target = { kind: "structure", id: "stair-landing" };
    expect(tool.beginAttach(target)).toBe(false);
    expect(tool.isActive()).toBe(false);
    expect(controlsRef.current.enabled).toBe(true);
    expect(callbacks.setDragging).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
    interactionStore.setState({ draw: null });
    expect(tool.beginAttach(target)).toBe(true);
    expect(tool.isActive()).toBe(true);
    act(() => tool.cancelDrag());
  });
});

describe("useDragTool 多选（F4）", () => {
  test("⌘ / Ctrl + 按下：onToggleSelect(选择项)，不开拖拽、不选中、controls 不动，事件仍被吞掉", () => {
    const { tool, controlsRef, callbacks, downEvent } = setup();
    const { onToggleSelect } = callbacks;
    const start = [specimen0.x, terrace.elevation, specimen0.z];
    const event = downEvent(start, { metaKey: true });
    let began;
    act(() => {
      began = tool.beginDrag(event, { kind: "plant", id: "hydrangea", index: 0, scope: "single" });
    });
    expect(began).toBe(false);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(onToggleSelect).toHaveBeenCalledWith({ kind: "plant", id: "hydrangea", index: 0 });
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(interactionStore.getState().drag).toBeNull();
    expect(controlsRef.current.enabled).toBe(true);
    expect(tool.isActive()).toBe(false);

    // Ctrl 同义；整组拖的目标给整组项；结构给 { kind, id }
    act(() => {
      tool.beginDrag(downEvent(start, { ctrlKey: true }), { kind: "plant", id: "hydrangea", index: 0, scope: "cluster" });
      tool.beginDrag(downEvent(start, { ctrlKey: true }), { kind: "structure", id: "stair-landing" });
    });
    expect(onToggleSelect).toHaveBeenLastCalledWith({ kind: "structure", id: "stair-landing" });
    expect(onToggleSelect.mock.calls[1][0]).toEqual({ kind: "plant", id: "hydrangea", index: null });
  });

  test("群移：按下的目标在选择集里（集合 > 1）→ 不 onSelect，每帧 onMoveItems(group, dx, dz)，onDragEnd 带 group", () => {
    const { tool, tick, callbacks, selected, at, downEvent } = setup();
    selected.items = [
      { kind: "plant", id: "hydrangea", index: null },
      { kind: "structure", id: "stair-landing" }
    ];
    const { onMoveItems } = callbacks;
    const start = [specimen0.x, terrace.elevation, specimen0.z];
    // 整组在集合里：按在单株上也算抓到了整组
    const target = { kind: "plant", id: "hydrangea", index: 0, scope: "single" };
    act(() => {
      expect(tool.beginDrag(downEvent(start), target)).toBe(true);
    });
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).toHaveBeenCalledWith(target, { mode: "pointer" });

    act(() => {
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      tick();
    });
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();
    expect(onMoveItems).toHaveBeenCalledTimes(1);
    const [group, dx, dz] = onMoveItems.mock.calls[0];
    expect(group).toEqual([
      { kind: "plant", id: "hydrangea", index: null, startX: hydrangea.x, startZ: hydrangea.z },
      { kind: "structure", id: "stair-landing", startX: 0, startZ: 2 }
    ]);
    // 被抓单株从 specimen0 拖到 (2, 3)：整组位移 = 指针位移
    expect(dx).toBeCloseTo(2 - specimen0.x, 2);
    expect(dz).toBeCloseTo(3 - specimen0.z, 2);

    act(() => {
      window.dispatchEvent(pointerEvent("pointerup", at([2, 0, 3])));
    });
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: false, mode: "pointer", group });
    expect(interactionStore.getState().drag).toBeNull();
  });

  test("目标不在选择集里（或集合只有 1 项）→ 普通单项拖拽并 onSelect", () => {
    const { tool, tick, callbacks, selected, at, downEvent } = setup();
    selected.items = [{ kind: "structure", id: "stair-landing" }, { kind: "structure", id: "rear-fence" }];
    const start = [specimen0.x, terrace.elevation, specimen0.z];
    act(() => {
      tool.beginDrag(downEvent(start), { kind: "plant", id: "hydrangea", index: 0, scope: "single" });
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      tick();
      window.dispatchEvent(pointerEvent("pointerup", at([2, 0, 3])));
    });
    expect(callbacks.onSelect).toHaveBeenCalledWith({ kind: "plant", id: "hydrangea", index: 0 });
    expect(callbacks.onMoveItems).not.toHaveBeenCalled();
    expect(callbacks.onMovePlant).toHaveBeenCalledTimes(1);
    expect(callbacks.onDragEnd).toHaveBeenCalledWith({ kind: "plant", id: "hydrangea", index: 0, scope: "single" }, { cancelled: false, mode: "pointer" });
  });
});

describe("useDragTool：植物刷（F5）", () => {
  const stampsOf = (callbacks) => callbacks.onBrushStamp.mock.calls.map(([id, x, z]) => ({ id, x, z }));

  test("brush 目标：不 onSelect、光标十字、按下点先落一株，沿 3m 直线（株距 1m）分段拖动共 3–4 次 stamp；松手 onDragEnd 并布防点空守卫", () => {
    const { tool, controlsRef, tick, callbacks, at, downEvent } = setup();
    const target = { kind: "brush", id: "rose", spacingM: 1 };
    const event = downEvent([-1, 0, 3]);
    let began;
    act(() => {
      began = tool.beginDrag(event, target);
    });
    expect(began).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(controlsRef.current.enabled).toBe(false);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).toHaveBeenCalledWith(target, { mode: "pointer" });
    expect(callbacks.setDragging).toHaveBeenCalledWith(target);
    expect(interactionStore.getState().drag).toMatchObject({ mode: "pointer", target });
    expect(document.body.style.cursor).toBe(BRUSH_CURSOR);
    // 按下点即第一株
    expect(callbacks.onBrushStamp).toHaveBeenCalledTimes(1);
    expect(stampsOf(callbacks)[0].x).toBeCloseTo(-1, 1);
    expect(stampsOf(callbacks)[0].z).toBeCloseTo(3, 1);

    for (const x of [-0.5, 0, 0.5, 1, 1.5, 2]) {
      act(() => {
        window.dispatchEvent(pointerEvent("pointermove", at([x, 0, 3])));
        tick();
      });
    }
    const stamps = stampsOf(callbacks);
    expect(stamps.length).toBeGreaterThanOrEqual(3);
    expect(stamps.length).toBeLessThanOrEqual(4);
    expect(stamps.every((stamp) => stamp.id === "rose")).toBe(true);
    // 落点沿弧长每 1m 一株：x ≈ -1, 0, 1, 2
    stamps.forEach((stamp, index) => {
      expect(stamp.x).toBeCloseTo(-1 + index, 1);
      expect(stamp.z).toBeCloseTo(3, 1);
    });
    expect(callbacks.onMovePlant).not.toHaveBeenCalled();
    expect(callbacks.onMoveItems).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(pointerEvent("pointerup", at([2, 0, 3])));
    });
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: false, mode: "pointer" });
    expect(interactionStore.getState().drag).toBeNull();
    expect(controlsRef.current.enabled).toBe(true);
    expect(document.body.style.cursor).toBe("");
    expect(shouldIgnorePointerMissed()).toBe(true);
  });

  test("一帧跨过 3m 也逐段插值落 3 株；株距缺省取 interactionStore.brush.spacingM；Escape 取消 → onDragEnd(cancelled)", () => {
    const { tool, tick, callbacks, at, downEvent } = setup();
    interactionStore.setState({ brush: { groupId: "rose", plantId: "rose", spacingM: 1, sticky: false } });
    const target = { kind: "brush", id: "rose" };
    act(() => {
      tool.beginDrag(downEvent([-1, 0, 3]), target);
      window.dispatchEvent(pointerEvent("pointermove", at([2, 0, 3])));
      tick();
    });
    const stamps = stampsOf(callbacks);
    expect(stamps).toHaveLength(4);
    expect(stamps.map((stamp) => Math.round(stamp.x))).toEqual([-1, 0, 1, 2]);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(callbacks.onDragEnd).toHaveBeenCalledWith(target, { cancelled: true, mode: "pointer" });
    expect(interactionStore.getState().drag).toBeNull();
    // 原地点一下（不足 3px）也算落了一株，松手后的 click 不算点空
    callbacks.onBrushStamp.mockClear();
    act(() => {
      tool.beginDrag(downEvent([0, 0, 3]), { kind: "brush", id: "rose" });
      window.dispatchEvent(pointerEvent("pointerup", at([0, 0, 3])));
    });
    expect(callbacks.onBrushStamp).toHaveBeenCalledTimes(1);
    expect(shouldIgnorePointerMissed()).toBe(true);
  });
});
