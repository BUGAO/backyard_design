// 骨架乔木 → 部件实例（纯函数，与 parts.groupParts 同形状的返回值，PartMesh 可以直接用）。
//
// skeleton = TreeSkeleton.skeletonDataFor 的结果：{ trunkParts: [{ name, geometry, material }], sites: [{ position, normal, size }],
// heightM, spreadM }——几何已归一化（树干基部在原点、整树高 1 m），sites 是扫描件真实叶位（同一坐标系）。
// 每株：
//   - 摆放同 groupParts（确定性 yaw、0.92–1.08 缩放、y 为所站表面）；整体 y 按成株高度缩放，x/z 再乘
//     clamp(目录冠幅 / 骨架自然冠幅, 0.75, 1.35)——冠幅向目录靠拢但不把枝干拉变形；
//   - leaf：从 sites 里按种子打乱后取前 recipe.leaf.cards 个（sites 本身已分层抽样，所以前 N 个在空间里是均匀的），
//     每个叶位一张卡：卡面朝叶位法线（带抖动，掌状叶偏上仰），卡沿法线外偏 0–0.3 × 卡尺寸"穿"在枝上，尺寸随叶位大小微变；
//   - bloom：surface / tips 从外壳叶位（每个高度带里到树轴径向距离前 40%）里抽，scatter 从全部叶位里抽；minY 语义同
//     bloomCluster（相对冠层高度带：y ≥ 冠心 + minY × 半高）；一朵花的卡布局复用 parts.emitBloom；
//   - trunk：kind "model"，model.parts 是骨架网格，每株一个实例（PartMesh 给每个 part 各挂一个 InstancedMesh）；
//   - disc：平面足迹卡，半径 / 高度按缩放后叶位包围盒算；
//   - stem：无。
// 全部随机来自 createRandom(hashSeed(...))，同一输入同一结果；不碰 three。

import { clamp, createRandom, hashSeed } from "./painters/common.js";
import {
  add3,
  between,
  emitBloom,
  faceRotation,
  groupCenter,
  interleave,
  jitterDir,
  mixDir,
  normalize,
  placeInstance,
  planDisc,
  rangeInt,
  scale3,
  specimenDims,
  specimenPlacements
} from "./parts.js";
import { normalizeRecipe } from "./recipes/index.js";

const UP = [0, 1, 0];
// 冠幅相对骨架自然冠幅的允许拉伸范围
export const SPREAD_STRETCH = [0.75, 1.35];
// 外壳叶位：每个高度带里径向距离靠前的比例
export const SHELL_FRACTION = 0.4;
export const SHELL_BANDS = 6;
// 叶卡法线向上混合：掌状叶（层叠树冠）偏上仰，其余轻微
const UP_MIX_BY_PAINTER = { palmate: 0.55 };
const DEFAULT_UP_MIX = 0.18;
// 扫描件的冠层是一层"壳"（叶都长在枝端），体积比程序化椭球大：同样张数的卡要放大 30% 才盖得住枝条（截图自审：
// 1.0 倍时桂花 / 紫薇冠顶的枝尖裸露、玉兰只剩零星叶）
export const SKELETON_CARD_SCALE = 1.3;

export function shuffled(list, random) {
  const out = list.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

// 叶位包围盒（归一化坐标）
export function siteBounds(sites) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const site of sites) {
    for (let axis = 0; axis < 3; axis += 1) {
      if (site.position[axis] < min[axis]) min[axis] = site.position[axis];
      if (site.position[axis] > max[axis]) max[axis] = site.position[axis];
    }
  }
  if (!sites.length) return { min: [0, 0, 0], max: [0, 1, 0] };
  return { min, max };
}

