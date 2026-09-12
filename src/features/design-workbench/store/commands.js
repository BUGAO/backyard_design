import {
  MAX_POLYGON_POINTS,
  POLYGON_DEFAULT_SIZES,
  SURFACE_DEFAULT_SIZES,
  SURFACE_KINDS,
  areaContains,
  areaFootprint,
  areaPoints,
  circlePolygonPoints,
  clampPlantPosition,
  clampPolygonPoints,
  clampTemplateItemPosition,
  findTemplateItem,
  insertPolygonPoint,
  isPolygon,
  nextDropPoint,
  nextTemplateDropPoint,
  normalizePlantSpecimens,
  normalizePolygonArea,
  plantCenter,
  polygonBounds,
  polygonProblem,
  rectPolygonPoints,
  removePolygonPoint,
  resolveSpecimenPositions,
  rotatedRectCorners,
  roundTo,
  snapPoint,
  specimenFootprint
} from "../geometry.js";
import { structureKindLabel, surfaceKindLabel } from "../labels.js";
import { findPlantGroup, nextPlantGroupId, plantGroupId } from "../plantGroups.js";
import { dedupeSelectionItems, sameSelectionItem } from "./selectionSet.js";

// 文档变更命令：每个命令签名 (doc, ctx, ...args) => doc'，纯函数、不改入参。
//   doc = { state }（state.layout 是设计自带的布局：布局与设计是同一份文档，阶段 3）
//   ctx = { template, savedTemplate, plantsById, builtin }（由 store 在执行时从当前状态取，消除陈旧闭包）
// 返回原 doc 引用表示"没有变化"，store 据此跳过历史记录。
// 历史条目持有旧 doc 的引用，命令绝不能原地修改 doc.state；模板变更只改克隆体。

export function cloneTemplate(template) {
  return JSON.parse(JSON.stringify(template));
}

// 新结构的默认参数，按种类给一个能直接看见、方便再拖拽调整的起始体量。
export const STRUCTURE_DEFAULTS = {
  "retaining-wall": { width: 4, depth: 0.4, height: 0.8 },
  stairs: { width: 1.5, depth: 1.8, height: 0.8, steps: 5 },
  fence: { width: 4, depth: 0.15, height: 1.6 },
  platform: { width: 2.4, depth: 1.8, height: 0.08 },
  tree: { width: 2.4, depth: 2.4, height: 2.8 }
};

// 台地 / 种植床 / 禁植区的默认体量（添加命令与拖入幽灵共用）；床位 / 矩形禁植区的数字与几何层的
// 多边形绘制兜底（POLYGON_DEFAULT_SIZES）是同一份，矩形与多边形版本体量一致。
export const TEMPLATE_ITEM_DEFAULTS = {
  terrace: { width: 4, depth: 2.5, elevation: 0.5 },
  bed: POLYGON_DEFAULT_SIZES.area,
  exclusion: { circle: { radius: 0.8 }, rectangle: POLYGON_DEFAULT_SIZES.exclusion }
};

// 表面（小径 / 铺装 / 砾石 / 草坪 / 木平台）的默认体量：与绘制兜底 / 拖入幽灵共用几何层的同一份数字。
export const SURFACE_DEFAULTS = SURFACE_DEFAULT_SIZES;

// 模板项没有显式落点时的起始锚点：台地默认放在上层（z−），其余放园心。
const TEMPLATE_ITEM_ANCHORS = { terrace: { x: 0, z: -1.5 }, default: { x: 0, z: 0 } };

export function defaultColorFor(profile) {
  if (profile.displayColor) return profile.displayColor;
  const byType = {
    tree: "#b34f5c",
    shrub: "#e8b9c8",
    perennial: "#8f7bb7",
    grass: "#8fa35c",
    bulb: "#e3a23c",
    climber: "#d96f85",
    groundcover: "#6f9c61"
  };
  if (profile.evergreen) return "#31543a";
  return byType[profile.type] || "#6f9c61";
}

// 可选落点：只有形如 { x, z } 的有限坐标才生效，其他参数（如点击事件）一律忽略，
// 走默认落点。拖入画布 / 点击库按钮都经这里：显式落点来自指针处的地面命中，
// 缺省落点由 nextDropPoint / nextTemplateDropPoint 螺旋外推，新对象不再叠在同一点。
export function dropPointOr(at, fallback) {
  return at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: at.x, z: at.z } : fallback;
}

// 植物簇中心：显式落点或 nextDropPoint，再按花园边界夹紧（0.01 取整）。
function plantDropPoint(template, state, profile, at) {
  const point = dropPointOr(at, nextDropPoint(template, state, profile));
  return clampPlantPosition(template, point.x, point.z);
}

// 模板项落点：显式落点或按种类锚点螺旋外推，夹紧到边界（±0.2m）并按 0.05 取整。
function templateDropPoint(template, kind, footprint, at) {
  const anchor = TEMPLATE_ITEM_ANCHORS[kind] || TEMPLATE_ITEM_ANCHORS.default;
  const point = dropPointOr(at, nextTemplateDropPoint(template, anchor, footprint));
  const clamped = clampTemplateItemPosition(template, point.x, point.z);
  return { x: roundTo(clamped.x), z: roundTo(clamped.z) };
}

// 模板项的显示名（历史标签与状态栏用）。
export function templateItemName(kind, item) {
  if (item?.name) return item.name;
  if (kind === "structure") return structureKindLabel(item?.kind);
  if (kind === "terrace") return "台地";
  if (kind === "area") return "种植床";
  if (kind === "surface") return item?.surface ? surfaceKindLabel(item.surface) : "表面";
  return "禁植区";
}

function withState(doc, state) {
  return { ...doc, state };
}

function sameSpecimens(a, b) {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  return a.every((specimen, index) => specimen?.id === b[index].id && specimen.x === b[index].x && specimen.z === b[index].z);
}

