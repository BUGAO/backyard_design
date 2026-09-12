// 植被贴图 / 材质缓存与工厂。
//
// 画笔（scene/plants/painters）把叶簇 / 花序画进带透明通道的 CanvasTexture，贴在实例化的卡片几何上做
// alpha 裁剪渲染；贴图按 (画笔 × 颜色 [× 物种]) 缓存，材质再按 (贴图 × 风摆 × 法线弯曲) 缓存，
// 同物种无论多少株只产生一份 GPU 资源。阴影用的深度材质共用同一张贴图与同一份风摆偏移（阴影随叶片摆动）。
// 贴图尺寸：默认 DEFAULT_CARD_TEXTURE_SIZE（256px，特写机位下一张 0.3 m 的卡只占约 150px，256 已是 1:1），
// 画大卡 / 细构图的画笔标 painter.textureSize = CARD_TEXTURE_SIZE（512px）。46 种同场（物种画廊）时贴图总量
// 才能落在 64 MiB 预算内（阶段 2C 复审 perf-2c-01）。
// 贴图只在渲染路径里生成：没有 Canvas 2D（jsdom、受限环境）时材质退回纯色，模块加载不碰 document。
// 贴图覆盖（阶段 3，替代"AI 生成花叶贴图需要 API key"）：src/assets/plants/textures/<painterKey>.png 存在时，
// 该画笔的卡先用画笔画出占位，再异步把 PNG 画进同一张 CanvasTexture（needsUpdate）；<painterKey>.tint.png 表示
// 图是中性色 / 白底花，按组选色做乘法染色（alpha 不变）。PNG 来源不限：scripts/gen-plant-textures.mjs（无 key 的
// Pollinations / 本地 SD / 有 key 的 OpenAI、Gemini）、CC0 照片抠图、手绘。见 docs/plans/2026-09-11-stage3/03-texture-workaround.md。
// 缓存上限 TEXTURE_LIMIT：超出时淘汰最早创建且当前没有活着的实例化部件引用的贴图（retain / release 计数）。
// 淘汰在插入新键之前做，且跳过"已装进 InstancedMesh 但尚未 retain"的材质（InstancedCards 在渲染期创建网格时
// issueMaterial，layout effect 里 retain 后 settleIssuedMaterials 清掉待定集），否则一次挂 46 组时同一次渲染里
// 后建的贴图会把前面已装进网格、还没 retain 的贴图淘汰掉再重传（阶段 2C 复审 correctness-2c-07）。

import * as THREE from "three";

import { createRandom, hashSeed } from "./scene/plants/painters/common.js";
import { PAINTERS } from "./scene/plants/painters/index.js";
import { applyWind } from "./scene/plants/wind.js";

export const CARD_TEXTURE_SIZE = 512;
export const DEFAULT_CARD_TEXTURE_SIZE = 256;
export const CARD_ALPHA_TEST = 0.4;
export const TEXTURE_LIMIT = 40;
// 64 MiB：植物贴图字节预算（stats / 脚本核对）
export const TEXTURE_BYTE_BUDGET = 64 * 1024 * 1024;
// RGBA + 完整 mip 链 ≈ 4/3 倍
export function textureBytesFor(size) {
  return Math.round(size * size * 4 * (4 / 3));
}
export const TEXTURE_BYTES = textureBytesFor(CARD_TEXTURE_SIZE);

// 贴图覆盖表：文件名 → 打包后的 URL（构建期确定；没有文件时是空对象，运行时零开销）
const TEXTURE_OVERRIDE_URLS = import.meta.glob("../../assets/plants/textures/*.png", { eager: true, query: "?url", import: "default" });

// "<painterKey>.png" → { painter, tint: false }；"<painterKey>.tint.png" → { painter, tint: true }；其它文件名忽略（null）
export function parseTextureOverrideName(fileName) {
  const match = /^([a-z][a-z0-9-]*)(\.tint)?\.png$/.exec(String(fileName || "").split("/").pop() || "");
  return match ? { painter: match[1], tint: Boolean(match[2]) } : null;
}

export function textureOverrideTable(urls = TEXTURE_OVERRIDE_URLS) {
  const table = {};
  for (const [file, url] of Object.entries(urls)) {
    const parsed = parseTextureOverrideName(file);
    if (parsed) table[parsed.painter] = { url, tint: parsed.tint };
  }
  return table;
}

const TEXTURE_OVERRIDES = textureOverrideTable();

export function textureOverrideFor(painterKey) {
  return TEXTURE_OVERRIDES[painterKey] || null;
}

