import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { SceneToolbar, VIEW_HINTS } from "./SceneToolbar.jsx";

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
});
