import { describe, expect, test } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { BED_SLAB_HEIGHT, resolveSpecimenPositions, specimenFootprint, structureBaseY, surfaceYAt, withNormalizedState } from "../geometry.js";
import {
  CIRCLE_OUTLINE_SEGMENTS,
  CROWN_MIN_RADIUS_M,
  ITEM_LABEL_INSET_M,
  LABEL_BUDGET,
  LABEL_MIN_ZOOM,
  OUTLINE_COLORS,
  SELECTED_COLOR,
  SURFACE_OUTLINE_COLORS,
  areaOutlinePoints,
  budgetLabels,
  crownRadius,
  crownSymbols,
  itemLabelText,
  itemLabels,
  itemOutlines,
  plantGroupLabels,
  rotatedRectCorners,
  shouldShowLabel,
  spansGardenWidth,
  stackLabels,
  structureOutlinePoints
} from "./planSymbols.js";

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const terrace = template.terraces[0];
// custom-maple 故意不给档案：半径取默认、标签用 plantId
const plantsById = {
  hydrangea: { id: "hydrangea", commonName: "绣球", matureSpreadM: 1.2, spacingM: 1.25 },
  rose: { id: "rose", commonName: "灌木月季", matureSpreadM: 0.9, spacingM: 0.6 },
  peony: { id: "peony", commonName: "芍药", matureSpreadM: 0.8, spacingM: 0.8 },
  evergreen: { id: "evergreen", commonName: "常绿灌木", matureSpreadM: 1.0, spacingM: 1.2 },
  perennial: { id: "perennial", commonName: "宿根花卉", matureSpreadM: 0.4, spacingM: 0.5 },
  grass: { id: "grass", commonName: "观赏草", matureSpreadM: 0.6, spacingM: 0.9 }
};
// 阶段 2 数据契约：内置模板的 stair-path 变成 surfaces 里的六边形小径（这里手工镜像，G 合入 fixtures 后两者一致）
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
const totalSpecimens = state.plants.reduce((sum, group) => sum + resolveSpecimenPositions(template, group, plantsById[group.plantId]?.spacingM).length, 0);

const byId = (list, id) => list.find((entry) => entry.id === id);

describe("crownSymbols：每株一个冠幅圆", () => {
  test("默认设计的圆数 = 实际株数，坐标与 Planting 同源，半径按档案冠幅 / 2，缺档案取默认 0.25", () => {
    const crowns = crownSymbols(state, template, plantsById);
    expect(crowns).toHaveLength(totalSpecimens);
    expect(totalSpecimens).toBe(50);
    expect(new Set(crowns.map((crown) => crown.id)).size).toBe(crowns.length);
    const rose2 = byId(crowns, "rose-2");
    expect(rose2).toMatchObject({ groupId: "rose", x: -3.55, z: -1.3, radius: 0.45, color: "#d96f85", selected: null });
    expect(byId(crowns, "hydrangea-1").radius).toBeCloseTo(0.6);
    expect(byId(crowns, "custom-maple-1").radius).toBe(CROWN_MIN_RADIUS_M);
    expect(crownRadius({ matureSpreadM: 0.3 })).toBe(CROWN_MIN_RADIUS_M);
    expect(crownRadius(undefined)).toBe(specimenFootprint(undefined).radius);
  });

  test("y = surfaceYAt：床里的株抬到板面（台地 + 0.09），台地空地 = 标高，草坪 = 0", () => {
    const crowns = crownSymbols(state, template, plantsById);
    for (const crown of crowns) expect(crown.y).toBeCloseTo(surfaceYAt(template, crown.x, crown.z));
    expect(byId(crowns, "rose-1").y).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(byId(crowns, "hydrangea-1").y).toBeCloseTo(terrace.elevation);
    expect(byId(crowns, "grass-1").y).toBe(0);
  });

  test("禁用组与数量为 0 的组不画", () => {
    const disabled = {
      ...state,
      plants: state.plants.map((group) => (group.plantId === "hydrangea" ? { ...group, enabled: false } : group.plantId === "grass" ? { ...group, count: 0 } : group))
    };
    const crowns = crownSymbols(disabled, template, plantsById);
    expect(crowns.some((crown) => crown.groupId === "hydrangea")).toBe(false);
    expect(crowns.some((crown) => crown.groupId === "grass")).toBe(false);
    expect(crowns).toHaveLength(totalSpecimens - 3 - 10);
    expect(crownSymbols({ plants: [] }, template, plantsById)).toEqual([]);
    expect(crownSymbols(undefined, template, plantsById)).toEqual([]);
  });

  test("选中标记：整组 → 每株 group；单株 → 该株 specimen、同组其余 null；其他组 null", () => {
    const whole = crownSymbols(state, template, plantsById, { kind: "plant", id: "rose", index: null });
    expect(whole.filter((crown) => crown.groupId === "rose").map((crown) => crown.selected)).toEqual(["group", "group", "group", "group"]);
    expect(byId(whole, "hydrangea-1").selected).toBeNull();
    const single = crownSymbols(state, template, plantsById, { kind: "plant", id: "rose", index: 1 });
    expect(byId(single, "rose-2").selected).toBe("specimen");
    expect(byId(single, "rose-1").selected).toBeNull();
    expect(byId(single, "hydrangea-1").selected).toBeNull();
    const area = crownSymbols(state, template, plantsById, { kind: "area", id: "sunny-west-bed" });
    expect(area.every((crown) => crown.selected === null)).toBe(true);
  });
});