// —— 植物 ——
// 植物命令的第一个 id 参数都是「组 id」（PlantSelection.id，迁移后首组 = plantId）；物种档案经 plant.plantId 取。

export function updatePlantCommand(doc, { template, plantsById }, groupId, patch) {
  const current = doc.state;
  return withState(doc, {
    ...current,
    plants: current.plants.map((plant) => {
      if (plantGroupId(plant) !== groupId) return plant;
      const next = { ...plant, ...patch };
      if (Object.hasOwn(patch, "count")) {
        return { ...next, specimens: normalizePlantSpecimens(template, next, next.count, plantsById[plant.plantId]?.spacingM) };
      }
      return next;
    })
  });
}

// 夹紧 / 取整后落在原坐标（贴着边界拖、原地按下松开）时返回原 doc：不入历史、不触发评估。
export function movePlantCommand(doc, { template, plantsById }, groupId, x, z, options = {}) {
  const current = doc.state;
  const plant = findPlantGroup(current, groupId);
  if (!plant) return doc;
  let moved;
  if (Number.isInteger(options.specimenIndex)) {
    const specimens = resolveSpecimenPositions(template, plant, plantsById[plant.plantId]?.spacingM);
    const clamped = clampPlantPosition(template, x, z);
    specimens[options.specimenIndex] = {
      ...(specimens[options.specimenIndex] || { id: `${plantGroupId(plant)}-${options.specimenIndex + 1}` }),
      x: clamped.x,
      z: clamped.z
    };
    if (sameSpecimens(plant.specimens, specimens)) return doc;
    moved = { ...plant, specimens };
  } else {
    const next = clampPlantPosition(template, x, z);
    const currentX = Number.isFinite(plant.x) ? plant.x : next.x;
    const currentZ = Number.isFinite(plant.z) ? plant.z : next.z;
    const dx = next.x - currentX;
    const dz = next.z - currentZ;
    const specimens = resolveSpecimenPositions(template, plant, plantsById[plant.plantId]?.spacingM).map((specimen) => {
      const moved = clampPlantPosition(template, specimen.x + dx, specimen.z + dz);
      return { ...specimen, x: moved.x, z: moved.z };
    });
    if (next.x === plant.x && next.z === plant.z && sameSpecimens(plant.specimens, specimens)) return doc;
    moved = { ...plant, x: next.x, z: next.z, specimens };
  }
  return withState(doc, { ...current, plants: current.plants.map((candidate) => (candidate === plant ? moved : candidate)) });
}

// 移除一组；自定义植物的档案（customPlants）只在没有其他组再引用它时一起删。
export function removePlantCommand(doc, ctx, groupId) {
  const current = doc.state;
  const plant = findPlantGroup(current, groupId);
  if (!plant) return doc;
  const plants = current.plants.filter((candidate) => candidate !== plant);
  const stillReferenced = plants.some((candidate) => candidate.plantId === plant.plantId);
  return withState(doc, {
    ...current,
    plants,
    customPlants: (current.customPlants || []).filter((custom) => custom.id !== plant.plantId || stillReferenced)
  });
}

// 删单株：保留其余单株的手工坐标与 id，count = 剩余株数；删到 0 株退化为整组移除。
export function removeSpecimenCommand(doc, ctx, groupId, index) {
  const current = doc.state;
  const plant = findPlantGroup(current, groupId);
  if (!plant || !Number.isInteger(index)) return doc;
  const specimens = resolveSpecimenPositions(ctx.template, plant, ctx.plantsById[plant.plantId]?.spacingM);
  if (index < 0 || index >= specimens.length) return doc;
  const remaining = specimens.filter((_, candidate) => candidate !== index);
  if (remaining.length === 0) return removePlantCommand(doc, ctx, groupId);
  return withState(doc, {
    ...current,
    plants: current.plants.map((candidate) => candidate === plant ? { ...plant, count: remaining.length, specimens: remaining } : candidate)
  });
}

// 组 id 在命令外生成（store 用 nextPlantGroupId；redo 恢复的是同一份快照，id 不变）；缺省时这里生成。
// 同一物种可以反复添加：每次都是一个新组（不再拒绝「已在设计中」）。
export function addPlantCommand(doc, { template }, profile, at, groupId = nextPlantGroupId(doc.state, profile.id)) {
  const current = doc.state;
  const drop = plantDropPoint(template, current, profile, at);
  const selectionSeed = {
    id: groupId,
    plantId: profile.id,
    zoneId: "",
    x: drop.x,
    z: drop.z,
    count: 3,
    color: defaultColorFor(profile),
    enabled: true
  };
  return withState(doc, {
    ...current,
    plants: [...current.plants, { ...selectionSeed, specimens: normalizePlantSpecimens(template, selectionSeed, selectionSeed.count, profile.spacingM) }]
  });
}

export function addCustomPlantCommand(doc, { template }, custom, at, groupId = nextPlantGroupId(doc.state, custom.id)) {
  const current = doc.state;
  const drop = plantDropPoint(template, current, custom, at);
  const selectionSeed = {
    id: groupId,
    plantId: custom.id,
    zoneId: "",
    x: drop.x,
    z: drop.z,
    count: custom.count,
    color: custom.color,
    enabled: true
  };
  // 同一自定义植物再加一组时档案已在 customPlants 里，不重复登记
  const customPlants = current.customPlants || [];
  return withState(doc, {
    ...current,
    customPlants: customPlants.some((entry) => entry.id === custom.id) ? customPlants : [...customPlants, custom],
    plants: [...current.plants, { ...selectionSeed, specimens: normalizePlantSpecimens(template, selectionSeed, custom.count, custom.spacingM) }]
  });
}

// —— 布局（模板） ——

