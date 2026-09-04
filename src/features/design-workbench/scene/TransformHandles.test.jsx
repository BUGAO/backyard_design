import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { resetCursorLayers } from "../interaction/cursor.js";
import { interactionStore, resetInteraction } from "../interaction/interactionStore.js";
import { TransformHandles } from "./TransformHandles.jsx";

// jsdom 里没有 r3f：useFrame 只收集回调，drei 的 calculateScaleFactor 换成常量；three 的 JSX 元素被 react-dom
// 当成未知标签渲染（属性会告警，这里静音）。断言的是「哪些手柄出现、按下时交给 beginDrag 什么目标、悬停光标」。
const frames = vi.hoisted(() => []);
vi.mock("@react-three/fiber", () => ({
  useFrame: (callback) => {
    frames.push(callback);
  }
}));
vi.mock("@react-three/drei", () => ({ calculateScaleFactor: () => 0.02 }));

const template = createBuiltinTemplate();
const bed = template.plantableAreas[0];
const circle = template.exclusionAreas.find((area) => area.shape === "circle");
const platform = template.structures.find((structure) => structure.kind === "platform");
const stairs = template.structures.find((structure) => structure.kind === "stairs");
const RECT = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

const handles = (container) => [...container.querySelectorAll("mesh[name^='handle-']")].map((element) => element.getAttribute("name").slice(7));

let errorSpy;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errorSpy.mockRestore();
  resetInteraction();
  resetCursorLayers();
  frames.length = 0;
});

describe("TransformHandles", () => {
  test("建造模式下选中矩形项：8 个缩放手柄；结构多一个旋转手柄，台阶没有；圆形只有半径手柄", () => {
    const beginDrag = vi.fn();
    const { container, rerender } = render(<TransformHandles template={template} selection={{ kind: "area", id: bed.id }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual(RECT);
    rerender(<TransformHandles template={template} selection={{ kind: "structure", id: platform.id }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual([...RECT, "rotate"]);
    expect(container.querySelector("line")).not.toBeNull();
    rerender(<TransformHandles template={template} selection={{ kind: "structure", id: stairs.id }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual(RECT);
    rerender(<TransformHandles template={template} selection={{ kind: "exclusion", id: circle.id }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual(["radius"]);
    rerender(<TransformHandles template={template} selection={{ kind: "terrace", id: template.terraces[0].id }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual(RECT);
    // 表面（阶段 2 的第三个列表）同样有手柄
    const surfaced = { ...template, surfaces: [{ id: "path-1", name: "小径", shape: "rectangle", surface: "path", x: 1, z: 3, width: 2, depth: 1 }] };
    rerender(<TransformHandles template={surfaced} selection={{ kind: "surface", id: "path-1" }} interactive beginDrag={beginDrag} />);
    expect(handles(container)).toEqual(RECT);
    expect(frames.length).toBeGreaterThan(0);
  });

  test("种植模式 / 未选中 / 植物 / 多边形项 / 不存在的项都不渲染手柄", () => {
    const { container, rerender } = render(<TransformHandles template={template} selection={{ kind: "area", id: bed.id }} interactive={false} beginDrag={vi.fn()} />);
    expect(container.innerHTML).toBe("");
    rerender(<TransformHandles template={template} selection={null} interactive beginDrag={vi.fn()} />);
    expect(container.innerHTML).toBe("");
    rerender(<TransformHandles template={template} selection={{ kind: "plant", id: "rose", index: null }} interactive beginDrag={vi.fn()} />);
    expect(container.innerHTML).toBe("");
    const polygonTemplate = {
      ...template,
      plantableAreas: [{ id: "poly-bed", name: "多边形床", shape: "polygon", x: 0, z: 0, points: [[-1, -1], [1, -1], [0, 1]] }]
    };
    rerender(<TransformHandles template={polygonTemplate} selection={{ kind: "area", id: "poly-bed" }} interactive beginDrag={vi.fn()} />);
    expect(container.innerHTML).toBe("");
    rerender(<TransformHandles template={template} selection={{ kind: "area", id: "missing" }} interactive beginDrag={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  test("按下手柄：stopPropagation 并把 handle 目标交给 beginDrag；悬停写入缩放光标、移出清空、拖拽中不改", () => {
    const beginDrag = vi.fn();
    const { container } = render(<TransformHandles template={template} selection={{ kind: "area", id: bed.id }} interactive beginDrag={beginDrag} />);
    const east = container.querySelector("mesh[name='handle-e']");
    fireEvent.pointerOver(east);
    expect(document.body.style.cursor).toBe("ew-resize");
    fireEvent.pointerOut(east);
    expect(document.body.style.cursor).toBe("");
    fireEvent.pointerOver(container.querySelector("mesh[name='handle-ne']"));
    expect(document.body.style.cursor).toBe("nesw-resize");
    fireEvent.pointerOut(container.querySelector("mesh[name='handle-ne']"));

    fireEvent.pointerDown(east);
    expect(beginDrag).toHaveBeenCalledTimes(1);
    const [event, target] = beginDrag.mock.calls[0];
    expect(target).toEqual({ kind: "handle", itemKind: "area", id: bed.id, handle: "e" });
    expect(event.isPropagationStopped()).toBe(true);

    interactionStore.setState({ drag: { target, mode: "pointer", handle: "e" } });
    fireEvent.pointerOver(east);
    expect(document.body.style.cursor).toBe("");
  });

  test("旋转手柄按下交给 beginDrag 的是 rotate 目标，光标 grab", () => {
    const beginDrag = vi.fn();
    const { container } = render(<TransformHandles template={template} selection={{ kind: "structure", id: platform.id }} interactive beginDrag={beginDrag} />);
    const rotate = container.querySelector("mesh[name='handle-rotate']");
    fireEvent.pointerOver(rotate);
    expect(document.body.style.cursor).toBe("grab");
    fireEvent.pointerDown(rotate);
    expect(beginDrag.mock.calls[0][1]).toEqual({ kind: "handle", itemKind: "structure", id: platform.id, handle: "rotate" });
  });
});
