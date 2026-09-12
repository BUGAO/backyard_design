// 体型模板 → 部件实例（纯函数）。
//
// 一株植物 = 若干部件（leaf / bloom / stem / trunk / disc），每个部件是一组实例 { position, rotation, scale, shade, bend }：
//   - position 米制局部坐标（株心在原点、地面 y=0）；rotation 是 YXZ 顺序的欧拉角（先绕 Z 再绕 X 最后绕 Y），
//     这样整株的水平转角只需加到 rotation[1] 上；scale 是卡的宽高（米）或茎的半径 / 长度；
//   - shade 是明暗抖动系数（写入 instanceColor）；bend 是法线弯向的世界方向（写入实例属性 aBend）。
// 卡（card）几何是 1×1 的平面：anchor "center" 以卡心为原点，"base" 以底边中点为原点（叶片从基点长出）。
// 茎（stem）几何是底在 y=0、高 1 的细圆柱，scale = [半径, 长度, 半径]。
// 树干（trunk）由 trunk() 描述的线段列表经 buildTrunkGeometry 合并成一份几何，每株一个实例。
//
// 全部生成器只依赖传入的 random（确定性：同一 seed 同一结果），不碰 three 的渲染对象；
// 只有 buildTrunkGeometry 创建 BufferGeometry（jsdom / node 里也能跑）。
// 每株实例总数受 INSTANCE_BUDGET 约束（parts.test 锁定）。

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { clamp, createRandom, hashSeed } from "./painters/common.js";
import { normalizeRecipe } from "./recipes/index.js";

export const MIN_HEIGHT_M = 0.15;
export const MIN_SPREAD_M = 0.15;
// 每株各部件实例数之和的上限（按目录 type）
export const INSTANCE_BUDGET = { tree: 460, shrub: 320, climber: 300, perennial: 200, grass: 160, bulb: 90, groundcover: 160 };
export const PART_NAMES = ["leaf", "bloom", "stem", "trunk", "disc"];
// 远距离 LOD 生效的相机距离（米）
export const LOD_FAR_M = 22;

const TAU = Math.PI * 2;
const UP = [0, 1, 0];

export function specimenDims(profile) {
  return {
    height: Math.max(Number(profile?.matureHeightM) || 0.5, MIN_HEIGHT_M),
    spread: Math.max(Number(profile?.matureSpreadM) || 0.5, MIN_SPREAD_M)
  };
}

// —— 向量小工具 ——

function length3(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

export function normalize(v) {
  const len = length3(v);
  return len > 1e-9 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 1, 0];
}

