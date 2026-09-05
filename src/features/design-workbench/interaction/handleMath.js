import { BED_SLAB_HEIGHT, findTemplateItem, groundYAt, roundTo, structureBaseY } from "../geometry.js";

// 缩放 / 旋转手柄的数学（纯函数，jsdom 可测）。
//
// 几何约定与 Structures.jsx 一致：结构渲染 rotation.y = −θ（θ = rotationDeg），
// 局部 (lx, lz) → 世界 P = c + lx·u + lz·v，u = (cos θ, sin θ)，v = (−sin θ, cos θ)；
// 床位 / 禁植区 / 表面 / 台地 θ = 0。局部 +X = 东、+Z = 南（屏幕下方，与世界一致）。
//
// 缩放：按下时快照（c0 / w0 / d0 / r0 / θ0 + 抓取偏移），每帧从快照重算 → 幂等、对边固定：
//   含 +X 的手柄 w' = hw0 + q.x，含 −X 的 w' = hw0 − q.x，中心沿 u 移动 ±(w' − w0)/2，
//   固定边的世界坐标恒等于 c0 ∓ hw0·u（Z 轴同理）。圆：r' = |H − c0| + ro。
// 旋转：手柄方向是局部 −Z 的世界方向 −v = (sin θ, −cos θ)，令其指向指针 → φ = atan2(dx, −dz)，
//   θ' = norm360(θ0 + (φ − φ0))。台阶不给旋转手柄。
// 指针 → 局部坐标不走地形求解，而是与手柄所在水平面求交（rayPlaneY），跨台地不会不连续。
//
// 取整：尺寸自由拖动按 0.01 m（模板里有 0.38 / 0.15 这类尺寸，按下不动不能产生幻影变化），
// 旋转按 1°；吸附回调（F3 的 snapper）给出的值原样采用；中心只清理浮点尾数（1e-4），
// 这样固定边在轴对齐的情况下严格不动。缩放期间不做 clampTemplateItemPosition。

export const HANDLE_KINDS = ["n", "ne", "e", "se", "s", "sw", "w", "nw", "rotate", "radius"];
// 像素尺寸（半径）：可见手柄、命中圆、旋转手柄离局部北边的距离。
export const HANDLE_PX = { edge: 6, corner: 7, rotate: 7, hit: 12, rotateOffset: 28 };
// 最小尺寸（与选中卡一致）。
export const MIN_SIZES = {
  structure: { width: 0.2, depth: 0.1 },
  terrace: { width: 0.5, depth: 0.5 },
  area: { width: 0.2, depth: 0.2, radius: 0.2 },
  exclusion: { width: 0.2, depth: 0.2, radius: 0.2 },
  surface: { width: 0.2, depth: 0.2, radius: 0.2 }
};
export const SIZE_STEP_M = 0.01;
export const ANGLE_STEP_DEG = 1;

// 矩形手柄的局部方向：[handle, sx, sz]，sx / sz ∈ {−1, 0, 1}。
const RECT_HANDLES = [
  ["n", 0, -1],
  ["ne", 1, -1],
  ["e", 1, 0],
  ["se", 1, 1],
  ["s", 0, 1],
  ["sw", -1, 1],
  ["w", -1, 0],
  ["nw", -1, -1]
];
const HANDLE_AXES = Object.fromEntries(RECT_HANDLES.map(([handle, sx, sz]) => [handle, { x: sx, z: sz }]));
// 手柄方向在 (x, z) 平面里的角度（从 +x 向 +z 量，+z = 屏幕下方）。
const HANDLE_ANGLES = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315, radius: 0 };
const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];

// 清理浮点尾数（1e-4），−0 归一为 0。
function clean(value) {
  return Number(value.toFixed(4)) || 0;
}

export function norm360(deg) {
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped >= 360 ? 0 : wrapped || 0;
}

// 手柄目标的模板项。TODO(integrate): geometry.findTemplateItem 认识 "surface" 后删掉这里的 surfaces 兜底。
export function findHandleTarget(template, kind, id) {
  const item = findTemplateItem(template, kind, id);
  if (item) return item;
  if (kind === "surface") return (template?.surfaces || []).find((candidate) => candidate.id === id) || null;
  return null;
}

export function isRotatable(kind, item) {
  return kind === "structure" && item?.kind !== "stairs";
}

