import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { CANVAS_RECT, clientOf, orbitCamera } from "./cameras.testkit.js";
import { interactionStore, resetInteraction } from "./interactionStore.js";
import {
  PALETTE_MIME,
  decodePalettePayload,
  encodePalettePayload,
  hasPalettePayload,
  paletteDragProps,
  paletteFootprint,
  useCanvasDropZone
} from "./paletteDrag.js";

const template = createBuiltinTemplate();

// dataTransfer 桩：jsdom 没有 DataTransfer，用最小对象模拟 types / getData / dropEffect。
function transfer(payload, extra = {}) {
  const json = typeof payload === "string" ? payload : encodePalettePayload(payload);
  return { types: [PALETTE_MIME], getData: (type) => (type === PALETTE_MIME ? json : ""), dropEffect: "none", ...extra };
}

function dragEvent(dataTransfer, init = {}) {
  return { dataTransfer, preventDefault: vi.fn(), clientX: 0, clientY: 0, ...init };
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetInteraction();
});

describe("paletteDrag：payload 编解码与拖拽源", () => {
  test("编解码往返；多余字段被丢弃，禁植区形状被规整", () => {
    expect(decodePalettePayload(transfer({ kind: "plant", plantId: "rose" }))).toEqual({ kind: "plant", plantId: "rose" });
    expect(decodePalettePayload(transfer({ kind: "structure", structureKind: "platform", extra: 1 }))).toEqual({ kind: "structure", structureKind: "platform" });
    expect(decodePalettePayload(transfer({ kind: "exclusion", shape: "circle" }))).toEqual({ kind: "exclusion", shape: "circle" });
    expect(decodePalettePayload(transfer({ kind: "exclusion", shape: "oval" }))).toEqual({ kind: "exclusion", shape: "rectangle" });
    expect(decodePalettePayload(transfer({ kind: "terrace" }))).toEqual({ kind: "terrace" });
    expect(decodePalettePayload(transfer({ kind: "bed" }))).toEqual({ kind: "bed" });
  });

  test("非法 JSON / 缺 types / 未知种类 / 未知结构 / 缺 plantId → null；types 类数组也能识别", () => {
    expect(decodePalettePayload(transfer("{not json"))).toBeNull();
    expect(decodePalettePayload({ getData: () => "{}" })).toBeNull();
    expect(decodePalettePayload(null)).toBeNull();
    expect(decodePalettePayload(transfer({ kind: "rocket" }))).toBeNull();
    expect(decodePalettePayload(transfer({ kind: "structure", structureKind: "pool" }))).toBeNull();
    expect(decodePalettePayload(transfer({ kind: "plant" }))).toBeNull();
    expect(hasPalettePayload({ types: ["Files"] })).toBe(false);
    expect(hasPalettePayload({ types: { length: 1, 0: PALETTE_MIME } })).toBe(true);
  });

  test("表面 payload：种类合法才通过（多余字段丢弃），未知种类 → null；足迹 = 种类默认矩形 + 表面片抬升高度", () => {
    expect(decodePalettePayload(transfer({ kind: "surface", surface: "deck", extra: 1 }))).toEqual({ kind: "surface", surface: "deck" });
    expect(decodePalettePayload(transfer({ kind: "surface", surface: "marble" }))).toBeNull();
    expect(decodePalettePayload(transfer({ kind: "surface" }))).toBeNull();
    expect(paletteFootprint({ kind: "surface", surface: "path" })).toEqual({ width: 3, depth: 0.9, height: 0.03 });
    expect(paletteFootprint({ kind: "surface", surface: "deck" })).toEqual({ width: 3, depth: 2.4, height: 0.03 });
  });

  test("足迹：植物按冠幅 / 株高，模板项与添加命令的默认体量一致", () => {
    expect(paletteFootprint({ kind: "plant", plantId: "x" }, { matureSpreadM: 1.2, matureHeightM: 1.5 })).toEqual({ radius: 0.6, height: 1.5 });
    expect(paletteFootprint({ kind: "structure", structureKind: "platform" })).toEqual({ width: 2.4, depth: 1.8, height: 0.08 });
    expect(paletteFootprint({ kind: "terrace" })).toEqual({ width: 4, depth: 2.5, height: 0.5 });
    expect(paletteFootprint({ kind: "bed" })).toEqual({ width: 2.4, depth: 1.4, height: 0.09 });
    expect(paletteFootprint({ kind: "exclusion", shape: "circle" })).toEqual({ radius: 0.8, height: 0.02 });
    expect(paletteFootprint({ kind: "exclusion", shape: "rectangle" })).toEqual({ width: 1.6, depth: 1, height: 0.02 });
    expect(paletteFootprint({ kind: "nope" })).toBeNull();
  });

  test("paletteDragProps：dragstart 写 MIME + effectAllowed=copy 并开幽灵，dragend 清幽灵", () => {
    const payload = { kind: "plant", plantId: "rose" };
    const props = paletteDragProps(payload, { radius: 0.5, height: 1 });
    expect(props.draggable).toBe(true);
    const dataTransfer = { setData: vi.fn(), effectAllowed: "all" };
    props.onDragStart({ dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith(PALETTE_MIME, encodePalettePayload(payload));
    expect(dataTransfer.effectAllowed).toBe("copy");
    expect(interactionStore.getState().ghost).toEqual({ payload, footprint: { radius: 0.5, height: 1 }, point: null });
    props.onDragEnd();
    expect(interactionStore.getState().ghost).toBeNull();
    // 没有 dataTransfer（合成事件桩）时不抛
    expect(() => props.onDragStart({})).not.toThrow();
  });
});

describe("useCanvasDropZone", () => {
  function setup({ withBridge = true } = {}) {
    const camera = orbitCamera(template, "orbit");
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ ...CANVAS_RECT, right: CANVAS_RECT.width, bottom: CANVAS_RECT.height });
    const bridgeRef = { current: withBridge ? { get: () => ({ camera, gl: { domElement: canvas } }) } : null };
    const frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const tick = () => frames.splice(0).forEach((callback) => callback());
    const onDrop = vi.fn();
    const hook = renderHook(() => useCanvasDropZone({ bridgeRef, templateRef: { current: template }, onDrop }));
    const zone = () => hook.result.current.dropZoneProps;
    return { hook, zone, tick, onDrop, at: (point) => clientOf(camera, point) };
  }

  test("没有 PALETTE_MIME 的拖拽不 preventDefault、不高亮（外部文件拖入照常）", () => {
    const { hook, zone } = setup();
    const over = dragEvent({ types: ["Files"] });
    act(() => zone().onDragOver(over));
    expect(over.preventDefault).not.toHaveBeenCalled();
    expect(hook.result.current.isDropTarget).toBe(false);
    const drop = dragEvent({ types: ["Files"], getData: () => "" });
    act(() => zone().onDrop(drop));
    expect(drop.preventDefault).not.toHaveBeenCalled();
  });

  test("dragenter / dragover 高亮并按帧节流更新幽灵落点；子元素进出不闪烁，计数归零才清落点", () => {
    const { hook, zone, tick, at } = setup();
    interactionStore.setState({ ghost: { payload: { kind: "plant", plantId: "rose" }, footprint: { radius: 0.5, height: 1 }, point: null } });
    const dt = transfer({ kind: "plant", plantId: "rose" });

    act(() => zone().onDragEnter(dragEvent(dt)));
    expect(hook.result.current.isDropTarget).toBe(true);

    const over1 = dragEvent(dt, at([1, 0, 2]));
    const over2 = dragEvent(dt, at([2, 0, 3]));
    act(() => {
      zone().onDragOver(over1);
      zone().onDragOver(over2);
    });
    expect(over1.preventDefault).toHaveBeenCalled();
    expect(dt.dropEffect).toBe("copy");
    // 一帧内两次 dragover 只求解一次，且要等到帧回调
    expect(interactionStore.getState().ghost.point).toBeNull();
    act(() => tick());
    const point = interactionStore.getState().ghost.point;
    expect(point.x).toBeCloseTo(2, 2);
    expect(point.z).toBeCloseTo(3, 2);
    expect(point.y).toBe(0);

    act(() => {
      zone().onDragEnter(dragEvent(dt));
      zone().onDragLeave(dragEvent(dt));
    });
    expect(interactionStore.getState().ghost.point).not.toBeNull();
    expect(hook.result.current.isDropTarget).toBe(true);

    act(() => zone().onDragLeave(dragEvent(dt)));
    expect(interactionStore.getState().ghost.point).toBeNull();
    expect(hook.result.current.isDropTarget).toBe(false);
  });

  test("drop：解码 payload、按指针处的地面命中给出落点、清幽灵与高亮", () => {
    const { hook, zone, onDrop, at } = setup();
    interactionStore.setState({ ghost: { payload: { kind: "structure", structureKind: "platform" }, footprint: { width: 2.4, depth: 1.8, height: 0.08 }, point: null } });
    const dt = transfer({ kind: "structure", structureKind: "platform" });
    act(() => zone().onDragOver(dragEvent(dt, at([2, 0, 3]))));
    const drop = dragEvent(dt, at([-2, 0, 3]));
    act(() => zone().onDrop(drop));
    expect(drop.preventDefault).toHaveBeenCalled();
    expect(onDrop).toHaveBeenCalledTimes(1);
    const [payload, x, z] = onDrop.mock.calls[0];
    expect(payload).toEqual({ kind: "structure", structureKind: "platform" });
    expect(x).toBeCloseTo(-2, 2);
    expect(z).toBeCloseTo(3, 2);
    expect(interactionStore.getState().ghost).toBeNull();
    expect(hook.result.current.isDropTarget).toBe(false);
  });

  test("无相机桥（测试桩）：drop 仍分发 payload 但落点为 undefined；非法 payload 不分发", () => {
    const { zone, onDrop } = setup({ withBridge: false });
    act(() => zone().onDrop(dragEvent(transfer({ kind: "bed" }))));
    expect(onDrop).toHaveBeenCalledWith({ kind: "bed" }, undefined, undefined);
    act(() => zone().onDrop(dragEvent(transfer("oops"))));
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  test("拖拽源 dragend 清掉幽灵时（拖到画布外松手 / Esc），拖入区的高亮一并复位", () => {
    const { hook, zone } = setup();
    interactionStore.setState({ ghost: { payload: { kind: "terrace" }, footprint: { width: 4, depth: 2.5, height: 0.5 }, point: null } });
    act(() => zone().onDragEnter(dragEvent(transfer({ kind: "terrace" }))));
    expect(hook.result.current.isDropTarget).toBe(true);
    act(() => interactionStore.setState({ ghost: null }));
    expect(hook.result.current.isDropTarget).toBe(false);
  });
});