export function add3(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function scale3(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function mixDir(a, b, t) {
  return normalize([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

export function jitterDir(random, n, amount) {
  if (!amount) return n;
  return normalize([n[0] + (random() - 0.5) * 2 * amount, n[1] + (random() - 0.5) * 2 * amount, n[2] + (random() - 0.5) * 2 * amount]);
}

export function rotateY(v, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

export function between(random, min, max) {
  return min + (max - min) * random();
}

export function rangeInt(random, range) {
  const [min, max] = Array.isArray(range) ? range : [range, range];
  const lo = Math.max(0, Math.round(Math.min(min, max)));
  const hi = Math.max(lo, Math.round(Math.max(min, max)));
  return lo + Math.floor(random() * (hi - lo + 1));
}

// 让卡的法线（局部 +Z）指向 n：YXZ 欧拉角 [pitch, yaw, roll]
export function faceRotation(n, roll = 0) {
  const [x, y, z] = normalize(n);
  return [-Math.asin(clamp(y, -1, 1)), Math.atan2(x, z), roll];
}

function instance(position, rotation, scale, shade, bend) {
  return { position, rotation, scale, shade, bend };
}

// 椭球（rx, ry, rz，中心 (0, cy, 0)）上按方向 dir 的外法线
function ellipsoidNormal(dir, rx, ry, rz) {
  return normalize([dir[0] / rx, dir[1] / ry, dir[2] / rz]);
}

// 球面均匀方向；upper 只取上半球（cosPhi ≥ minY），lower 只取下半球
function sampleDirection(random, { upper = false, lower = false, minY = 0.05 } = {}) {
  const theta = random() * TAU;
  let cosPhi = 1 - 2 * random();
  if (upper) cosPhi = minY + random() * (1 - minY);
  if (lower) cosPhi = -minY - random() * (1 - minY);
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
  return [Math.cos(theta) * sinPhi, cosPhi, Math.sin(theta) * sinPhi];
}

// —— 生成器 ——

// 树冠 / 灌木叶卡：在椭球体内散布 count 张卡（bias 越大越贴近表面），卡面朝外并带随机抖动；
// upMix 把法线拉向上方（层叠树冠），pitchDown 拉向下方（拱枝下垂）。底部的卡更暗、顶部更亮。
export function canopyCards({
  random,
  count,
  size,
  rx,
  ry,
  rz = rx,
  cy,
  bias = 0.55,
  upper = false,
  lower = false,
  minY = 0.05,
  faceJitter = 0.5,
  upMix = 0,
  pitchDown = 0,
  sizeJitter = 0.35,
  shade = [0.8, 1.12],
  anchor = "center"
}) {
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const dir = sampleDirection(random, { upper, lower, minY });
    const r = bias + (1 - bias) * Math.cbrt(random());
    const position = [dir[0] * rx * r, cy + dir[1] * ry * r, dir[2] * rz * r];
    let normal = ellipsoidNormal(dir, rx, ry, rz);
    if (upMix) normal = mixDir(normal, UP, upMix);
    if (pitchDown) normal = mixDir(normal, [0, -1, 0], pitchDown);
    normal = jitterDir(random, normal, faceJitter);
    const s = size * (1 - sizeJitter / 2 + random() * sizeJitter);
    const heightT = clamp((position[1] - (cy - ry)) / (2 * ry || 1), 0, 1);
    const tone = between(random, shade[0], shade[1]) * (0.86 + 0.28 * heightT);
    const cardPosition = anchor === "base" ? add3(position, [0, -s * 0.5, 0]) : position;
    out.push(instance(cardPosition, faceRotation(normal, (random() - 0.5) * 0.9), [s, s, 1], tone, normal));
  }
  return out;
}

// 叶片从基盘长出（草叶 / 剑叶 / 叶丛 / 球根叶）：底边锚定的竖卡，向外倾斜 lean 弧度，朝向径向
export function bladeCards({
  random,
  count,
  size,
  baseRadius,
  lean = [0.3, 0.8],
  yawJitter = 0.5,
  evenYaw = true,
  fan = null,
  sizeJitter = 0.3,
  shade = [0.85, 1.12],
  y = 0.01
}) {
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const s = size * (1 - sizeJitter / 2 + random() * sizeJitter);
    let position;
    let radial;
    if (fan) {
      // 扇：沿一条线排开，卡面大致同向
      const t = count === 1 ? 0 : (index / (count - 1)) * 2 - 1;
      position = [t * fan.halfWidth, y, (random() - 0.5) * fan.depth];
      radial = normalize([t * 0.3 + (random() - 0.5) * 0.2, 0, 1]);
    } else {
      const yaw = evenYaw ? (index / count) * TAU + (random() - 0.5) * yawJitter : random() * TAU;
      const r = baseRadius * Math.sqrt(random());
      position = [Math.sin(yaw) * r, y, Math.cos(yaw) * r];
      radial = [Math.sin(yaw), 0, Math.cos(yaw)];
    }
    const pitch = between(random, lean[0], lean[1]);
    const rotation = [pitch, Math.atan2(radial[0], radial[2]), (random() - 0.5) * 0.2];
    const bend = mixDir(radial, UP, 0.55);
    out.push(instance(position, rotation, [s, s, 1], between(random, shade[0], shade[1]), bend));
  }
  return out;
}

// 花：placement "surface" 在椭球上半表面、"tips" 在茎顶、"scatter" 在体内；layout 决定每朵花由几张卡组成。
export function bloomCluster({
  random,
  count,
  size,
  placement = "surface",
  layout = "cross",
  anchor = "center",
  rx = 0.5,
  ry = 0.5,
  rz = rx,
  cy = 0.5,
  minY = 0.15,
  tips = [],
  scatterBias = 0.5,
  sizeJitter = 0.25,
  shade = [0.9, 1.1]
}) {
  const out = [];
  const emit = (position, normal) => emitBloom(out, { random, position, normal, size: size * (1 - sizeJitter / 2 + random() * sizeJitter), layout, anchor, shade });
  if (placement === "tips") {
    const usable = tips.slice(0, Math.max(count, 0));
    for (const tip of usable) emit(tip.position, tip.dir || UP);
    return out;
  }
  for (let index = 0; index < count; index += 1) {
    if (placement === "scatter") {
      const dir = sampleDirection(random, { upper: true, minY: -0.3 });
      const r = scatterBias + (1 - scatterBias) * Math.cbrt(random());
      emit([dir[0] * rx * r, cy + dir[1] * ry * r, dir[2] * rz * r], jitterDir(random, ellipsoidNormal(dir, rx, ry, rz), 0.3));
      continue;
    }
    const dir = sampleDirection(random, { upper: true, minY });
    const r = 1 + random() * 0.05;
    emit([dir[0] * rx * r, cy + dir[1] * ry * r, dir[2] * rz * r], jitterDir(random, ellipsoidNormal(dir, rx, ry, rz), 0.25));
  }
  return out;
}

// 一朵花的卡布局（skeletonParts 复用）
export function emitBloom(out, { random, position, normal, size, layout, anchor, shade }) {
  const tone = () => between(random, shade[0], shade[1]);
  const horizontal = normalize([normal[0], 0, normal[2]].every((v) => Math.abs(v) < 1e-6) ? [1, 0, 0] : [normal[0], 0, normal[2]]);
  // 朝外略上仰约 23°（2C 复审 V6：0.45 的上仰约 39°，圆顶上的花从眼高看成了扁椭圆）
  const outwardUp = mixDir(horizontal, UP, 0.3);
  const lift = anchor === "base" ? 0 : size * 0.3;
  const base = add3(position, scale3(normal, size * 0.12));
  const yaw = random() * TAU;
  switch (layout) {
    case "cross3": {
      const center = add3(position, [0, lift, 0]);
      out.push(instance(center, [0, yaw, 0], [size, size, 1], tone(), normal));
      out.push(instance(center, [0, yaw + Math.PI / 2, 0], [size, size, 1], tone(), normal));
      out.push(instance(add3(center, [0, size * 0.32, 0]), [-Math.PI / 2, yaw, 0], [size * 0.95, size * 0.95, 1], tone() * 1.05, UP));
      return;
    }
    case "facing": {
      out.push(instance(add3(base, [0, lift, 0]), faceRotation(outwardUp, (random() - 0.5) * 0.6), [size, size, 1], tone(), outwardUp));
      return;
    }
    case "facing2": {
      const center = add3(base, [0, lift, 0]);
      out.push(instance(center, faceRotation(rotateY(outwardUp, -0.55), (random() - 0.5) * 0.5), [size, size, 1], tone(), outwardUp));
      out.push(instance(center, faceRotation(rotateY(outwardUp, 0.55), (random() - 0.5) * 0.5), [size, size, 1], tone(), outwardUp));
      return;
    }
    case "flat": {
      const n = mixDir(horizontal, UP, 0.78);
      out.push(instance(add3(position, [0, size * 0.12, 0]), faceRotation(n, random() * TAU), [size, size, 1], tone(), n));
      return;
    }
    case "cross":
    default: {
      const center = add3(position, [0, lift, 0]);
      out.push(instance(center, [0, yaw, 0], [size, size, 1], tone(), normal));
      out.push(instance(center, [0, yaw + Math.PI / 2, 0], [size, size, 1], tone(), normal));
    }
  }
}

// 从 base 到 tip 的一根茎（单位圆柱底在原点、沿 +Y）：rotation [0, yaw, lean]（YXZ）
export function stemInstance(base, tip, radius, shade = 1) {
  const d = [tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]];
  const len = length3(d);
  const horizontal = Math.hypot(d[0], d[2]);
  const lean = len > 1e-9 ? Math.acos(clamp(d[1] / len, -1, 1)) : 0;
  const yaw = horizontal > 1e-9 ? Math.atan2(d[2], -d[0]) : 0;
  return instance(base, [0, yaw, lean], [radius, Math.max(len, 1e-4), radius], shade, UP);
}

// 一丛茎：从半径 baseRadius 的基盘长出，高 height=[min,max]，向外倾斜 lean（弧度上限）；返回实例与茎顶（供花放置）
export function stems({ random, count, baseRadius, height, radius = 0.005, lean = 0.2, shade = [0.85, 1.05] }) {
  const instances = [];
  const tips = [];
  for (let index = 0; index < count; index += 1) {
    const yaw = (index / Math.max(count, 1)) * TAU + (random() - 0.5) * 0.8;
    const r = baseRadius * Math.sqrt(random());
    const base = [Math.sin(yaw) * r, 0, Math.cos(yaw) * r];
    const h = between(random, height[0], height[1]);
    const outward = [Math.sin(yaw), 0, Math.cos(yaw)];
    const tiltAmount = lean * (0.3 + 0.7 * random()) * (baseRadius > 0 ? clamp(r / baseRadius, 0.2, 1) : 0.5);
    const dir = mixDir(UP, outward, Math.sin(tiltAmount));
    const tip = add3(base, scale3(dir, h));
    instances.push(stemInstance(base, tip, radius, between(random, shade[0], shade[1])));
    tips.push({ position: tip, dir });
  }
  return { instances, tips };
}

// 树干 + 一级 / 二级分枝的线段描述；multiStem 额外从基部长出的主干（丛生灌木）
export function trunk({
  random,
  height,
  radius,
  taper = 0.55,
  lean = 0.06,
  branches = 0,
  branchFrom = [0.55, 0.95],
  branchLength = 0.6,
  branchTilt = [0.6, 1.1],
  subBranches = 2,
  multiStem = 0
}) {
  const segments = [];
  const tips = [];
  const top = [(random() - 0.5) * lean * height, height, (random() - 0.5) * lean * height];
  segments.push({ from: [0, 0, 0], to: top, r0: radius, r1: radius * taper });
  for (let index = 0; index < branches; index += 1) {
    const t = between(random, branchFrom[0], branchFrom[1]);
    const origin = lerp3([0, 0, 0], top, t);
    const yaw = (index / branches) * TAU + between(random, -0.35, 0.35);
    const tilt = between(random, branchTilt[0], branchTilt[1]);
    const dir = [Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw)];
    const len = branchLength * between(random, 0.75, 1.1);
    const end = add3(origin, scale3(dir, len));
    const r0 = radius * (1 - t * (1 - taper)) * 0.55;
    segments.push({ from: origin, to: end, r0, r1: r0 * 0.4 });
    tips.push({ position: end, dir });
    for (let sub = 0; sub < subBranches; sub += 1) {
      const t2 = between(random, 0.45, 0.85);
      const origin2 = lerp3(origin, end, t2);
      const yaw2 = yaw + between(random, -0.9, 0.9);
      const tilt2 = clamp(tilt + between(random, -0.25, 0.35), 0.2, 1.45);
      const dir2 = [Math.sin(tilt2) * Math.cos(yaw2), Math.cos(tilt2), Math.sin(tilt2) * Math.sin(yaw2)];
      const len2 = len * between(random, 0.45, 0.65);
      const end2 = add3(origin2, scale3(dir2, len2));
      segments.push({ from: origin2, to: end2, r0: r0 * 0.45, r1: r0 * 0.18 });
      tips.push({ position: end2, dir: dir2 });
    }
  }
  for (let index = 0; index < multiStem; index += 1) {
    const yaw = (index / multiStem) * TAU + between(random, -0.4, 0.4);
    const tilt = between(random, 0.18, 0.38);
    const dir = [Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw)];
    const len = height * between(random, 0.7, 0.95);
    const end = add3([0, 0, 0], scale3(dir, len));
    segments.push({ from: [Math.cos(yaw) * radius * 0.6, 0, Math.sin(yaw) * radius * 0.6], to: end, r0: radius * 0.7, r1: radius * 0.3 });
    tips.push({ position: end, dir });
  }
  return { segments, tips };
}

// 线段列表 → 一份合并几何（每段一个收分圆柱）
export function buildTrunkGeometry(segments, radialSegments = 7) {
  if (!segments?.length) return new THREE.BufferGeometry();
  const up = new THREE.Vector3(0, 1, 0);
  const pieces = segments.map(({ from, to, r0, r1 }) => {
    const a = new THREE.Vector3(from[0], from[1], from[2]);
    const b = new THREE.Vector3(to[0], to[1], to[2]);
    const len = Math.max(a.distanceTo(b), 1e-4);
    const geometry = new THREE.CylinderGeometry(Math.max(r1, 0.004), Math.max(r0, 0.004), len, radialSegments, 1, false);
    geometry.translate(0, len / 2, 0);
    const dir = b.clone().sub(a).normalize();
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    geometry.translate(a.x, a.y, a.z);
    return geometry;
  });
  const merged = mergeGeometries(pieces, false) || new THREE.BufferGeometry();
  for (const piece of pieces) piece.dispose();
  merged.computeBoundingSphere();
  return merged;
}

// 平面足迹卡：一张躺平的卡，正交俯视留下色块
export function planDisc({ random, radius, y }) {
  return [instance([0, y, 0], [-Math.PI / 2, random() * TAU, 0], [radius * 2, radius * 2, 1], 0.96, UP)];
}

// —— 体型模板 ——
// 每个模板：(recipe, dims, random, trunkRandom) => { leaf, bloom, stem, trunk, disc: { y, radius } }

function bloomFor(recipe, random, k, opts) {
  if (!recipe.bloom) return [];
  return bloomCluster({
    random,
    count: rangeInt(random, recipe.bloom.count),
    size: recipe.bloom.size * k,
    placement: recipe.bloom.placement,
    layout: recipe.bloom.layout,
    anchor: recipe.bloom.anchor,
    minY: recipe.bloom.minY,
    ...opts
  });
}

// 椭球体灌木家族
function ellipsoidBody(recipe, dims, random, o = {}) {
  const RX = dims.spread * (o.rx ?? 0.5);
  const RZ = dims.spread * (o.rz ?? o.rx ?? 0.5);
  const RY = dims.height * (o.ry ?? 0.5);
  const CY = dims.height * (o.cy ?? 0.5);
  const k = clamp(RX / (o.sizeRef ?? 0.6), 0.6, 1.8);
  const leaf = canopyCards({
    random,
    count: recipe.leaf.cards,
    size: recipe.leaf.size * k,
    rx: RX,
    ry: RY,
    rz: RZ,
    cy: CY,
    upper: Boolean(o.upper),
    bias: o.bias ?? 0.55,
    faceJitter: o.faceJitter ?? 0.5,
    pitchDown: o.pitchDown ?? 0,
    upMix: o.upMix ?? 0,
    anchor: recipe.leaf.anchor
  });
  const stemPart = o.stems
    ? stems({
        random,
        count: o.stems.count,
        baseRadius: RX * (o.stems.spread ?? 0.35),
        height: [o.stems.top[0] * dims.height, o.stems.top[1] * dims.height],
        radius: o.stems.radius ?? 0.007,
        lean: o.stems.lean ?? 0.25
      })
    : { instances: [], tips: [] };
  const bloom = bloomFor(recipe, random, k, { rx: RX * 1.03, ry: RY * 1.03, rz: RZ * 1.03, cy: CY, tips: stemPart.tips, scatterBias: 0.55 });
  return { leaf, bloom, stem: stemPart.instances, trunk: null, disc: { y: o.discY != null ? o.discY * dims.height : CY, radius: Math.max(RX, RZ) * 0.98 } };
}

// 乔木家族：树干 + 分枝 + 一层或多层树冠
function treeBody(recipe, dims, random, trunkRandom, o = {}) {
  const trunkTop = dims.height * (o.trunkK ?? 0.4);
  const radius = clamp(0.025 + dims.height * 0.03, 0.03, 0.22) * (o.radiusK ?? 1);
  const RX = dims.spread * 0.5;
  const k = clamp(RX / 1.2, 0.6, 1.6);
  const trunkPart = trunk({
    random: trunkRandom,
    height: trunkTop,
    radius,
    taper: o.taper ?? 0.55,
    branches: o.branches ?? 4,
    branchFrom: o.branchFrom ?? [0.55, 0.95],
    branchLength: dims.spread * (o.branchLengthK ?? 0.42),
    branchTilt: o.branchTilt ?? [0.6, 1.1],
    subBranches: o.subBranches ?? 2,
    multiStem: o.multiStem ?? 0
  });
  const tiers = o.tiers || [{ rx: 0.5, ry: 0.3, cy: 0.68, share: 1 }];
  const totalShare = tiers.reduce((sum, tier) => sum + (tier.share ?? 1), 0);
  const leaf = [];
  let assigned = 0;
  tiers.forEach((tier, index) => {
    const count = index === tiers.length - 1 ? recipe.leaf.cards - assigned : Math.round((recipe.leaf.cards * (tier.share ?? 1)) / totalShare);
    assigned += count;
    leaf.push(
      ...canopyCards({
        random,
        count,
        size: recipe.leaf.size * k,
        rx: dims.spread * tier.rx,
        ry: dims.height * tier.ry,
        rz: dims.spread * (tier.rz ?? tier.rx),
        cy: dims.height * tier.cy,
        bias: o.bias ?? 0.5,
        faceJitter: o.faceJitter ?? 0.5,
        upMix: o.upMix ?? 0,
        anchor: recipe.leaf.anchor
      })
    );
  });
  const main = tiers.reduce((best, tier) => (tier.rx > best.rx ? tier : best), tiers[0]);
  const bloom = bloomFor(recipe, random, k, {
    rx: dims.spread * main.rx * 1.03,
    ry: dims.height * (o.bloomRy ?? main.ry) * 1.03,
    cy: dims.height * main.cy,
    tips: trunkPart.tips,
    // scatter 花在冠层体内的分布：0.5 = 从半径一半起均匀散布；密冠树（桂花）取 0.95 让花贴在外壳上才看得见
    scatterBias: o.scatterBias ?? 0.5
  });
  const crownCenter = tiers.reduce((sum, tier) => sum + tier.cy * (tier.share ?? 1), 0) / totalShare;
  return { leaf, bloom, stem: [], trunk: trunkPart, disc: { y: dims.height * crownCenter, radius: RX * 0.98 } };
}

// 丛生：叶团 + 花茎 + 茎顶花
function clumpBody(recipe, dims, random, o = {}) {
  const RX = dims.spread * 0.5;
  const RY = dims.height * (o.leafRy ?? 0.42);
  const CY = dims.height * (o.leafCy ?? 0.28);
  const k = clamp(dims.height / (o.sizeRef ?? 0.6), 0.6, 1.6);
  const leaf = canopyCards({ random, count: recipe.leaf.cards, size: recipe.leaf.size * k, rx: RX, ry: RY, cy: CY, bias: 0.5, faceJitter: 0.55, upMix: o.upMix ?? 0.15, anchor: recipe.leaf.anchor });
  const stemCount = rangeInt(random, recipe.stem?.count ?? recipe.bloom?.count ?? [5, 8]);
  const heightRange = recipe.stem?.height ?? o.stemHeight ?? [0.78, 1];
  const stemPart = stems({
    random,
    count: stemCount,
    baseRadius: RX * (o.stemSpread ?? 0.4),
    height: [heightRange[0] * dims.height, heightRange[1] * dims.height],
    radius: recipe.stem?.radius ?? 0.005,
    lean: o.stemLean ?? 0.25
  });
  const bloom = bloomFor(recipe, random, k, { rx: RX, ry: RY, cy: CY, tips: stemPart.tips });
  return { leaf, bloom, stem: stemPart.instances, trunk: null, disc: { y: CY, radius: RX * 0.95 } };
}

// 叶从基盘长出的家族（穗状丛 / 观赏草 / 叶丛 / 球根）
function bladeBody(recipe, dims, random, o = {}) {
  const RX = dims.spread * 0.5;
  const k = clamp(dims.height / (o.sizeRef ?? 0.5), 0.5, o.maxK ?? 2);
  const leaf = bladeCards({
    random,
    count: recipe.leaf.cards,
    size: recipe.leaf.size * k,
    baseRadius: RX * (o.baseSpread ?? 0.4),
    lean: o.lean ?? [0.3, 0.8],
    fan: o.fan ? { halfWidth: RX * 0.75, depth: RX * 0.2 } : null,
    yawJitter: o.yawJitter ?? 0.5
  });
  let stemPart = { instances: [], tips: [] };
  if (recipe.stem || recipe.bloom) {
    const stemCount = rangeInt(random, recipe.stem?.count ?? recipe.bloom?.count ?? [4, 8]);
    const heightRange = recipe.stem?.height ?? o.stemHeight ?? [0.55, 0.75];
    stemPart = stems({
      random,
      count: stemCount,
      baseRadius: RX * (o.stemSpread ?? 0.35),
      height: [heightRange[0] * dims.height, heightRange[1] * dims.height],
      radius: recipe.stem?.radius ?? 0.005,
      lean: o.stemLean ?? 0.18
    });
  }
  const bloom = bloomFor(recipe, random, k, { rx: RX, ry: dims.height * 0.4, cy: dims.height * 0.3, tips: stemPart.tips });
  // 足迹半径跟叶片实际伸展走，但不超过半冠幅（足迹直径 ≈ 冠幅，grasses-bulbs.test 锁定；2C 复审 V10）
  const lean = o.lean ?? [0.3, 0.8];
  const leafReach = RX * (o.baseSpread ?? 0.4) + recipe.leaf.size * k * Math.sin((lean[0] + lean[1]) / 2) * 0.9;
  const discRadius = clamp(leafReach, RX * 0.95, RX);
  return { leaf, bloom, stem: stemPart.instances, trunk: null, disc: { y: dims.height * (o.discY ?? 0.3), radius: discRadius } };
}

// 多干直立（南天竹）：几根竖直的茎，叶卡挂在茎的上半段，果串在茎顶
function caneBody(recipe, dims, random) {
  const RX = dims.spread * 0.5;
  const k = clamp(dims.height / 1.2, 0.6, 1.6);
  const caneCount = rangeInt(random, recipe.stem?.count ?? [5, 7]);
  const canes = stems({ random, count: caneCount, baseRadius: RX * 0.3, height: [dims.height * 0.72, dims.height], radius: recipe.stem?.radius ?? 0.008, lean: 0.12 });
  const leaf = [];
  // 叶卡按茎平分，余数给前几根：总数正好等于 recipe.leaf.cards
  const perCane = Math.floor(recipe.leaf.cards / caneCount);
  const extra = recipe.leaf.cards % caneCount;
  canes.tips.forEach((tip, caneIndex) => {
    const base = canes.instances[caneIndex].position;
    const count = perCane + (caneIndex < extra ? 1 : 0);
    for (let index = 0; index < count; index += 1) {
      const t = 0.45 + random() * 0.55;
      const along = lerp3(base, tip.position, t);
      const yaw = random() * TAU;
      const outward = [Math.sin(yaw), 0, Math.cos(yaw)];
      const normal = mixDir(outward, [0, -0.35, 0], 0.3);
      const s = recipe.leaf.size * k * (0.8 + random() * 0.4);
      leaf.push(instance(add3(along, scale3(outward, s * 0.35)), faceRotation(jitterDir(random, normal, 0.3), (random() - 0.5) * 0.6), [s, s, 1], between(random, 0.82, 1.1) * (0.85 + 0.3 * t), normal));
    }
  });
  const bloom = bloomFor(recipe, random, k, { tips: canes.tips, rx: RX, ry: dims.height * 0.3, cy: dims.height * 0.7 });
  return { leaf, bloom, stem: canes.instances, trunk: null, disc: { y: dims.height * 0.72, radius: RX * 0.95 } };
}

// 方尖碑花架 + 攀附枝叶：四根斜撑交汇于顶，叶卡贴在锥面上，花散在锥面
function obeliskBody(recipe, dims, random) {
  // 花架高度跟成株高度走（2C 复审 V11：0.7 × H 上限 2.2 让 3 m 的藤本月季只到 2.1 m）
  const frameHeight = clamp(dims.height * 0.85, 0.9, 2.8);
  const half = clamp(dims.spread * 0.24, 0.16, 0.3);
  const apex = [0, frameHeight, 0];
  const stem = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    stem.push(stemInstance([sx * half, 0, sz * half], apex, 0.02, 0.95));
  }
  const k = clamp(frameHeight / 1.8, 0.7, 1.4);
  const leaf = [];
  for (let index = 0; index < recipe.leaf.cards; index += 1) {
    const t = 0.05 + random() * 0.9;
    const y = frameHeight * t;
    const radius = half * 1.25 * (1 - t * 0.75) + 0.08;
    const yaw = random() * TAU;
    const outward = [Math.sin(yaw), 0, Math.cos(yaw)];
    const normal = jitterDir(random, mixDir(outward, UP, 0.2), 0.4);
    const s = recipe.leaf.size * k * (0.8 + random() * 0.4);
    leaf.push(instance([outward[0] * radius, y, outward[2] * radius], faceRotation(normal, (random() - 0.5) * 0.8), [s, s, 1], between(random, 0.82, 1.1) * (0.85 + 0.3 * t), normal));
  }
  const bloom = [];
  if (recipe.bloom) {
    const count = rangeInt(random, recipe.bloom.count);
    for (let index = 0; index < count; index += 1) {
      const t = 0.25 + random() * 0.7;
      const radius = half * 1.3 * (1 - t * 0.75) + 0.1;
      const yaw = random() * TAU;
      const outward = [Math.sin(yaw), 0, Math.cos(yaw)];
      emitBloom(bloom, {
        random,
        position: [outward[0] * radius, frameHeight * t, outward[2] * radius],
        normal: mixDir(outward, UP, 0.2),
        size: recipe.bloom.size * k * (0.85 + random() * 0.3),
        layout: recipe.bloom.layout,
        anchor: recipe.bloom.anchor,
        shade: [0.9, 1.1]
      });
    }
  }
  return { leaf, bloom, stem, trunk: null, disc: { y: frameHeight * 0.5, radius: half * 1.4 } };
}