// 外壳叶位：按高度分 bands 带，每带里到树轴（冠心 x/z 的竖线）径向距离前 fraction 的叶位
export function shellSites(sites, { fraction = SHELL_FRACTION, bands = SHELL_BANDS } = {}) {
  if (!sites.length) return [];
  const bounds = siteBounds(sites);
  const axisX = sites.reduce((sum, site) => sum + site.position[0], 0) / sites.length;
  const axisZ = sites.reduce((sum, site) => sum + site.position[2], 0) / sites.length;
  const height = Math.max(bounds.max[1] - bounds.min[1], 1e-9);
  const buckets = Array.from({ length: bands }, () => []);
  for (const site of sites) {
    const band = Math.min(bands - 1, Math.floor(((site.position[1] - bounds.min[1]) / height) * bands));
    buckets[band].push(site);
  }
  const out = [];
  for (const bucket of buckets) {
    const radial = (site) => Math.hypot(site.position[0] - axisX, site.position[2] - axisZ);
    bucket.sort((a, b) => radial(b) - radial(a));
    out.push(...bucket.slice(0, Math.max(1, Math.ceil(bucket.length * fraction))));
  }
  return out;
}

// 每株的整体缩放：y 按成株高度；x/z 让冠幅向目录冠幅靠拢（限制在 SPREAD_STRETCH 内）
export function skeletonScale(dims, skeleton) {
  const ratio = skeleton.spreadM > 0 && skeleton.heightM > 0 ? skeleton.spreadM / skeleton.heightM : 1;
  const nativeSpread = ratio * dims.height;
  const stretch = clamp(dims.spread / Math.max(nativeSpread, 1e-6), SPREAD_STRETCH[0], SPREAD_STRETCH[1]);
  return [dims.height * stretch, dims.height, dims.height * stretch];
}

// 归一化坐标 → 株局部坐标（非均匀缩放；法线按逆缩放变换）
function scaleSite(site, scale) {
  return {
    position: [site.position[0] * scale[0], site.position[1] * scale[1], site.position[2] * scale[2]],
    normal: normalize([site.normal[0] / scale[0], site.normal[1] / scale[1], site.normal[2] / scale[2]]),
    size: site.size * scale[1]
  };
}

