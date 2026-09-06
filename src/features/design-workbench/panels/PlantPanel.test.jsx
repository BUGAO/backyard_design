import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { PlantEditor } from "./PlantPanel.jsx";

const PLANTS = [
  { id: "hydrangea", commonName: "绣球", label: "Hydrangea", type: "shrub", light: "partial-shade", water: "moist", spacingM: 1.25, costLow: 45, costHigh: 90 },
  { id: "rose", commonName: "灌木月季", label: "Rosa hybrids", type: "shrub", light: "full-sun", water: "medium", spacingM: 1, costLow: 25, costHigh: 60 }
];
const plantsById = Object.fromEntries(PLANTS.map((profile) => [profile.id, profile]));

function renderPanel(props = {}) {
  const state = props.state || withNormalizedState(createBuiltinTemplate(), createDefaultState());
  const onBrushPlant = vi.fn();
  const utils = render(
    <PlantEditor
      state={state}
      plants={PLANTS}
      plantsById={plantsById}
      selection={null}
      onSelectPlant={vi.fn()}
      updatePlant={vi.fn()}
      removePlant={vi.fn()}
      addPlant={vi.fn()}
      addCustomPlant={vi.fn()}
      onBrushPlant={onBrushPlant}
      {...props}
    />
  );
  return { ...utils, onBrushPlant, state };
}

describe("PlantEditor：植物刷按钮（F5）", () => {
  test("每行一个「用X刷种」按钮（aria-pressed 反映粘性刷所在组），点击回调组 id；既有 aria-label 不变", async () => {
    const { onBrushPlant } = renderPanel();
    const button = screen.getByRole("button", { name: "用灌木月季刷种" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(button).toHaveTextContent("刷种");
    expect(screen.getByRole("button", { name: "用绣球刷种" })).toBeInTheDocument();
    // 冻结的 aria-label 仍在
    expect(screen.getByRole("button", { name: "选择灌木月季" })).toBeInTheDocument();
    expect(screen.getByLabelText("灌木月季数量")).toHaveValue(4);
    expect(screen.getByRole("button", { name: "移除灌木月季" })).toBeInTheDocument();

    await userEvent.click(button);
    expect(onBrushPlant).toHaveBeenCalledWith("rose");
  });

  test("brushGroupId 指向的行按钮 aria-pressed=true、文案「刷种中」、行带 brushing；同物种第二组的按钮带 #2 后缀", () => {
    const base = withNormalizedState(createBuiltinTemplate(), createDefaultState());
    const state = {
      ...base,
      plants: [...base.plants, { ...base.plants.find((plant) => plant.plantId === "rose"), id: "rose-k2", x: 3, z: -0.55, specimens: [] }]
    };
    renderPanel({ state, brushGroupId: "rose-k2" });
    const second = screen.getByRole("button", { name: "用灌木月季 #2刷种" });
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveTextContent("刷种中");
    expect(second.closest(".plant-row")).toHaveClass("brushing");
    const first = screen.getByRole("button", { name: "用灌木月季刷种" });
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(first.closest(".plant-row")).not.toHaveClass("brushing");
  });
});
