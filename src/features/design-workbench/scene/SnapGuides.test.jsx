import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { resetInteraction, setGuides } from "../interaction/interactionStore.js";
import { GUIDE_COLOR, PLAN_GUIDE_Y, SnapGuides, guidePoints, guideY } from "./SnapGuides.jsx";

// drei Line 换成记录 props 的桩：断言的是每条引导线的端点 / 颜色 / 虚线 / depthTest。
const lines = vi.hoisted(() => ({ calls: [] }));
vi.mock("@react-three/drei", () => ({
  Line: (props) => {
    lines.calls.push(props);
    return <div data-testid="snap-guide" />;
  }
}));

const template = createBuiltinTemplate();

afterEach(() => {
  resetInteraction();
  lines.calls = [];
});

describe("SnapGuides", () => {
  test("guidePoints / guideY：x 引导线是平行 Z 的线段；plan 固定 1.5m，环绕模式取地面最高处 + 0.05", () => {
    const guide = { axis: "x", value: -2.2, from: -3, to: 1, id: "bed", edge: "max" };
    expect(guidePoints(guide, 0.5)).toEqual([
      [-2.2, 0.5, -3],
      [-2.2, 0.5, 1]
    ]);
    expect(guidePoints({ axis: "z", value: 1.7, from: -1, to: 2 }, 0.2)).toEqual([
      [-1, 0.2, 1.7],
      [2, 0.2, 1.7]
    ]);
    expect(guideY(template, guide, true)).toBe(PLAN_GUIDE_Y);
    // 线段从上层台地（标高 0.82，z ≤ 0.145）穿到草坪：浮在台地之上
    expect(guideY(template, guide, false)).toBeCloseTo(0.82 + 0.05, 6);
    expect(guideY(template, { axis: "z", value: 3, from: -1, to: 1 }, false)).toBeCloseTo(0.05, 6);
  });

  test("无引导线不渲染；有引导线时每条一段红色虚线（depthTest 关、1px）；随 store 更新与清空", () => {
    const view = render(<SnapGuides template={template} view="top" />);
    expect(view.container.querySelectorAll("[data-testid=snap-guide]")).toHaveLength(0);
    expect(lines.calls).toHaveLength(0);

    act(() =>
      setGuides([
        { axis: "x", value: -2.2, from: -3, to: 1, id: "bed", edge: "max" },
        { axis: "z", value: 1.7, from: -1, to: 2, id: "bed2", edge: "min" }
      ])
    );
    expect(view.container.querySelectorAll("[data-testid=snap-guide]")).toHaveLength(2);
    const [first, second] = lines.calls.slice(-2);
    expect(first.points).toEqual([
      [-2.2, PLAN_GUIDE_Y, -3],
      [-2.2, PLAN_GUIDE_Y, 1]
    ]);
    expect(first).toMatchObject({ color: GUIDE_COLOR, dashed: true, depthTest: false, lineWidth: 1 });
    expect(second.points).toEqual([
      [-1, PLAN_GUIDE_Y, 1.7],
      [2, PLAN_GUIDE_Y, 1.7]
    ]);

    act(() => setGuides([]));
    expect(view.container.querySelectorAll("[data-testid=snap-guide]")).toHaveLength(0);
  });

  test("环绕模式的引导线高度按地面取", () => {
    const view = render(<SnapGuides template={template} view="orbit" />);
    act(() => setGuides([{ axis: "z", value: 3, from: -1, to: 1, id: "g", edge: "center" }]));
    const last = lines.calls[lines.calls.length - 1];
    expect(last.points[0][1]).toBeCloseTo(0.05, 6);
    expect(view.container.querySelectorAll("[data-testid=snap-guide]")).toHaveLength(1);
  });
});
