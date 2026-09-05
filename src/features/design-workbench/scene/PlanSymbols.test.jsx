import { Html, Line } from "@react-three/drei";
import { act, render, screen } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { withNormalizedState } from "../geometry.js";
import { resetInteraction, setPlanStyle } from "../interaction/interactionStore.js";
import { CROWN_LIFT_M, CROWN_STYLE, PlanSymbols, applyCrownInstances, crownCapacity } from "./PlanSymbols.jsx";
import { SELECTED_COLOR, crownSymbols } from "./planSymbols.js";

// 烟雾测试在 jsdom 里跑：fiber 换成读一份假 r3f 状态 + 记录 useFrame 回调；drei 的 Html 直接把 children 渲染成 DOM，
// Line 渲染成带属性的占位元素；<group> / <primitive> 变成普通 DOM 元素。断言的是标签文案、过滤与选中态。
const r3f = vi.hoisted(() => ({ state: { camera: { zoom: 60 } }, frame: null }));
vi.mock("@react-three/fiber", () => ({
  useThree: (selector) => selector(r3f.state),
  useFrame: (callback) => {
    r3f.frame = callback;
  }
}));
// 两个桩都是 vi.fn：记忆化测试按调用次数判断哪些叶子真的重渲染了。
vi.mock("@react-three/drei", () => ({
  Html: vi.fn(({ children, center, wrapperClass, zIndexRange }) => (
    <div className={wrapperClass} data-center={String(Boolean(center))} data-zindex={zIndexRange.join(",")}>
      {children}
    </div>
  )),
  Line: vi.fn(({ points, dashed, color, lineWidth }) => (
    <i data-outline="" data-points={points.length} data-dashed={String(Boolean(dashed))} data-color={color} data-width={lineWidth} />
  ))
}));

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const plantsById = {
  hydrangea: { id: "hydrangea", commonName: "绣球", matureSpreadM: 1.2, spacingM: 1.25 },
  rose: { id: "rose", commonName: "灌木月季", matureSpreadM: 0.9, spacingM: 0.6 },
  peony: { id: "peony", commonName: "芍药", matureSpreadM: 0.8, spacingM: 0.8 },
  evergreen: { id: "evergreen", commonName: "常绿灌木", matureSpreadM: 1.0, spacingM: 1.2 },
  perennial: { id: "perennial", commonName: "宿根花卉", matureSpreadM: 0.4, spacingM: 0.5 },
  grass: { id: "grass", commonName: "观赏草", matureSpreadM: 0.6, spacingM: 0.9 },
  "custom-maple": { id: "custom-maple", commonName: "鸡爪槭", matureSpreadM: 0.9, spacingM: 0.9 }
};
const stairPath = {
  id: "stair-path",
  name: "中央台阶与平台",
  shape: "polygon",
  surface: "path",
  x: 0,
  z: 0.65,
  points: [[-0.95, -1.15], [0.95, -1.15], [0.95, 0.85], [0.75, 1.15], [-0.75, 1.15], [-0.95, 0.85]]
};
const templateWithSurfaces = {
  ...template,
  exclusionAreas: template.exclusionAreas.filter((area) => area.id !== "stair-path"),
  surfaces: [stairPath]
};
const ITEM_COUNT = 1 + 1 + 2 + 1 + 5; // 台地 + 小径 + 两床 + 根系保护区 + 五个结构

const labels = () => Array.from(document.querySelectorAll(".plan-label"));
const outlines = () => Array.from(document.querySelectorAll("[data-outline]"));

afterEach(() => {
  resetInteraction();
  r3f.state = { camera: { zoom: 60 } };
  r3f.frame = null;
});

