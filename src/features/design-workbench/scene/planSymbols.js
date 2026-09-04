import { BED_SLAB_HEIGHT, groundYAt, resolveSpecimenPositions, specimenFootprint, structureBaseY, surfaceYAt } from "../geometry.js";
import { structureKindLabel } from "../labels.js";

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
// 各类模板项的描边颜色；表面按材质色的深一档，读得出材质又不与填充混在一起。
export const OUTLINE_COLORS = { area: "#7a5b3a", exclusion: "#cf6c5a", terrace: "#8a7a55", structure: "#5c5f58" };
// TODO(integrate): 与 G 的 scene/surfaceMaterials.js 材质色对齐（path #c9b99a / paving #b9b3a6 / gravel #cfc6b2 / lawn #9cb86f / deck #a87c4f 的深一档）。
export const SURFACE_OUTLINE_COLORS = { path: "#a08d6c", paving: "#8c877b", gravel: "#a39a86", lawn: "#6d8c47", deck: "#7c5836" };
const SURFACE_FALLBACK_COLOR = "#8f8a7e";
// TODO(integrate): 换成 labels.surfaceKindLabel（G 在 labels.js 加 SURFACE_KIND_LABELS 后）。
const SURFACE_LABELS = { path: "小径", paving: "铺装", gravel: "砾石", lawn: "草坪", deck: "木平台" };
const DEFAULT_PLANT_COLOR = "#6f9c61";

const DEG = Math.PI / 180;

function isSelectedItem(selection, kind, id) {
  return Boolean(selection && selection.kind === kind && selection.id === id);
}

// 与 Planting.PlantCluster 同一条件：禁用组 / 数量为 0 的组不画。
function isDrawnGroup(group) {
  return Boolean(group?.enabled) && (group.count ?? 0) > 0;
}

// —— 多边形私有助手 ——
// TODO(integrate): 换成 geometry.areaPoints / polygonBounds（G 的多边形助手合入后删除这两个）。
function polygonAbsolutePoints(area) {
  const points = Array.isArray(area?.points) ? area.points : [];
  return points
    .filter((point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]))
    .map(([dx, dz]) => [(area.x || 0) + dx, (area.z || 0) + dz]);
}

function pointsBounds(points) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

// 区域顶面高度：床板顶、禁植区色片、表面片各自略高于所在地面，描边与标签都站在上面。
// TODO(integrate): 换成 geometry.areaTopY(template, kind, area)。
function areaTopY(template, kind, area) {
  const ground = groundYAt(template, area.x || 0, area.z || 0);
  if (kind === "area") return ground + BED_SLAB_HEIGHT + 0.02;
  if (kind === "exclusion") return ground + 0.08;
  return ground + 0.05;
}

function terraceTopY(terrace) {
  return (terrace.elevation || 0) + 0.03;
}

function structureFootY(template, structure) {
  return structureBaseY(template, structure) + 0.05;
}

// 结构的旋转足迹角点（F2 手柄 / F3 吸附 AABB / F4 框选共用）。顺序 nw, ne, se, sw。
// 与 Structures.jsx 同一约定：rotation.y = −θ，局部 (lx, lz) → 世界 c + lx·u + lz·v，u = (cos θ, sin θ)，v = (−sin θ, cos θ)；
// 因此 θ = 90° 时局部东端转到世界 +Z（南），平面图上顺时针。
export function rotatedRectCorners(x, z, width, depth, rotationDeg = 0) {
  const theta = (rotationDeg || 0) * DEG;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const hw = (width || 0) / 2;
  const hd = (depth || 0) / 2;
  const cx = x || 0;
  const cz = z || 0;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ].map(([lx, lz]) => [cx + lx * cos - lz * sin, cz + lx * sin + lz * cos]);
}

