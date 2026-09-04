import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { Workbench } from "../Workbench.jsx";

// 只覆盖加载工作台所需的接口；面板布局测试不触碰保存 / 版本 / 效果图链路。
function createApi() {
  const state = createDefaultState();
  const evaluation = {
    overallScore: 88,
    categoryScores: { lightFit: 92, waterFit: 85, seasonalInterest: 90, maintenance: 82, structureLayering: 91 },
    hardWarnings: [],
    softSuggestions: [],
    summary: "设计基本达到可落地状态。"
  };
  return {
    listTemplates: vi.fn().mockResolvedValue([createBuiltinTemplate()]),
    getPlants: vi.fn().mockResolvedValue([
      { id: "hydrangea", commonName: "绣球", label: "Hydrangea", type: "shrub", light: "partial-shade", water: "moist", ph: "slightly-acidic", maintenance: "medium", spacingM: 1.25 },
      { id: "rose", commonName: "灌木月季", label: "Rosa hybrids", type: "shrub", light: "full-sun", water: "medium", ph: "neutral", maintenance: "high", spacingM: 1 }
    ]),
    listDesigns: vi.fn().mockResolvedValue([{ id: "design_1", name: "我的后院设计", state }]),
    createDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "我的后院设计", state }),
    updateDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "我的后院设计", state }),
    evaluateState: vi.fn().mockResolvedValue(evaluation),
    listVersions: vi.fn().mockResolvedValue([]),
    getImageProviders: vi.fn().mockResolvedValue([])
  };
}

async function renderWorkbench() {
  render(<Workbench api={createApi()} />);
  const scene = await screen.findByLabelText("交互式 3D 花园场景");
  await screen.findByText(/规则评分/);
  return { scene, shell: document.querySelector("main.studio-shell") };
}

describe("平面（plan）模式布局", () => {
  test("点击「俯视视角」：data-view=top、plan-mode class、出现「适应花园」与平移提示；「环绕视角」全部还原", async () => {
    const { scene, shell } = await renderWorkbench();
    expect(scene).toHaveAttribute("data-view", "orbit");
    expect(shell).not.toHaveClass("plan-mode");
    expect(shell).toHaveAttribute("data-view", "orbit");

    await userEvent.click(screen.getByRole("button", { name: "俯视视角" }));
    expect(scene).toHaveAttribute("data-view", "top");
    expect(shell).toHaveClass("plan-mode");
    expect(shell).toHaveAttribute("data-view", "top");
    expect(screen.getByRole("button", { name: "适应花园" })).toBeInTheDocument();
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent("左键拖动平移");

    await userEvent.click(screen.getByRole("button", { name: "环绕视角" }));
    expect(scene).toHaveAttribute("data-view", "orbit");
    expect(shell).not.toHaveClass("plan-mode");
    expect(screen.queryByRole("button", { name: "适应花园" })).not.toBeInTheDocument();
    expect(document.querySelector(".scene-view-hint")).toHaveTextContent("转视角");
  });

  test("进入 plan 自动收起右栏，离开时恢复；用户在 plan 中重新展开的也保留到离开", async () => {
    await renderWorkbench();
    expect(screen.getByText(/规则评分/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "俯视视角" }));
    expect(screen.queryByText(/规则评分/)).not.toBeInTheDocument();
    expect(document.querySelector("aside.studio-right")).toHaveClass("collapsed");

    // plan 模式里仍可手动展开右栏
    await userEvent.click(screen.getByRole("button", { name: "查看规则评分" }));
    expect(screen.getByText(/规则评分/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "环绕视角" }));
    expect(screen.getByText(/规则评分/)).toBeInTheDocument();
    expect(document.querySelector("aside.studio-right")).not.toHaveClass("collapsed");
  });

  test("进入 plan 前右栏已被用户收起 → 离开 plan 仍保持收起；「重置视角」也回到环绕并恢复面板策略", async () => {
    const { scene } = await renderWorkbench();
    await userEvent.click(screen.getByRole("button", { name: "评分", exact: true }));
    expect(screen.queryByText(/规则评分/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "俯视视角" }));
    expect(scene).toHaveAttribute("data-view", "top");
    await userEvent.click(screen.getByRole("button", { name: "重置视角" }));
    expect(scene).toHaveAttribute("data-view", "orbit");
    expect(screen.queryByText(/规则评分/)).not.toBeInTheDocument();
    expect(document.querySelector("aside.studio-right")).toHaveClass("collapsed");
  });

  test("选中卡停靠：左栏打开时在 aside.studio-left 内，收起左栏后浮出到画布左下", async () => {
    await renderWorkbench();
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    const docked = screen.getByLabelText(/已选中灌木月季/);
    expect(docked.closest("aside.studio-left")).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "收起左侧面板" }));
    const floating = screen.getByLabelText(/已选中灌木月季/);
    expect(floating.closest("aside.studio-left")).toBeNull();
    expect(floating.closest("main.studio-shell")).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "展开左侧面板" }));
    expect(screen.getByLabelText(/已选中灌木月季/).closest("aside.studio-left")).not.toBeNull();
  });
});