export function editTemplateCommand(doc, { template }, mutate) {
  if (!template) return doc;
  // ctx.template 已是 state.layout || 目录模板；改动写回 state.layout（首次编辑目录模板时即拷成设计私有布局）
  const serialized = JSON.stringify(template);
  const next = JSON.parse(serialized);
  mutate(next);
  // 没有实际变化（步进到下限、同值输入、移到同一坐标）返回原 doc：不入历史。
  if (JSON.stringify(next) === serialized) return doc;
  next.builtin = false;
  return withState(doc, { ...doc.state, layout: next });
}

export function moveTemplateItemCommand(doc, ctx, kind, id, x, z) {
  const clamped = clampTemplateItemPosition(ctx.template, x, z);
  return editTemplateCommand(doc, ctx, (next) => {
    const item = findTemplateItem(next, kind, id);
    if (item) {
      item.x = clamped.x;
      item.z = clamped.z;
    }
  });
}

export function updateTemplateItemCommand(doc, ctx, kind, id, patch) {
  return editTemplateCommand(doc, ctx, (next) => {
    const item = findTemplateItem(next, kind, id);
    if (item) Object.assign(item, patch);
  });
}

// 一次提交同时改床位名与其 zone 名（禁植区 / 表面只有自身名字）。kind 给定时先按种类找（旧自定义模板里
// 禁植区与表面可能共用 "stair-path" 这个 id），找不到再按床位 → 禁植区 → 表面兜底。
export function renameAreaCommand(doc, ctx, id, name, kind) {
  return editTemplateCommand(doc, ctx, (next) => {
    const area =
      (kind ? findTemplateItem(next, kind, id) : null) ||
      findTemplateItem(next, "area", id) ||
      findTemplateItem(next, "exclusion", id) ||
      findTemplateItem(next, "surface", id);
    if (!area) return;
    area.name = name;
    const zone = (next.zones || []).find((candidate) => candidate.id === (area.zoneId || area.id));
    if (zone && (next.plantableAreas || []).includes(area)) zone.name = name;
  });
}

export function removeTemplateItemCommand(doc, ctx, kind, id) {
  return editTemplateCommand(doc, ctx, (next) => {
    if (kind === "terrace") next.terraces = (next.terraces || []).filter((item) => item.id !== id);
    if (kind === "structure") next.structures = (next.structures || []).filter((item) => item.id !== id);
    if (kind === "exclusion") next.exclusionAreas = (next.exclusionAreas || []).filter((item) => item.id !== id);
    if (kind === "surface") next.surfaces = (next.surfaces || []).filter((item) => item.id !== id);
    if (kind === "area") {
      next.plantableAreas = (next.plantableAreas || []).filter((item) => item.id !== id);
      next.zones = (next.zones || []).filter((zone) => zone.id !== id || (next.plantableAreas || []).some((area) => area.zoneId === zone.id));
    }
  });
}

export function updateZoneCommand(doc, ctx, zoneId, patch) {
  return editTemplateCommand(doc, ctx, (next) => {
    let zone = (next.zones || []).find((candidate) => candidate.id === zoneId);
    if (!zone) {
      zone = { id: zoneId, name: "种植床", light: "full-sun", water: "medium", ph: "neutral", constraints: [] };
      next.zones = [...(next.zones || []), zone];
    }
    Object.assign(zone, patch);
  });
}

// id 在命令外生成（Date.now()），redo 恢复的是同一份快照，id 不变。
export function addBedCommand(doc, ctx, id, at) {
  const size = TEMPLATE_ITEM_DEFAULTS.bed;
  const drop = templateDropPoint(ctx.template, "bed", size, at);
  return editTemplateCommand(doc, ctx, (next) => {
    next.plantableAreas = next.plantableAreas || [];
    next.zones = next.zones || [];
    next.plantableAreas.push({ id, zoneId: id, name: `种植床 ${next.plantableAreas.length + 1}`, shape: "rectangle", x: drop.x, z: drop.z, ...size });
    next.zones.push({ id, name: `种植床 ${next.plantableAreas.length}`, light: "full-sun", water: "medium", ph: "neutral", constraints: [] });
  });
}

export function addExclusionCommand(doc, ctx, id, shape, at) {
  const size = shape === "circle" ? TEMPLATE_ITEM_DEFAULTS.exclusion.circle : TEMPLATE_ITEM_DEFAULTS.exclusion.rectangle;
  const drop = templateDropPoint(ctx.template, "exclusion", size, at);
  return editTemplateCommand(doc, ctx, (next) => {
    next.exclusionAreas = next.exclusionAreas || [];
    next.exclusionAreas.push({ id, name: shape === "circle" ? "禁植圆区（如树根）" : "禁植区（如管线 / 设备）", shape, x: drop.x, z: drop.z, ...size });
  });
}

export function addTerraceCommand(doc, ctx, id, at) {
  const size = TEMPLATE_ITEM_DEFAULTS.terrace;
  const drop = templateDropPoint(ctx.template, "terrace", size, at);
  return editTemplateCommand(doc, ctx, (next) => {
    next.terraces = next.terraces || [];
    next.terraces.push({ id, name: `台地 ${next.terraces.length + 1}`, x: drop.x, z: drop.z, ...size });
  });
}

// 「小径 1」「小径 2」…：取第一个没被占用的序号（内置的「中央台阶与平台」不占号，删掉中间一个也不会重名）。
function nextItemName(items, label) {
  const taken = new Set((items || []).map((item) => item?.name));
  let ordinal = 1;
  while (taken.has(`${label} ${ordinal}`)) ordinal += 1;
  return `${label} ${ordinal}`;
}

