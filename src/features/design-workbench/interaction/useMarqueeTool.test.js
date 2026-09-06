import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { projectPointsToClient, projectToClient } from "./cameraRay.js";
import { CANVAS_RECT, clientOf, orbitCamera, orthoTopCamera } from "./cameras.testkit.js";
import { resetCursorLayers } from "./cursor.js";
import { interactionStore, resetInteraction, selectMarquee, setMarqueeMode } from "./interactionStore.js";
import { shouldIgnorePointerMissed } from "./useDragTool.js";
import { MARQUEE_THRESHOLD_PX, collectMarqueeItems, marqueeArmed, useMarqueeTool } from "./useMarqueeTool.js";

// 框选工具：正交俯视相机（zoom 60 → 1m = 60px）与环绕透视相机，画布 1440×900；指针事件派发到 canvas 上（冒泡到 window）。

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const plantsById = { rose: { spacingM: 1 }, hydrangea: { spacingM: 1.25 } };

function pointerEvent(type, init = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: 7, clientX: 0, clientY: 0, button: 0, ...init });
  return event;
}

function setup({ view = "top", editTarget = "plants", camera = orthoTopCamera({ zoom: 60 }) } = {}) {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ ...CANVAS_RECT, right: CANVAS_RECT.width, bottom: CANVAS_RECT.height });
  document.body.appendChild(canvas);
  const controlsRef = { current: { enabled: true } };
  const bridgeRef = { current: { get: () => ({ camera, gl: { domElement: canvas }, controls: controlsRef.current }) } };
  const onSelectMany = vi.fn();
  const viewRef = { current: view };
  const editTargetRef = { current: editTarget };
  const hook = renderHook(() =>
    useMarqueeTool({
      bridgeRef,
      controlsRef,
      templateRef: { current: template },
      stateRef: { current: state },
      plantsByIdRef: { current: plantsById },
      editTargetRef,
      viewRef,
      sceneElementRef: { current: canvas },
      onSelectMany
    })
  );
  const at = (x, z) => clientOf(camera, [x, 0, z]);
  const down = (x, z, extra = {}) => canvas.dispatchEvent(pointerEvent("pointerdown", { ...at(x, z), ...extra }));
  const move = (x, z, extra = {}) => canvas.dispatchEvent(pointerEvent("pointermove", { ...at(x, z), ...extra }));
  const up = (x, z, extra = {}) => canvas.dispatchEvent(pointerEvent("pointerup", { ...at(x, z), ...extra }));
  return { tool: hook.result.current, unmount: hook.unmount, canvas, controlsRef, onSelectMany, viewRef, editTargetRef, at, down, move, up, bridgeRef };
}

const marquee = () => selectMarquee(interactionStore.getState());