// 把覆盖图画进卡贴图的画布：等比铺满整张卡；tint 时乘以选色（multiply 只改颜色，再用 destination-in 恢复原图 alpha）
export function drawTextureOverride(ctx, image, size, { tint = false, color = "#ffffff" } = {}) {
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(image, 0, 0, size, size);
  if (tint) {
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(image, 0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
  }
}

// 异步装载覆盖图（渲染路径专用；jsdom 没有可用的 Image 解码，直接跳过）
function applyTextureOverride(target, texture, painterKey, color, size) {
  const override = textureOverrideFor(painterKey);
  if (!override || typeof Image === "undefined" || import.meta.env?.MODE === "test") return;
  const image = new Image();
  image.decoding = "async";
  image.onload = () => {
    drawTextureOverride(target.ctx, image, size, { tint: override.tint, color: normalizeColor(color) });
    texture.needsUpdate = true;
  };
  image.src = override.url;
}

const textureCache = new Map(); // textureKey → { texture, bytes }
const materialCache = new Map(); // materialKey → material
const depthMaterialCache = new Map();
const solidMaterialCache = new Map();
const liveMaterials = new Map(); // material → 引用计数
const issuedMaterials = new Set(); // 已装进网格、尚未 retain 的材质（淘汰时视同活着）

export function shadeColor(hex, factor) {
  const value = hex?.startsWith("#") ? hex.slice(1) : "4f7344";
  const expanded = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const num = parseInt(expanded, 16);
  if (Number.isNaN(num)) return hex;
  const channel = (offset) => Math.min(255, Math.max(0, Math.round(((num >> offset) & 255) * factor)));
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0")}`;
}

export function luminanceOf(hex) {
  const value = hex?.startsWith("#") ? hex.slice(1) : "888888";
  const expanded = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const num = parseInt(expanded, 16);
  if (Number.isNaN(num)) return 0.5;
  return (0.2126 * ((num >> 16) & 255) + 0.7152 * ((num >> 8) & 255) + 0.0722 * (num & 255)) / 255;
}

function createCanvas2D(size) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  let ctx = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  return ctx ? { canvas, ctx } : null;
}

function normalizeColor(color) {
  return typeof color === "string" && color.startsWith("#") ? color.toLowerCase() : "#4f7344";
}

// 贴图键：按物种分开缓存的画笔（painter.bySpecies）才把物种写进键
export function textureKey(painterKey, color, species) {
  const painter = PAINTERS[painterKey];
  const speciesKey = painter?.bySpecies && species ? String(species) : "";
  return `${painterKey}:${normalizeColor(color)}:${speciesKey}`;
}

// 画笔的贴图边长：painter.textureSize（512 = CARD_TEXTURE_SIZE）或默认 256
export function textureSizeFor(painterKey) {
  const painter = PAINTERS[painterKey];
  const size = Number(painter?.textureSize);
  return Number.isFinite(size) && size > 0 ? size : DEFAULT_CARD_TEXTURE_SIZE;
}

// 调用画笔把卡画进 ctx（渲染路径与测试共用）
export function paintCard(ctx, painterKey, color, { species, size = textureSizeFor(painterKey) } = {}) {
  const painter = PAINTERS[painterKey] || PAINTERS.ovate;
  const normalized = normalizeColor(color);
  const seed = hashSeed(painterKey, normalized, species || "");
  ctx.clearRect(0, 0, size, size);
  painter(ctx, size, { color: normalized, species: species || null, seed, random: createRandom(seed) });
}

// 程序化卡片贴图（按 textureKey 缓存）；没有 Canvas 2D 时返回 null
export function getCardTexture(painterKey, color, { species } = {}) {
  const key = textureKey(painterKey, color, species);
  if (textureCache.has(key)) return textureCache.get(key).texture;
  // 先给新贴图腾位置（淘汰只碰旧的、没有活引用 / 待定引用的键），再插入
  pruneTextures(TEXTURE_LIMIT - 1);
  const size = textureSizeFor(painterKey);
  const target = createCanvas2D(size);
  let texture = null;
  if (target) {
    paintCard(target.ctx, painterKey, color, { species, size });
    texture = new THREE.CanvasTexture(target.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.userData.key = key;
    applyTextureOverride(target, texture, painterKey, color, size);
  }
  textureCache.set(key, { texture, bytes: texture ? textureBytesFor(size) : 0 });
  return texture;
}

function windKey(wind, bend) {
  return `w${Number(wind) || 0}:b${Number(bend) || 0}`;
}

// alpha 裁剪的植被卡材质（双面、粗糙），按 贴图 × 风摆 × 弯曲 缓存；instanceColor 做明暗抖动所以底色是白
export function getCardMaterial(painterKey, color, { species, wind = 0, bend = 0 } = {}) {
  const tKey = textureKey(painterKey, color, species);
  const key = `${tKey}|${windKey(wind, bend)}`;
  if (materialCache.has(key)) return materialCache.get(key);
  const texture = getCardTexture(painterKey, color, { species });
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    color: texture ? "#ffffff" : normalizeColor(color),
    alphaTest: CARD_ALPHA_TEST,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0
  });
  material.userData.textureKey = tKey;
  applyWind(material, wind, { bend });
  materialCache.set(key, material);
  return material;
}