// 表面：先按种类的默认体量放一块矩形（多边形轮廓交给绘制工具）；名字按材质名编号。未知种类返回原 doc。
export function addSurfaceCommand(doc, ctx, id, surface, at) {
  if (!SURFACE_KINDS.includes(surface)) return doc;
  const size = SURFACE_DEFAULTS[surface];
  const drop = templateDropPoint(ctx.template, "surface", size, at);
  return editTemplateCommand(doc, ctx, (next) => {
    next.surfaces = next.surfaces || [];
    next.surfaces.push({ id, name: nextItemName(next.surfaces, surfaceKindLabel(surface)), shape: "rectangle", surface, x: drop.x, z: drop.z, ...size });
  });
}

export function addStructureCommand(doc, ctx, id, kind, at) {
  const size = STRUCTURE_DEFAULTS[kind] || STRUCTURE_DEFAULTS.platform;
  const drop = templateDropPoint(ctx.template, "structure", size, at);
  return editTemplateCommand(doc, ctx, (next) => {
    next.structures = next.structures || [];
    next.structures.push({ id, kind, name: structureKindLabel(kind), x: drop.x, z: drop.z, ...size });
  });
}

// —— 多边形（床位 / 禁植区 / 表面共用；写入统一经 normalizePolygonArea 归心） ——

// 三种区域各自所在的模板列表，以及新多边形的 id 前缀（与矩形版本同一前缀，签名 / 测试按前缀识别）。
export const AREA_LISTS = { area: "plantableAreas", exclusion: "exclusionAreas", surface: "surfaces" };
export const POLYGON_ID_PREFIX = { area: "bed", exclusion: "exclusion", surface: "surface" };

function toPair(point) {
  if (Array.isArray(point)) return [point[0], point[1]];
  return [point?.x ?? NaN, point?.z ?? NaN];
}

// 绝对顶点 → 夹紧到花园（+0.2m）并按 0.01 取整 → 校验（≥3 / ≤64 / 不自交 / 面积 ≥ 0.01）；非法返回 null。
function preparePolygon(template, absPoints) {
  const clamped = clampPolygonPoints(template, (absPoints || []).map(toPair));
  return polygonProblem(clamped) ? null : clamped;
}

// 用新的绝对顶点覆写一个区域的轮廓（归心 + 相对偏移）；找不到 / 非法 / 无变化都返回原 doc。
function writePolygonPoints(doc, ctx, areaKind, id, absPoints) {
  const list = AREA_LISTS[areaKind];
  if (!list) return doc;
  const points = preparePolygon(ctx.template, absPoints);
  if (!points) return doc;
  return editTemplateCommand(doc, ctx, (next) => {
    const items = next[list] || [];
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) items[index] = normalizePolygonArea(items[index], points);
  });
}

// 绘制闭合后的新区域：spec = { areaKind: "area" | "exclusion" | "surface", surface? }，absPoints 是绝对顶点。
// 顶点先吸 0.1m 网格再夹紧 / 校验 / 归心；床位同时建 zone（与矩形床位一样）。非法轮廓返回原 doc。
export function addPolygonAreaCommand(doc, ctx, id, spec, absPoints) {
  const areaKind = spec?.areaKind;
  const list = AREA_LISTS[areaKind];
  if (!list) return doc;
  if (areaKind === "surface" && !SURFACE_KINDS.includes(spec.surface)) return doc;
  const snapped = (absPoints || []).map((point) => {
    const [x, z] = toPair(point);
    return snapPoint(x, z);
  });
  const points = preparePolygon(ctx.template, snapped);
  if (!points) return doc;
  return editTemplateCommand(doc, ctx, (next) => {
    next[list] = next[list] || [];
    if (areaKind === "area") {
      next.zones = next.zones || [];
      const name = `种植床 ${next.plantableAreas.length + 1}`;
      next.plantableAreas.push(normalizePolygonArea({ id, zoneId: id, name }, points));
      next.zones.push({ id, name, light: "full-sun", water: "medium", ph: "neutral", constraints: [] });
    } else if (areaKind === "surface") {
      next.surfaces.push(normalizePolygonArea({ id, name: nextItemName(next.surfaces, surfaceKindLabel(spec.surface)), surface: spec.surface }, points));
    } else {
      next.exclusionAreas.push(normalizePolygonArea({ id, name: nextItemName(next.exclusionAreas, "禁植区") }, points));
    }
  });
}

// 整体替换轮廓（绝对顶点）；非法返回原 doc。
export function updateAreaPointsCommand(doc, ctx, areaKind, id, absPoints) {
  return writePolygonPoints(doc, ctx, areaKind, id, absPoints);
}

// 移动一个顶点到 (x, z)：默认先吸 0.1m 网格（键盘微调 / 无吸附器的调用方）；拖拽工具与卡片输入已经拿到
// 最终值（吸附器做过边优先 / 网格 / Alt 反转，输入框按 0.01），传 { snap: false } 只夹紧（0.01 取整）不再吸网格。
// 与原位置相同 → 原 doc（不入历史）；否则归心后写回。
export function moveVertexCommand(doc, ctx, areaKind, id, index, x, z, { snap = true } = {}) {
  const area = findTemplateItem(ctx.template, areaKind, id);
  if (!isPolygon(area) || !Number.isInteger(index) || index < 0 || index >= area.points.length) return doc;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return doc;
  const abs = areaPoints(area);
  const [target] = clampPolygonPoints(ctx.template, [snap ? snapPoint(x, z) : [x, z]]);
  const current = abs[index];
  if (Math.abs(current[0] - target[0]) < 1e-9 && Math.abs(current[1] - target[1]) < 1e-9) return doc;
  abs[index] = target;
  return writePolygonPoints(doc, ctx, areaKind, id, abs);
}

