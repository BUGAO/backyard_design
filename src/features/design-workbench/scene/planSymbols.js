import { shadeColor } from "../foliage.js";
import {
  MIN_POLYGON_POINTS,
  areaPoints,
  areaTopY,
  polygonBounds,
  resolveSpecimenPositions,
  rotatedRectCorners,
  specimenFootprint,
  structureBaseY,
  surfaceYAt,
  templateSize
} from "../geometry.js";
import { SURFACE_KIND_LABELS, structureKindLabel } from "../labels.js";
import { plantGroupId, plantGroupName } from "../plantGroups.js";
import { SURFACE_COLORS } from "./surfaceMaterials.js";

// 平面符号（plan 模式）的纯函数：冠幅圆、植物组标签、模板项描边与标签、缩放阈值、结构旋转足迹角点。
// 全部只读 state / template / plantsById / selection，不碰 three，jsdom 可测；PlanSymbols.jsx 只负责把结果画出来。
//
// 坐标约定与 geometry.js 一致：X 西→东，Z 北→南；y 取对象所站的表面高度（surfaceYAt / 台地标高 / 结构基座）。

// 冠幅圆最小半径（米）：与命中代理 specimenFootprint 的下限一致，圆心处能抓到的就是这一株。
export const CROWN_MIN_RADIUS_M = 0.25;
// 标签可见的最小缩放（正交相机 zoom = 像素/米）：低于阈值不画对应标签，避免缩小后满屏文字。
export const LABEL_MIN_ZOOM = { plant: 40, item: 24 };
// 圆形区域描边的分段数。
export const CIRCLE_OUTLINE_SEGMENTS = 48;
// 床位 / 禁植区 / 表面 / 台地的标签锚在西北角内侧的偏移（米）。
export const ITEM_LABEL_INSET_M = 0.15;
// 选中项的描边 / 冠幅环颜色（与 SelectionFootprint 同色）。
export const SELECTED_COLOR = "#f3c64e";
// 各类模板项的描边颜色；表面按材质色（scene/surfaceMaterials.js）压暗一档，读得出材质又不与填充混在一起。
export const OUTLINE_COLORS = { area: "#7a5b3a", exclusion: "#cf6c5a", terrace: "#8a7a55", structure: "#5c5f58" };
const SURFACE_OUTLINE_SHADE = 0.78;
export const SURFACE_OUTLINE_COLORS = Object.fromEntries(
  Object.entries(SURFACE_COLORS).map(([kind, color]) => [kind, shadeColor(color, SURFACE_OUTLINE_SHADE)])
);
const SURFACE_FALLBACK_COLOR = "#8f8a7e";
const DEFAULT_PLANT_COLOR = "#6f9c61";
// 描边 / 标签抬离区域顶面（geometry.areaTopY）的高度：床板顶 +0.02、禁植区色片 +0.015（= 地面 +0.08）、表面片 +0.02（= 地面 +0.05）。
const AREA_OUTLINE_LIFT = { area: 0.02, exclusion: 0.015, surface: 0.02 };
// 标签在平面图上大致占的范围（米）：按拟合缩放（≈ 70 px/m）一条标签约 105 × 21 px。只用来做去重叠估算，不随缩放重算。
export const LABEL_BOX_M = { width: 1.5, height: 0.3 };
// 叠放时每级向下错开的像素（一行标签的高度）。
export const LABEL_STACK_PX = 22;
// 平面标签总数上限（00-plan 裁决 3：≤ 30）；超出时先保留选中项，再模板项，最后植物组。
export const LABEL_BUDGET = 30;
const MAX_LABEL_STACK = 8;

// selection 参数可以是单选项，也可以是选择集数组 [selection, ...extra]（多选，F4）。
function selectionItems(selection) {
  return Array.isArray(selection) ? selection : selection ? [selection] : [];
}

function isSelectedItem(selection, kind, id) {
  return selectionItems(selection).some((item) => item && item.kind === kind && item.id === id);
}

// 与 Planting.PlantCluster 同一条件：禁用组 / 数量为 0 的组不画。
function isDrawnGroup(group) {
  return Boolean(group?.enabled) && (group.count ?? 0) > 0;
}

