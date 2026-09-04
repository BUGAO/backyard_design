import { afterEach, describe, expect, test } from "vitest";

import { interactionStore, resetInteraction } from "../interaction/interactionStore.js";
import { DRAG_MOVE_THRESHOLD_PX, armPointerMissedGuard } from "../interaction/useDragTool.js";
import { isLawnMiss } from "./Terrain.jsx";

// 草坪底座的「点空」判定（r3f click 事件：delta = 按下到松开移动的像素，intersections 按距离排序、
// 只含挂了 handler 的对象；eventObject = 收到事件的对象）。

const lawn = { name: "lawn" };
const proxy = { name: "specimen-proxy" };
const click = (delta, intersections = [{ eventObject: lawn }]) => ({ delta, eventObject: lawn, intersections });

afterEach(async () => {
  resetInteraction();
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("isLawnMiss", () => {
  test("原地点击空白草坪清选中；平移 / 旋转（移动超过阈值）不清", () => {
    expect(isLawnMiss(click(0))).toBe(true);
    expect(isLawnMiss(click(DRAG_MOVE_THRESHOLD_PX))).toBe(true);
    expect(isLawnMiss(click(DRAG_MOVE_THRESHOLD_PX + 1))).toBe(false);
    expect(isLawnMiss(click(200))).toBe(false);
  });

  test("按在植株 / 床位上再松开（草坪不是最近命中）不清；没有 intersections 信息时按点空处理", () => {
    expect(isLawnMiss(click(0, [{ eventObject: proxy }, { eventObject: lawn }]))).toBe(false);
    expect(isLawnMiss({ delta: 0, eventObject: lawn })).toBe(true);
  });

  test("拖拽 / attach 进行中，以及刚拖完对象后紧随的 click 都不清", () => {
    interactionStore.setState({
      drag: { target: { kind: "plant", id: "rose", index: null, scope: "cluster" }, mode: "attach", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null }
    });
    expect(isLawnMiss(click(0))).toBe(false);
    interactionStore.setState({ drag: null });
    expect(isLawnMiss(click(0))).toBe(true);

    armPointerMissedGuard();
    expect(isLawnMiss(click(0))).toBe(false);
    window.dispatchEvent(new Event("click", { bubbles: true }));
    expect(isLawnMiss(click(0))).toBe(true);
  });
});
