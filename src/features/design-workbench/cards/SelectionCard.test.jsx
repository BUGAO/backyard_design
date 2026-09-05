import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { createEditorStore } from "../store/editorStore.js";
import { EditorStoreProvider } from "../store/EditorStoreProvider.jsx";
import { SelectionCard } from "./SelectionCard.jsx";

// 表面 / 多边形的选中卡：内置模板的中央小径是六边形 path 表面（画布点选在 jsdom 里不可用，这里直接给 selection）。

function renderCard(selection, overrides = {}) {
  const template = overrides.template || createBuiltinTemplate();
  const store = createEditorStore({ catalog: { templates: [template], plants: [] }, state: withNormalizedState(template, createDefaultState()) });
  // store 的选择集与卡片的 selection prop 保持一致（删顶点后 store 会把选中退回整个区域）
  store.getState().select(selection);
  const props = {
    selection,
    state: store.getState().doc.state,
    template,
    plantsById: {},
    onSelect: vi.fn(),
    movePlant: vi.fn(),
    updatePlant: vi.fn(),
    removePlant: vi.fn(),
    updateTemplateItem: vi.fn(),
    removeTemplateItem: vi.fn(),
    updateZone: vi.fn(),
    ...overrides
  };
  render(
    <EditorStoreProvider store={store}>
      <SelectionCard {...props} />
    </EditorStoreProvider>
  );
  return { ...props, store };
}

describe("SelectionCard：表面与多边形", () => {
  test("多边形小径：卡片标出表面材质、顶点数与面积（4.31 m²），不给宽 / 深输入；「表面类型」下拉改材质", async () => {
    const props = renderCard({ kind: "surface", id: "stair-path" });
    expect(screen.getByLabelText("已选中中央台阶与平台")).toBeInTheDocument();
    expect(screen.getByText("表面 · 小径")).toBeInTheDocument();
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 6 个 · 面积 4.31 m²");
    expect(screen.queryByLabelText("宽（米）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("深（米）")).not.toBeInTheDocument();
    expect(screen.getByLabelText("中心 X")).toHaveValue(0);
    expect(screen.getByLabelText("中心 Z")).toHaveValue(0.65);

    const select = screen.getByLabelText("表面类型");
    expect(select).toHaveValue("path");
    expect([...select.options].map((option) => option.value)).toEqual(["path", "paving", "gravel", "lawn", "deck"]);
    await userEvent.selectOptions(select, "deck");
    expect(props.updateTemplateItem).toHaveBeenCalledWith("surface", "stair-path", { surface: "deck" });

    await userEvent.click(screen.getByRole("button", { name: "删除中央台阶与平台" }));
    expect(props.removeTemplateItem).toHaveBeenCalledWith("surface", "stair-path");
    expect(screen.queryByLabelText("种植床光照")).not.toBeInTheDocument();
  });

  test("矩形表面：宽 / 深输入照旧，没有多边形信息；床位 / 禁植区不显示「表面类型」", () => {
    const template = createBuiltinTemplate();
    template.surfaces.push({ id: "deck-1", name: "木平台 1", shape: "rectangle", surface: "deck", x: 2, z: 3, width: 3, depth: 2.4 });
    renderCard({ kind: "surface", id: "deck-1" }, { template });
    expect(screen.getByLabelText("已选中木平台 1")).toBeInTheDocument();
    expect(screen.getByLabelText("宽（米）")).toHaveValue(3);
    expect(screen.getByLabelText("深（米）")).toHaveValue(2.4);
    expect(screen.queryByLabelText("多边形信息")).not.toBeInTheDocument();
    expect(screen.getByLabelText("表面类型")).toHaveValue("deck");

    renderCard({ kind: "area", id: "sunny-west-bed" });
    expect(screen.getByLabelText("已选中西侧向阳花床")).toBeInTheDocument();
    expect(screen.getByLabelText("种植床光照")).toBeInTheDocument();
    expect(screen.queryAllByLabelText("表面类型")).toHaveLength(1);

    renderCard({ kind: "exclusion", id: "plum-root-zone" });
    expect(screen.getByLabelText("已选中李子树根系保护区")).toBeInTheDocument();
    expect(screen.getByLabelText("半径（米）")).toHaveValue(0.72);
    expect(screen.queryAllByLabelText("表面类型")).toHaveLength(1);
  });
});

describe("SelectionCard：多边形顶点与「转为多边形」", () => {
  test("多边形：顶点选择行（整体 + 每个顶点）；选中顶点后给顶点 X / Z 输入与「删除顶点」，Delete 提示换成删顶点", async () => {
    const props = renderCard({ kind: "surface", id: "stair-path" });
    const chips = screen.getByLabelText("顶点选择");
    expect(chips.querySelectorAll("button")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "取消选择顶点" })).toHaveClass("selected");
    expect(screen.queryByLabelText("顶点 X")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "转为多边形" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("快捷键提示")).toHaveTextContent("删除");

    await userEvent.click(screen.getByRole("button", { name: "选择顶点 3" }));
    expect(props.onSelect).toHaveBeenLastCalledWith({ kind: "surface", id: "stair-path", vertexIndex: 2 });

    renderCard({ kind: "surface", id: "stair-path", vertexIndex: 2 }, { onSelect: props.onSelect });
    const cards = screen.getAllByLabelText("已选中中央台阶与平台");
    const card = within(cards[cards.length - 1]);
    expect(cards[cards.length - 1]).toHaveTextContent("顶点 3");
    expect(card.getByLabelText("顶点 X")).toHaveValue(0.95);
    expect(card.getByLabelText("顶点 Z")).toHaveValue(1.5);
    expect(card.getByLabelText("快捷键提示")).toHaveTextContent("删除顶点");
    expect(card.getByRole("button", { name: "删除顶点" })).toBeEnabled();
    await userEvent.click(card.getByRole("button", { name: "取消选择顶点" }));
    expect(props.onSelect).toHaveBeenLastCalledWith({ kind: "surface", id: "stair-path" });
  });

  test("「删除顶点」与顶点坐标输入走 store（删到三角形后按钮禁用）；矩形 / 圆形的「转为多边形」把轮廓换成多边形", async () => {
    const { store } = renderCard({ kind: "surface", id: "stair-path", vertexIndex: 0 });
    const points = () => store.getState().doc.templateDraft.surfaces.find((surface) => surface.id === "stair-path").points;
    fireEvent.change(screen.getByLabelText("顶点 X"), { target: { value: "-1.3" } });
    expect(points()).toHaveLength(6);
    expect(store.getState().doc.templateDraft.surfaces.find((surface) => surface.id === "stair-path").x).not.toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "删除顶点" }));
    expect(points()).toHaveLength(5);
    expect(store.getState().selection).toEqual({ kind: "surface", id: "stair-path" });

    // 三角形：按钮禁用
    const template = createBuiltinTemplate();
    template.surfaces[0] = { ...template.surfaces[0], points: [[-1, -1], [1, -1], [0, 1]] };
    renderCard({ kind: "surface", id: "stair-path", vertexIndex: 1 }, { template });
    const removeButtons = screen.getAllByRole("button", { name: "删除顶点" });
    expect(removeButtons.at(-1)).toBeDisabled();

    const rect = renderCard({ kind: "area", id: "sunny-west-bed" });
    await userEvent.click(screen.getByRole("button", { name: "转为多边形" }));
    const bed = rect.store.getState().doc.templateDraft.plantableAreas.find((area) => area.id === "sunny-west-bed");
    expect(bed.shape).toBe("polygon");
    expect(bed.points).toHaveLength(4);
    expect(bed).not.toHaveProperty("width");
  });
});