// 在 index 之前插入一个顶点（新顶点成为第 index 个）：at 缺省取该边中点；64 点封顶返回原 doc。
export function insertVertexCommand(doc, ctx, areaKind, id, index, at) {
  const area = findTemplateItem(ctx.template, areaKind, id);
  if (!isPolygon(area) || !Number.isInteger(index)) return doc;
  const abs = areaPoints(area);
  if (abs.length >= MAX_POLYGON_POINTS) return doc;
  const slot = Math.min(Math.max(index, 0), abs.length);
  let point;
  if (at && Number.isFinite(at.x) && Number.isFinite(at.z)) {
    point = [at.x, at.z];
  } else {
    const previous = abs[(slot - 1 + abs.length) % abs.length];
    const following = abs[slot % abs.length];
    point = [(previous[0] + following[0]) / 2, (previous[1] + following[1]) / 2];
  }
  return writePolygonPoints(doc, ctx, areaKind, id, insertPolygonPoint(abs, slot, point));
}

// 删除一个顶点：三角形不能再删（原 doc）；删后自交也返回原 doc。
export function removeVertexCommand(doc, ctx, areaKind, id, index) {
  const area = findTemplateItem(ctx.template, areaKind, id);
  if (!isPolygon(area)) return doc;
  const abs = areaPoints(area);
  const remaining = removePolygonPoint(abs, index);
  if (remaining === abs) return doc;
  return writePolygonPoints(doc, ctx, areaKind, id, remaining);
}

// 矩形 → 4 角、圆 → 16 段的多边形；已是多边形返回原 doc。名字 / zone / 材质保留，width / depth / radius 删除。
export function convertAreaToPolygonCommand(doc, ctx, areaKind, id) {
  const area = findTemplateItem(ctx.template, areaKind, id);
  if (!area || isPolygon(area)) return doc;
  const local = area.shape === "circle" ? circlePolygonPoints(area.radius || 0, 16) : rectPolygonPoints(area.width || 0, area.depth || 0);
  return writePolygonPoints(doc, ctx, areaKind, id, local.map(([dx, dz]) => [(area.x || 0) + dx, (area.z || 0) + dz]));
}

// 把内置后院的地形与硬景观拷回当前布局草稿（挡土墙/台阶/栅栏/台地/中央小径一键找回）。
// 表面（surfaces）出现之前保存的自定义模板把中央台阶存成 id "stair-path" 的矩形禁植区：拷回内置表面后
// 把与表面同 id 的禁植区去掉，否则同一处会报两条「通行净空」、重命名也会改到禁植区。
export function resetTerrainCommand(doc, ctx) {
  const { builtin } = ctx;
  if (!builtin) return doc;
  return editTemplateCommand(doc, ctx, (next) => {
    next.terraces = cloneTemplate(builtin.terraces || []);
    next.structures = cloneTemplate(builtin.structures || []);
    next.surfaces = cloneTemplate(builtin.surfaces || []);
    const surfaceIds = new Set(next.surfaces.map((surface) => surface.id));
    next.exclusionAreas = (next.exclusionAreas || []).filter((area) => !surfaceIds.has(area.id));
    next.widthM = builtin.widthM;
    next.depthM = builtin.depthM;
  });
}

// —— 选择集 ——

// 撤销/删除/装载后校正选择：对象消失 → 清空；单株 index 超出 count → 退化为整组；
// 多边形顶点 vertexIndex 越界（或对象已不是多边形）→ 退化为整个区域。
export function reconcileSelection(selection, doc, savedTemplate) {
  if (!selection) return null;
  if (selection.kind === "plant") {
    const plant = findPlantGroup(doc.state, selection.id);
    if (!plant) return null;
    return Number.isInteger(selection.index) && selection.index >= plant.count ? { ...selection, index: null } : selection;
  }
  const item = findTemplateItem(doc.state.layout || savedTemplate, selection.kind, selection.id);
  if (!item) return null;
  if (Number.isInteger(selection.vertexIndex) && !(isPolygon(item) && selection.vertexIndex >= 0 && selection.vertexIndex < item.points.length)) {
    return { kind: selection.kind, id: selection.id };
  }
  return selection;
}

// 方向键/拖拽微调用：选中对象当前的中心坐标。
export function selectionPosition(selection, doc, ctx) {
  if (!selection) return null;
  if (selection.kind === "plant") {
    const plant = findPlantGroup(doc.state, selection.id);
    if (!plant) return null;
    if (Number.isInteger(selection.index)) {
      const specimen = resolveSpecimenPositions(ctx.template, plant, ctx.plantsById[plant.plantId]?.spacingM)[selection.index];
      return specimen ? { x: specimen.x, z: specimen.z } : null;
    }
    const [x, z] = plantCenter(plant);
    return { x, z };
  }
  const item = findTemplateItem(ctx.template, selection.kind, selection.id);
  if (!item) return null;
  // 选中的是多边形顶点：返回该顶点的绝对坐标
  if (Number.isInteger(selection.vertexIndex) && isPolygon(item)) {
    const point = areaPoints(item)[selection.vertexIndex];
    return point ? { x: point[0], z: point[1] } : null;
  }
  return { x: item.x, z: item.z };
}

// 撤销/删除/装载后校正整个选择集（单选 + extra）：每项各自经 reconcileSelection，消失的项剔除、去重；
// 主选中消失而 extra 还有项时，第一项升为主选中。返回 { selection, extra }。
export function reconcileSelectionSet({ selection, extra } = {}, doc, savedTemplate) {
  const primary = reconcileSelection(selection, doc, savedTemplate);
  const rest = dedupeSelectionItems((extra || []).map((item) => reconcileSelection(item, doc, savedTemplate)).filter(Boolean)).filter(
    (item) => !sameSelectionItem(item, primary)
  );
  if (!primary && rest.length > 0) return { selection: rest[0], extra: rest.slice(1) };
  return { selection: primary, extra: rest };
}

