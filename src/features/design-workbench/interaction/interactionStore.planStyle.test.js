import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  PLAN_STYLES,
  interactionStore,
  resetInteraction,
  selectPlanStyle,
  setPlanStyle,
  togglePlanStyle,
  useInteraction
} from "./interactionStore.js";

afterEach(() => resetInteraction());

describe("interactionStore.planStyle（平面画法开关）", () => {
  test("默认 overlay；setPlanStyle 只接受 overlay / symbols，非法值忽略", () => {
    expect(PLAN_STYLES).toEqual(["overlay", "symbols"]);
    expect(selectPlanStyle(interactionStore.getState())).toBe("overlay");
    setPlanStyle("symbols");
    expect(interactionStore.getState().planStyle).toBe("symbols");
    setPlanStyle("wireframe");
    expect(interactionStore.getState().planStyle).toBe("symbols");
    setPlanStyle(undefined);
    expect(interactionStore.getState().planStyle).toBe("symbols");
    setPlanStyle("overlay");
    expect(interactionStore.getState().planStyle).toBe("overlay");
  });

  test("同值不通知订阅者；切换不碰 drag / hover / ghost；togglePlanStyle 来回翻转", () => {
    const listener = vi.fn();
    const unsubscribe = interactionStore.subscribe(listener);
    interactionStore.setState({ hover: { kind: "plant", id: "rose", index: 0 } });
    expect(listener).toHaveBeenCalledTimes(1);
    setPlanStyle("overlay");
    expect(listener).toHaveBeenCalledTimes(1);
    togglePlanStyle();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(interactionStore.getState()).toMatchObject({ planStyle: "symbols", hover: { kind: "plant", id: "rose", index: 0 }, drag: null, ghost: null });
    togglePlanStyle();
    expect(interactionStore.getState().planStyle).toBe("overlay");
    unsubscribe();
  });

  test("resetInteraction 回到 overlay；useInteraction(selectPlanStyle) 随切换重渲染", () => {
    const { result } = renderHook(() => useInteraction(selectPlanStyle));
    expect(result.current).toBe("overlay");
    act(() => setPlanStyle("symbols"));
    expect(result.current).toBe("symbols");
    act(() => resetInteraction());
    expect(result.current).toBe("overlay");
  });
});