export const SILHOUETTES = {
  "shrub-mound": (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.5, ry: 0.5, cy: 0.5, stems: { count: 6, top: [0.5, 0.85] } }),
  "shrub-mound-low": (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.52, ry: 0.5, cy: 0.5, stems: { count: 5, top: [0.4, 0.8] } }),
  // 直立（月季）：枝条顶到株高 45%–80%，藏在叶团里（2C 复审 V5：0.95 让 8 根光杆从叶团上方戳出来）
  "shrub-upright": (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.45, ry: 0.52, cy: 0.5, stems: { count: 8, top: [0.45, 0.8], lean: 0.15 } }),
  // 卵球：卡集中在外壳 75% 以外（2C 复审 V4：0.6 从中间能看穿）
  "shrub-ovoid": (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.5, ry: 0.5, cy: 0.5, bias: 0.75, faceJitter: 0.4 }),
  "shrub-arching": (recipe, dims, random) =>
    ellipsoidBody(recipe, dims, random, { rx: 0.55, ry: 0.5, cy: 0.5, pitchDown: 0.3, bias: 0.62, stems: { count: 8, top: [0.6, 0.95], lean: 0.5, spread: 0.2 } }),
  "shrub-cane": (recipe, dims, random) => caneBody(recipe, dims, random),
  // 圆顶：外壳加厚到半径 45% 起（集成复审：0.6 的薄壳从侧面看是空心的）
  dome: (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.5, ry: 0.95, cy: 0, upper: true, bias: 0.45, faceJitter: 0.45, discY: 0.45 }),
  mound: (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.5, ry: 0.9, cy: 0, upper: true, bias: 0.5, faceJitter: 0.5, discY: 0.4 }),
  mat: (recipe, dims, random) => ellipsoidBody(recipe, dims, random, { rx: 0.5, ry: 0.9, cy: 0, upper: true, bias: 0.3, upMix: 0.7, faceJitter: 0.3, discY: 0.5, sizeRef: 0.3 }),
  "tree-shrub": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, { trunkK: 0.3, radiusK: 0.6, branches: 2, multiStem: 3, tiers: [{ rx: 0.5, ry: 0.36, cy: 0.62, share: 1 }], bloomRy: 0.36 }),
  "tree-round": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, { trunkK: 0.42, branches: 4, tiers: [{ rx: 0.5, ry: 0.3, cy: 0.68, share: 1 }], upMix: 0.15 }),
  "tree-round-dense": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, { trunkK: 0.32, branches: 4, tiers: [{ rx: 0.5, ry: 0.36, cy: 0.62, share: 1 }], bias: 0.6, faceJitter: 0.35, scatterBias: 0.95 }),
  // 层状（鸡爪槭）：主干长到株高 62%，分枝从主干 42%–98% 处近水平伸出并再分三级，枝尖穿过三层叶盘
  //（验收复审：0.4 的短主干配 0.9–1.3 rad 的平枝，枝尖只到 1.8 m，上面两层叶盘悬空）
  "tree-layered": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, {
      trunkK: 0.62,
      branches: 5,
      branchFrom: [0.42, 0.98],
      branchTilt: [0.8, 1.2],
      branchLengthK: 0.5,
      subBranches: 3,
      tiers: [
        { rx: 0.42, ry: 0.07, cy: 0.48, share: 0.34 },
        { rx: 0.5, ry: 0.08, cy: 0.66, share: 0.42 },
        { rx: 0.32, ry: 0.06, cy: 0.82, share: 0.24 }
      ],
      upMix: 0.75,
      faceJitter: 0.3,
      bias: 0.35
    }),
  "tree-vase": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, {
      trunkK: 0.3,
      branches: 4,
      branchTilt: [0.35, 0.6],
      branchLengthK: 0.6,
      tiers: [
        { rx: 0.28, ry: 0.15, cy: 0.45, share: 0.25 },
        { rx: 0.5, ry: 0.25, cy: 0.75, share: 0.75 }
      ]
    }),
  "tree-upright": (recipe, dims, random, trunkRandom) =>
    treeBody(recipe, dims, random, trunkRandom, { trunkK: 0.3, branches: 4, branchTilt: [0.45, 0.8], tiers: [{ rx: 0.45, ry: 0.36, cy: 0.62, share: 1 }] }),
  obelisk: (recipe, dims, random) => obeliskBody(recipe, dims, random),
  clump: (recipe, dims, random) => clumpBody(recipe, dims, random),
  "daisy-stems": (recipe, dims, random) => clumpBody(recipe, dims, random, { leafRy: 0.4, leafCy: 0.24, stemHeight: [0.75, 1], stemSpread: 0.45 }),
  "spike-clump": (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.45, lean: [0.2, 0.6], stemHeight: [0.55, 0.75], stemSpread: 0.4, discY: 0.35 }),
  fan: (recipe, dims, random) => bladeBody(recipe, dims, random, { fan: true, lean: [-0.2, 0.2], stemHeight: [0.8, 0.95], stemSpread: 0.15, sizeRef: 0.7, discY: 0.4 }),
  fountain: (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.2, lean: [0.35, 0.95], stemHeight: [0.95, 1.15], stemSpread: 0.25, sizeRef: 0.75, discY: 0.35 }),
  "fountain-tall": (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.2, lean: [0.25, 0.8], stemHeight: [0.9, 1.1], stemSpread: 0.25, sizeRef: 1.6, discY: 0.4 }),
  "fountain-low": (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.25, lean: [0.45, 1.1], sizeRef: 0.4, discY: 0.3 }),
  // 莲座：叶扇仰角 26°–52°（2C 复审 V3：0.7–1.2 rad 把玉簪 / 矾根的叶铺得几乎贴地）
  rosette: (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.12, lean: [0.45, 0.9], yawJitter: 0.3, sizeRef: 0.4, discY: 0.35 }),
  "bulb-stem": (recipe, dims, random) => bladeBody(recipe, dims, random, { baseSpread: 0.5, lean: [0.15, 0.5], stemHeight: [0.75, 0.95], stemSpread: 0.3, sizeRef: 0.4, maxK: 1.5, discY: 0.3 })
};

