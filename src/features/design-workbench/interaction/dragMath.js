import {
  areaPoints,
  areaTopY,
  findTemplateItem,
  groundYAt,
  isPolygon,
  nextDropPoint,
  plantCenter,
  resolveSpecimenPositions,
  roundTo,
  structureBaseY,
  surfaceYAt
} from "../geometry.js";
import { findPlantGroup } from "../plantGroups.js";

// 拖拽数学（纯函数）：拖拽目标中心、抓取偏移、取整。
//
// target:
//   { kind: "plant", id, index, scope: "single" | "cluster" }
//   { kind: "structure" | "area" | "exclusion" | "terrace" | "surface", id }
//   { kind: "vertex", areaKind, id, index, insert?, at? }   —— 多边形顶点：中心 = 该顶点的绝对坐标（插入手柄 = 边中点 at）

export function dragTargetCenter(state, template, target, plantsById = {}) {
  if (!target) return null;
  if (target.kind === "plant") {
    // target.id 是组 id（迁移后的首组 = plantId）；档案按物种 id 取
    const plant = findPlantGroup(state, target.id);
    if (!plant) return null;
    if (target.scope !== "cluster" && Number.isInteger(target.index)) {
      const specimen = resolveSpecimenPositions(template, plant, plantsById[plant.plantId]?.spacingM)[target.index];
      if (specimen) return { x: specimen.x, z: specimen.z };
    }
    const [x, z] = plantCenter(plant);
    return { x, z };
  }
  if (target.kind === "vertex") {
    if (target.insert && Number.isFinite(target.at?.x) && Number.isFinite(target.at?.z)) return { x: target.at.x, z: target.at.z };
    const area = findTemplateItem(template, target.areaKind, target.id);
    const point = isPolygon(area) ? areaPoints(area)[target.index] : null;
    return point ? { x: point[0], z: point[1] } : null;
  }
  const item = findTemplateItem(template, target.kind, target.id);
  if (!item) return null;
  return { x: item.x, z: item.z };
}

// 拖拽目标基座的高度：抓取高度 = 指针命中点 y − 基座 y。植株站在种植床板面上（与 Planting 一致）；
// 多边形顶点手柄站在区域顶面（areaTopY）上。
export function dragTargetBaseY(template, target, center) {
  if (!target || !center) return 0;
  if (target.kind === "terrace") return 0;
  if (target.kind === "vertex") {
    const area = findTemplateItem(template, target.areaKind, target.id);
    return area ? areaTopY(template, target.areaKind, area) : groundYAt(template, center.x, center.z);
  }
  if (target.kind === "structure") {
    const structure = findTemplateItem(template, "structure", target.id);
    return structure ? structureBaseY(template, structure) : groundYAt(template, center.x, center.z);
  }
  if (target.kind === "plant") return surfaceYAt(template, center.x, center.z);
  return groundYAt(template, center.x, center.z);
}

export function computeGrabOffset(center, hit) {
  if (!center || !hit) return { dx: 0, dz: 0 };
  return { dx: center.x - hit.x, dz: center.z - hit.z };
}

export function applyGrabOffset(hit, offset) {
  return { x: hit.x + (offset?.dx || 0), z: hit.z + (offset?.dz || 0), y: hit.y };
}

// nextDropPoint / roundTo 归 geometry.js 所有（命令层也要用），这里再导出给拖拽层调用方。
export { nextDropPoint, roundTo };
