import { findTemplateItem, templateSize } from "../geometry.js";
import { interactionStore, selectSnap, setGuides } from "./interactionStore.js";

// 吸附（纯函数 + 会话对象）：0.1m 网格、其他模板项的边 / 中心线、花园边界；引导线写入 interactionStore.guides。
//
// 规则（00-plan 裁决 5、01-editor-features-design §3.1）：
//   - 吸边不吸中心：矩形项把西北角（minX / minZ）吸到 0.1 网格再回推中心；圆吸中心；
//   - 边吸附优先于网格：被拖项的 min / max / center 三条线分别对候选（其他项 AABB 的 min / max / center
//     + 花园边界）取 |Δ| ≤ 0.15m 的最小者；每轴最多一条引导线；网格吸附不画引导线（网格本身可见）；
//   - 非 0 / 90 / 180 / 270° 的旋转结构只吸尺寸与中心；
//   - 植株仅平面模式吸中心到 0.1 网格，不出引导线；
//   - Alt 临时反转（prefs.enabled XOR modifiers.alt）；Shift 语义不动（整组拖 / 0.5m 微调）。
//
// useDragTool 只认 createSnapper 返回的 { move, edge, size, angle, end }（F2 的接缝）；本模块不改 useDragTool。
// 候选每帧重算（≈ 60 条线，无缓存开销也可忽略），拖拽中其他项的变化立即生效，也不存在过期缓存。
//
// 引导线形状：{ axis: "x" | "z", value, from, to, id, edge }
//   axis "x" = 竖直线 x = value，沿 z 从 from 到 to；axis "z" = 水平线 z = value，沿 x 从 from 到 to；
//   id / edge = 匹配到的候选（模板项 id 或 GARDEN_TARGET_ID；min / max / center）。

export const SNAP_GRID_M = 0.1;
// 平面网格的可见细格（Environment.PlanGrid cellSize），供标注 / 验证脚本引用；吸附本身用 SNAP_GRID_M。
export const SNAP_MAJOR_M = 0.5;
export const SNAP_EDGE_TOL_M = 0.15;
export const SNAP_ANGLE_DEG = 15;
// 花园边界候选的 id（引导线 / 测试用）。
export const GARDEN_TARGET_ID = "garden";
// 引导线在两端各外延的长度（米）。
export const GUIDE_MARGIN_M = 0.3;

const EPS = 1e-9;

// 去掉浮点尾巴（-1.0750000000000002 → -1.075），-0 归 0。
function clean(value) {
  return Number(value.toFixed(6)) || 0;
}

function roundToStep(value, step) {
  return clean(Math.round(value / step) * step);
}

// —— 私有几何助手 ——
// TODO(integrate): 用 geometry.areaPoints / polygonBounds（G）替换。points 是相对锚点 (x, z) 的偏移 [[dx, dz], …]。
function relativePolygonBounds(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of points || []) {
    const [dx, dz] = Array.isArray(point) ? point : [point?.x, point?.z];
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
    minX = Math.min(minX, dx);
    maxX = Math.max(maxX, dx);
    minZ = Math.min(minZ, dz);
    maxZ = Math.max(maxZ, dz);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minZ)) return null;
  return { minX, maxX, minZ, maxZ };
}