export const SILHOUETTE_NAMES = Object.keys(SILHOUETTES);

// 一株的全部部件（局部坐标）；trunkSeed 让同组各株共用一份树干几何
export function specimenParts(recipe, dims, seed, { trunkSeed } = {}) {
  const normalizedRecipe = normalizeRecipe(recipe);
  const generator = SILHOUETTES[normalizedRecipe.silhouette] || SILHOUETTES["shrub-mound"];
  const random = createRandom(seed);
  const trunkRandom = createRandom(trunkSeed ?? seed);
  const body = generator(normalizedRecipe, dims, random, trunkRandom);
  const disc = normalizedRecipe.plan?.disc && body.disc ? planDisc({ random, radius: body.disc.radius, y: body.disc.y }) : [];
  return { leaf: body.leaf || [], bloom: body.bloom || [], stem: body.stem || [], trunk: body.trunk || null, disc };
}

export function countInstances(parts) {
  return PART_NAMES.reduce((sum, name) => sum + (name === "trunk" ? (parts.trunk ? 1 : 0) : (parts[name] || []).length), 0);
}

// 轮流合并各株的实例：截断 count 做 LOD 时每株都还留一部分
export function interleave(lists) {
  const out = [];
  const longest = lists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) if (index < list.length) out.push(list[index]);
  }
  return out;
}