// 阴影用深度材质：同一贴图做 alpha 裁剪 + 同一风摆偏移
export function getCardDepthMaterial(painterKey, color, { species, wind = 0 } = {}) {
  const tKey = textureKey(painterKey, color, species);
  const key = `${tKey}|${windKey(wind, 0)}`;
  if (depthMaterialCache.has(key)) return depthMaterialCache.get(key);
  const texture = getCardTexture(painterKey, color, { species });
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture || undefined,
    alphaTest: texture ? CARD_ALPHA_TEST : 0
  });
  material.userData.textureKey = tKey;
  applyWind(material, wind, { bend: 0 });
  depthMaterialCache.set(key, material);
  return material;
}

// 渲染期把材质装进网格时登记：retain 之前视同活着（同一次渲染里后建的贴图不会把它淘汰掉）
export function issueMaterial(material) {
  if (material) issuedMaterials.add(material);
  return material;
}

// InstancedCards 在 layout effect 里 retain 之后调用：这次提交装进网格的材质都已登记，待定集清空
export function settleIssuedMaterials() {
  issuedMaterials.clear();
}

export function issuedMaterialCount() {
  return issuedMaterials.size;
}

// 纯色实心材质（树干 / 茎 / 花架），按颜色 × 粗糙度缓存
export function getSolidMaterial(color, { roughness = 0.9 } = {}) {
  const key = `${normalizeColor(color)}:${roughness}`;
  if (solidMaterialCache.has(key)) return solidMaterialCache.get(key);
  const material = new THREE.MeshStandardMaterial({ color: normalizeColor(color), roughness, metalness: 0 });
  solidMaterialCache.set(key, material);
  return material;
}

// 活着的实例化部件登记它用的材质：淘汰贴图时跳过仍在用的
export function retainMaterial(material) {
  if (!material) return;
  liveMaterials.set(material, (liveMaterials.get(material) || 0) + 1);
}

// 引用归零时立刻按上限淘汰一轮：换色拖拽留下的中间贴图不用等下一次新建贴图才回收
export function releaseMaterial(material) {
  if (!material) return;
  const count = (liveMaterials.get(material) || 0) - 1;
  if (count <= 0) {
    liveMaterials.delete(material);
    pruneTextures();
  } else {
    liveMaterials.set(material, count);
  }
}

function materialsUsing(tKey) {
  const found = [];
  for (const [key, material] of materialCache) if (material.userData.textureKey === tKey) found.push([materialCache, key, material]);
  for (const [key, material] of depthMaterialCache) if (material.userData.textureKey === tKey) found.push([depthMaterialCache, key, material]);
  return found;
}

// 超出上限时按创建顺序淘汰没有活引用（也没有待定引用）的贴图（连同用它的材质）
export function pruneTextures(limit = TEXTURE_LIMIT) {
  if (textureCache.size <= limit) return 0;
  let removed = 0;
  for (const [tKey, entry] of textureCache) {
    if (textureCache.size <= limit) break;
    const users = materialsUsing(tKey);
    if (users.some(([, , material]) => liveMaterials.has(material) || issuedMaterials.has(material))) continue;
    for (const [cache, key, material] of users) {
      material.dispose();
      cache.delete(key);
    }
    entry.texture?.dispose();
    textureCache.delete(tKey);
    removed += 1;
  }
  return removed;
}

export function textureStats() {
  let bytes = 0;
  let count = 0;
  for (const entry of textureCache.values()) {
    if (!entry.texture) continue;
    count += 1;
    bytes += entry.bytes;
  }
  return { count, bytes };
}

// 预算视角：活着的贴图（有 retain 的材质在用）数 / 字节，以及是否超出数量上限或 64 MiB 字节预算。
// 淘汰永远不碰活贴图，所以 count 超上限就是"真的在用这么多"，stats 会如实报告而不是少算。
export function textureBudget() {
  let liveCount = 0;
  let liveBytes = 0;
  const liveKeys = new Set();
  for (const material of liveMaterials.keys()) if (material.userData?.textureKey) liveKeys.add(material.userData.textureKey);
  for (const key of liveKeys) {
    const entry = textureCache.get(key);
    if (!entry?.texture) continue;
    liveCount += 1;
    liveBytes += entry.bytes;
  }
  const { count, bytes } = textureStats();
  return { count, bytes, liveCount, liveBytes, limit: TEXTURE_LIMIT, byteBudget: TEXTURE_BYTE_BUDGET, overLimit: liveCount > TEXTURE_LIMIT, overBudget: bytes > TEXTURE_BYTE_BUDGET };
}

export function cacheSizes() {
  return { textures: textureCache.size, materials: materialCache.size, depthMaterials: depthMaterialCache.size, solids: solidMaterialCache.size, live: liveMaterials.size };
}

// 释放并清空全部缓存（测试 / 热更新用）
export function resetFoliageCache() {
  for (const entry of textureCache.values()) entry.texture?.dispose();
  for (const material of materialCache.values()) material.dispose();
  for (const material of depthMaterialCache.values()) material.dispose();
  for (const material of solidMaterialCache.values()) material.dispose();
  textureCache.clear();
  materialCache.clear();
  depthMaterialCache.clear();
  solidMaterialCache.clear();
  liveMaterials.clear();
  issuedMaterials.clear();
}
