import { groundYAt, templateSize } from "../geometry.js";

// 指针射线 ∩ 分段地面 的解析求解（纯函数，不依赖 three）。
//
// 地形定义就是 groundYAt：草坪 y=0，台地把矩形区域抬到 elevation。
// 射线与每个候选标高平面求交，只接受「交点处 groundYAt 恰好等于该标高」的交点；
// 台地竖直侧面用 slab 法兜底，返回墙顶边缘点；取距离最近者。
// 射线用 [x, y, z] 数组表示，jsdom 单测可以手写，正交相机的平行射线零改动。

export const GROUND_EPSILON = 1e-6;

// 去重升序的地面标高集合：{0} ∪ 台地标高（可排除正在被拖的台地）。
export function groundElevations(template, { excludeTerraceId } = {}) {
  const elevations = new Set([0]);
  for (const terrace of template?.terraces || []) {
    if (excludeTerraceId != null && terrace.id === excludeTerraceId) continue;
    elevations.add(terrace.elevation || 0);
  }
  return [...elevations].sort((a, b) => a - b);
}

// 台地实体盒（与 Terrain 渲染的 boxGeometry 一致）：y ∈ [0, elevation]。
export function terraceBox(terrace) {
  const halfWidth = (terrace.width || 0) / 2;
  const halfDepth = (terrace.depth || 0) / 2;
  return {
    minX: terrace.x - halfWidth,
    maxX: terrace.x + halfWidth,
    minY: 0,
    maxY: Math.max(terrace.elevation || 0, 0),
    minZ: terrace.z - halfDepth,
    maxZ: terrace.z + halfDepth
  };
}

const AXES = [
  ["minX", "maxX", 0],
  ["minY", "maxY", 1],
  ["minZ", "maxZ", 2]
];

// slab 法：射线进入 AABB 的参数 t、进入面法线与进入点。
// 不相交、射线起点已在盒内（没有进入面）或盒子完全在射线背后时返回 null。
export function intersectRayBox(origin, direction, box) {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let enterAxis = -1;
  let enterSign = 0;
  for (const [minKey, maxKey, axis] of AXES) {
    const o = origin[axis];
    const d = direction[axis];
    const min = box[minKey];
    const max = box[maxKey];
    if (Math.abs(d) < 1e-12) {
      if (o < min || o > max) return null;
      continue;
    }
    let tNear = (min - o) / d;
    let tFar = (max - o) / d;
    let sign = -1;
    if (tNear > tFar) {
      [tNear, tFar] = [tFar, tNear];
      sign = 1;
    }
    if (tNear > tEnter) {
      tEnter = tNear;
      enterAxis = axis;
      enterSign = sign;
    }
    if (tFar < tExit) tExit = tFar;
    if (tEnter > tExit) return null;
  }
  if (enterAxis < 0 || tExit < 0 || tEnter < 0) return null;
  const normal = [0, 0, 0];
  normal[enterAxis] = enterSign;
  return {
    t: tEnter,
    normal,
    point: [origin[0] + direction[0] * tEnter, origin[1] + direction[1] * tEnter, origin[2] + direction[2] * tEnter]
  };
}

function terrainView(template, excludeTerraceId) {
  if (excludeTerraceId == null || !template?.terraces?.length) return template || {};
  return { ...template, terraces: template.terraces.filter((terrace) => terrace.id !== excludeTerraceId) };
}

export function defaultMaxDistance(template) {
  const { widthM, depthM } = templateSize(template);
  // 正交俯视相机的射线原点在 y≈60，上限必须容得下。
  return Math.max(4 * Math.max(widthM, depthM), 120);
}

// 主函数：指针射线与分段地面的最近交点。
//   excludeTerraceId  拖台地时传自身 id，在「没有这块台地」的地形上求解，杜绝反馈环
//   maxDistance       超过则视为无命中（相机贴地、射线近水平时让拖拽粘住上一点）
//   grabHeight        抓取点离物体基座的高度：等价于把整个地形抬高 grabHeight 再求交，
//                     这样抓花头拖动时花头（而不是根部）始终在指针下，跨标高也精确成立
// 返回 { x, z, y, t, surface: "top" | "wall", terraceId? } 或 null。
export function groundHitAlongRay(template, origin, direction, options = {}) {
  const { excludeTerraceId, grabHeight = 0 } = options;
  const maxDistance = options.maxDistance ?? defaultMaxDistance(template);
  const terrain = terrainView(template, excludeTerraceId);
  const lift = Number.isFinite(grabHeight) ? Math.max(grabHeight, 0) : 0;
  const o = [origin[0], origin[1] - lift, origin[2]];
  const d = direction;
  let best = null;

  const consider = (candidate) => {
    if (candidate.t < 0 || candidate.t > maxDistance) return;
    if (!best || candidate.t < best.t) best = candidate;
  };

  // 1. 标高平面候选：只接受交点处 groundYAt 恰好等于该标高的交点。
  if (Math.abs(d[1]) >= 1e-9) {
    for (const elevation of groundElevations(terrain)) {
      const t = (elevation - o[1]) / d[1];
      if (t < 0) continue;
      const x = o[0] + d[0] * t;
      const z = o[2] + d[2] * t;
      if (Math.abs(groundYAt(terrain, x, z) - elevation) < GROUND_EPSILON) {
        consider({ t, x, z, y: elevation, surface: "top" });
      }
    }
  }

  // 2. 竖直侧面兜底：射线打在台地侧壁上时返回墙顶边缘点，指针滑过墙面时 (x,z) 连续。
  for (const terrace of terrain.terraces || []) {
    if (!(terrace.elevation > 0)) continue;
    const hit = intersectRayBox(o, d, terraceBox(terrace));
    if (!hit || hit.normal[1] !== 0) continue;
    const [x, , z] = hit.point;
    // 沿法线向内推一丁点再查标高，避免浮点误差让边界点落在足迹外。
    const y = groundYAt(terrain, x - hit.normal[0] * 1e-7, z - hit.normal[2] * 1e-7);
    consider({ t: hit.t, x, z, y, surface: "wall", terraceId: terrace.id });
  }

  return best;
}

// 屏幕像素 → NDC（rect 来自 gl.domElement.getBoundingClientRect()）。
export function clientToNdc(clientX, clientY, rect) {
  const width = rect.width || 1;
  const height = rect.height || 1;
  return {
    x: ((clientX - rect.left) / width) * 2 - 1,
    y: -((clientY - rect.top) / height) * 2 + 1
  };
}
