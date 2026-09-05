// 植被贴图 / 材质缓存与工厂。
//
// 画笔（scene/plants/painters）把叶簇 / 花序画进 512px 带透明通道的 CanvasTexture，贴在实例化的卡片几何上做
// alpha 裁剪渲染；贴图按 (画笔 × 颜色 [× 物种]) 缓存，材质再按 (贴图 × 风摆 × 法线弯曲) 缓存，
// 同物种无论多少株只产生一份 GPU 资源。阴影用的深度材质共用同一张贴图与同一份风摆偏移（阴影随叶片摆动）。
// 贴图只在渲染路径里生成：没有 Canvas 2D（jsdom、受限环境）时材质退回纯色，模块加载不碰 document。
// 缓存上限 TEXTURE_LIMIT：超出时淘汰最早创建且当前没有活着的实例化部件引用的贴图（retain / release 计数）。

import * as THREE from "three";

import { createRandom, hashSeed } from "./scene/plants/painters/common.js";
import { PAINTERS } from "./scene/plants/painters/index.js";
import { applyWind } from "./scene/plants/wind.js";

export const CARD_TEXTURE_SIZE = 512;
export const CARD_ALPHA_TEST = 0.4;
export const TEXTURE_LIMIT = 40;
// RGBA + 完整 mip 链 ≈ 4/3 倍
export const TEXTURE_BYTES = Math.round(CARD_TEXTURE_SIZE * CARD_TEXTURE_SIZE * 4 * (4 / 3));

const textureCache = new Map(); // textureKey → { texture, bytes }
const materialCache = new Map(); // materialKey → material
const depthMaterialCache = new Map();
const solidMaterialCache = new Map();
const liveMaterials = new Map(); // material → 引用计数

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

// 调用画笔把卡画进 ctx（渲染路径与测试共用）
export function paintCard(ctx, painterKey, color, { species, size = CARD_TEXTURE_SIZE } = {}) {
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
  const target = createCanvas2D(CARD_TEXTURE_SIZE);
  let texture = null;
  if (target) {
    paintCard(target.ctx, painterKey, color, { species });
    texture = new THREE.CanvasTexture(target.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.userData.key = key;
  }
  textureCache.set(key, { texture, bytes: texture ? TEXTURE_BYTES : 0 });
  pruneTextures();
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

export function releaseMaterial(material) {
  if (!material) return;
  const count = (liveMaterials.get(material) || 0) - 1;
  if (count <= 0) liveMaterials.delete(material);
  else liveMaterials.set(material, count);
}

function materialsUsing(tKey) {
  const found = [];
  for (const [key, material] of materialCache) if (material.userData.textureKey === tKey) found.push([materialCache, key, material]);
  for (const [key, material] of depthMaterialCache) if (material.userData.textureKey === tKey) found.push([depthMaterialCache, key, material]);
  return found;
}

// 超出上限时按创建顺序淘汰没有活引用的贴图（连同用它的材质）
export function pruneTextures(limit = TEXTURE_LIMIT) {
  if (textureCache.size <= limit) return 0;
  let removed = 0;
  for (const [tKey, entry] of textureCache) {
    if (textureCache.size <= limit) break;
    const users = materialsUsing(tKey);
    if (users.some(([, , material]) => liveMaterials.has(material))) continue;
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
}