afterEach(async () => {
  vi.unstubAllGlobals();
  resetInteraction();
  resetCursorLayers();
  document.body.innerHTML = "";
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("useMarqueeTool", () => {
  test("触发条件：平面视角 Shift+左键，或框选模式开启（任何视角）", () => {
    expect(marqueeArmed({ view: "top", shiftKey: true, marqueeMode: false })).toBe(true);
    expect(marqueeArmed({ view: "top", shiftKey: false, marqueeMode: false })).toBe(false);
    expect(marqueeArmed({ view: "orbit", shiftKey: true, marqueeMode: false })).toBe(false);
    expect(marqueeArmed({ view: "orbit", shiftKey: false, marqueeMode: true })).toBe(true);
  });

  test("projectToClient：世界点 → 客户端像素，与 testkit 的 clientOf 一致；相机缺席返回 null", () => {
    const { bridgeRef, at } = setup();
    const projected = projectToClient(bridgeRef.current, [-4.28, 0, -0.7]);
    expect(projected.clientX).toBeCloseTo(at(-4.28, -0.7).clientX, 6);
    expect(projected.clientY).toBeCloseTo(at(-4.28, -0.7).clientY, 6);
    expect(projectToClient({ get: () => ({}) }, [0, 0, 0])).toBeNull();
    expect(projectToClient(bridgeRef.current, [Number.NaN, 0, 0])).toBeNull();
  });

  test("projectPointsToClient：一批点一次投影，与逐点 projectToClient 一致；相机缺席每项 null", () => {
    const { bridgeRef } = setup();
    const points = [[-4.28, 0, -0.7], { x: 0, y: 0, z: 2 }, [Number.NaN, 0, 0]];
    const batch = projectPointsToClient(bridgeRef.current, points);
    expect(batch).toEqual(points.map((point) => projectToClient(bridgeRef.current, point)));
    expect(batch[0].clientX).toBeCloseTo(projectToClient(bridgeRef.current, [-4.28, 0, -0.7]).clientX, 6);
    expect(batch[2]).toBeNull();
    expect(projectPointsToClient({ get: () => ({}) }, points)).toEqual([null, null, null]);
    expect(projectPointsToClient(bridgeRef.current, undefined)).toEqual([]);
  });

  test("平面视角 Shift+拖空白：矩形写入 interactionStore.marquee，松手把整组 / 单株交给 onSelectMany，并布防点空守卫", () => {
    const { down, move, up, onSelectMany, controlsRef } = setup();
    act(() => {
      down(-6, -2, { shiftKey: true });
      // 3px 内不算框选
      move(-6, -2 + 1 / 60, { shiftKey: true });
    });
    expect(marquee()).toBeNull();
    act(() => {
      move(-3, 0.5, { shiftKey: true });
    });
    const rect = marquee();
    expect(rect).not.toBeNull();
    expect(rect.width).toBeCloseTo(3 * 60, 3);
    expect(rect.height).toBeCloseTo(2.5 * 60, 3);
    expect(rect.left).toBeCloseTo(CANVAS_RECT.width / 2 - 6 * 60, 3);
    expect(document.body.style.cursor).toBe("crosshair");
    // plan 模式的 Shift+左键是 OrbitControls 的空闲手势：不动 controls
    expect(controlsRef.current.enabled).toBe(true);

    act(() => {
      up(-3, 0.5, { shiftKey: true });
    });
    expect(marquee()).toBeNull();
    expect(document.body.style.cursor).toBe("");
    // 月季 4 株（x −5…−3.55，z −1.3…−0.1）全部在框内 → 整组项；绣球在框外
    expect(onSelectMany).toHaveBeenCalledTimes(1);
    expect(onSelectMany.mock.calls[0][0]).toEqual([{ kind: "plant", id: "rose", index: null }]);
    expect(shouldIgnorePointerMissed()).toBe(true);
  });

  test("只框住组内部分单株 → 单株各成一项；空框 → 空数组（清空选中）", () => {
    const { down, move, up, onSelectMany } = setup();
    act(() => {
      down(-5.5, -2, { shiftKey: true });
      move(-4.5, 0.5, { shiftKey: true });
      up(-4.5, 0.5, { shiftKey: true });
    });
    expect(onSelectMany.mock.calls[0][0]).toEqual([
      { kind: "plant", id: "rose", index: 0 },
      { kind: "plant", id: "rose", index: 2 }
    ]);
    act(() => {
      down(5, 4, { shiftKey: true });
      move(6, 5, { shiftKey: true });
      up(6, 5, { shiftKey: true });
    });
    expect(onSelectMany.mock.calls[1][0]).toEqual([]);
  });

  test("平面视角不按 Shift 不框选；拖拽工具已接管（interactionStore.drag 非空）/ 绘制中 / 非画布按下都让路", () => {
    const { down, move, up, onSelectMany, canvas } = setup();
    act(() => {
      down(-6, -2);
      move(-3, 0.5);
      up(-3, 0.5);
    });
    expect(marquee()).toBeNull();
    expect(onSelectMany).not.toHaveBeenCalled();

    // 按下后拖拽工具开了会话（按在对象上）：让路
    act(() => {
      down(-6, -2, { shiftKey: true });
      interactionStore.setState({ drag: { target: { kind: "plant", id: "rose", index: 0, scope: "single" }, mode: "pointer" } });
      move(-3, 0.5, { shiftKey: true });
    });
    expect(marquee()).toBeNull();
    act(() => {
      up(-3, 0.5, { shiftKey: true });
      interactionStore.setState({ drag: null });
    });
    expect(onSelectMany).not.toHaveBeenCalled();

    // 绘制中
    act(() => {
      interactionStore.setState({ draw: { spec: { areaKind: "area" }, points: [], cursor: null, closable: false } });
      down(-6, -2, { shiftKey: true });
      move(-3, 0.5, { shiftKey: true });
      up(-3, 0.5, { shiftKey: true });
      interactionStore.setState({ draw: null });
    });
    expect(onSelectMany).not.toHaveBeenCalled();

    // 画布外按下
    const button = document.createElement("button");
    document.body.appendChild(button);
    act(() => {
      button.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, shiftKey: true }));
      canvas.dispatchEvent(pointerEvent("pointermove", { clientX: 300, clientY: 300, shiftKey: true }));
      canvas.dispatchEvent(pointerEvent("pointerup", { clientX: 300, clientY: 300, shiftKey: true }));
    });
    expect(onSelectMany).not.toHaveBeenCalled();
  });

  test("框选模式（环绕透视视角）：按下同步禁用 OrbitControls、松手恢复；建造模式按模板项中心入选", () => {
    const camera = orbitCamera(template, "orbit");
    const { canvas, onSelectMany, controlsRef, bridgeRef } = setup({ view: "orbit", editTarget: "build", camera });
    setMarqueeMode(true);
    // 透视视角下框是屏幕矩形：取台阶下石板平台 (0, 2) 与中央台阶 (0, −0.05) 投影点的包围盒外扩 10px；后侧栅栏 (0, −3.6) 在框外
    const platform = projectToClient(bridgeRef.current, [0, 0, 2]);
    const stairs = projectToClient(bridgeRef.current, [0, 0, -0.05]);
    const fence = projectToClient(bridgeRef.current, [0, 0, -3.6]);
    const x0 = Math.min(platform.clientX, stairs.clientX) - 10;
    const x1 = Math.max(platform.clientX, stairs.clientX) + 10;
    const y0 = Math.min(platform.clientY, stairs.clientY) - 10;
    const y1 = Math.max(platform.clientY, stairs.clientY) + 10;
    expect(fence.clientY < y0 || fence.clientY > y1 || fence.clientX < x0 || fence.clientX > x1).toBe(true);
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointerdown", { clientX: x0, clientY: y0 }));
    });
    expect(controlsRef.current.enabled).toBe(false);
    act(() => {
      canvas.dispatchEvent(pointerEvent("pointermove", { clientX: x1, clientY: y1 }));
      canvas.dispatchEvent(pointerEvent("pointerup", { clientX: x1, clientY: y1 }));
    });
    expect(controlsRef.current.enabled).toBe(true);
    expect(onSelectMany).toHaveBeenCalledTimes(1);
    const items = onSelectMany.mock.calls[0][0];
    expect(items).toContainEqual({ kind: "structure", id: "stair-landing" });
    expect(items).toContainEqual({ kind: "structure", id: "central-stairs" });
    expect(items.some((candidate) => candidate.id === "rear-fence")).toBe(false);
    expect(items.every((candidate) => candidate.kind !== "plant")).toBe(true);
  });

  test("Esc 取消：收起矩形、松手不选中但仍布防点空守卫；blur 也取消", () => {
    const { down, move, up, onSelectMany } = setup();
    act(() => {
      down(-6, -2, { shiftKey: true });
      move(-3, 0.5, { shiftKey: true });
    });
    expect(marquee()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(marquee()).toBeNull();
    act(() => {
      up(-3, 0.5, { shiftKey: true });
    });
    expect(onSelectMany).not.toHaveBeenCalled();
    expect(shouldIgnorePointerMissed()).toBe(true);

    act(() => {
      down(-6, -2, { shiftKey: true });
      move(-3, 0.5, { shiftKey: true });
      window.dispatchEvent(new Event("blur"));
    });
    expect(marquee()).toBeNull();
    act(() => {
      up(-3, 0.5, { shiftKey: true });
    });
    expect(onSelectMany).not.toHaveBeenCalled();
  });

  test("collectMarqueeItems：禁用 / 零株的组不入选；阈值常量", () => {
    const { bridgeRef, at } = setup();
    const disabled = { ...state, plants: state.plants.map((plant) => (plant.plantId === "rose" ? { ...plant, enabled: false } : plant)) };
    const a = at(-6, -2);
    const b = at(-3, 0.5);
    const rect = { x0: a.clientX, y0: a.clientY, x1: b.clientX, y1: b.clientY };
    expect(collectMarqueeItems({ bridge: bridgeRef.current, template, state: disabled, plantsById, editTarget: "plants", rect })).toEqual([]);
    expect(MARQUEE_THRESHOLD_PX).toBe(3);
  });
});