function median(values) {
  if (!values.length) return 1;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// 一株的叶 / 花 / 足迹（株局部坐标，未旋转 / 未缩放到摆放）
export function skeletonSpecimenParts(recipe, dims, skeleton, seed) {
  const normalizedRecipe = normalizeRecipe(recipe);
  const random = createRandom(seed);
  const scale = skeletonScale(dims, skeleton);
  const sites = skeleton.sites || [];
  const k = clamp((dims.spread * 0.5) / 1.2, 0.6, 1.6) * SKELETON_CARD_SCALE;
  const sizeMedian = median(sites.map((site) => site.size));
  const bounds = siteBounds(sites);
  const canopyMinY = bounds.min[1] * scale[1];
  const canopyMaxY = bounds.max[1] * scale[1];
  const canopyHeight = Math.max(canopyMaxY - canopyMinY, 1e-6);
  const canopyCenterY = (canopyMinY + canopyMaxY) / 2;

  // —— 叶 ——
  const leaf = [];
  const order = shuffled(sites, random);
  const cardCount = Math.min(normalizedRecipe.leaf.cards, order.length);
  const upMix = UP_MIX_BY_PAINTER[normalizedRecipe.leaf.painter] ?? DEFAULT_UP_MIX;
  for (let index = 0; index < cardCount; index += 1) {
    const site = scaleSite(order[index], scale);
    let normal = site.normal;
    if (upMix) normal = mixDir(normal, UP, upMix);
    normal = jitterDir(random, normal, 0.35);
    const sizeVariation = clamp(0.85 + 0.3 * clamp((order[index].size / sizeMedian - 0.6) / 0.8, 0, 1), 0.85, 1.15);
    const s = normalizedRecipe.leaf.size * k * sizeVariation * (0.92 + random() * 0.16);
    const heightT = clamp((site.position[1] - canopyMinY) / canopyHeight, 0, 1);
    const tone = between(random, 0.8, 1.15) * (0.86 + 0.28 * heightT);
    // 沿法线外偏 0–0.3 × 卡尺寸：卡"穿"在枝上而不是飘在旁边
    const position = add3(site.position, scale3(normal, random() * 0.3 * s));
    const cardPosition = normalizedRecipe.leaf.anchor === "base" ? add3(position, [0, -s * 0.5, 0]) : position;
    leaf.push({ position: cardPosition, rotation: faceRotation(normal, (random() - 0.5) * 0.9), scale: [s, s, 1], shade: tone, bend: normal });
  }

  // —— 花 ——
  const bloom = [];
  const spec = normalizedRecipe.bloom;
  if (spec && sites.length) {
    const count = rangeInt(random, spec.count);
    const pool = spec.placement === "scatter" ? sites : shellSites(sites);
    const minY = spec.minY ?? 0.15;
    const threshold = canopyCenterY + minY * (canopyHeight / 2);
    let eligible = pool.filter((site) => site.position[1] * scale[1] >= threshold);
    if (eligible.length < count) eligible = pool;
    const picked = shuffled(eligible, random).slice(0, count);
    for (const raw of picked) {
      const site = scaleSite(raw, scale);
      const normal = jitterDir(random, spec.placement === "scatter" ? site.normal : mixDir(site.normal, UP, 0.15), 0.25);
      emitBloom(bloom, {
        random,
        position: add3(site.position, scale3(normal, spec.size * k * 0.1)),
        normal,
        size: spec.size * k * (0.875 + random() * 0.25),
        layout: spec.layout,
        anchor: spec.anchor,
        shade: [0.9, 1.1]
      });
    }
  }

  // —— 足迹 ——
  const radius = Math.max((bounds.max[0] - bounds.min[0]) * scale[0], (bounds.max[2] - bounds.min[2]) * scale[2]) * 0.5;
  const disc = normalizedRecipe.plan?.disc ? planDisc({ random, radius: Math.max(radius, 0.1) * 0.98, y: canopyCenterY }) : [];
  // 足迹卡以株心为原点，但冠层可能整体偏离树干：把足迹卡挪到冠层中心
  const canopyX = ((bounds.min[0] + bounds.max[0]) / 2) * scale[0];
  const canopyZ = ((bounds.min[2] + bounds.max[2]) / 2) * scale[2];
  for (const card of disc) card.position = [card.position[0] + canopyX, card.position[1], card.position[2] + canopyZ];

  return { leaf, bloom, disc, scale, canopy: { minY: canopyMinY, maxY: canopyMaxY, centerY: canopyCenterY, radius, x: canopyX, z: canopyZ } };
}

// 整组：与 groupParts 同形状；trunk 部件是 kind "model"（骨架网格，每株一个实例）
export function skeletonParts(recipe, profile, specimens = [], skeleton, { seedKey } = {}) {
  const normalizedRecipe = normalizeRecipe(recipe);
  const dims = specimenDims(profile);
  const key = seedKey || profile?.id || "plant";
  const placements = specimenPlacements(specimens, key);
  const locals = specimens.map((specimen, index) => skeletonSpecimenParts(normalizedRecipe, dims, skeleton, hashSeed(key, "skeleton", specimen?.id ?? index)));
  const parts = [];
  for (const name of ["leaf", "bloom", "disc"]) {
    const instances = interleave(locals.map((local, index) => local[name].map((item) => placeInstance(item, placements[index]))));
    if (instances.length) parts.push({ name, kind: "card", instances });
  }
  if (skeleton?.trunkParts?.length && placements.length) {
    parts.push({
      name: "trunk",
      kind: "model",
      model: { parts: skeleton.trunkParts },
      instances: placements.map((placement) => {
        const scale = locals[placement.index].scale;
        return {
          position: [placement.x, placement.y, placement.z],
          rotation: [0, placement.yaw, 0],
          scale: [scale[0] * placement.scale, scale[1] * placement.scale, scale[2] * placement.scale],
          shade: 0.95 + (placement.index % 3) * 0.03,
          bend: UP,
          specimen: placement.index
        };
      })
    });
  }
  const center = groupCenter(placements, dims);
  const count = parts.reduce((sum, part) => sum + part.instances.length, 0);
  return { parts, dims, center, count, specimens: specimens.length };
}