describe("plantGroupLabels：每组一条「名称 ×数」", () => {
  test("文案、锚点 = 单株几何中心、y = surfaceYAt；缺档案用 plantId", () => {
    const labels = plantGroupLabels(state, template, plantsById);
    expect(labels).toHaveLength(state.plants.length);
    const rose = byId(labels, "rose");
    expect(rose).toMatchObject({ kind: "plant", text: "灌木月季 ×4", color: "#d96f85", selected: false });
    // 月季四株 (-5,-1.3) (-3.55,-1.3) (-5,-0.1) (-3.55,-0.1) 的几何中心，不是 plantCenter (-4.28,-0.7)
    expect(rose.x).toBeCloseTo(-4.275);
    expect(rose.z).toBeCloseTo(-0.7);
    expect(rose.y).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(byId(labels, "hydrangea").text).toBe("绣球 ×3");
    expect(byId(labels, "perennial").text).toBe("宿根花卉 ×18");
    expect(byId(labels, "custom-maple").text).toBe("custom-maple ×1");
  });

  test("同物种第二组：标签 / 冠幅圆按组 id 归属，文案「绣球 #2 ×3」", () => {
    const hydrangea = state.plants.find((group) => group.plantId === "hydrangea");
    const second = { ...hydrangea, id: "hydrangea-k2", x: 3, z: 3, specimens: [{ id: "hydrangea-k2-1", x: 3, z: 3 }, { id: "hydrangea-k2-2", x: 4, z: 3 }, { id: "hydrangea-k2-3", x: 3.5, z: 3.8 }] };
    const twoGroups = { ...state, plants: [...state.plants, second] };
    const labels = plantGroupLabels(twoGroups, template, plantsById, { kind: "plant", id: "hydrangea-k2", index: null });
    expect(byId(labels, "hydrangea").text).toBe("绣球 ×3");
    expect(byId(labels, "hydrangea").selected).toBe(false);
    expect(byId(labels, "hydrangea-k2")).toMatchObject({ kind: "plant", text: "绣球 #2 ×3", selected: true });
    const crowns = crownSymbols(twoGroups, template, plantsById, { kind: "plant", id: "hydrangea-k2", index: 1 });
    expect(crowns.filter((crown) => crown.groupId === "hydrangea-k2").map((crown) => crown.selected)).toEqual([null, "specimen", null]);
    expect(crowns.filter((crown) => crown.groupId === "hydrangea").every((crown) => crown.selected === null)).toBe(true);
  });

  test("禁用组不出标签；选中（整组或单株）都标 selected", () => {
    const disabled = { ...state, plants: state.plants.map((group) => (group.plantId === "hydrangea" ? { ...group, enabled: false } : group)) };
    expect(plantGroupLabels(disabled, template, plantsById).some((label) => label.id === "hydrangea")).toBe(false);
    const single = plantGroupLabels(state, template, plantsById, { kind: "plant", id: "rose", index: 2 });
    expect(byId(single, "rose").selected).toBe(true);
    expect(byId(single, "peony").selected).toBe(false);
  });
});

