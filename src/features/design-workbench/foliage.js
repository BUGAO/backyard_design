// 程序化植被贴图与渲染资源缓存。
//
// 思路：游戏植被的标准做法——把叶簇/花瓣/草叶画进带透明通道的
// CanvasTexture，贴在交叉面片（foliage cards）上做 alpha 裁剪渲染。
// 所有纹理/材质按 (种类 × 颜色) 键控缓存，几何体全局共享，
// 因此同种植物无论多少株都只产生一份 GPU 资源。

import * as THREE from "three";

const textureCache = new Map();
const materialCache = new Map();
const depthMaterialCache = new Map();
let sharedPlaneGeometry = null;

export function getPlaneGeometry() {
  if (!sharedPlaneGeometry) {
    sharedPlaneGeometry = new THREE.PlaneGeometry(1, 1);
  }
  return sharedPlaneGeometry;
}

// 确定性伪随机（LCG），保证同一纹理每次生成一致
function createRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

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

function buildTexture(key, size, painter) {
  if (textureCache.has(key)) return textureCache.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  painter(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  textureCache.set(key, texture);
  return texture;
}

// 叶簇：中心致密、边缘松散的椭圆叶片团，用于树冠与灌木
function leafClusterTexture(color) {
  return buildTexture(`leaf:${color}`, 256, (ctx, size) => {
    const random = createRandom(7);
    const center = size / 2;
    for (let i = 0; i < 150; i += 1) {
      const angle = random() * Math.PI * 2;
      const dist = Math.sqrt(random()) * size * 0.42;
      const x = center + Math.cos(angle) * dist;
      const y = center + Math.sin(angle) * dist * 0.92;
      const leafLength = size * (0.035 + random() * 0.045);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(random() * Math.PI * 2);
      ctx.fillStyle = shadeColor(color, 0.68 + random() * 0.62);
      ctx.beginPath();
      ctx.ellipse(0, 0, leafLength * 0.42, leafLength, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
}

// 花瓣盘：放射状花瓣 + 花心，用于菊形花
function petalTexture(color, petals = 14, center = "#8a5a28") {
  return buildTexture(`petal:${color}:${petals}`, 128, (ctx, size) => {
    const random = createRandom(13);
    const mid = size / 2;
    for (let i = 0; i < petals; i += 1) {
      const angle = (i / petals) * Math.PI * 2;
      ctx.save();
      ctx.translate(mid, mid);
      ctx.rotate(angle);
      ctx.fillStyle = shadeColor(color, 0.9 + random() * 0.25);
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.3, size * 0.075, size * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = center;
    ctx.beginPath();
    ctx.arc(mid, mid, size * 0.13, 0, Math.PI * 2);
    ctx.fill();
  });
}

// 草叶：一丛尖端渐细、微微弯曲的叶片
function grassTexture(color) {
  return buildTexture(`grass:${color}`, 256, (ctx, size) => {
    const random = createRandom(23);
    for (let i = 0; i < 22; i += 1) {
      const baseX = size * (0.18 + random() * 0.64);
      const lean = (random() - 0.5) * size * 0.4;
      const top = size * (0.02 + random() * 0.22);
      const width = size * (0.012 + random() * 0.014);
      ctx.fillStyle = shadeColor(color, 0.72 + random() * 0.55);
      ctx.beginPath();
      ctx.moveTo(baseX - width, size);
      ctx.quadraticCurveTo(baseX - width * 0.4 + lean * 0.4, size * 0.5, baseX + lean, top);
      ctx.quadraticCurveTo(baseX + width * 0.4 + lean * 0.4, size * 0.5, baseX + width, size);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// 阔叶：单片带主脉的尖椭圆叶（玉簪/矾根等叶丛植物，每叶一张卡）
function broadLeafTexture(color) {
  return buildTexture(`broadleaf:${color}`, 128, (ctx, size) => {
    const mid = size / 2;
    const gradient = ctx.createLinearGradient(mid, size, mid, 0);
    gradient.addColorStop(0, shadeColor(color, 0.7));
    gradient.addColorStop(0.6, color);
    gradient.addColorStop(1, shadeColor(color, 1.18));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(mid, size * 0.98);
    ctx.bezierCurveTo(size * 0.08, size * 0.72, size * 0.12, size * 0.3, mid, size * 0.02);
    ctx.bezierCurveTo(size * 0.88, size * 0.3, size * 0.92, size * 0.72, mid, size * 0.98);
    ctx.fill();
    ctx.strokeStyle = shadeColor(color, 0.6);
    ctx.lineWidth = size * 0.015;
    ctx.beginPath();
    ctx.moveTo(mid, size * 0.96);
    ctx.lineTo(mid, size * 0.06);
    ctx.stroke();
    for (let i = 1; i <= 4; i += 1) {
      const y = size * (0.15 + i * 0.17);
      ctx.beginPath();
      ctx.moveTo(mid, y);
      ctx.lineTo(mid - size * 0.22, y + size * 0.1);
      ctx.moveTo(mid, y);
      ctx.lineTo(mid + size * 0.22, y + size * 0.1);
      ctx.stroke();
    }
  });
}

// 剑叶：直立的宽剑形叶扇（鸢尾）
function swordTexture(color) {
  return buildTexture(`sword:${color}`, 256, (ctx, size) => {
    const random = createRandom(31);
    for (let i = 0; i < 7; i += 1) {
      const baseX = size * (0.22 + i * 0.095);
      const lean = (i - 3) * size * 0.05;
      const top = size * (0.04 + random() * 0.14);
      const width = size * (0.028 + random() * 0.014);
      ctx.fillStyle = shadeColor(color, 0.75 + random() * 0.45);
      ctx.beginPath();
      ctx.moveTo(baseX - width, size);
      ctx.quadraticCurveTo(baseX - width * 0.3 + lean * 0.5, size * 0.45, baseX + lean, top);
      ctx.quadraticCurveTo(baseX + width * 0.3 + lean * 0.5, size * 0.45, baseX + width, size);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// 松柏：层叠下垂的枝层剪影（塔形常绿）
function coniferTexture(color) {
  return buildTexture(`conifer:${color}`, 256, (ctx, size) => {
    const mid = size / 2;
    ctx.fillStyle = "#5b3a26";
    ctx.fillRect(mid - size * 0.015, size * 0.55, size * 0.03, size * 0.45);
    for (let layer = 7; layer >= 0; layer -= 1) {
      const yTop = size * (0.04 + layer * 0.115);
      const half = size * (0.05 + layer * 0.052);
      const drop = size * 0.16;
      ctx.fillStyle = shadeColor(color, layer % 2 === 0 ? 1.0 : 0.82);
      ctx.beginPath();
      ctx.moveTo(mid, yTop);
      ctx.lineTo(mid - half, yTop + drop);
      ctx.quadraticCurveTo(mid, yTop + drop * 0.72, mid + half, yTop + drop);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// 实叶填充：不透明的叶片马赛克，用于修剪球等实心体表面
function leafFillTexture(color) {
  return buildTexture(`leaffill:${color}`, 256, (ctx, size) => {
    const random = createRandom(41);
    ctx.fillStyle = shadeColor(color, 0.55);
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 240; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const leafLength = size * (0.03 + random() * 0.04);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(random() * Math.PI * 2);
      ctx.fillStyle = shadeColor(color, 0.7 + random() * 0.6);
      ctx.beginPath();
      ctx.ellipse(0, 0, leafLength * 0.42, leafLength, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
}

// 小花密铺（绣球/木绣球花球表面）：不透明的四瓣小花马赛克
function floretTexture(color) {
  return buildTexture(`floret:${color}`, 256, (ctx, size) => {
    const random = createRandom(61);
    ctx.fillStyle = shadeColor(color, 0.72);
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 80; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const radius = size * (0.02 + random() * 0.012);
      const tone = 0.88 + random() * 0.35;
      ctx.fillStyle = shadeColor(color, tone);
      for (let petal = 0; petal < 4; petal += 1) {
        const angle = (petal / 4) * Math.PI * 2 + random();
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = shadeColor(color, tone * 1.35);
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// 分瓣花冠（郁金香/百合）：竖向花瓣条纹，瓣缘深色分界
function cupPetalTexture(color) {
  return buildTexture(`cuppetal:${color}`, 128, (ctx, size) => {
    const petals = 6;
    for (let i = 0; i < petals; i += 1) {
      const left = (i / petals) * size;
      const width = size / petals;
      const gradient = ctx.createLinearGradient(left, 0, left + width, 0);
      gradient.addColorStop(0, shadeColor(color, 0.68));
      gradient.addColorStop(0.5, shadeColor(color, 1.12));
      gradient.addColorStop(1, shadeColor(color, 0.68));
      ctx.fillStyle = gradient;
      ctx.fillRect(left, 0, width, size);
    }
    // 瓣尖弧线
    ctx.strokeStyle = shadeColor(color, 0.55);
    ctx.lineWidth = size * 0.02;
    for (let i = 0; i < petals; i += 1) {
      const mid = (i + 0.5) * (size / petals);
      ctx.beginPath();
      ctx.arc(mid, size * 0.06, size / petals * 0.52, Math.PI * 0.15, Math.PI * 0.85, true);
      ctx.stroke();
    }
  });
}

// 单片花瓣（月季立体花瓣用）：基部收窄、瓣缘圆润外翻，底深缘浅
function rosePetalTexture(color) {
  return buildTexture(`rosepetal:${color}`, 128, (ctx, size) => {
    const mid = size / 2;
    const gradient = ctx.createLinearGradient(mid, size, mid, 0);
    gradient.addColorStop(0, shadeColor(color, 0.62));
    gradient.addColorStop(0.45, shadeColor(color, 0.95));
    gradient.addColorStop(0.85, shadeColor(color, 1.22));
    gradient.addColorStop(1, shadeColor(color, 1.35));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(mid, size * 0.98);
    ctx.bezierCurveTo(size * 0.02, size * 0.82, size * 0.0, size * 0.18, mid * 0.55, size * 0.05);
    ctx.quadraticCurveTo(mid, size * 0.12, mid * 1.45, size * 0.05);
    ctx.bezierCurveTo(size, size * 0.18, size * 0.98, size * 0.82, mid, size * 0.98);
    ctx.fill();
    // 瓣缘高光
    ctx.strokeStyle = shadeColor(color, 1.4);
    ctx.lineWidth = size * 0.025;
    ctx.beginPath();
    ctx.moveTo(mid * 0.55, size * 0.08);
    ctx.quadraticCurveTo(mid, size * 0.15, mid * 1.45, size * 0.08);
    ctx.stroke();
  });
}

// 单朵四瓣小花（绣球小花球用）：四片圆瓣 + 花心
function floretCardTexture(color) {
  return buildTexture(`floretcard:${color}`, 64, (ctx, size) => {
    const mid = size / 2;
    const petalRadius = size * 0.24;
    for (let petal = 0; petal < 4; petal += 1) {
      const angle = (petal / 4) * Math.PI * 2 + Math.PI / 4;
      ctx.fillStyle = shadeColor(color, petal % 2 === 0 ? 1.05 : 0.92);
      ctx.beginPath();
      ctx.arc(mid + Math.cos(angle) * size * 0.21, mid + Math.sin(angle) * size * 0.21, petalRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = shadeColor(color, 1.45);
    ctx.beginPath();
    ctx.arc(mid, mid, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
  });
}

const TEXTURE_BUILDERS = {
  leaf: leafClusterTexture,
  petal: petalTexture,
  grass: grassTexture,
  broadleaf: broadLeafTexture,
  sword: swordTexture,
  conifer: coniferTexture,
  leaffill: leafFillTexture,
  floret: floretTexture,
  cuppetal: cupPetalTexture,
  rosepetal: rosePetalTexture,
  floretcard: floretCardTexture
};

// 花朵表面材质（不透明贴图，贴在花球/花冠等实心花体上）
const surfaceMaterialCache = new Map();

export function getSurfaceMaterial(kind, color) {
  const key = `${kind}:${color}`;
  if (surfaceMaterialCache.has(key)) return surfaceMaterialCache.get(key);
  const material = new THREE.MeshStandardMaterial({
    map: TEXTURE_BUILDERS[kind](color),
    roughness: 0.62,
    metalness: 0
  });
  surfaceMaterialCache.set(key, material);
  return material;
}

// 实心体表面材质（不透明叶面填充），用于修剪球、树冠内核等
const fillMaterialCache = new Map();

export function getFillMaterial(color = "#4f7344") {
  const key = `fill:${color}`;
  if (fillMaterialCache.has(key)) return fillMaterialCache.get(key);
  const texture = leafFillTexture(color);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });
  fillMaterialCache.set(key, material);
  return material;
}

// alpha 裁剪的植被卡材质（含阴影用深度材质），按 kind:color 缓存
export function getCardMaterial(kind, color = "#4f7344") {
  const key = `${kind}:${color}`;
  if (materialCache.has(key)) return materialCache.get(key);
  const texture = TEXTURE_BUILDERS[kind](color);
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0
  });
  materialCache.set(key, material);
  return material;
}

export function getCardDepthMaterial(kind, color = "#4f7344") {
  const key = `${kind}:${color}`;
  if (depthMaterialCache.has(key)) return depthMaterialCache.get(key);
  const texture = TEXTURE_BUILDERS[kind](color);
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture,
    alphaTest: 0.45
  });
  depthMaterialCache.set(key, material);
  return material;
}