// —— 多选：群移 / 复制 / 对齐 / 等距 / 批量删除（F4） ——
// items 是选择项（{ kind, id, index? }，见 selectionSet.js）。模板项的改动合成一次 editTemplateCommand，
// 植物走既有的植物命令逐个串联；全部无变化时返回原 doc。

// 各种模板项所在的列表（床位 / 禁植区 / 表面沿用 AREA_LISTS）。
export const TEMPLATE_LISTS = { terrace: "terraces", structure: "structures", area: "plantableAreas", exclusion: "exclusionAreas", surface: "surfaces" };

// 组内下一个单株 id：`${groupId}-${max 序号 + 1}`（刷子 / 复制单株共用）。
export function nextSpecimenId(groupId, specimens) {
  let max = 0;
  for (const specimen of specimens || []) {
    const id = String(specimen?.id || "");
    if (!id.startsWith(`${groupId}-`)) continue;
    const ordinal = Number(id.slice(groupId.length + 1));
    if (Number.isInteger(ordinal) && ordinal > max) max = ordinal;
  }
  return `${groupId}-${Math.max(max, (specimens || []).length) + 1}`;
}

// 一组最多 48 株（与数量输入 / normalizePlantSpecimens 的封顶一致）。
export const MAX_SPECIMENS_PER_GROUP = 48;
// 刷子落株的最小间距系数：与本组既有单株的距离 < spacingM × 0.9 不落。
export const BRUSH_MIN_GAP_RATIO = 0.9;

// 植物刷（F5）：在 (x, z) 给组追加一株。以下情形返回原 doc（不入历史）：找不到组；点不在任何种植床内（areaContains）；
// 与本组既有单株的距离 < spacingM × 0.9（spacingM 缺省取物种档案，再缺省 0.5）；组已满 48 株。
// 新株 id = nextSpecimenId（`${groupId}-${max 序号 + 1}`），count = 株数 + 1，组中心不动（组中心只影响整组拖动的位移基准）。
export function appendSpecimenCommand(doc, ctx, groupId, x, z, options = {}) {
  const current = doc.state;
  const plant = findPlantGroup(current, groupId);
  if (!plant || !Number.isFinite(x) || !Number.isFinite(z)) return doc;
  const template = ctx?.template;
  if (!(template?.plantableAreas || []).some((area) => areaContains(area, x, z))) return doc;
  const profile = ctx?.plantsById?.[plant.plantId];
  const spacingM = Number.isFinite(options.spacingM) && options.spacingM > 0 ? options.spacingM : profile?.spacingM || 0.5;
  const specimens = resolveSpecimenPositions(template, plant, profile?.spacingM);
  if (specimens.length >= MAX_SPECIMENS_PER_GROUP) return doc;
  const point = clampPlantPosition(template, x, z);
  const minGap = spacingM * BRUSH_MIN_GAP_RATIO;
  if (specimens.some((specimen) => Math.hypot(specimen.x - point.x, specimen.z - point.z) < minGap)) return doc;
  const appended = [...specimens, { id: nextSpecimenId(groupId, specimens), x: point.x, z: point.z }];
  return withState(doc, {
    ...current,
    plants: current.plants.map((candidate) => (candidate === plant ? { ...plant, count: appended.length, specimens: appended } : candidate))
  });
}