describe("rotatedRectCorners：结构旋转足迹角点（nw, ne, se, sw）", () => {
  test("θ = 0 是轴对齐矩形；旋转 90° 的 4×0.4 结构给出角点 (±0.2, ±2)，局部东端转到世界 +Z", () => {
    expect(rotatedRectCorners(1, 2, 3, 1, 0)).toEqual([[-0.5, 1.5], [2.5, 1.5], [2.5, 2.5], [-0.5, 2.5]]);
    const [nw, ne, se, sw] = rotatedRectCorners(0, 0, 4, 0.4, 90);
    expect(nw[0]).toBeCloseTo(0.2);
    expect(nw[1]).toBeCloseTo(-2);
    expect(ne[0]).toBeCloseTo(0.2);
    expect(ne[1]).toBeCloseTo(2);
    expect(se[0]).toBeCloseTo(-0.2);
    expect(se[1]).toBeCloseTo(2);
    expect(sw[0]).toBeCloseTo(-0.2);
    expect(sw[1]).toBeCloseTo(-2);
  });

  test("任意角度：角点到中心距离不变、相邻角点间距 = 宽 / 深；缺省参数按 0", () => {
    const corners = rotatedRectCorners(-3.4, 1.2, 2.5, 0.8, 37);
    const radius = Math.hypot(1.25, 0.4);
    for (const [x, z] of corners) expect(Math.hypot(x + 3.4, z - 1.2)).toBeCloseTo(radius);
    const [nw, ne, se] = corners;
    expect(Math.hypot(ne[0] - nw[0], ne[1] - nw[1])).toBeCloseTo(2.5);
    expect(Math.hypot(se[0] - ne[0], se[1] - ne[1])).toBeCloseTo(0.8);
    expect(rotatedRectCorners(undefined, undefined, undefined, undefined)).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
  });
});