describe("PlanSymbols（烟雾）", () => {
  test("植物组标签「名称 ×数」与模板项名称标签都在 DOM 里，包裹层不拦截指针、z-index 压在面板之下", () => {
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    expect(screen.getByText("灌木月季 ×4")).toBeInTheDocument();
    expect(screen.getByText("绣球 ×3")).toBeInTheDocument();
    expect(screen.getByText("鸡爪槭 ×1")).toBeInTheDocument();
    expect(screen.getByText("西侧向阳花床")).toBeInTheDocument();
    expect(screen.getByText("中央台阶与平台")).toBeInTheDocument();
    expect(screen.getByText("成年李子树")).toBeInTheDocument();
    expect(labels()).toHaveLength(state.plants.length + ITEM_COUNT);
    const wraps = document.querySelectorAll(".plan-label-wrap");
    expect(wraps).toHaveLength(state.plants.length + ITEM_COUNT);
    for (const wrap of wraps) expect(wrap.dataset.zindex).toBe("12,1");
    // 植物 / 结构标签居中，床位 / 表面 / 台地标签左上角落在西北角内侧
    expect(screen.getByText("灌木月季 ×4").closest(".plan-label-wrap").dataset.center).toBe("true");
    expect(screen.getByText("成年李子树").closest(".plan-label-wrap").dataset.center).toBe("true");
    expect(screen.getByText("西侧向阳花床").closest(".plan-label-wrap").dataset.center).toBe("false");
    expect(screen.getByText("灌木月季 ×4")).toHaveClass("plan-label-plant");
    expect(screen.getByText("西侧向阳花床")).toHaveClass("plan-label-area");
  });

  test("禁用组不出现；选中的植物组 / 床位标签带 is-selected，选中床位的描边换金色更粗", () => {
    const disabled = { ...state, plants: state.plants.map((group) => (group.plantId === "hydrangea" ? { ...group, enabled: false } : group)) };
    const view = render(<PlanSymbols state={disabled} template={templateWithSurfaces} plantsById={plantsById} selection={{ kind: "plant", id: "rose", index: 2 }} />);
    expect(screen.queryByText("绣球 ×3")).not.toBeInTheDocument();
    expect(screen.getByText("灌木月季 ×4")).toHaveClass("is-selected");
    expect(screen.getByText("芍药 ×6")).not.toHaveClass("is-selected");
    expect(labels().filter((label) => label.classList.contains("is-selected"))).toHaveLength(1);

    view.rerender(<PlanSymbols state={disabled} template={templateWithSurfaces} plantsById={plantsById} selection={{ kind: "area", id: "sunny-west-bed" }} />);
    expect(screen.getByText("西侧向阳花床")).toHaveClass("is-selected");
    expect(screen.getByText("灌木月季 ×4")).not.toHaveClass("is-selected");
    const gold = outlines().filter((outline) => outline.dataset.color === SELECTED_COLOR);
    expect(gold).toHaveLength(1);
    expect(gold[0].dataset.width).toBe("2");
    // 选中项最后画
    expect(outlines().at(-1)).toBe(gold[0]);
  });

  test("描边：每个模板项一条闭合折线（矩形 5 点、圆形禁植区与现有乔木的冠幅圆 49 点、六边形 7 点），只有禁植区虚线", () => {
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    const all = outlines();
    expect(all).toHaveLength(ITEM_COUNT);
    expect(all.filter((outline) => outline.dataset.dashed === "true")).toHaveLength(1);
    const pointCounts = all.map((outline) => Number(outline.dataset.points)).sort((a, b) => a - b);
    expect(pointCounts).toEqual([5, 5, 5, 5, 5, 5, 5, 7, 49, 49]);
    expect(all.every((outline) => outline.dataset.width === "1.25")).toBe(true);
  });

  test("相撞的标签往下错行：同心的乔木标签压在根系保护区标签之下一行，台阶标签错开小径标签；不相撞的 stack 为 0", () => {
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    expect(screen.getByText("李子树根系保护区").dataset.stack).toBe("0");
    const tree = screen.getByText("成年李子树");
    expect(tree.dataset.stack).toBe("1");
    expect(tree.style.transform).toBe("translateY(22px)");
    expect(Number(screen.getByText("中央台阶").dataset.stack)).toBeGreaterThan(Number(screen.getByText("中央台阶与平台").dataset.stack));
    expect(screen.getByText("西侧向阳花床").dataset.stack).toBe("0");
    expect(screen.getByText("西侧向阳花床").style.transform).toBe("");
    // 横贯花园的挡土墙 / 栅栏标签锚在西端（左上角落在锚点），不再与园心的台阶 / 小径标签打架
    expect(screen.getByText("灰色砌块挡土墙").closest(".plan-label-wrap").dataset.center).toBe("false");
    expect(screen.getByText("后侧雪松栅栏").closest(".plan-label-wrap").dataset.center).toBe("false");
  });

  test("拖拽每帧提交的模板克隆：结构相同的克隆不重渲染任何描边 / 标签（按值记忆化），挪一张床只重建它自己的描边与标签", () => {
    Line.mockClear();
    Html.mockClear();
    const view = render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    const lineCalls = Line.mock.calls.length;
    const htmlCalls = Html.mock.calls.length;
    expect(lineCalls).toBe(ITEM_COUNT);
    expect(htmlCalls).toBe(state.plants.length + ITEM_COUNT);
    view.rerender(<PlanSymbols state={state} template={JSON.parse(JSON.stringify(templateWithSurfaces))} plantsById={plantsById} selection={null} />);
    expect(Line.mock.calls.length).toBe(lineCalls);
    expect(Html.mock.calls.length).toBe(htmlCalls);

    const moved = {
      ...templateWithSurfaces,
      plantableAreas: templateWithSurfaces.plantableAreas.map((area) => (area.id === "sunny-west-bed" ? { ...area, x: area.x + 0.5 } : area))
    };
    view.rerender(<PlanSymbols state={state} template={moved} plantsById={plantsById} selection={null} />);
    expect(Line.mock.calls.length).toBe(lineCalls + 1);
    expect(Html.mock.calls.length).toBe(htmlCalls + 1);
  });

  test("缩放档：zoom 跨过 40 只收起植物标签，跨过 24 再收起模板项标签，只在跨越时重渲染", () => {
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    expect(labels()).toHaveLength(state.plants.length + ITEM_COUNT);
    act(() => r3f.frame({ camera: { zoom: 30 } }));
    expect(screen.queryByText("灌木月季 ×4")).not.toBeInTheDocument();
    expect(screen.getByText("西侧向阳花床")).toBeInTheDocument();
    expect(labels()).toHaveLength(ITEM_COUNT);
    act(() => r3f.frame({ camera: { zoom: 20 } }));
    expect(labels()).toHaveLength(0);
    // 冠幅圆与描边不受缩放档影响
    expect(outlines()).toHaveLength(ITEM_COUNT);
    act(() => r3f.frame({ camera: { zoom: 24 } }));
    expect(labels()).toHaveLength(ITEM_COUNT);
    act(() => r3f.frame({ camera: { zoom: 75 } }));
    expect(labels()).toHaveLength(state.plants.length + ITEM_COUNT);
  });

  test("挂载时相机还是透视相机（zoom 1 / 无 zoom）：不画标签，第一帧拿到正交 zoom 后再出现", () => {
    r3f.state = { camera: {} };
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    expect(labels()).toHaveLength(0);
    act(() => r3f.frame({ camera: { zoom: 60 } }));
    expect(labels()).toHaveLength(state.plants.length + ITEM_COUNT);
  });

  test("planStyle 切换不影响标签与描边（只改冠幅圆不透明度）", () => {
    render(<PlanSymbols state={state} template={templateWithSurfaces} plantsById={plantsById} selection={null} />);
    act(() => setPlanStyle("symbols"));
    expect(labels()).toHaveLength(state.plants.length + ITEM_COUNT);
    expect(outlines()).toHaveLength(ITEM_COUNT);
  });
});

