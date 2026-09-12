import * as THREE from "three";

import { shadeColor } from "../foliage.js";
import { SURFACE_KINDS } from "../geometry.js";

// 表面材质（小径 / 铺装 / 砾石 / 草坪 / 木平台）。
//   第一层是纯色：无 Canvas 2D（jsdom、受限环境）时的兜底，也是贴图的底色；
//   第二层是程序化 CanvasTexture：确定性伪随机、离线、零资产，四边可平铺，按米制 UV 重复 ——
//   Terrain 用 ShapeGeometry / ExtrudeGeometry，其 UV 就是顶点的米制坐标，所以 repeat = 1 / 每张贴图的边长（米）。
//   贴图与材质按种类缓存：所有同类表面共用一份，program 数不随表面数量增长。
//   贴图只在渲染路径（surfaceMaterialFor）里生成，模块加载不碰 document。

export const SURFACE_COLORS = {
  path: "#c9b99a",
  paving: "#b9b3a6",
  gravel: "#cfc6b2",
  lawn: "#80a055",
  deck: "#a87c4f"
};

const SURFACE_ROUGHNESS = { path: 0.9, paving: 0.86, gravel: 0.98, lawn: 0.95, deck: 0.72 };

// 一张贴图覆盖的边长（米）
export const SURFACE_TILE_METRES = { path: 1.2, paving: 1.0, gravel: 0.6, lawn: 1.0, deck: 1.2 };

export const SURFACE_TEXTURE_SIZE = 256;

export function surfaceColor(kind) {
  return SURFACE_COLORS[kind] || SURFACE_COLORS.path;
}

function normalizeKind(kind) {
  return SURFACE_KINDS.includes(kind) ? kind : "path";
}

// 确定性伪随机（LCG）：同一种贴图每次生成一致
function createRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// 画一个圆点，并在贴图边缘处补画到对侧，保证平铺无缝
function wrappedDot(ctx, size, x, y, radius) {
  const offsetsX = [0];
  if (x < radius) offsetsX.push(size);
  if (x > size - radius) offsetsX.push(-size);
  const offsetsY = [0];
  if (y < radius) offsetsY.push(size);
  if (y > size - radius) offsetsY.push(-size);
  for (const ox of offsetsX) {
    for (const oy of offsetsY) {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// —— 画笔：(ctx, size, base) ——

// 小径：3×3 不规则石板，深色接缝，石面微斑
function paintPath(ctx, size, base) {
  const random = createRandom(101);
  ctx.fillStyle = shadeColor(base, 0.6);
  ctx.fillRect(0, 0, size, size);
  const cells = 3;
  const cell = size / cells;
  const gap = size * 0.03;
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const shrinkX = random() * cell * 0.12;
      const shrinkY = random() * cell * 0.12;
      const x = col * cell + gap / 2 + shrinkX / 2;
      const y = row * cell + gap / 2 + shrinkY / 2;
      const width = cell - gap - shrinkX;
      const height = cell - gap - shrinkY;
      ctx.fillStyle = shadeColor(base, 0.88 + random() * 0.26);
      roundedRect(ctx, x, y, width, height, size * 0.035);
      ctx.fill();
      ctx.fillStyle = shadeColor(base, 0.78 + random() * 0.12);
      for (let dot = 0; dot < 7; dot += 1) {
        ctx.beginPath();
        ctx.arc(x + width * (0.1 + random() * 0.8), y + height * (0.1 + random() * 0.8), size * (0.006 + random() * 0.012), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

// 铺装：4×4 方砖，细缝，砖面明暗微差
function paintPaving(ctx, size, base) {
  const random = createRandom(211);
  ctx.fillStyle = shadeColor(base, 0.66);
  ctx.fillRect(0, 0, size, size);
  const cells = 4;
  const cell = size / cells;
  const joint = Math.max(size * 0.012, 2);
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      ctx.fillStyle = shadeColor(base, 0.92 + random() * 0.16);
      ctx.fillRect(col * cell + joint / 2, row * cell + joint / 2, cell - joint, cell - joint);
      ctx.fillStyle = shadeColor(base, 1.08);
      ctx.fillRect(col * cell + joint / 2, row * cell + joint / 2, cell - joint, Math.max(size * 0.006, 1));
    }
  }
}

// 砾石：底色 + 大量深浅不一的小石子（边缘回绕，无缝）
function paintGravel(ctx, size, base) {
  const random = createRandom(307);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let dot = 0; dot < 1400; dot += 1) {
    ctx.fillStyle = shadeColor(base, 0.7 + random() * 0.58);
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.004 + random() * 0.011));
  }
}

// 草坪：底色 + 短草叶笔触（边缘回绕）
function paintLawn(ctx, size, base) {
  const random = createRandom(419);
  ctx.fillStyle = shadeColor(base, 0.94);
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = "round";
  for (let blade = 0; blade < 900; blade += 1) {
    const x = random() * size;
    const y = random() * size;
    const length = size * (0.02 + random() * 0.035);
    const lean = (random() - 0.5) * length;
    ctx.strokeStyle = shadeColor(base, 0.72 + random() * 0.6);
    ctx.lineWidth = size * (0.004 + random() * 0.004);
    const wrapX = x < length ? size : x > size - length ? -size : 0;
    const wrapY = y < length ? size : y > size - length ? -size : 0;
    for (const ox of wrapX ? [0, wrapX] : [0]) {
      for (const oy of wrapY ? [0, wrapY] : [0]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + lean, y + oy - length);
        ctx.stroke();
      }
    }
  }
}