describe("areaOutlinePoints / itemOutlines：模板项描边", () => {
  test("矩形 4 角、圆 48 段、多边形按相对点还原为绝对坐标，形状缺省按矩形", () => {
    expect(areaOutlinePoints({ x: 1, z: 1, width: 2, depth: 4 })).toEqual([[0, -1], [2, -1], [2, 3], [0, 3]]);
    expect(areaOutlinePoints({ shape: "unknown", x: 0, z: 0, width: 1, depth: 1 })).toHaveLength(4);
    const circle = areaOutlinePoints({ shape: "circle", x: 0, z: -2, radius: 0.72 });
    expect(circle).toHaveLength(CIRCLE_OUTLINE_SEGMENTS);
    for (const [x, z] of circle) expect(Math.hypot(x, z + 2)).toBeCloseTo(0.72);
    const polygon = areaOutlinePoints(stairPath);
    expect(polygon).toHaveLength(6);
    expect(polygon[0][0]).toBeCloseTo(-0.95);
    expect(polygon[0][1]).toBeCloseTo(-0.5);
    expect(polygon[3][0]).toBeCloseTo(0.75);
    expect(polygon[3][1]).toBeCloseTo(1.8);
    expect(areaOutlinePoints({ shape: "polygon", x: 0, z: 0, points: [[0, 0], "bad", [1, NaN], [1, 1]] })).toEqual([[0, 0], [1, 1]]);
    expect(areaOutlinePoints(null)).toEqual([]);
  });

  test("五类项齐全，点带 y：床板顶、禁植区色片之上、表面片之上、台地标高、结构基座；禁植区虚线；表面按材质色", () => {
    const outlines = itemOutlines(templateWithSurfaces);
    expect(outlines.map((outline) => outline.kind).sort()).toEqual(
      ["terrace", "surface", "area", "area", "exclusion", "structure", "structure", "structure", "structure", "structure"].sort()
    );
    const bed = byId(outlines, "sunny-west-bed");
    expect(bed).toMatchObject({ kind: "area", color: OUTLINE_COLORS.area, dashed: false, selected: false });
    expect(bed.points).toHaveLength(4);
    expect(bed.points[0]).toEqual([-5.6, terrace.elevation + BED_SLAB_HEIGHT + 0.02, -1.5]);
    const root = byId(outlines, "plum-root-zone");
    expect(root).toMatchObject({ kind: "exclusion", color: OUTLINE_COLORS.exclusion, dashed: true });
    expect(root.points).toHaveLength(CIRCLE_OUTLINE_SEGMENTS);
    expect(root.points[0][1]).toBeCloseTo(terrace.elevation + 0.08);
    const path = byId(outlines, "stair-path");
    expect(path).toMatchObject({ kind: "surface", color: SURFACE_OUTLINE_COLORS.path, dashed: false });
    expect(path.points).toHaveLength(6);
    expect(path.points[0][1]).toBeCloseTo(0.05);
    expect(byId(outlines, "upper-terrace").points[0]).toEqual([-6.4, terrace.elevation + 0.03, -2.08 - 4.45 / 2]);
    const tree = template.structures.find((structure) => structure.kind === "tree");
    expect(byId(outlines, "plum-tree").points[0][1]).toBeCloseTo(structureBaseY(template, tree) + 0.05);
    expect(byId(outlines, "central-stairs").points[0][1]).toBeCloseTo(0.05);
    // 未知材质的表面用兜底色，仍出描边
    const odd = itemOutlines({ surfaces: [{ id: "s", shape: "rectangle", surface: "mystery", x: 0, z: 0, width: 1, depth: 1 }] });
    expect(odd[0].color).toMatch(/^#/);
  });

  test("结构按 rotationDeg 旋转（与 Structures.jsx 的 rotation.y = −θ 一致）；选中项换金色", () => {
    const rotated = { ...template, structures: [{ id: "wall", kind: "fence", x: 0, z: 0, width: 4, depth: 0.4, height: 1, rotationDeg: 90 }] };
    const [wall] = itemOutlines(rotated).filter((outline) => outline.kind === "structure");
    expect(wall.points.map(([x]) => x).map((value) => Math.round(value * 1000) / 1000)).toEqual([0.2, 0.2, -0.2, -0.2]);
    expect(wall.points.map(([, , z]) => z).map((value) => Math.round(value * 1000) / 1000)).toEqual([-2, 2, 2, -2]);
    const selected = itemOutlines(templateWithSurfaces, { kind: "area", id: "sunny-west-bed" });
    expect(byId(selected, "sunny-west-bed")).toMatchObject({ color: SELECTED_COLOR, selected: true });
    expect(byId(selected, "retaining-wall-bed")).toMatchObject({ color: OUTLINE_COLORS.area, selected: false });
    const surfaceSelected = itemOutlines(templateWithSurfaces, { kind: "surface", id: "stair-path" });
    expect(byId(surfaceSelected, "stair-path").color).toBe(SELECTED_COLOR);
    expect(itemOutlines(undefined)).toEqual([]);
  });
});

describe("itemLabels / itemLabelText：模板项标签", () => {
  test("床位 / 禁植区 / 表面 / 台地锚在西北角内侧 (+0.15, +0.15)，圆形锚在圆心，结构锚在中心", () => {
    const labels = itemLabels(templateWithSurfaces);
    expect(labels).toHaveLength(10);
    const bed = byId(labels, "sunny-west-bed");
    expect(bed).toMatchObject({ kind: "area", text: "西侧向阳花床", anchor: "nw", selected: false });
    expect(bed.x).toBeCloseTo(-3.9 - 1.7 + ITEM_LABEL_INSET_M);
    expect(bed.z).toBeCloseTo(-0.55 - 0.95 + ITEM_LABEL_INSET_M);
    expect(bed.y).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT + 0.02);
    const root = byId(labels, "plum-root-zone");
    expect(root).toMatchObject({ kind: "exclusion", text: "李子树根系保护区", anchor: "center", x: 0, z: -2 });
    const path = byId(labels, "stair-path");
    expect(path).toMatchObject({ kind: "surface", text: "中央台阶与平台", anchor: "nw" });
    expect(path.x).toBeCloseTo(-0.95 + ITEM_LABEL_INSET_M);
    expect(path.z).toBeCloseTo(-0.5 + ITEM_LABEL_INSET_M);
    const upper = byId(labels, "upper-terrace");
    expect(upper).toMatchObject({ kind: "terrace", text: "上层种植台地", anchor: "nw" });
    expect(upper.x).toBeCloseTo(-6.4 + ITEM_LABEL_INSET_M);
    expect(upper.y).toBeCloseTo(terrace.elevation + 0.03);
    const tree = byId(labels, "plum-tree");
    expect(tree).toMatchObject({ kind: "structure", text: "成年李子树", anchor: "center", x: 0, z: -2 });
    expect(itemLabels(undefined)).toEqual([]);
  });

  test("显示名兜底：结构按种类中文名、表面按材质名、其余按类别；选中标记", () => {
    expect(itemLabelText("structure", { kind: "platform" })).toBe("平台");
    expect(itemLabelText("structure", { name: "石板平台", kind: "platform" })).toBe("石板平台");
    expect(itemLabelText("surface", { surface: "deck" })).toBe("木平台");
    expect(itemLabelText("surface", { surface: "path" })).toBe("小径");
    expect(itemLabelText("surface", { surface: "mystery" })).toBe("表面");
    expect(itemLabelText("terrace", {})).toBe("台地");
    expect(itemLabelText("area", {})).toBe("种植床");
    expect(itemLabelText("exclusion", {})).toBe("禁植区");
    const unnamed = { ...template, structures: [{ id: "p", kind: "platform", x: 1, z: 1, width: 1, depth: 1, height: 0.1 }], surfaces: [{ id: "lawn-1", shape: "rectangle", surface: "lawn", x: 2, z: 2, width: 2, depth: 2 }] };
    const labels = itemLabels(unnamed, { kind: "structure", id: "p" });
    expect(byId(labels, "p")).toMatchObject({ text: "平台", selected: true });
    expect(byId(labels, "lawn-1")).toMatchObject({ text: "草坪", selected: false, anchor: "nw" });
    // 多边形没有有效顶点时退回锚点本身
    const empty = itemLabels({ surfaces: [{ id: "e", shape: "polygon", surface: "path", x: 3, z: 4, points: [] }] });
    expect(empty[0]).toMatchObject({ x: 3, z: 4, anchor: "center" });
  });
});