describe("applyCrownInstances：冠幅圆写进两个 InstancedMesh", () => {
  function makeMeshes(capacity) {
    const material = () => new THREE.MeshBasicMaterial({ transparent: true });
    return {
      fill: new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), material(), capacity),
      ring: new THREE.InstancedMesh(new THREE.RingGeometry(0.88, 1, 8), material(), capacity)
    };
  }
  const colorAt = (mesh, index) => new THREE.Color().fromArray(mesh.instanceColor.array, index * 3);
  const expectColor = (actual, hex) => {
    const expected = new THREE.Color(hex);
    expect(actual.r).toBeCloseTo(expected.r);
    expect(actual.g).toBeCloseTo(expected.g);
    expect(actual.b).toBeCloseTo(expected.b);
  };

  test("每株一个实例：矩阵 = 平移到 (x, y + 抬高, z) × 缩放半径；填充 = 组色，选中株的环 = 金色；count = 株数", () => {
    const crowns = crownSymbols(state, template, plantsById, { kind: "plant", id: "rose", index: 1 });
    const meshes = makeMeshes(crownCapacity(crowns.length));
    applyCrownInstances(meshes, crowns, "overlay");
    expect(meshes.fill.count).toBe(crowns.length);
    expect(meshes.ring.count).toBe(crowns.length);
    expect(meshes.fill.instanceMatrix.needsUpdate || meshes.fill.instanceMatrix.version > 0).toBe(true);
    const index = crowns.findIndex((crown) => crown.id === "rose-2");
    const matrix = new THREE.Matrix4();
    meshes.fill.getMatrixAt(index, matrix);
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    matrix.decompose(position, new THREE.Quaternion(), scale);
    expect(position.x).toBeCloseTo(-3.55);
    expect(position.z).toBeCloseTo(-1.3);
    expect(position.y).toBeCloseTo(crowns[index].y + CROWN_LIFT_M);
    expect(scale.x).toBeCloseTo(0.45);
    expect(scale.y).toBeCloseTo(1);
    expect(scale.z).toBeCloseTo(0.45);
    meshes.ring.getMatrixAt(index, matrix);
    expect(matrix.elements[12]).toBeCloseTo(-3.55);
    expectColor(colorAt(meshes.fill, index), "#d96f85");
    expectColor(colorAt(meshes.ring, index), SELECTED_COLOR);
    const sibling = crowns.findIndex((crown) => crown.id === "rose-1");
    expectColor(colorAt(meshes.ring, sibling), "#d96f85");
    expect(meshes.fill.material.opacity).toBe(CROWN_STYLE.overlay.fill);
    expect(meshes.ring.material.opacity).toBe(CROWN_STYLE.overlay.ring);
  });

  test("symbols 画法填充更实；株数减少时 count 跟着减；超出容量截断而不越界；容量按 2 的幂、最少 16", () => {
    const crowns = crownSymbols(state, template, plantsById);
    const meshes = makeMeshes(crownCapacity(crowns.length));
    applyCrownInstances(meshes, crowns, "symbols");
    expect(meshes.fill.material.opacity).toBe(CROWN_STYLE.symbols.fill);
    expect(CROWN_STYLE.symbols.fill).toBeGreaterThan(CROWN_STYLE.overlay.fill);
    applyCrownInstances(meshes, crowns.slice(0, 3), "unknown-style");
    expect(meshes.fill.count).toBe(3);
    expect(meshes.fill.material.opacity).toBe(CROWN_STYLE.overlay.fill);
    const small = makeMeshes(4);
    applyCrownInstances(small, crowns, "overlay");
    expect(small.fill.count).toBe(4);
    expect(small.ring.count).toBe(4);
    applyCrownInstances(small, [], "overlay");
    expect(small.fill.count).toBe(0);
    expect(crownCapacity(0)).toBe(16);
    expect(crownCapacity(16)).toBe(16);
    expect(crownCapacity(17)).toBe(32);
    expect(crownCapacity(50)).toBe(64);
  });
});