function boundsOfPoints(points) {
  const { minX, minZ, maxX, maxZ } = polygonBounds(points);
  return { minX, minZ, maxX, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

// 选择项的水平轴对齐包围盒（AABB）：结构按旋转后的四角，床位 / 禁植区 / 表面按 areaFootprint（多边形 = 顶点包围盒），
// 台地按矩形，植物组 = 各株冠幅圆的并集，单株 = 该株冠幅圆。找不到返回 null。
export function selectionItemBounds(item, doc, ctx) {
  if (!item) return null;
  if (item.kind === "plant") {
    const plant = findPlantGroup(doc.state, item.id);
    if (!plant) return null;
    const profile = ctx.plantsById?.[plant.plantId];
    const radius = specimenFootprint(profile).radius;
    const specimens = resolveSpecimenPositions(ctx.template, plant, profile?.spacingM);
    let centers;
    if (Number.isInteger(item.index)) {
      const specimen = specimens[item.index];
      if (!specimen) return null;
      centers = [specimen];
    } else {
      centers = specimens.length > 0 ? specimens : [{ x: plantCenter(plant)[0], z: plantCenter(plant)[1] }];
    }
    const points = centers.flatMap((center) => [
      [center.x - radius, center.z - radius],
      [center.x + radius, center.z + radius]
    ]);
    return boundsOfPoints(points);
  }
  const target = findTemplateItem(ctx.template, item.kind, item.id);
  if (!target) return null;
  if (item.kind === "structure") return boundsOfPoints(rotatedRectCorners(target.x, target.z, target.width, target.depth, target.rotationDeg));
  if (item.kind === "terrace") return boundsOfPoints(rotatedRectCorners(target.x, target.z, target.width, target.depth, 0));
  const footprint = areaFootprint(target);
  return boundsOfPoints(rotatedRectCorners(footprint.x, footprint.z, footprint.width, footprint.depth, 0));
}

// 集合归一：整组项（plant, index=null）已在集合里时，同组的单株项被它吸收（整组移动 / 复制已经带上了每一株，
// 再按单株处理一次会移两次 / 复制两次）。removeItemsCommand 内部按 removedGroups 做同样的事。
export function absorbGroupSpecimens(items) {
  const set = dedupeSelectionItems(items);
  const groups = new Set(set.filter((item) => item.kind === "plant" && item.index === null).map((item) => item.id));
  if (groups.size === 0) return set;
  return set.filter((item) => !(item.kind === "plant" && Number.isInteger(item.index) && groups.has(item.id)));
}

// 把每一项平移到绝对目标位置：moves = [{ item, x, z }]。逐项夹紧（植物按花园边界、模板项 ±0.2m）。
// 先按 absorbGroupSpecimens 归一：整组与其单株同在集合时只移整组一次。
function translateItems(doc, ctx, moves) {
  let next = doc;
  const templateMoves = [];
  const kept = absorbGroupSpecimens(moves.map((move) => move?.item));
  const normalized = moves.filter((move) => kept.some((item) => sameSelectionItem(item, move?.item)));
  for (const move of normalized) {
    const { item } = move;
    if (!item || !Number.isFinite(move.x) || !Number.isFinite(move.z)) continue;
    if (item.kind === "plant") {
      const options = Number.isInteger(item.index) ? { specimenIndex: item.index } : { moveSpecimens: true };
      next = movePlantCommand(next, ctx, item.id, move.x, move.z, options);
    } else {
      templateMoves.push(move);
    }
  }
  if (templateMoves.length > 0) {
    next = editTemplateCommand(next, ctx, (draft) => {
      for (const move of templateMoves) {
        const target = findTemplateItem(draft, move.item.kind, move.item.id);
        if (!target) continue;
        const clamped = clampTemplateItemPosition(draft, move.x, move.z);
        target.x = roundTo(clamped.x, 0.01);
        target.z = roundTo(clamped.z, 0.01);
      }
    });
  }
  return next;
}

// 群移：items 带 startX / startZ（按下时的中心；缺省取当前中心），全部平移 (dx, dz)，逐项夹紧。
export function moveItemsCommand(doc, ctx, items, dx, dz) {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return doc;
  const moves = [];
  for (const raw of items || []) {
    const item = raw?.item || raw;
    const start = Number.isFinite(raw?.startX) && Number.isFinite(raw?.startZ) ? { x: raw.startX, z: raw.startZ } : selectionPosition(item, doc, ctx);
    if (!start) continue;
    moves.push({ item, x: start.x + dx, z: start.z + dz });
  }
  return translateItems(doc, ctx, moves);
}

// 对齐：mode = left | right | top | bottom | centerX | centerZ（上 = 北 = z−）。以选择集的总包围盒为基准；少于 2 项不动。
export function alignItemsCommand(doc, ctx, items, mode) {
  const entries = dedupeSelectionItems(items)
    .map((item) => ({ item, bounds: selectionItemBounds(item, doc, ctx), position: selectionPosition(item, doc, ctx) }))
    .filter((entry) => entry.bounds && entry.position);
  if (entries.length < 2) return doc;
  const union = {
    minX: Math.min(...entries.map((entry) => entry.bounds.minX)),
    maxX: Math.max(...entries.map((entry) => entry.bounds.maxX)),
    minZ: Math.min(...entries.map((entry) => entry.bounds.minZ)),
    maxZ: Math.max(...entries.map((entry) => entry.bounds.maxZ))
  };
  const unionCx = (union.minX + union.maxX) / 2;
  const unionCz = (union.minZ + union.maxZ) / 2;
  const moves = entries.map(({ item, bounds, position }) => {
    let dx = 0;
    let dz = 0;
    if (mode === "left") dx = union.minX - bounds.minX;
    else if (mode === "right") dx = union.maxX - bounds.maxX;
    else if (mode === "top") dz = union.minZ - bounds.minZ;
    else if (mode === "bottom") dz = union.maxZ - bounds.maxZ;
    else if (mode === "centerX") dx = unionCx - bounds.cx;
    else if (mode === "centerZ") dz = unionCz - bounds.cz;
    else return null;
    return { item, x: position.x + dx, z: position.z + dz };
  });
  if (moves.some((move) => move === null)) return doc;
  return translateItems(doc, ctx, moves);
}

// 等距分布：axis = "x" | "z"。按包围盒中心排序，两端不动，中间各项按相等间隙排布（间隙为负 —— 盒子本就重叠 —— 时退回中心等距）。
// 少于 3 项不动。
export function distributeItemsCommand(doc, ctx, items, axis) {
  if (axis !== "x" && axis !== "z") return doc;
  const min = axis === "x" ? "minX" : "minZ";
  const max = axis === "x" ? "maxX" : "maxZ";
  const center = axis === "x" ? "cx" : "cz";
  const entries = dedupeSelectionItems(items)
    .map((item) => ({ item, bounds: selectionItemBounds(item, doc, ctx), position: selectionPosition(item, doc, ctx) }))
    .filter((entry) => entry.bounds && entry.position)
    .sort((a, b) => a.bounds[center] - b.bounds[center]);
  if (entries.length < 3) return doc;
  const first = entries[0];
  const last = entries[entries.length - 1];
  const widths = entries.map((entry) => entry.bounds[max] - entry.bounds[min]);
  const span = last.bounds[max] - first.bounds[min];
  const gap = (span - widths.reduce((sum, width) => sum + width, 0)) / (entries.length - 1);
  const moves = [];
  if (gap >= 0) {
    let cursor = first.bounds[max] + gap;
    for (let index = 1; index < entries.length - 1; index += 1) {
      const entry = entries[index];
      const delta = cursor - entry.bounds[min];
      moves.push({ item: entry.item, x: entry.position.x + (axis === "x" ? delta : 0), z: entry.position.z + (axis === "z" ? delta : 0) });
      cursor += widths[index] + gap;
    }
  } else {
    const step = (last.bounds[center] - first.bounds[center]) / (entries.length - 1);
    for (let index = 1; index < entries.length - 1; index += 1) {
      const entry = entries[index];
      const delta = first.bounds[center] + step * index - entry.bounds[center];
      moves.push({ item: entry.item, x: entry.position.x + (axis === "x" ? delta : 0), z: entry.position.z + (axis === "z" ? delta : 0) });
    }
  }
  return translateItems(doc, ctx, moves);
}

// 复制：plan = [{ item, newId }]，副本整体偏移 offset（默认东南 0.5m）。
//   模板项：JSON 克隆、id = newId、名字加「副本」；床位连 zone（id = newId）一起克隆。
//   单株：追加到本组末尾（id = nextSpecimenId）；整组：同物种的新组（id = newId，缺省 nextPlantGroupId），单株 id `${newId}-${n}`。
export function duplicateItemsCommand(doc, ctx, plan, offset = { dx: 0.5, dz: 0.5 }) {
  const dx = Number.isFinite(offset?.dx) ? offset.dx : 0.5;
  const dz = Number.isFinite(offset?.dz) ? offset.dz : 0.5;
  const entries = (plan || []).filter((entry) => entry?.item?.kind && entry.item.id != null);
  if (entries.length === 0) return doc;
  let next = doc;
  const current = doc.state;
  let plants = current.plants;
  let plantsChanged = false;
  for (const { item, newId } of entries) {
    if (item.kind !== "plant") continue;
    const plant = plants.find((candidate) => plantGroupId(candidate) === item.id);
    if (!plant) continue;
    const profile = ctx.plantsById?.[plant.plantId];
    const specimens = resolveSpecimenPositions(ctx.template, plant, profile?.spacingM);
    if (Number.isInteger(item.index)) {
      const source = specimens[item.index];
      if (!source) continue;
      // 组满 48 株：不再追加副本（与 appendSpecimenCommand 同一上限）
      if (specimens.length >= MAX_SPECIMENS_PER_GROUP) continue;
      const moved = clampPlantPosition(ctx.template, source.x + dx, source.z + dz);
      const appended = [...specimens, { id: nextSpecimenId(item.id, specimens), x: moved.x, z: moved.z }];
      plants = plants.map((candidate) => (candidate === plant ? { ...plant, count: appended.length, specimens: appended } : candidate));
    } else {
      const groupId = newId || nextPlantGroupId({ plants }, plant.plantId);
      const [centerX, centerZ] = plantCenter(plant);
      const center = clampPlantPosition(ctx.template, centerX + dx, centerZ + dz);
      const copies = specimens.map((specimen, index) => {
        const moved = clampPlantPosition(ctx.template, specimen.x + dx, specimen.z + dz);
        return { id: `${groupId}-${index + 1}`, x: moved.x, z: moved.z };
      });
      plants = [...plants, { ...plant, id: groupId, x: center.x, z: center.z, count: copies.length, specimens: copies }];
    }
    plantsChanged = true;
  }
  if (plantsChanged) next = withState(next, { ...current, plants });
  const templateEntries = entries.filter((entry) => entry.item.kind !== "plant" && TEMPLATE_LISTS[entry.item.kind] && entry.newId);
  if (templateEntries.length > 0) {
    next = editTemplateCommand(next, ctx, (draft) => {
      for (const { item, newId } of templateEntries) {
        const list = TEMPLATE_LISTS[item.kind];
        const source = findTemplateItem(draft, item.kind, item.id);
        if (!source) continue;
        const copy = JSON.parse(JSON.stringify(source));
        copy.id = newId;
        const clamped = clampTemplateItemPosition(draft, (source.x || 0) + dx, (source.z || 0) + dz);
        copy.x = roundTo(clamped.x, 0.01);
        copy.z = roundTo(clamped.z, 0.01);
        copy.name = `${source.name || templateItemName(item.kind, source)}副本`;
        if (item.kind === "area") {
          copy.zoneId = newId;
          draft.zones = draft.zones || [];
          const zone = draft.zones.find((candidate) => candidate.id === (source.zoneId || source.id));
          draft.zones.push(
            zone
              ? { ...JSON.parse(JSON.stringify(zone)), id: newId, name: copy.name }
              : { id: newId, name: copy.name, light: "full-sun", water: "medium", ph: "neutral", constraints: [] }
          );
        }
        draft[list] = draft[list] || [];
        draft[list].push(copy);
      }
    });
  }
  return next;
}

// 批量删除：单株先删（同组按序号从大到小，属于被删整组的单株跳过），再删整组，模板项合成一次模板编辑（床位级联 zone）。
export function removeItemsCommand(doc, ctx, items) {
  const set = dedupeSelectionItems(items);
  if (set.length === 0) return doc;
  let next = doc;
  const removedGroups = new Set(set.filter((item) => item.kind === "plant" && item.index === null).map((item) => item.id));
  const specimensByGroup = new Map();
  for (const item of set) {
    if (item.kind !== "plant" || item.index === null || removedGroups.has(item.id)) continue;
    if (!specimensByGroup.has(item.id)) specimensByGroup.set(item.id, []);
    specimensByGroup.get(item.id).push(item.index);
  }
  for (const [groupId, indexes] of specimensByGroup) {
    for (const index of [...indexes].sort((a, b) => b - a)) next = removeSpecimenCommand(next, ctx, groupId, index);
  }
  for (const groupId of removedGroups) next = removePlantCommand(next, ctx, groupId);
  const templateItems = set.filter((item) => item.kind !== "plant" && TEMPLATE_LISTS[item.kind]);
  if (templateItems.length > 0) {
    next = editTemplateCommand(next, ctx, (draft) => {
      for (const item of templateItems) {
        const list = TEMPLATE_LISTS[item.kind];
        draft[list] = (draft[list] || []).filter((candidate) => candidate.id !== item.id);
      }
      const removedBeds = new Set(templateItems.filter((item) => item.kind === "area").map((item) => item.id));
      if (removedBeds.size > 0) {
        draft.zones = (draft.zones || []).filter((zone) => !removedBeds.has(zone.id) || (draft.plantableAreas || []).some((area) => area.zoneId === zone.id));
      }
    });
  }
  return next;
}
