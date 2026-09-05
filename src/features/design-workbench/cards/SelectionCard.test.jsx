import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { createEditorStore } from "../store/editorStore.js";
import { EditorStoreProvider } from "../store/EditorStoreProvider.jsx";
import { SelectionCard } from "./SelectionCard.jsx";

// 表面 / 多边形的选中卡：内置模板的中央小径是六边形 path 表面（画布点选在 jsdom 里不可用，这里直接给 selection）。

function renderCard(selection, overrides = {}) {
  const template = createBuiltinTemplate();
  const store = createEditorStore({ catalog: { templates: [template], plants: [] }, state: withNormalizedState(template, createDefaultState()) });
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
  return props;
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