// 多边形的绝对顶点：只取有效顶点（坏数据不进描边），≥3 个走 geometry.areaPoints（锚点 + 偏移）；
// 退化多边形（顶点不足）只把有效顶点按锚点平移，描边 / 标签自行按点数兜底。
function polygonOutlinePoints(area) {
  const valid = (Array.isArray(area?.points) ? area.points : []).filter(
    (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
  );
  if (valid.length >= MIN_POLYGON_POINTS) return areaPoints({ ...area, points: valid });
  return valid.map(([dx, dz]) => [(area.x || 0) + dx, (area.z || 0) + dz]);
}

// 区域描边 / 标签的高度：区域顶面（geometry.areaTopY）再抬一点，压过床板 / 色片 / 表面片本身。
function areaOutlineY(template, kind, area) {
  return areaTopY(template, kind, area) + (AREA_OUTLINE_LIFT[kind] ?? AREA_OUTLINE_LIFT.surface);
}

function terraceTopY(terrace) {
  return (terrace.elevation || 0) + 0.03;
}

function structureFootY(template, structure) {
  return structureBaseY(template, structure) + 0.05;
}

// 结构的旋转足迹角点（F2 手柄 / F3 吸附 AABB / F4 框选共用）住在 geometry.js（纯几何，交互层也用）；这里再导出。
export { rotatedRectCorners };

// 圆形描边（48 段，绝对坐标，不重复首点）：圆形区域与现有乔木的冠幅都用它。
function circleOutlinePoints(x, z, radius) {
  return Array.from({ length: CIRCLE_OUTLINE_SEGMENTS }, (_, index) => {
    const angle = (index / CIRCLE_OUTLINE_SEGMENTS) * Math.PI * 2;
    return [(x || 0) + Math.cos(angle) * (radius || 0), (z || 0) + Math.sin(angle) * (radius || 0)];
  });
}

// 区域描边顶点（绝对坐标 [x, z]，不重复首点；渲染时闭合）：矩形 4 角、圆 48 段、多边形按顶点。
export function areaOutlinePoints(area) {
  if (!area) return [];
  if (area.shape === "circle") return circleOutlinePoints(area.x, area.z, area.radius);
  if (area.shape === "polygon") return polygonOutlinePoints(area);
  return rotatedRectCorners(area.x, area.z, area.width, area.depth, 0);
}

// 结构描边：现有乔木（kind "tree"）按冠幅画圆（与植株的冠幅圆一致，「平面符号」下不再露出方框里的照片树冠），
// 其余按 rotationDeg 旋转的矩形足迹。
export function structureOutlinePoints(structure) {
  if (!structure) return [];
  if (structure.kind === "tree") return circleOutlinePoints(structure.x, structure.z, (structure.width || 0) / 2);
  return rotatedRectCorners(structure.x, structure.z, structure.width, structure.depth, structure.rotationDeg || 0);
}

export function crownRadius(profile) {
  return Math.max(specimenFootprint(profile).radius, CROWN_MIN_RADIUS_M);
}

// 每株一个冠幅圆：半径 = 成熟冠幅 / 2（≥ 0.25），站在 surfaceYAt 上（床里 = 板面）。
// 单株坐标与 Planting 走同一个 resolveSpecimenPositions，圆心与命中代理重合。
// 缺档案的植物半径取默认值。selected：整组选中 → 每株 "group"；单株选中 → 该株 "specimen"、同组其余 null；未选中 null。
export function crownSymbols(state, template, plantsById, selection = null) {
  const symbols = [];
  for (const group of state?.plants || []) {
    if (!isDrawnGroup(group)) continue;
    const profile = plantsById?.[group.plantId];
    const groupId = plantGroupId(group);
    const radius = crownRadius(profile);
    const color = group.color || DEFAULT_PLANT_COLOR;
    // 整组项在集合里 → 每株 "group"；否则集合里的单株 "specimen"、其余 null
    const groupItems = selectionItems(selection).filter((item) => item?.kind === "plant" && item.id === groupId);
    const wholeGroup = groupItems.some((item) => !Number.isInteger(item.index));
    const selectedIndexes = new Set(groupItems.filter((item) => Number.isInteger(item.index)).map((item) => item.index));
    resolveSpecimenPositions(template, group, profile?.spacingM).forEach((specimen, index) => {
      let selected = null;
      if (wholeGroup) selected = "group";
      else if (selectedIndexes.has(index)) selected = "specimen";
      symbols.push({
        id: specimen.id,
        groupId,
        x: specimen.x,
        z: specimen.z,
        y: surfaceYAt(template, specimen.x, specimen.z),
        radius,
        color,
        selected
      });
    });
  }
  return symbols;
}

// 每个植物组一条标签「名称 ×数」：锚点 = 组内单株的几何中心（不是 plantCenter，手工挪株后不会偏离）。
// 缺档案时名称用 plantId；同物种第二组起带「 #2」后缀（「绣球 #2 ×3」）。
export function plantGroupLabels(state, template, plantsById, selection = null) {
  const labels = [];
  for (const group of state?.plants || []) {
    if (!isDrawnGroup(group)) continue;
    const profile = plantsById?.[group.plantId];
    const positions = resolveSpecimenPositions(template, group, profile?.spacingM);
    if (positions.length === 0) continue;
    const x = positions.reduce((sum, specimen) => sum + specimen.x, 0) / positions.length;
    const z = positions.reduce((sum, specimen) => sum + specimen.z, 0) / positions.length;
    const groupId = plantGroupId(group);
    labels.push({
      id: groupId,
      kind: "plant",
      text: `${plantGroupName(state, plantsById, group)} ×${positions.length}`,
      x,
      z,
      y: surfaceYAt(template, x, z),
      color: group.color || DEFAULT_PLANT_COLOR,
      selected: isSelectedItem(selection, "plant", groupId)
    });
  }
  return labels;
}

function outlineColor(kind, item) {
  if (kind === "surface") return SURFACE_OUTLINE_COLORS[item?.surface] || SURFACE_FALLBACK_COLOR;
  return OUTLINE_COLORS[kind] || OUTLINE_COLORS.structure;
}

// 模板项描边：台地 → 表面 → 床位 → 禁植区（虚线）→ 结构（按 rotationDeg 旋转）。
// points 是 [x, y, z] 顶点序列（不重复首点，渲染时闭合）；选中项换金色。
export function itemOutlines(template, selection = null) {
  const outlines = [];
  const pushArea = (kind, list) => {
    for (const area of list) {
      const points = areaOutlinePoints(area);
      if (points.length < 3) continue;
      const y = areaOutlineY(template, kind, area);
      const selected = isSelectedItem(selection, kind, area.id);
      outlines.push({
        id: area.id,
        kind,
        points: points.map(([x, z]) => [x, y, z]),
        color: selected ? SELECTED_COLOR : outlineColor(kind, area),
        dashed: kind === "exclusion",
        selected
      });
    }
  };
  for (const terrace of template?.terraces || []) {
    const y = terraceTopY(terrace);
    const selected = isSelectedItem(selection, "terrace", terrace.id);
    outlines.push({
      id: terrace.id,
      kind: "terrace",
      points: rotatedRectCorners(terrace.x, terrace.z, terrace.width, terrace.depth, 0).map(([x, z]) => [x, y, z]),
      color: selected ? SELECTED_COLOR : OUTLINE_COLORS.terrace,
      dashed: false,
      selected
    });
  }
  pushArea("surface", template?.surfaces || []);
  pushArea("area", template?.plantableAreas || []);
  pushArea("exclusion", template?.exclusionAreas || []);
  for (const structure of template?.structures || []) {
    const y = structureFootY(template, structure);
    const selected = isSelectedItem(selection, "structure", structure.id);
    outlines.push({
      id: structure.id,
      kind: "structure",
      points: structureOutlinePoints(structure).map(([x, z]) => [x, y, z]),
      color: selected ? SELECTED_COLOR : OUTLINE_COLORS.structure,
      dashed: false,
      selected
    });
  }
  return outlines;
}

// 模板项的显示名：有 name 用 name，否则按种类兜底（结构按 kind 中文名、表面按材质名）。
export function itemLabelText(kind, item) {
  if (item?.name) return item.name;
  if (kind === "structure") return structureKindLabel(item?.kind);
  if (kind === "terrace") return "台地";
  if (kind === "area") return "种植床";
  if (kind === "surface") return SURFACE_KIND_LABELS[item?.surface] || "表面";
  return "禁植区";
}

// 区域标签锚点：矩形 / 多边形锚在包围盒西北角内侧 (+inset, +inset)；圆形锚在圆心（包围盒角落在圆外）。
function areaLabelAnchor(area) {
  if (area.shape === "circle") return { x: area.x || 0, z: area.z || 0, anchor: "center" };
  if (area.shape === "polygon") {
    const points = polygonOutlinePoints(area);
    if (points.length === 0) return { x: area.x || 0, z: area.z || 0, anchor: "center" };
    const bounds = polygonBounds(points);
    return { x: bounds.minX + ITEM_LABEL_INSET_M, z: bounds.minZ + ITEM_LABEL_INSET_M, anchor: "nw" };
  }
  return {
    x: (area.x || 0) - (area.width || 0) / 2 + ITEM_LABEL_INSET_M,
    z: (area.z || 0) - (area.depth || 0) / 2 + ITEM_LABEL_INSET_M,
    anchor: "nw"
  };
}

// 横贯花园宽度的结构（挡土墙 / 后侧栅栏）：标签锚在西端内侧而不是中心，避开园心的台阶 / 小径 / 乔木标签。
export function spansGardenWidth(template, structure) {
  return (structure?.width || 0) >= templateSize(template).widthM - 1e-6;
}

function structureLabelAnchor(template, structure) {
  if (spansGardenWidth(template, structure)) {
    return {
      x: (structure.x || 0) - (structure.width || 0) / 2 + ITEM_LABEL_INSET_M,
      z: (structure.z || 0) - (structure.depth || 0) / 2 + ITEM_LABEL_INSET_M,
      anchor: "nw"
    };
  }
  return { x: structure.x || 0, z: structure.z || 0, anchor: "center" };
}

// 模板项标签：床位 / 禁植区 / 表面 / 台地锚在西北角内侧，结构锚在中心（横贯花园的结构锚在西端）。顺序与 itemOutlines 一致。
export function itemLabels(template, selection = null) {
  const labels = [];
  for (const terrace of template?.terraces || []) {
    labels.push({
      id: terrace.id,
      kind: "terrace",
      text: itemLabelText("terrace", terrace),
      x: (terrace.x || 0) - (terrace.width || 0) / 2 + ITEM_LABEL_INSET_M,
      z: (terrace.z || 0) - (terrace.depth || 0) / 2 + ITEM_LABEL_INSET_M,
      y: terraceTopY(terrace),
      anchor: "nw",
      selected: isSelectedItem(selection, "terrace", terrace.id)
    });
  }
  const pushArea = (kind, list) => {
    for (const area of list) {
      const { x, z, anchor } = areaLabelAnchor(area);
      labels.push({
        id: area.id,
        kind,
        text: itemLabelText(kind, area),
        x,
        z,
        y: areaOutlineY(template, kind, area),
        anchor,
        selected: isSelectedItem(selection, kind, area.id)
      });
    }
  };
  pushArea("surface", template?.surfaces || []);
  pushArea("area", template?.plantableAreas || []);
  pushArea("exclusion", template?.exclusionAreas || []);
  for (const structure of template?.structures || []) {
    const { x, z, anchor } = structureLabelAnchor(template, structure);
    labels.push({
      id: structure.id,
      kind: "structure",
      text: itemLabelText("structure", structure),
      x,
      z,
      y: structureFootY(template, structure),
      anchor,
      selected: isSelectedItem(selection, "structure", structure.id)
    });
  }
  return labels;
}

// —— 标签去重叠与预算（PlanSymbols 对模板项标签 + 植物组标签一起做）——

// 标签在平面上的估算盒（米）：nw 锚点从锚点向东南展开，center 锚点以锚点为中心；stack 级数把盒子往南推。
function labelBox(label, stack, dx, dz) {
  const shift = stack * dz;
  if (label.anchor === "nw") return { minX: label.x, maxX: label.x + dx, minZ: label.z + shift, maxZ: label.z + shift + dz };
  return { minX: label.x - dx / 2, maxX: label.x + dx / 2, minZ: label.z - dz / 2 + shift, maxZ: label.z + dz / 2 + shift };
}

function boxesOverlap(a, b) {
  return a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
}

// 去重叠：按渲染顺序逐条放置，与前面已放好的标签（含它们的错开量）相撞就再往下错一级（stack + 1），直到不撞为止
//（最多 MAX_LABEL_STACK 级）。PlanLabel 按 stack × LABEL_STACK_PX 向下平移。盒子按 LABEL_BOX_M 的固定米制尺寸估算
//（拟合缩放下约一条标签的宽高），不随缩放重算——否则每次缩放都要重渲染全部标签。
export function stackLabels(labels, { dx = LABEL_BOX_M.width, dz = LABEL_BOX_M.height } = {}) {
  const placed = [];
  return (labels || []).map((label) => {
    let stack = 0;
    let box = labelBox(label, stack, dx, dz);
    while (stack < MAX_LABEL_STACK && placed.some((other) => boxesOverlap(box, other))) {
      stack += 1;
      box = labelBox(label, stack, dx, dz);
    }
    placed.push(box);
    return { ...label, stack };
  });
}

// 标签预算：超过 limit 时先保留选中项，再模板项，最后植物组；留下的标签保持原来的渲染顺序。
export function budgetLabels(labels, limit = LABEL_BUDGET) {
  const list = labels || [];
  if (list.length <= limit) return list;
  const priority = (label) => (label.selected ? 0 : label.kind === "plant" ? 2 : 1);
  const kept = new Set(
    list
      .map((label, index) => ({ label, index }))
      .sort((a, b) => priority(a.label) - priority(b.label) || a.index - b.index)
      .slice(0, limit)
      .map((entry) => entry.index)
  );
  return list.filter((_, index) => kept.has(index));
}

// 按缩放决定标签是否显示：植物标签 ≥ 40 px/m，模板项标签 ≥ 24 px/m；未知种类按模板项阈值；非数值 zoom（透视相机切换中）不显示。
export function shouldShowLabel(kind, zoom) {
  if (!Number.isFinite(zoom)) return false;
  return zoom >= (LABEL_MIN_ZOOM[kind] ?? LABEL_MIN_ZOOM.item);
}
