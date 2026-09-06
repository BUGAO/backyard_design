import { act, renderHook } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { blockedStorage, installStorage, memoryStorage } from "./storage.testkit.js";
import {
  SNAP_STORAGE_KEY,
  guidesEqual,
  interactionStore,
  isDragging,
  isDrawing,
  isSnapEnabled,
  readSnapPrefs,
  resetInteraction,
  selectBrush,
  setBrush,
  selectDrag,
  selectDraw,
  selectGuides,
  selectSnap,
  selectSnapEnabled,
  setDraw,
  setGuides,
  setSnapEnabled,
  toggleSnap,
  useInteraction
} from "./interactionStore.js";

afterEach(() => resetInteraction());

describe("interactionStore", () => {
  test("初始形状与 setState 合并", () => {
    expect(interactionStore.getState()).toEqual({ drag: null, hover: null, ghost: null, planStyle: "overlay" });
    interactionStore.setState({ hover: { kind: "plant", id: "rose", index: 0 } });
    interactionStore.setState({ drag: { target: { kind: "plant", id: "rose", index: 0, scope: "single" }, mode: "pointer", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: 1 } });
    const state = interactionStore.getState();
    expect(state.hover).toEqual({ kind: "plant", id: "rose", index: 0 });
    expect(state.drag.mode).toBe("pointer");
    expect(isDragging()).toBe(true);
    resetInteraction();
    expect(isDragging()).toBe(false);
    expect(interactionStore.getState().hover).toBeNull();
  });

  test("draw：初始缺省（selectDraw 为 null、isDrawing 为假），setDraw 写入会话、null 结束；reset 后回到缺省", () => {
    expect(interactionStore.getState().draw).toBeUndefined();
    expect(selectDraw(interactionStore.getState())).toBeNull();
    expect(isDrawing()).toBe(false);
    const session = { spec: { areaKind: "surface", surface: "path" }, points: [[1, 2]], cursor: { x: 3, z: 2 }, closable: false };
    setDraw(session);
    expect(selectDraw(interactionStore.getState())).toEqual(session);
    expect(isDrawing()).toBe(true);
    const { result } = renderHook(() => useInteraction(selectDraw));
    expect(result.current.points).toEqual([[1, 2]]);
    act(() => setDraw(null));
    expect(result.current).toBeNull();
    expect(interactionStore.getState().draw).toBeNull();
    expect(isDrawing()).toBe(false);
    act(() => setDraw(undefined));
    expect(interactionStore.getState().draw).toBeNull();
    resetInteraction();
    expect(interactionStore.getState().draw).toBeUndefined();
  });

  test("subscribe 通知且可退订", () => {
    const listener = vi.fn();
    const unsubscribe = interactionStore.subscribe(listener);
    interactionStore.setState({ ghost: { payload: { kind: "plant", plantId: "rose" }, footprint: { radius: 0.5, height: 1 }, point: null } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].ghost.payload.plantId).toBe("rose");
    unsubscribe();
    interactionStore.setState({ ghost: null });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test("useInteraction 订阅切片并随变化重渲染", () => {
    const { result } = renderHook(() => useInteraction(selectDrag));
    expect(result.current).toBeNull();
    act(() => {
      interactionStore.setState({ drag: { target: { kind: "terrace", id: "t1" }, mode: "attach", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null } });
    });
    expect(result.current.mode).toBe("attach");
    act(() => interactionStore.setState({ drag: null }));
    expect(result.current).toBeNull();
  });
});

describe("interactionStore：吸附偏好（snap）与引导线（guides）", () => {
  // 这里的 jsdom（opaque origin）没有可用的 localStorage：把内存实现装到窗口上顶替，逐例清空。
  const storage = memoryStorage();
  let restoreStorage = () => {};
  beforeAll(() => {
    restoreStorage = installStorage(storage);
  });
  afterAll(() => restoreStorage());
  afterEach(() => storage.clear());

  test("默认开且 selector 引用稳定；setSnapEnabled 写 store 与 localStorage('garden.snap')；reset 后从 localStorage 恢复", () => {
    expect(selectSnap(interactionStore.getState())).toEqual({ enabled: true });
    expect(selectSnap(interactionStore.getState())).toBe(selectSnap(interactionStore.getState()));
    expect(selectSnapEnabled(interactionStore.getState())).toBe(true);
    expect(isSnapEnabled()).toBe(true);

    setSnapEnabled(false);
    expect(interactionStore.getState().snap).toEqual({ enabled: false });
    expect(JSON.parse(localStorage.getItem(SNAP_STORAGE_KEY))).toEqual({ enabled: false });

    resetInteraction();
    expect(interactionStore.getState().snap).toBeUndefined();
    expect(selectSnapEnabled(interactionStore.getState())).toBe(false);

    toggleSnap();
    expect(isSnapEnabled()).toBe(true);
    expect(JSON.parse(localStorage.getItem(SNAP_STORAGE_KEY))).toEqual({ enabled: true });
  });

  test("useInteraction(selectSnapEnabled) 随开关重渲染", () => {
    const { result } = renderHook(() => useInteraction(selectSnapEnabled));
    expect(result.current).toBe(true);
    act(() => setSnapEnabled(false));
    expect(result.current).toBe(false);
    act(() => toggleSnap());
    expect(result.current).toBe(true);
  });

  test("localStorage 损坏 / 不可用时不抛错并退回默认开", () => {
    localStorage.setItem(SNAP_STORAGE_KEY, "{not json");
    resetInteraction();
    expect(readSnapPrefs()).toEqual({ enabled: true });
    localStorage.setItem(SNAP_STORAGE_KEY, JSON.stringify({ enabled: false }));
    expect(readSnapPrefs()).toEqual({ enabled: false });

    const restoreBlocked = installStorage(blockedStorage());
    try {
      resetInteraction();
      expect(readSnapPrefs()).toEqual({ enabled: true });
      expect(() => setSnapEnabled(false)).not.toThrow();
      expect(isSnapEnabled()).toBe(false);
    } finally {
      restoreBlocked();
    }

    // 完全没有 localStorage（极简环境）也一样
    const restoreMissing = installStorage(undefined);
    try {
      resetInteraction();
      expect(readSnapPrefs()).toEqual({ enabled: true });
      expect(() => toggleSnap()).not.toThrow();
      expect(isSnapEnabled()).toBe(false);
    } finally {
      restoreMissing();
    }
    expect(globalThis.localStorage).toBe(storage);
  });

  test("setGuides 浅比较：内容相同不通知订阅者，空数组共用同一实例；selectGuides 缺省为空数组", () => {
    expect(interactionStore.getState().guides).toBeUndefined();
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    expect(selectGuides(interactionStore.getState())).toBe(selectGuides(interactionStore.getState()));

    const listener = vi.fn();
    const unsubscribe = interactionStore.subscribe(listener);
    const guide = { axis: "x", value: -2.2, from: -1.8, to: 4.2, id: "bed", edge: "max" };
    setGuides([guide]);
    setGuides([{ ...guide }]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(selectGuides(interactionStore.getState())).toEqual([guide]);

    setGuides([{ ...guide, value: -2.3 }]);
    expect(listener).toHaveBeenCalledTimes(2);

    setGuides([]);
    expect(interactionStore.getState().guides).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(3);
    setGuides(undefined);
    setGuides([]);
    expect(listener).toHaveBeenCalledTimes(3);
    // 空数组与 selectGuides 的缺省值是同一个冻结实例（订阅者拿到稳定引用）
    expect(interactionStore.getState().guides).toBe(selectGuides({ guides: undefined }));
    expect(Object.isFrozen(interactionStore.getState().guides)).toBe(true);
    unsubscribe();

    expect(guidesEqual(undefined, [])).toBe(true);
    expect(guidesEqual([guide], [guide])).toBe(true);
    expect(guidesEqual([guide], [{ ...guide, id: "other" }])).toBe(false);
    expect(guidesEqual([guide], [])).toBe(false);
  });
});

describe("植物刷键（F5）", () => {
  test("setBrush 归一化写入、同值不通知、null 结束；selectBrush 缺省 null；resetInteraction 清空", () => {
    expect(selectBrush(interactionStore.getState())).toBeNull();
    const listener = vi.fn();
    const unsubscribe = interactionStore.subscribe(listener);
    setBrush({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: undefined, extra: "ignored" });
    expect(selectBrush(interactionStore.getState())).toEqual({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: false });
    setBrush({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: false });
    expect(listener).toHaveBeenCalledTimes(1);
    setBrush({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: true });
    expect(listener).toHaveBeenCalledTimes(2);
    setBrush(null);
    expect(selectBrush(interactionStore.getState())).toBeNull();
    setBrush(null);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    setBrush({ groupId: "rose", plantId: "rose", spacingM: 1 });
    resetInteraction();
    expect(selectBrush(interactionStore.getState())).toBeNull();
  });
});