// 区域描边顶点（绝对坐标 [x, z]，不重复首点；渲染时闭合）：矩形 4 角、圆 48 段、多边形按顶点。
export function areaOutlinePoints(area) {
  if (!area) return [];
  if (area.shape === "circle") {
    const radius = area.radius || 0;
    return Array.from({ length: CIRCLE_OUTLINE_SEGMENTS }, (_, index) => {
      const angle = (index / CIRCLE_OUTLINE_SEGMENTS) * Math.PI * 2;
      return [(area.x || 0) + Math.cos(angle) * radius, (area.z || 0) + Math.sin(angle) * radius];
    });
  }
  if (area.shape === "polygon") return polygonAbsolutePoints(area);
  return rotatedRectCorners(area.x, area.z, area.width, area.depth, 0);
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
    const radius = crownRadius(profile);
    const color = group.color || DEFAULT_PLANT_COLOR;
    const groupSelected = isSelectedItem(selection, "plant", group.plantId);
    const selectedIndex = groupSelected && Number.isInteger(selection.index) ? selection.index : null;
    resolveSpecimenPositions(template, group, profile?.spacingM).forEach((specimen, index) => {
      let selected = null;
      if (groupSelected) selected = selectedIndex === null ? "group" : selectedIndex === index ? "specimen" : null;
      symbols.push({
        id: specimen.id,
        groupId: group.plantId,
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
// 缺档案时名称用 plantId。
export function plantGroupLabels(state, template, plantsById, selection = null) {
  const labels = [];
  for (const group of state?.plants || []) {
    if (!isDrawnGroup(group)) continue;
    const profile = plantsById?.[group.plantId];
    const positions = resolveSpecimenPositions(template, group, profile?.spacingM);
    if (positions.length === 0) continue;
    const x = positions.reduce((sum, specimen) => sum + specimen.x, 0) / positions.length;
    const z = positions.reduce((sum, specimen) => sum + specimen.z, 0) / positions.length;
    labels.push({
      id: group.plantId,
      kind: "plant",
      text: `${profile?.commonName || group.plantId} ×${positions.length}`,
      x,
      z,
      y: surfaceYAt(template, x, z),
      color: group.color || DEFAULT_PLANT_COLOR,
      selected: isSelectedItem(selection, "plant", group.plantId)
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
      const y = areaTopY(template, kind, area);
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
      points: rotatedRectCorners(structure.x, structure.z, structure.width, structure.depth, structure.rotationDeg || 0).map(([x, z]) => [x, y, z]),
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
  if (kind === "surface") return SURFACE_LABELS[item?.surface] || "表面";
  return "禁植区";
}

// 区域标签锚点：矩形 / 多边形锚在包围盒西北角内侧 (+inset, +inset)；圆形锚在圆心（包围盒角落在圆外）。
function areaLabelAnchor(area) {
  if (area.shape === "circle") return { x: area.x || 0, z: area.z || 0, anchor: "center" };
  if (area.shape === "polygon") {
    const points = polygonAbsolutePoints(area);
    if (points.length === 0) return { x: area.x || 0, z: area.z || 0, anchor: "center" };
    const bounds = pointsBounds(points);
    return { x: bounds.minX + ITEM_LABEL_INSET_M, z: bounds.minZ + ITEM_LABEL_INSET_M, anchor: "nw" };
  }
  return {
    x: (area.x || 0) - (area.width || 0) / 2 + ITEM_LABEL_INSET_M,
    z: (area.z || 0) - (area.depth || 0) / 2 + ITEM_LABEL_INSET_M,
    anchor: "nw"
  };
}

// 模板项标签：床位 / 禁植区 / 表面 / 台地锚在西北角内侧，结构锚在中心。顺序与 itemOutlines 一致。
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
        y: areaTopY(template, kind, area),
        anchor,
        selected: isSelectedItem(selection, kind, area.id)
      });
    }
  };
  pushArea("surface", template?.surfaces || []);
  pushArea("area", template?.plantableAreas || []);
  pushArea("exclusion", template?.exclusionAreas || []);
  for (const structure of template?.structures || []) {
    labels.push({
      id: structure.id,
      kind: "structure",
      text: itemLabelText("structure", structure),
      x: structure.x || 0,
      z: structure.z || 0,
      y: structureFootY(template, structure),
      anchor: "center",
      selected: isSelectedItem(selection, "structure", structure.id)
    });
  }
  return labels;
}

// 按缩放决定标签是否显示：植物标签 ≥ 40 px/m，模板项标签 ≥ 24 px/m；未知种类按模板项阈值；非数值 zoom（透视相机切换中）不显示。
export function shouldShowLabel(kind, zoom) {
  if (!Number.isFinite(zoom)) return false;
  return zoom >= (LABEL_MIN_ZOOM[kind] ?? LABEL_MIN_ZOOM.item);
}