// 木平台：横向木板 + 深色板缝 + 木纹细线
function paintDeck(ctx, size, base) {
  const random = createRandom(523);
  ctx.fillStyle = shadeColor(base, 0.5);
  ctx.fillRect(0, 0, size, size);
  const planks = 6;
  const plank = size / planks;
  const joint = Math.max(size * 0.014, 2);
  for (let row = 0; row < planks; row += 1) {
    const top = row * plank + joint / 2;
    ctx.fillStyle = shadeColor(base, 0.9 + random() * 0.22);
    ctx.fillRect(0, top, size, plank - joint);
    ctx.strokeStyle = shadeColor(base, 0.74 + random() * 0.1);
    ctx.lineWidth = Math.max(size * 0.003, 1);
    const grains = 4 + Math.floor(random() * 4);
    for (let grain = 0; grain < grains; grain += 1) {
      const y = top + plank * (0.12 + random() * 0.76);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + (random() - 0.5) * plank * 0.16, size * 0.66, y + (random() - 0.5) * plank * 0.16, size, y);
      ctx.stroke();
    }
  }
}

const PAINTERS = { path: paintPath, paving: paintPaving, gravel: paintGravel, lawn: paintLawn, deck: paintDeck };

const textureCache = new Map();
const materialCache = new Map();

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

// 程序化贴图（按种类缓存）；没有 Canvas 2D 时返回 null（材质退回纯色）。
export function getSurfaceTexture(kind) {
  const key = normalizeKind(kind);
  if (textureCache.has(key)) return textureCache.get(key);
  const target = createCanvas2D(SURFACE_TEXTURE_SIZE);
  let texture = null;
  if (target) {
    PAINTERS[key](target.ctx, SURFACE_TEXTURE_SIZE, SURFACE_COLORS[key]);
    texture = new THREE.CanvasTexture(target.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    const perMetre = 1 / SURFACE_TILE_METRES[key];
    texture.repeat.set(perMetre, perMetre);
    texture.anisotropy = 4;
  }
  textureCache.set(key, texture);
  return texture;
}

// 表面材质（按种类缓存，所有同类表面共用）。
export function surfaceMaterialFor(kind) {
  const key = normalizeKind(kind);
  if (materialCache.has(key)) return materialCache.get(key);
  const map = getSurfaceTexture(key);
  const material = new THREE.MeshStandardMaterial({
    color: map ? "#ffffff" : SURFACE_COLORS[key],
    map,
    roughness: SURFACE_ROUGHNESS[key],
    metalness: 0
  });
  materialCache.set(key, material);
  return material;
}

// 释放并清空缓存（测试 / 热更新用）。
export function resetSurfaceMaterials() {
  for (const texture of textureCache.values()) texture?.dispose();
  for (const material of materialCache.values()) material.dispose();
  textureCache.clear();
  materialCache.clear();
}