// 模板项的局部坐标系。
export function itemFrame(item) {
  const thetaDeg = Number.isFinite(item?.rotationDeg) ? item.rotationDeg : 0;
  const theta = (thetaDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const circle = item?.shape === "circle";
  const r = circle ? Math.max(item.radius || 0, 0) : 0;
  return {
    cx: Number.isFinite(item?.x) ? item.x : 0,
    cz: Number.isFinite(item?.z) ? item.z : 0,
    thetaDeg,
    theta,
    u: { x: cos, z: sin },
    v: { x: -sin, z: cos },
    hw: circle ? r : Math.max(item?.width || 0, 0) / 2,
    hd: circle ? r : Math.max(item?.depth || 0, 0) / 2,
    r,
    circle
  };
}

export function toLocal(frame, x, z) {
  const dx = x - frame.cx;
  const dz = z - frame.cz;
  return { lx: dx * frame.u.x + dz * frame.u.z, lz: dx * frame.v.x + dz * frame.v.z };
}

export function toWorld(frame, lx, lz) {
  return { x: frame.cx + lx * frame.u.x + lz * frame.v.x, z: frame.cz + lx * frame.u.z + lz * frame.v.z };
}

// 手柄的光标：手柄方向角 + 项的旋转角，按 45° 分成四档。resizeCursorFor("e", 90) === "ns-resize"。
export function resizeCursorFor(handle, rotationDeg = 0) {
  if (handle === "rotate") return "grab";
  const base = HANDLE_ANGLES[handle];
  if (base === undefined) return "grab";
  const angle = norm360(base + (Number.isFinite(rotationDeg) ? rotationDeg : 0)) % 180;
  return RESIZE_CURSORS[Math.round(angle / 45) % 4];
}

// 手柄锚点：局部坐标 + 世界坐标 + 光标。矩形 8 个（+ 可旋转结构的 rotate，在局部北边外 rotateOffset 像素，
// mPerPx = 该处 1 像素对应的米数），圆形只有 radius（局部 +X 处）。
export function handleAnchors(item, kind, mPerPx = 0) {
  const frame = itemFrame(item);
  const anchor = (handle, lx, lz, cursor) => ({ handle, lx, lz, ...toWorld(frame, lx, lz), cursor });
  if (frame.circle) return [anchor("radius", frame.r, 0, resizeCursorFor("radius", frame.thetaDeg))];
  const anchors = RECT_HANDLES.map(([handle, sx, sz]) => anchor(handle, sx * frame.hw, sz * frame.hd, resizeCursorFor(handle, frame.thetaDeg)));
  if (isRotatable(kind, item)) {
    anchors.push(anchor("rotate", 0, -frame.hd - HANDLE_PX.rotateOffset * Math.max(mPerPx || 0, 0), "grab"));
  }
  return anchors;
}

// 手柄所在的水平面高度：项顶面之上一点，压过项自身的 onPointerDown。
export function handleTopY(template, kind, item) {
  if (!item) return 0;
  if (kind === "terrace") return (item.elevation || 0) + 0.03;
  if (kind === "structure") return structureBaseY(template, item) + Math.max(item.height || 0, 0) + 0.03;
  const ground = groundYAt(template, item.x, item.z);
  if (kind === "area") return ground + BED_SLAB_HEIGHT + 0.02;
  if (kind === "exclusion") return ground + 0.08;
  return ground + 0.05;
}

// 射线 ∩ 水平面 y：射线用 [x, y, z] 数组（与 cameraRay.js 一致）。朝天 / 平行 / 交点在背后返回 null。
export function rayPlaneY(origin, direction, y) {
  const oy = origin?.[1];
  const dy = direction?.[1];
  if (!Number.isFinite(oy) || !Number.isFinite(dy) || !Number.isFinite(y) || Math.abs(dy) < 1e-9) return null;
  const t = (y - oy) / dy;
  if (t < 0) return null;
  return { x: origin[0] + direction[0] * t, y, z: origin[2] + direction[2] * t, t };
}

// 指针相对中心的方位角（度）：局部 −Z 方向指向指针时的 θ。指针落在中心上返回 null。
function pointerAngle(frame, point) {
  const dx = point.x - frame.cx;
  const dz = point.z - frame.cz;
  if (Math.hypot(dx, dz) < 1e-9) return null;
  return (Math.atan2(dx, -dz) * 180) / Math.PI;
}

// 按下时的快照。hit 是按下点在手柄水平面上的坐标（缺省用手柄锚点 → 抓取偏移为 0），y 是水平面高度。
export function beginHandleDrag({ item, kind, handle, hit, y }) {
  const frame = itemFrame(item);
  const min = MIN_SIZES[kind] || MIN_SIZES.area;
  const anchor = handleAnchors(item, kind, 0).find((candidate) => candidate.handle === handle) || { lx: 0, lz: 0 };
  const point = hit && Number.isFinite(hit.x) && Number.isFinite(hit.z) ? { x: hit.x, z: hit.z } : toWorld(frame, anchor.lx, anchor.lz);
  const local = toLocal(frame, point.x, point.z);
  const phi0 = pointerAngle(frame, point);
  return {
    kind,
    handle,
    y: Number.isFinite(y) ? y : Number.isFinite(hit?.y) ? hit.y : 0,
    frame,
    c0: { x: frame.cx, z: frame.cz },
    w0: frame.hw * 2,
    d0: frame.hd * 2,
    r0: frame.r,
    theta0: frame.thetaDeg,
    press: point,
    grab: { lx: anchor.lx - local.lx, lz: anchor.lz - local.lz, r: frame.r - Math.hypot(point.x - frame.cx, point.z - frame.cz) },
    phi0: phi0 == null ? frame.thetaDeg : phi0,
    min
  };
}

// 局部轴在世界里是否轴对齐：是则返回该轴的世界线（axis / origin / scale），否则 null（旋转过的结构）。
function worldLineOf(frame, axisKey) {
  const dir = axisKey === "x" ? frame.u : frame.v;
  if (Math.abs(Math.abs(dir.x) - 1) < 1e-6) return { axis: "x", origin: frame.cx, scale: Math.sign(dir.x) };
  if (Math.abs(Math.abs(dir.z) - 1) < 1e-6) return { axis: "z", origin: frame.cz, scale: Math.sign(dir.z) };
  return null;
}

// 一条轴上的新尺寸：运动边 q（局部坐标，已含抓取偏移），对边固定。轴对齐时运动边走 snapEdge（世界坐标），
// 旋转过的结构走 snapSize；没有吸附时按 0.01 取整；再夹到最小尺寸。返回尺寸与中心沿该轴的位移。
function resolveExtent({ frame, axisKey, sign, q, half0, size0, minSize, snapEdge, snapSize }) {
  let edge = q;
  let snapped = false;
  const line = worldLineOf(frame, axisKey);
  if (line && typeof snapEdge === "function") {
    const value = line.origin + edge * line.scale;
    const result = snapEdge(line.axis, value);
    if (Number.isFinite(result) && result !== value) {
      edge = (result - line.origin) / line.scale;
      snapped = true;
    }
  }
  let size = sign > 0 ? half0 + edge : half0 - edge;
  if (!line && typeof snapSize === "function") {
    const result = snapSize(size);
    if (Number.isFinite(result) && result !== size) {
      size = result;
      snapped = true;
    }
  }
  if (!snapped) size = roundTo(size, SIZE_STEP_M);
  size = clean(Math.max(size, minSize || 0));
  return { size, shift: (sign * (size - size0)) / 2 };
}

function rectPatch(state, hit, { snapEdge, snapSize }) {
  const axes = HANDLE_AXES[state.handle];
  if (!axes) return null;
  const { frame, grab, min } = state;
  const local = toLocal(frame, hit.x, hit.z);
  const q = { x: local.lx + grab.lx, z: local.lz + grab.lz };
  let width = state.w0;
  let depth = state.d0;
  let sx = 0;
  let sz = 0;
  if (axes.x) {
    const extent = resolveExtent({ frame, axisKey: "x", sign: axes.x, q: q.x, half0: state.w0 / 2, size0: state.w0, minSize: min.width, snapEdge, snapSize });
    width = extent.size;
    sx = extent.shift;
  }
  if (axes.z) {
    const extent = resolveExtent({ frame, axisKey: "z", sign: axes.z, q: q.z, half0: state.d0 / 2, size0: state.d0, minSize: min.depth, snapEdge, snapSize });
    depth = extent.size;
    sz = extent.shift;
  }
  const center = toWorld(frame, sx, sz);
  const patch = { x: clean(center.x), z: clean(center.z) };
  if (axes.x) patch.width = width;
  if (axes.z) patch.depth = depth;
  return patch;
}

function radiusPatch(state, hit, { snapSize }) {
  let radius = Math.hypot(hit.x - state.c0.x, hit.z - state.c0.z) + state.grab.r;
  let snapped = false;
  if (typeof snapSize === "function") {
    const result = snapSize(radius);
    if (Number.isFinite(result) && result !== radius) {
      radius = result;
      snapped = true;
    }
  }
  if (!snapped) radius = roundTo(radius, SIZE_STEP_M);
  return { radius: clean(Math.max(radius, state.min.radius ?? 0.2)) };
}

function rotationPatch(state, hit, { snapAngle }) {
  const phi = pointerAngle(state.frame, hit);
  if (phi == null) return null;
  let theta = norm360(state.theta0 + (phi - state.phi0));
  let snapped = false;
  if (typeof snapAngle === "function") {
    const result = snapAngle(theta);
    if (Number.isFinite(result) && result !== theta) {
      theta = norm360(result);
      snapped = true;
    }
  }
  if (!snapped) theta = norm360(Math.round(theta / ANGLE_STEP_DEG) * ANGLE_STEP_DEG);
  return { rotationDeg: clean(theta) };
}

// 每帧：从按下快照 + 当前平面交点算出模板项补丁（updateTemplateItem 直接可用）。
//   snapEdge(axis, worldValue) → 吸附后的世界坐标（轴对齐项的运动边）
//   snapSize(value) → 吸附后的长度（旋转过的结构、圆半径）
//   snapAngle(deg) → 吸附后的角度
// 指针落在中心上（旋转无方向）返回 null。
export function resizeFromPointer(handleState, hit, snaps = {}) {
  if (!handleState || !hit || !Number.isFinite(hit.x) || !Number.isFinite(hit.z)) return null;
  const options = snaps || {};
  if (handleState.handle === "rotate") return rotationPatch(handleState, hit, options);
  if (handleState.handle === "radius") return radiusPatch(handleState, hit, options);
  return rectPatch(handleState, hit, options);
}
