import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { interactionStore, resetInteraction } from "../interaction/interactionStore.js";
import { DragDimensions, formatAngle, formatCoord, formatDims, formatMeters, labelY } from "./DragDimensions.jsx";

// drei Html 换成把 position / wrapperClass 落到 DOM 的桩。
vi.mock("@react-three/drei", () => ({
  Html: ({ children, position, wrapperClass, center }) => (
    <div
      data-testid="html"
      data-position={position.map((value) => Math.round(value * 1000) / 1000).join(",")}
      data-center={String(center)}
      className={wrapperClass}
    >
      {children}
    </div>
  )
}));

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const westBed = template.plantableAreas.find((area) => area.id === "sunny-west-bed");
const drag = (target, extra = {}) => ({ target, mode: "pointer", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: 1, ...extra });

afterEach(() => resetInteraction());

describe("formatDims", () => {
  test("矩形「3.40 m × 1.90 m」+ 位置；圆 r；多边形取包围盒；旋转手柄显示角度；植株只显示坐标", () => {
    expect(formatDims("area", westBed)).toEqual({ main: "3.40 m × 1.90 m", sub: "(−3.90, −0.55)" });
    expect(formatDims("exclusion", { shape: "circle", x: 0, z: -2, radius: 0.72 })).toEqual({ main: "r 0.72 m", sub: "(0.00, −2.00)" });
    const path = {
      shape: "polygon",
      x: 0,
      z: 0.65,
      points: [
        [-0.95, -1.15],
        [0.95, -1.15],
        [0.95, 0.85],
        [0.75, 1.15],
        [-0.75, 1.15],
        [-0.95, 0.85]
      ]
    };
    expect(formatDims("surface", path)).toEqual({ main: "1.90 m × 2.30 m", sub: "(0.00, 0.65)" });
    const landing = { x: 0, z: 2, width: 2.25, depth: 1.8, rotationDeg: 90 };
    expect(formatDims("structure", landing, { handle: "rotate" })).toEqual({ main: "90°", sub: "(0.00, 2.00)" });
    expect(formatDims("structure", { ...landing, rotationDeg: 37.46 }, { handle: "rotate" }).main).toBe("37.5°");
    expect(formatDims("structure", landing, { handle: "e" })).toEqual({ main: "2.25 m × 1.80 m", sub: "(0.00, 2.00)" });
    expect(formatDims("terrace", { x: 0, z: -2.08, width: 12.8, depth: 4.45 }, { x: 0.1, z: -2 })).toEqual({ main: "12.80 m × 4.45 m", sub: "(0.10, −2.00)" });
    expect(formatDims("plant", { x: -5, z: -1.3 })).toEqual({ main: "(−5.00, −1.30)", sub: null });
    expect(formatDims("area", null)).toBeNull();
  });

  test("formatCoord / formatMeters / formatAngle：排版减号、−0.00 归 0.00、非数值兜底", () => {
    expect(formatCoord(-0.001)).toBe("0.00");
    expect(formatCoord(-0.005)).toBe("−0.01");
    expect(formatCoord(Number.NaN)).toBe("0.00");
    expect(formatMeters(3.4)).toBe("3.40 m");
    expect(formatMeters(undefined)).toBe("0.00 m");
    expect(formatAngle(0)).toBe("0°");
    expect(formatAngle(359.96)).toBe("360°");
  });

  test("吸到别的项的边后的尺寸 / 坐标带候选边精度：两位放不下时显示三 / 四位小数（与选中卡一致），网格上仍两位", () => {
    expect(formatMeters(4.475)).toBe("4.475 m");
    expect(formatMeters(2.25)).toBe("2.25 m");
    expect(formatMeters(1 / 3)).toBe("0.33 m");
    expect(formatCoord(-3.3625)).toBe("−3.3625");
    expect(formatCoord(-1.125)).toBe("−1.125");
    expect(formatCoord(-0.001)).toBe("0.00");
    expect(formatDims("area", { x: -3.3625, z: -0.55, width: 4.475, depth: 1.9 })).toEqual({ main: "4.475 m × 1.90 m", sub: "(−3.3625, −0.55)" });
  });

  test("labelY：结构在顶面之上，台地按标高，床位加板厚，其余地面 + 0.15", () => {
    const landing = template.structures.find((structure) => structure.id === "stair-landing");
    expect(labelY(template, "structure", landing)).toBeCloseTo(0.06 + 0.15, 6);
    expect(labelY(template, "terrace", template.terraces[0])).toBeCloseTo(0.82 + 0.15, 6);
    expect(labelY(template, "area", westBed)).toBeCloseTo(0.82 + 0.09 + 0.15, 6);
    expect(labelY(template, "exclusion", { x: 0, z: 3, radius: 0.5, shape: "circle" })).toBeCloseTo(0.15, 6);
  });
});

describe("DragDimensions", () => {
  test("拖模板项时显示尺寸标注（不拦截指针的 wrapper、锚在对象中心），手柄显示角度，植株显示坐标，松手后消失", () => {
    const view = render(<DragDimensions template={template} state={state} plantsById={{}} />);
    expect(view.container.querySelector(".drag-dimension")).toBeNull();

    act(() => interactionStore.setState({ drag: drag({ kind: "area", id: "sunny-west-bed" }) }));
    const badge = view.container.querySelector(".drag-dimension");
    expect(badge).toHaveTextContent("3.40 m × 1.90 m");
    expect(badge.querySelector("small")).toHaveTextContent("(−3.90, −0.55)");
    const html = screen.getByTestId("html");
    expect(html).toHaveClass("drag-dimension-wrap");
    expect(html.dataset.center).toBe("true");
    const [x, , z] = html.dataset.position.split(",").map(Number);
    expect([x, z]).toEqual([-3.9, -0.55]);

    act(() => interactionStore.setState({ drag: drag({ kind: "handle", itemKind: "structure", id: "stair-landing", handle: "rotate" }) }));
    expect(view.container.querySelector(".drag-dimension")).toHaveTextContent("0°");

    act(() => interactionStore.setState({ drag: drag({ kind: "handle", itemKind: "structure", id: "stair-landing", handle: "e" }) }));
    expect(view.container.querySelector(".drag-dimension")).toHaveTextContent("2.25 m × 1.80 m");

    act(() => interactionStore.setState({ drag: drag({ kind: "plant", id: "rose", index: 0, scope: "single" }) }));
    expect(view.container.querySelector(".drag-dimension")).toHaveTextContent("(−5.00, −1.30)");
    expect(view.container.querySelector(".drag-dimension small")).toBeNull();

    act(() => interactionStore.setState({ drag: drag({ kind: "plant", id: "rose", index: null, scope: "cluster" }, { mode: "attach" }) }));
    expect(view.container.querySelector(".drag-dimension")).toHaveTextContent("(−4.28, −0.70)");

    act(() => interactionStore.setState({ drag: null }));
    expect(view.container.querySelector(".drag-dimension")).toBeNull();
  });

  test("找不到目标项（已删除的 surface / plant id）时不渲染也不抛错", () => {
    const view = render(<DragDimensions template={template} state={state} plantsById={{}} />);
    act(() => interactionStore.setState({ drag: drag({ kind: "surface", id: "missing-surface" }) }));
    expect(view.container.querySelector(".drag-dimension")).toBeNull();
    act(() => interactionStore.setState({ drag: drag({ kind: "plant", id: "missing", index: 0, scope: "single" }) }));
    expect(view.container.querySelector(".drag-dimension")).toBeNull();
  });
});