export function placeInstance(local, placement) {
  const scaled = scale3(local.position, placement.scale);
  const rotated = rotateY(scaled, placement.yaw);
  return {
    position: [placement.x + rotated[0], placement.y + rotated[1], placement.z + rotated[2]],
    rotation: [local.rotation[0], local.rotation[1] + placement.yaw, local.rotation[2]],
    scale: [local.scale[0] * placement.scale, local.scale[1] * placement.scale, local.scale[2]],
    shade: local.shade,
    bend: rotateY(local.bend || UP, placement.yaw),
    specimen: placement.index
  };
}

// 每株的摆放：位置来自 specimen（y 为所站表面高度）、确定性的水平转角与 0.92–1.08 缩放（skeletonParts 同用）
export function specimenPlacements(specimens, key) {
  return specimens.map((specimen, index) => {
    const random = createRandom(hashSeed(key, "place", specimen?.id ?? index));
    return {
      x: Number(specimen?.x) || 0,
      y: Number(specimen?.y) || 0,
      z: Number(specimen?.z) || 0,
      yaw: random() * TAU,
      scale: 0.92 + random() * 0.16,
      index
    };
  });
}

// 组心：各株株位的均值抬到株高一半（LOD 距离的参照点）
export function groupCenter(placements, dims) {
  return placements.length
    ? placements.reduce((sum, placement) => [sum[0] + placement.x, sum[1] + placement.y + dims.height * 0.5, sum[2] + placement.z], [0, 0, 0]).map((v) => v / placements.length)
    : [0, dims.height * 0.5, 0];
}