describe("structureOutlinePoints：现有乔木按冠幅画圆", () => {
  test("kind tree → 48 段圆（半径 = 宽 / 2），其余结构仍是旋转矩形；itemOutlines 里的李子树是圆", () => {
    const tree = template.structures.find((structure) => structure.kind === "tree");
    const circle = structureOutlinePoints(tree);
    expect(circle).toHaveLength(CIRCLE_OUTLINE_SEGMENTS);
    for (const [x, z] of circle) expect(Math.hypot(x - tree.x, z - tree.z)).toBeCloseTo(tree.width / 2);
    expect(structureOutlinePoints(template.structures.find((structure) => structure.kind === "platform"))).toHaveLength(4);
    expect(structureOutlinePoints(null)).toEqual([]);
    expect(byId(itemOutlines(templateWithSurfaces), "plum-tree").points).toHaveLength(CIRCLE_OUTLINE_SEGMENTS);
  });
});

describe("标签锚点（横贯花园的结构）与去重叠 / 预算", () => {
  test("挡土墙 / 栅栏与花园同宽 → 标签锚在西端内侧（nw）；平台 / 乔木仍锚在中心", () => {
    const wall = template.structures.find((structure) => structure.id === "retaining-wall");
    expect(spansGardenWidth(template, wall)).toBe(true);
    expect(spansGardenWidth(template, template.structures.find((structure) => structure.id === "stair-landing"))).toBe(false);
    const labels = itemLabels(templateWithSurfaces);
    const wallLabel = byId(labels, "retaining-wall");
    expect(wallLabel.anchor).toBe("nw");
    expect(wallLabel.x).toBeCloseTo(-6.4 + ITEM_LABEL_INSET_M);
    expect(wallLabel.z).toBeCloseTo(0.15 - 0.19 + ITEM_LABEL_INSET_M);
    expect(byId(labels, "rear-fence").anchor).toBe("nw");
    expect(byId(labels, "stair-landing")).toMatchObject({ anchor: "center", x: 0, z: 2 });
    expect(byId(labels, "plum-tree")).toMatchObject({ anchor: "center", x: 0, z: -2 });
  });

  test("stackLabels：栅栏与其前的灌木行标签相撞 → 后者 stack 1；台阶标签与小径（nw）和挡土墙都撞 → 跳到两者之下；不相撞全为 0", () => {
    const fence = { id: "fence", kind: "structure", x: 0, z: -3.6, anchor: "center" };
    const hedge = { id: "evergreen", kind: "plant", x: 0.3125, z: -3.5, anchor: "center" };
    expect(stackLabels([fence, hedge]).map((label) => label.stack)).toEqual([0, 1]);
    // 渲染顺序：表面 → 结构（挡土墙先于台阶）
    const path = { id: "path", kind: "surface", x: -0.8, z: -0.35, anchor: "nw" };
    const wall = { id: "wall", kind: "structure", x: 0, z: 0.15, anchor: "center" };
    const stairs = { id: "stairs", kind: "structure", x: 0, z: -0.05, anchor: "center" };
    const stacked = stackLabels([path, wall, stairs]);
    expect(stacked.map((label) => label.id)).toEqual(["path", "wall", "stairs"]);
    // 小径与挡土墙互不相撞（各自 0）；台阶错一行仍撞挡土墙，再错一行才空出来
    expect(byId(stacked, "path").stack).toBe(0);
    expect(byId(stacked, "wall").stack).toBe(0);
    expect(byId(stacked, "stairs").stack).toBe(2);
    const apart = stackLabels([fence, { ...hedge, z: 0 }, { ...path, x: 3 }]);
    expect(apart.every((label) => label.stack === 0)).toBe(true);
    expect(stackLabels([])).toEqual([]);
    expect(stackLabels(undefined)).toEqual([]);
    // 夹具里：同心的乔木标签错到根系保护区标签之下；台阶标签错开小径标签
    const fixture = stackLabels([...itemLabels(templateWithSurfaces), ...plantGroupLabels(state, template, plantsById)]);
    expect(byId(fixture, "plum-root-zone").stack).toBe(0);
    expect(byId(fixture, "plum-tree").stack).toBe(1);
    expect(byId(fixture, "central-stairs").stack).toBeGreaterThan(byId(fixture, "stair-path").stack);
    expect(byId(fixture, "sunny-west-bed").stack).toBe(0);
  });

  test("budgetLabels：≤ 30 原样返回；超出时先留选中项、再模板项、最后植物组，并保持渲染顺序", () => {
    const items = Array.from({ length: 25 }, (_, index) => ({ id: `a${index}`, kind: "area", selected: false }));
    const plants = Array.from({ length: 10 }, (_, index) => ({ id: `p${index}`, kind: "plant", selected: index === 9 }));
    const all = [...items, ...plants];
    expect(LABEL_BUDGET).toBe(30);
    expect(budgetLabels(items)).toBe(items);
    const kept = budgetLabels(all);
    expect(kept).toHaveLength(30);
    expect(kept.map((label) => label.id)).toEqual([...items.map((label) => label.id), "p0", "p1", "p2", "p3", "p9"]);
    expect(budgetLabels(all, 2).map((label) => label.id)).toEqual(["a0", "p9"]);
    expect(budgetLabels(undefined)).toEqual([]);
  });
});

describe("shouldShowLabel：缩放阈值", () => {
  test("植物标签 ≥ 40 px/m，模板项标签 ≥ 24 px/m，未知种类按模板项；非数值不显示", () => {
    expect(LABEL_MIN_ZOOM).toEqual({ plant: 40, item: 24 });
    expect(shouldShowLabel("plant", 39.9)).toBe(false);
    expect(shouldShowLabel("plant", 40)).toBe(true);
    expect(shouldShowLabel("item", 23.9)).toBe(false);
    expect(shouldShowLabel("item", 24)).toBe(true);
    expect(shouldShowLabel("area", 30)).toBe(true);
    expect(shouldShowLabel("structure", 20)).toBe(false);
    expect(shouldShowLabel("plant", undefined)).toBe(false);
    expect(shouldShowLabel("item", NaN)).toBe(false);
  });
});
