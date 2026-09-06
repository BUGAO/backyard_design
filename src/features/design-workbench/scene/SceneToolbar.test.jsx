import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { SNAP_STORAGE_KEY, interactionStore, resetInteraction, selectPlanStyle, selectSnapEnabled } from "../interaction/interactionStore.js";
import { installStorage, memoryStorage } from "../interaction/storage.testkit.js";
import { ATTACH_HINT, BRUSH_HINT, DRAW_HINT, MARQUEE_HINT, SNAP_TITLE, SceneToolbar, VIEW_HINTS } from "./SceneToolbar.jsx";

// 这里的 jsdom（opaque origin）没有可用的 localStorage：吸附偏好的持久化用装到窗口上的内存实现验证。
const storage = memoryStorage();
let restoreStorage = () => {};
beforeAll(() => {
  restoreStorage = installStorage(storage);
});
afterAll(() => restoreStorage());
afterEach(() => {
  storage.clear();
  resetInteraction();
});

describe("SceneToolbar", () => {
  test("环绕视角：四个冻结 aria-label 齐全，无「适应花园」，提示转视角/右键平移", async () => {
    const onView = vi.fn();
    const onReset = vi.fn();
    render(<SceneToolbar view="orbit" onView={onView} onFit={vi.fn()} onReset={onReset} />);

    const toolbar = screen.getByLabelText("3D 视角控制");
    for (const label of ["环绕视角", "正面视角", "俯视视角", "重置视角"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(toolbar.querySelectorAll("button")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "适应花园" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "环绕视角" })).toHaveClass("active");
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent(VIEW_HINTS.orbit);
    expect(VIEW_HINTS.orbit).toMatch(/转视角/);

    await userEvent.click(screen.getByRole("button", { name: "俯视视角" }));
    expect(onView).toHaveBeenLastCalledWith("top");
    await userEvent.click(screen.getByRole("button", { name: "重置视角" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  test("俯视（平面）视角：多出「适应花园」，提示左键平移/滚轮缩放", async () => {
    const onFit = vi.fn();
    render(<SceneToolbar view="top" onView={vi.fn()} onFit={onFit} onReset={vi.fn()} />);

    expect(screen.getByRole("button", { name: "俯视视角" })).toHaveClass("active");
    expect(screen.getByRole("button", { name: "俯视视角" })).toHaveTextContent("平面");
    expect(screen.getByLabelText("3D 视角控制").querySelectorAll("button")).toHaveLength(5);
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent("左键拖动平移");
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent("滚轮缩放");

    await userEvent.click(screen.getByRole("button", { name: "适应花园" }));
    expect(onFit).toHaveBeenCalledTimes(1);
  });

  test("attach 模式（点击库按钮后对象吸附在指针上）：提示行换成落下 / 取消说明，按住拖已有对象不换", () => {
    render(<SceneToolbar view="orbit" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const hint = () => document.querySelector(".scene-view-hint").textContent;
    expect(hint()).toBe(VIEW_HINTS.orbit);
    const drag = { target: { kind: "plant", id: "rose", index: null, scope: "cluster" }, offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null };

    act(() => interactionStore.setState({ drag: { ...drag, mode: "attach" } }));
    expect(hint()).toBe(ATTACH_HINT);
    expect(ATTACH_HINT).toMatch(/点击落下/);
    expect(ATTACH_HINT).toMatch(/Esc 取消/);

    act(() => interactionStore.setState({ drag: { ...drag, mode: "pointer", pointerId: 1 } }));
    expect(hint()).toBe(VIEW_HINTS.orbit);
    act(() => interactionStore.setState({ drag: null }));
    expect(hint()).toBe(VIEW_HINTS.orbit);
    expect(screen.getByRole("button", { name: "重置视角" })).toHaveAttribute("title", expect.stringContaining("重置视角"));
  });

  test("多边形绘制中（interactionStore.draw 非空）：提示行换成绘制说明并高亮；attach 提示优先；结束后恢复视角提示", () => {
    render(<SceneToolbar view="top" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const hint = () => document.querySelector(".scene-view-hint");
    expect(hint()).toHaveTextContent(VIEW_HINTS.top);
    act(() => interactionStore.setState({ draw: { spec: { areaKind: "surface", surface: "path" }, points: [], cursor: null, closable: false } }));
    expect(hint()).toHaveTextContent(DRAW_HINT);
    expect(hint()).toHaveClass("is-drawing");
    expect(DRAW_HINT).toMatch(/Enter 闭合/);
    expect(DRAW_HINT).toMatch(/Backspace/);
    expect(DRAW_HINT).toMatch(/Esc 取消/);
    // 视角按钮仍在（绘制中可以切视角）
    expect(screen.getByLabelText("3D 视角控制").querySelectorAll("button")).toHaveLength(5);

    const drag = { target: { kind: "plant", id: "rose", index: null, scope: "cluster" }, mode: "attach", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null };
    act(() => interactionStore.setState({ drag }));
    expect(hint()).toHaveTextContent(ATTACH_HINT);
    expect(hint()).not.toHaveClass("is-drawing");
    act(() => interactionStore.setState({ drag: null, draw: null }));
    expect(hint()).toHaveTextContent(VIEW_HINTS.top);
    expect(hint()).not.toHaveClass("is-drawing");
  });

  test("「吸附」开关：默认按下，点击切换 aria-pressed 与 interactionStore.snap 并持久化，不进入「3D 视角控制」组，title 提示 Alt", async () => {
    render(<SceneToolbar view="orbit" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "吸附" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveClass("active");
    expect(toggle).toHaveAttribute("title", SNAP_TITLE);
    expect(SNAP_TITLE).toMatch(/Alt/);
    expect(screen.getByLabelText("3D 视角控制").querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByLabelText("3D 视角控制").contains(toggle)).toBe(false);
    expect(document.querySelector(".scene-view-dock").contains(toggle)).toBe(true);

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).not.toHaveClass("active");
    expect(selectSnapEnabled(interactionStore.getState())).toBe(false);
    expect(JSON.parse(localStorage.getItem(SNAP_STORAGE_KEY))).toEqual({ enabled: false });

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(selectSnapEnabled(interactionStore.getState())).toBe(true);
    expect(JSON.parse(localStorage.getItem(SNAP_STORAGE_KEY))).toEqual({ enabled: true });
    // VIEW_HINTS 文案不动
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent(VIEW_HINTS.orbit);
  });

  test("「平面符号」开关只在平面视角出现：切换 aria-pressed 与 interactionStore.planStyle，不进入「3D 视角控制」组", async () => {
    const { rerender } = render(<SceneToolbar view="orbit" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "平面符号" })).not.toBeInTheDocument();

    rerender(<SceneToolbar view="top" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "平面符号" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).not.toHaveClass("active");
    expect(screen.getByLabelText("3D 视角控制").querySelectorAll("button")).toHaveLength(5);
    expect(screen.getByLabelText("3D 视角控制").contains(toggle)).toBe(false);
    expect(document.querySelector(".scene-view-dock").contains(toggle)).toBe(true);

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveClass("active");
    expect(selectPlanStyle(interactionStore.getState())).toBe("symbols");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(selectPlanStyle(interactionStore.getState())).toBe("overlay");
    // 「吸附」照旧在旁边，视角提示不变
    expect(screen.getByRole("button", { name: "吸附" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent(VIEW_HINTS.top);
  });

  test("「吸附」开关读取持久化的偏好：localStorage 里关着时初始就是未按下", () => {
    localStorage.setItem(SNAP_STORAGE_KEY, JSON.stringify({ enabled: false }));
    resetInteraction();
    render(<SceneToolbar view="top" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    expect(screen.getByRole("button", { name: "吸附" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("3D 视角控制").querySelectorAll("button")).toHaveLength(5);
  });
});

describe("SceneToolbar：植物刷提示（F5）", () => {
  test("interactionStore.brush 非空时提示行换成刷种说明并高亮；attach 提示优先；收刷后恢复", () => {
    render(<SceneToolbar view="orbit" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const hint = () => document.querySelector(".scene-view-hint");
    act(() => interactionStore.setState({ brush: { groupId: "rose", plantId: "rose", spacingM: 1, sticky: false } }));
    expect(hint()).toHaveTextContent(BRUSH_HINT);
    expect(hint()).toHaveClass("is-brushing");
    expect(BRUSH_HINT).toBe("沿种植床拖动落株 · 松开 B / Esc 结束");
    const drag = { target: { kind: "plant", id: "rose", index: null, scope: "cluster" }, mode: "attach", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null };
    act(() => interactionStore.setState({ drag }));
    expect(hint()).toHaveTextContent(ATTACH_HINT);
    act(() => interactionStore.setState({ drag: null, brush: null }));
    expect(hint()).toHaveTextContent(VIEW_HINTS.orbit);
    expect(hint()).not.toHaveClass("is-brushing");
  });
});

describe("SceneToolbar：框选提示（2B 审阅修正）", () => {
  test("平面视角提示提到 Shift 框选；Shift 拖出框（interactionStore.marquee）期间换成框选提示，收框后恢复", () => {
    render(<SceneToolbar view="top" onView={vi.fn()} onFit={vi.fn()} onReset={vi.fn()} />);
    const hint = () => document.querySelector(".scene-view-hint");
    expect(VIEW_HINTS.top).toMatch(/Shift 拖框选/);
    expect(hint()).toHaveTextContent(VIEW_HINTS.top);
    act(() => interactionStore.setState({ marquee: { left: 10, top: 10, width: 40, height: 30 } }));
    expect(hint()).toHaveTextContent(MARQUEE_HINT);
    act(() => interactionStore.setState({ marquee: null }));
    expect(hint()).toHaveTextContent(VIEW_HINTS.top);
  });
});