// 整组：specimens = [{ id, x, y, z }]（y 为所站表面高度）→ 各部件的世界坐标实例（同组同物种共用一份配方与尺寸）
export function groupParts(recipe, profile, specimens = [], { seedKey } = {}) {
  const normalizedRecipe = normalizeRecipe(recipe);
  const dims = specimenDims(profile);
  const key = seedKey || profile?.id || "plant";
  const trunkSeed = hashSeed(key, "trunk", dims.height, dims.spread);
  const placements = specimenPlacements(specimens, key);
  const locals = specimens.map((specimen, index) => specimenParts(normalizedRecipe, dims, hashSeed(key, specimen?.id ?? index), { trunkSeed }));
  const parts = [];
  for (const name of ["leaf", "bloom", "stem", "disc"]) {
    const instances = interleave(locals.map((local, index) => local[name].map((item) => placeInstance(item, placements[index]))));
    if (instances.length) parts.push({ name, kind: name === "stem" ? "stem" : "card", instances });
  }
  const trunkLocal = locals.find((local) => local.trunk);
  if (trunkLocal) {
    parts.push({
      name: "trunk",
      kind: "trunk",
      key: trunkSeed,
      segments: trunkLocal.trunk.segments,
      instances: placements.map((placement) => ({
        position: [placement.x, placement.y, placement.z],
        rotation: [0, placement.yaw, 0],
        scale: [placement.scale, placement.scale, placement.scale],
        shade: 0.95 + (placement.index % 3) * 0.03,
        bend: UP,
        specimen: placement.index
      }))
    });
  }
  const center = groupCenter(placements, dims);
  const count = parts.reduce((sum, part) => sum + part.instances.length, 0);
  return { parts, dims, center, count, specimens: specimens.length };
}