// TODO(integrate): 用 planSymbols.rotatedRectCorners（F1）替换。与 Structures.jsx 同一约定：rotation.y = −θ，
// 局部 (lx, lz) → 世界 c + lx·u + lz·v，u = (cos θ, sin θ)，v = (−sin θ, cos θ)。顺序 nw, ne, se, sw。
function rotatedRectCorners(x, z, width, depth, rotationDeg) {
  const theta = ((rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const hw = (width || 0) / 2;
  const hd = (depth || 0) / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ].map(([lx, lz]) => [x + lx * cos - lz * sin, z + lx * sin + lz * cos]);
}

// 0 / 90 / 180 / 270°（含负角）视为轴对齐：包围盒就是（可能交换宽深的）矩形，边吸附仍然有意义。
export function isAxisAligned(rotationDeg = 0) {
  const remainder = Math.abs(rotationDeg || 0) % 90;
  return remainder < 1e-6 || 90 - remainder < 1e-6;
}

// 项相对锚点 (x, z) 的范围：{ minDx, maxDx, minDz, maxDz, circle, radius, rotated }
//   矩形：±width/2、±depth/2；圆：±radius；多边形：相对点的包围盒；结构按 rotationDeg 取旋转角点的包围盒，
//   rotated = 非轴对齐（只吸尺寸与中心）。
export function itemExtent(kind, item) {
  if (!item) return null;
  if (item.shape === "circle") {
    const radius = Math.max(item.radius || 0, 0);
    return { minDx: -radius, maxDx: radius, minDz: -radius, maxDz: radius, circle: true, radius, rotated: false };
  }
  if (item.shape === "polygon") {
    const bounds = relativePolygonBounds(item.points);
    if (bounds) {
      return { minDx: bounds.minX, maxDx: bounds.maxX, minDz: bounds.minZ, maxDz: bounds.maxZ, circle: false, radius: 0, rotated: false };
    }
  }
  const width = item.width || 0;
  const depth = item.depth || 0;
  const rotationDeg = kind === "structure" ? item.rotationDeg || 0 : 0;
  if (rotationDeg) {
    const bounds = relativePolygonBounds(rotatedRectCorners(0, 0, width, depth, rotationDeg));
    return {
      minDx: clean(bounds.minX),
      maxDx: clean(bounds.maxX),
      minDz: clean(bounds.minZ),
      maxDz: clean(bounds.maxZ),
      circle: false,
      radius: 0,
      rotated: !isAxisAligned(rotationDeg)
    };
  }
  return { minDx: -width / 2, maxDx: width / 2, minDz: -depth / 2, maxDz: depth / 2, circle: false, radius: 0, rotated: false };
}

// 世界坐标包围盒 + 中心：{ minX, maxX, minZ, maxZ, cx, cz }；无效项返回 null。
export function itemAabb(kind, item) {
  const extent = itemExtent(kind, item);
  if (!extent || !Number.isFinite(item.x) || !Number.isFinite(item.z)) return null;
  return {
    minX: clean(item.x + extent.minDx),
    maxX: clean(item.x + extent.maxDx),
    minZ: clean(item.z + extent.minDz),
    maxZ: clean(item.z + extent.maxDz),
    cx: clean(item.x),
    cz: clean(item.z)
  };
}

const ITEM_LISTS = [
  ["structure", "structures"],
  ["terrace", "terraces"],
  ["area", "plantableAreas"],
  ["exclusion", "exclusionAreas"],
  ["surface", "surfaces"]
];

// TODO(integrate): G 给 geometry.findTemplateItem 加 "surface" 分支后删掉这里的兜底，直接用 findTemplateItem。
export function lookupTemplateItem(template, kind, id) {
  const found = findTemplateItem(template, kind, id);
  if (found) return found;
  if (kind === "surface") return (template?.surfaces || []).find((item) => item.id === id) || null;
  return null;
}

// 候选线：{ xs: [line], zs: [line] }，line = { value, id, kind, edge: "min" | "max" | "center", span: [lo, hi] }
//   xs 是 x = value 的竖直线（span 为来源项的 z 范围），zs 是 z = value 的水平线（span 为来源项的 x 范围）。
//   含花园边界（±widthM/2、±depthM/2 与中心线，id = GARDEN_TARGET_ID）；被拖项自身（excludeId）不入候选；
//   与花园同宽 / 同深的项（挡土墙、栅栏、整幅台地）在该轴上不拿花园边界当候选：不"自吸"，也不画整条边界引导线。
export function collectSnapTargets(template, { excludeId, excludeKind } = {}) {
  const xs = [];
  const zs = [];
  let excluded = null;
  const add = (kind, id, aabb, { skipX = false, skipZ = false } = {}) => {
    if (!skipX) {
      const span = [aabb.minZ, aabb.maxZ];
      xs.push(
        { value: aabb.minX, id, kind, edge: "min", span },
        { value: aabb.maxX, id, kind, edge: "max", span },
        { value: aabb.cx, id, kind, edge: "center", span }
      );
    }
    if (!skipZ) {
      const span = [aabb.minX, aabb.maxX];
      zs.push(
        { value: aabb.minZ, id, kind, edge: "min", span },
        { value: aabb.maxZ, id, kind, edge: "max", span },
        { value: aabb.cz, id, kind, edge: "center", span }
      );
    }
  };
  for (const [kind, key] of ITEM_LISTS) {
    for (const item of template?.[key] || []) {
      const aabb = itemAabb(kind, item);
      if (!aabb) continue;
      if (item.id === excludeId && (!excludeKind || kind === excludeKind)) {
        excluded = aabb;
        continue;
      }
      add(kind, item.id, aabb);
    }
  }
  const { widthM, depthM } = templateSize(template);
  const garden = { minX: -widthM / 2, maxX: widthM / 2, minZ: -depthM / 2, maxZ: depthM / 2, cx: 0, cz: 0 };
  const spansX = Boolean(excluded) && excluded.maxX - excluded.minX >= widthM - 1e-6;
  const spansZ = Boolean(excluded) && excluded.maxZ - excluded.minZ >= depthM - 1e-6;
  add("garden", GARDEN_TARGET_ID, garden, { skipX: spansX, skipZ: spansZ });
  return { xs, zs };
}

// 一个值对候选线取 |Δ| ≤ tol 的最近者：{ value, delta, matched }（无命中时 value 原样、matched = null）。
export function snapEdgeValue(value, candidates, tol = SNAP_EDGE_TOL_M) {
  let best = null;
  let bestDelta = 0;
  for (const candidate of candidates || []) {
    if (!Number.isFinite(candidate?.value)) continue;
    const delta = candidate.value - value;
    if (Math.abs(delta) > tol + EPS) continue;
    if (!best || Math.abs(delta) < Math.abs(bestDelta) - EPS) {
      best = candidate;
      bestDelta = delta;
    }
  }
  if (!best) return { value, delta: 0, matched: null };
  return { value: clean(best.value), delta: clean(bestDelta), matched: best };
}

// 命中候选后的引导线：覆盖来源项与被拖项在垂直方向上的并集，两端各外延 GUIDE_MARGIN_M。
export function guideFor(axis, matched, span) {
  const sourceSpan = Array.isArray(matched.span) ? matched.span : span;
  const from = Math.min(sourceSpan[0], span[0]) - GUIDE_MARGIN_M;
  const to = Math.max(sourceSpan[1], span[1]) + GUIDE_MARGIN_M;
  return { axis, value: clean(matched.value), from: clean(from), to: clean(to), id: matched.id ?? null, edge: matched.edge ?? null };
}

// 单轴：被拖项的 min / max / center 三条线先对候选吸边（取最小 |Δ|），否则 min 线（西 / 北边）吸网格。
function snapAxis({ center, minD, maxD, candidates, grid, edges, tol, gridStep }) {
  if (edges) {
    const lines = [
      { edge: "min", value: center + minD },
      { edge: "max", value: center + maxD },
      { edge: "center", value: center }
    ];
    let best = null;
    for (const line of lines) {
      const result = snapEdgeValue(line.value, candidates, tol);
      if (result.matched && (!best || Math.abs(result.delta) < Math.abs(best.delta) - EPS)) best = { ...result, line: line.edge };
    }
    if (best) return { value: clean(center + best.delta), matched: best.matched, line: best.line };
  }
  if (grid) {
    const min = center + minD;
    return { value: clean(center + (roundToStep(min, gridStep) - min)), matched: null, line: "min" };
  }
  return { value: clean(center), matched: null, line: null };
}

// 移动矩形 / 多边形项：halfSize = { w, d }（半宽 / 半深）或 extent（itemExtent 的相对范围，多边形可不对称）。
// 返回 { x, z, guides }；guides 每轴最多一条（只有吸到候选边时才有）。
export function snapMoveRect({ halfSize, extent, center, targets, grid = true, edges = true, tol = SNAP_EDGE_TOL_M, gridStep = SNAP_GRID_M }) {
  const ext = extent || {
    minDx: -(halfSize?.w || 0),
    maxDx: halfSize?.w || 0,
    minDz: -(halfSize?.d || 0),
    maxDz: halfSize?.d || 0
  };
  const x = snapAxis({ center: center.x, minD: ext.minDx, maxD: ext.maxDx, candidates: targets?.xs, grid, edges, tol, gridStep });
  const z = snapAxis({ center: center.z, minD: ext.minDz, maxD: ext.maxDz, candidates: targets?.zs, grid, edges, tol, gridStep });
  const guides = [];
  if (x.matched) guides.push(guideFor("x", x.matched, [z.value + ext.minDz, z.value + ext.maxDz]));
  if (z.matched) guides.push(guideFor("z", z.matched, [x.value + ext.minDx, x.value + ext.maxDx]));
  return { x: x.value, z: z.value, guides };
}

// 移动圆形项：圆吸中心——中心线对候选（其他项的边 / 中心线）吸附，否则中心吸网格。
export function snapMoveCircle({ radius = 0, center, targets, grid = true, edges = true, tol = SNAP_EDGE_TOL_M, gridStep = SNAP_GRID_M }) {
  const axis = (value, candidates) => {
    if (edges) {
      const result = snapEdgeValue(value, candidates, tol);
      if (result.matched) return { value: result.value, matched: result.matched };
    }
    return { value: grid ? roundToStep(value, gridStep) : clean(value), matched: null };
  };
  const x = axis(center.x, targets?.xs);
  const z = axis(center.z, targets?.zs);
  const guides = [];
  if (x.matched) guides.push(guideFor("x", x.matched, [z.value - radius, z.value + radius]));
  if (z.matched) guides.push(guideFor("z", z.matched, [x.value - radius, x.value + radius]));
  return { x: x.value, z: z.value, guides };
}

// 点吸网格（植株中心、旋转结构的中心）：其余字段（y 等）原样带回。
export function snapPoint(point, step = SNAP_GRID_M) {
  return { ...point, x: roundToStep(point.x, step), z: roundToStep(point.z, step) };
}

// 角度吸 step 的整数倍，归一到 [0, 360)。
export function snapAngle(deg, step = SNAP_ANGLE_DEG) {
  if (!Number.isFinite(deg)) return deg;
  const normalized = ((deg % 360) + 360) % 360;
  const snapped = Math.round(normalized / step) * step;
  return clean(((snapped % 360) + 360) % 360);
}

// 生效的吸附：偏好开关 XOR Alt（按住 Alt 临时反转）。prefs 缺省视为开。
export function effectiveSnap(prefs, modifiers) {
  const enabled = prefs?.enabled !== false;
  const on = enabled !== Boolean(modifiers?.alt ?? modifiers?.altKey);
  return { grid: on, edges: on };
}

// 拖拽会话的吸附器（useDragTool 的 snapper 接缝）。所有 ref 在调用时才读取（拖拽中模板每帧都换引用）。
//   templateRef  当前模板（含草稿）
//   stateRef     设计状态（保留：植株目标传入的 point 已是簇 / 单株中心，暂不需要）
//   viewRef      "orbit" | "front" | "top"；植株只在 "top" 吸附
//   getPrefs     () => { enabled }，缺省读 interactionStore.snap
// 返回：
//   move(target, point, modifiers)        → { x, z, ...point }（未吸附时原样返回同一对象）
//   edge(target, axis, value, modifiers)  → 手柄运动边（"x" | "z" 轴上的世界坐标）吸候选边或网格
//   size(value, modifiers)                → 尺寸 / 半径吸 0.1
//   angle(deg, modifiers)                 → 旋转吸 15°
//   end()                                 → 清空引导线（每个手势结束时调用）
export function createSnapper({ templateRef, stateRef, viewRef, getPrefs } = {}) {
  const prefs = typeof getPrefs === "function" ? getPrefs : () => selectSnap(interactionStore.getState());
  const template = () => templateRef?.current;
  const isPlan = () => viewRef?.current === "top";
  void stateRef;

  function resolve(target) {
    const kind = target.kind === "handle" ? target.itemKind : target.kind;
    const item = lookupTemplateItem(template(), kind, target.id);
    return { kind, item, extent: itemExtent(kind, item) };
  }

  function candidates(kind, id) {
    return collectSnapTargets(template(), { excludeId: id, excludeKind: kind });
  }

  function move(target, point, modifiers) {
    if (!target || !point) return point;
    const { grid, edges } = effectiveSnap(prefs(), modifiers);
    if (!grid && !edges) {
      setGuides([]);
      return point;
    }
    if (target.kind === "plant") {
      setGuides([]);
      return isPlan() ? snapPoint(point, SNAP_GRID_M) : point;
    }
    const { kind, extent } = resolve(target);
    if (!extent) {
      setGuides([]);
      return point;
    }
    let result;
    if (extent.rotated) {
      result = { ...(grid ? snapPoint(point, SNAP_GRID_M) : point), guides: [] };
    } else if (extent.circle) {
      result = snapMoveCircle({ radius: extent.radius, center: point, targets: candidates(kind, target.id), grid, edges });
    } else {
      result = snapMoveRect({ extent, center: point, targets: candidates(kind, target.id), grid, edges });
    }
    setGuides(result.guides);
    return { ...point, x: result.x, z: result.z };
  }

  function edge(target, axis, value, modifiers) {
    if (!target || !Number.isFinite(value)) return value;
    const { grid, edges } = effectiveSnap(prefs(), modifiers);
    if (!grid && !edges) {
      setGuides([]);
      return value;
    }
    const { kind, item, extent } = resolve(target);
    if (edges && item && extent && !extent.rotated) {
      const targets = candidates(kind, target.id);
      const result = snapEdgeValue(value, axis === "x" ? targets.xs : targets.zs);
      if (result.matched) {
        const span = axis === "x" ? [item.z + extent.minDz, item.z + extent.maxDz] : [item.x + extent.minDx, item.x + extent.maxDx];
        setGuides([guideFor(axis, result.matched, span)]);
        return result.value;
      }
    }
    setGuides([]);
    return grid ? roundToStep(value, SNAP_GRID_M) : value;
  }

  function size(value, modifiers) {
    if (!Number.isFinite(value)) return value;
    return effectiveSnap(prefs(), modifiers).grid ? roundToStep(value, SNAP_GRID_M) : value;
  }

  function angle(deg, modifiers) {
    if (!Number.isFinite(deg)) return deg;
    return effectiveSnap(prefs(), modifiers).grid ? snapAngle(deg, SNAP_ANGLE_DEG) : deg;
  }

  function end() {
    setGuides([]);
  }

  return { move, edge, size, angle, end };
}
