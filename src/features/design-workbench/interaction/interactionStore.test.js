import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { interactionStore, isDragging, resetInteraction, selectDrag, useInteraction } from "./interactionStore.js";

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
