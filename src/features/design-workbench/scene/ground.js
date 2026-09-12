import * as THREE from "three";

// 地面材质（草坪 / 床土 / 护根 / 台地面 / 砾石）：程序化 512px CanvasTexture + 由明度派生的凹凸 / 粗糙度贴图。
// 材质按 (种类 × 每米重复) 模块级缓存：同种地面无论多少块都只有一份 GPU 资源，所有地面材质共享一个 program。
//
// 贴图坐标不用几何体自带的 UV：草坪是 BoxGeometry（每面 0..1）、床板是 ExtrudeGeometry（米制）、台地面是 PlaneGeometry，
// 三种几何体要同一套"按米平铺"的贴图，最省事的办法是顶点着色器按世界坐标投影（法线朝上取 xz、朝 x 取 zy、朝 z 取 xy）。
// 于是地面贴图钉在世界上：拖动台地时贴图不跟着滑、缩放床位不拉伸，也不需要按尺寸复制材质。
// 防平铺：片元里对 map 采两次（第二次 UV 旋转 37°、缩放 0.53、平移），按 0.5 混合，1m 的重复周期看不出来。
// customProgramCacheKey 固定字符串：所有地面材质共享一个 program（每米重复是 uniform，不进 define）。
//
// 贴图只在渲染路径（getGroundMaterial）里生成；没有 Canvas 2D（jsdom、受限环境）时退回纯色材质，模块加载不碰 document。
// 画笔 (ctx, size, base) 是纯函数（确定性伪随机），单测用假 ctx 记录调用序列验证确定性。

export const GROUND_KINDS = ["lawn", "soil", "mulch", "terrace", "gravel"];

// 底色：床土 / 护根 / 砾石沿用旧平涂色；草坪 / 台地面在阶段 3 压深加饱和（旧 #91aa68 / #a3b578 在太阳 1.9 + PMREM
// 下被 ACES 抬成粉白薄荷色——用户反馈"草坪偏淡"）。验证脚本只按相对色差采样草坪（平移跟随 / 纸底对比），不写死数值。
export const GROUND_COLORS = {
  lawn: "#78984d",
  soil: "#8a6f4d",
  mulch: "#6b4a34",
  terrace: "#8aa25c",
  gravel: "#cfc6b2"
};

export const GROUND_ROUGHNESS = { lawn: 0.94, soil: 0.98, mulch: 0.96, terrace: 0.95, gravel: 0.9 };

// three 的 bump 用屏幕空间导数，数值偏小才"微妙"
export const GROUND_BUMP_SCALE = { lawn: 0.35, soil: 0.45, mulch: 0.55, terrace: 0.3, gravel: 0.5 };

// 一张贴图覆盖的边长（米）= 默认 repeatM
export const GROUND_TILE_METRES = { lawn: 1.0, soil: 1.0, mulch: 0.8, terrace: 1.0, gravel: 0.6 };

export const GROUND_TEXTURE_SIZE = 512;
export const GROUND_PROGRAM_KEY = "garden-ground-v1";
export const ANTI_TILING = { angleDeg: 37, scale: 0.53, mix: 0.5 };

function normalizeKind(kind) {
  return GROUND_KINDS.includes(kind) ? kind : "lawn";
}

// —— 颜色工具（不依赖 foliage.js，方便植物侧重构） ——

function hexToRgb(hex) {
  const value = typeof hex === "string" && hex.startsWith("#") ? hex.slice(1) : "888888";
  const expanded = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const num = parseInt(expanded, 16);
  if (Number.isNaN(num)) return [136, 136, 136];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex([r, g, b]) {
  const clamp = (channel) => Math.min(255, Math.max(0, Math.round(channel)));
  return `#${((clamp(r) << 16) | (clamp(g) << 8) | clamp(b)).toString(16).padStart(6, "0")}`;
}

export function shade(hex, factor) {
  return rgbToHex(hexToRgb(hex).map((channel) => channel * factor));
}

export function mixColor(a, b, t) {
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  const amount = Math.min(1, Math.max(0, t));
  return rgbToHex(from.map((channel, index) => channel + (to[index] - channel) * amount));
}

// 确定性伪随机（LCG）：同一种贴图每次生成一致
function createRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// —— 无缝平铺：靠近贴图边缘的笔触补画到对侧 ——

function wrapOffsets(value, size, extent) {
  const offsets = [0];
  if (value < extent) offsets.push(size);
  if (value > size - extent) offsets.push(-size);
  return offsets;
}

function wrapped(size, x, y, extent, draw) {
  for (const ox of wrapOffsets(x, size, extent)) {
    for (const oy of wrapOffsets(y, size, extent)) draw(x + ox, y + oy);
  }
}

function dot(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function wrappedDot(ctx, size, x, y, radius) {
  wrapped(size, x, y, radius, (px, py) => dot(ctx, px, py, radius));
}

function wrappedStroke(ctx, size, x, y, dx, dy) {
  wrapped(size, x, y, Math.hypot(dx, dy) + 2, (px, py) => {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + dx, py + dy);
    ctx.stroke();
  });
}

// 树皮碎片 / 护根木片：旋转的椭圆片 + 上缘一道高光
function wrappedChip(ctx, size, x, y, length, width, angle, fill, edge) {
  wrapped(size, x, y, length, (px, py) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(0, 0, length / 2, width / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-length * 0.4, -width * 0.36);
      ctx.lineTo(length * 0.4, -width * 0.36);
      ctx.stroke();
    }
    ctx.restore();
  });
}

// —— 画笔：(ctx, size, base) ——

// 草：软斑（疏密）+ 短草叶笔触（底深尖浅的随机明暗）+ 少量枯黄叶尖；台地面是偏干的草
function paintGrass(ctx, size, base, { seed, blades, dry, dryMix, bare }) {
  const random = createRandom(seed);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(base, 0.96);
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 0.3;
  for (let patch = 0; patch < 70; patch += 1) {
    ctx.fillStyle = mixColor(shade(base, 0.9 + random() * 0.18), dry, dryMix * random());
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.05 + random() * 0.1));
  }
  if (bare > 0) {
    ctx.globalAlpha = 0.22;
    for (let patch = 0; patch < bare; patch += 1) {
      ctx.fillStyle = "#a08a63";
      wrappedDot(ctx, size, random() * size, random() * size, size * (0.03 + random() * 0.06));
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "round";
  for (let blade = 0; blade < blades; blade += 1) {
    const x = random() * size;
    const y = random() * size;
    const length = size * (0.012 + random() * 0.03);
    const lean = (random() - 0.5) * length * 1.2;
    ctx.strokeStyle = mixColor(shade(base, 0.8 + random() * 0.42), dry, dryMix * random());
    ctx.lineWidth = size * (0.002 + random() * 0.003);
    wrappedStroke(ctx, size, x, y, lean, -length);
  }
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = size * 0.0025;
  for (let tip = 0; tip < 90; tip += 1) {
    const x = random() * size;
    const y = random() * size;
    const length = size * (0.01 + random() * 0.015);
    ctx.strokeStyle = mixColor(shade(base, 1.1), dry, 0.5);
    wrappedStroke(ctx, size, x, y, (random() - 0.5) * length, -length);
  }
  ctx.globalAlpha = 1;
}

function paintLawn(ctx, size, base) {
  paintGrass(ctx, size, base, { seed: 1201, blades: 1500, dry: "#c9b86a", dryMix: 0.15, bare: 0 });
}

function paintTerrace(ctx, size, base) {
  paintGrass(ctx, size, base, { seed: 1907, blades: 1100, dry: "#c4b876", dryMix: 0.45, bare: 14 });
}

// 床土：软斑 + 大量颗粒 + 树皮碎片 + 小石子
function paintSoil(ctx, size, base) {
  const random = createRandom(2311);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(base, 0.95);
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 0.35;
  for (let patch = 0; patch < 60; patch += 1) {
    ctx.fillStyle = shade(base, 0.84 + random() * 0.26);
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.04 + random() * 0.08));
  }
  ctx.globalAlpha = 1;
  for (let grain = 0; grain < 1800; grain += 1) {
    ctx.fillStyle = shade(base, 0.7 + random() * 0.6);
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.002 + random() * 0.004));
  }
  for (let flake = 0; flake < 48; flake += 1) {
    const length = size * (0.02 + random() * 0.03);
    const width = size * (0.008 + random() * 0.008);
    wrappedChip(ctx, size, random() * size, random() * size, length, width, random() * Math.PI, shade(base, 0.72 + random() * 0.2), shade(base, 1.15));
  }
  for (let pebble = 0; pebble < 36; pebble += 1) {
    ctx.fillStyle = shade(base, 1.15 + random() * 0.25);
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.003 + random() * 0.004));
  }
}

// 护根：深底 + 层叠木片（明暗差大，上缘高光）
function paintMulch(ctx, size, base) {
  const random = createRandom(3407);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(base, 0.7);
  ctx.fillRect(0, 0, size, size);
  for (let chip = 0; chip < 300; chip += 1) {
    const length = size * (0.025 + random() * 0.045);
    const width = size * (0.008 + random() * 0.01);
    wrappedChip(ctx, size, random() * size, random() * size, length, width, random() * Math.PI, shade(base, 0.7 + random() * 0.6), shade(base, 1.35));
  }
}

// 砾石：沙底 + 石子（每颗一个偏移的暗影点 + 一个高光点，烘焙出体积）
function paintGravel(ctx, size, base) {
  const random = createRandom(4507);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(base, 0.92);
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 0.5;
  for (let patch = 0; patch < 40; patch += 1) {
    ctx.fillStyle = shade(base, 0.9 + random() * 0.18);
    wrappedDot(ctx, size, random() * size, random() * size, size * (0.05 + random() * 0.07));
  }
  ctx.globalAlpha = 1;
  for (let stone = 0; stone < 1500; stone += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = size * (0.003 + random() * 0.008);
    ctx.fillStyle = shade(base, 0.66);
    wrappedDot(ctx, size, x + radius * 0.35, y + radius * 0.4, radius);
    ctx.fillStyle = shade(base, 0.78 + random() * 0.5);
    wrappedDot(ctx, size, x, y, radius);
    ctx.fillStyle = shade(base, 1.3);
    wrappedDot(ctx, size, x - radius * 0.3, y - radius * 0.3, radius * 0.3);
  }
}

export const GROUND_PAINTERS = { lawn: paintLawn, soil: paintSoil, mulch: paintMulch, terrace: paintTerrace, gravel: paintGravel };

// 画一种地面的颜色贴图（纯函数；未知种类按草坪）
export function paintGround(kind, ctx, size = GROUND_TEXTURE_SIZE, base = GROUND_COLORS[normalizeKind(kind)]) {
  GROUND_PAINTERS[normalizeKind(kind)](ctx, size, base);
}

// 由颜色贴图的明度派生凹凸（R：高度，亮 = 高，按贴图内的明度范围拉伸到 0..255）与粗糙度（G：种类粗糙度，亮处略光滑）。
// three 的 bumpMap 读 .x、roughnessMap 读 .g，所以一张贴图两用。
export function heightRoughnessPixels(rgba, roughness) {
  const count = rgba.length >> 2;
  const luminance = new Float32Array(count);
  let min = Infinity;
  let max = -Infinity;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const value = (0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2]) / 255;
    luminance[index] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min > 1e-6 ? max - min : 1;
  const out = new Uint8ClampedArray(rgba.length);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const height = (luminance[index] - min) / range;
    out[offset] = Math.round(height * 255);
    out[offset + 1] = Math.round(Math.min(1, Math.max(0, roughness * (1.06 - 0.12 * height))) * 255);
    out[offset + 2] = 0;
    out[offset + 3] = 255;
  }
  return out;
}

// —— 着色器补丁（纯函数，作用在 onBeforeCompile 的 shader 对象上） ——

const GROUND_VERTEX_PARS = "uniform float uGroundRepeat;\n";

// 世界坐标投影 UV：接在 worldpos_vertex 之后（transformed / objectNormal 都已就绪），覆盖 map / bump / roughness 的 varying
const GROUND_VERTEX_UV = /* glsl */ `#include <worldpos_vertex>
{
	vec4 gardenGroundWorld = modelMatrix * vec4( transformed, 1.0 );
	vec3 gardenGroundNormal = normalize( mat3( modelMatrix ) * objectNormal );
	vec3 gardenGroundAbs = abs( gardenGroundNormal );
	vec2 gardenGroundUv = gardenGroundAbs.y >= max( gardenGroundAbs.x, gardenGroundAbs.z )
		? gardenGroundWorld.xz
		: ( gardenGroundAbs.x > gardenGroundAbs.z ? gardenGroundWorld.zy : gardenGroundWorld.xy );
	gardenGroundUv *= uGroundRepeat;
	#ifdef USE_MAP
		vMapUv = gardenGroundUv;
	#endif
	#ifdef USE_BUMPMAP
		vBumpMapUv = gardenGroundUv;
	#endif
	#ifdef USE_ROUGHNESSMAP
		vRoughnessMapUv = gardenGroundUv;
	#endif
}
`;

function glslFloat(value) {
  const text = value.toFixed(4);
  return text.includes(".") ? text : `${text}.0`;
}

// 二次采样防平铺：第二次 UV 旋转 angleDeg、缩放 scale、平移，按 mix 混合
export function antiTilingMapFragment({ angleDeg, scale, mix } = ANTI_TILING) {
  const angle = (angleDeg * Math.PI) / 180;
  const c = glslFloat(Math.cos(angle));
  const s = glslFloat(Math.sin(angle));
  return /* glsl */ `#ifdef USE_MAP
	vec2 gardenGroundUv2 = mat2( ${c}, ${s}, -${s}, ${c} ) * vMapUv * ${glslFloat(scale)} + vec2( 0.37, 0.61 );
	vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( map, gardenGroundUv2 ), ${glslFloat(mix)} );
	diffuseColor *= sampledDiffuseColor;
#endif
`;
}

const GROUND_MAP_FRAGMENT = antiTilingMapFragment();

// shader = { vertexShader, fragmentShader, uniforms }（three 传给 onBeforeCompile 的对象）；repeat = 每米重复次数
export function patchGroundShader(shader, repeat = 1) {
  shader.uniforms.uGroundRepeat = { value: repeat };
  shader.vertexShader = GROUND_VERTEX_PARS + shader.vertexShader.replace("#include <worldpos_vertex>", GROUND_VERTEX_UV);
  shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", GROUND_MAP_FRAGMENT);
  return shader;
}

// 给材质挂上地面着色器补丁：世界坐标 UV（每 tileM 米重复一次）+ 防平铺；program 缓存键固定
export function applyGroundShader(material, tileM = 1) {
  const repeat = 1 / Math.max(tileM, 0.01);
  material.onBeforeCompile = (shader) => patchGroundShader(shader, repeat);
  material.customProgramCacheKey = () => GROUND_PROGRAM_KEY;
  return material;
}

// —— 贴图与材质缓存（模块级，只建一次） ——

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

function repeatingTexture(canvas, anisotropy) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

// 一种地面的贴图 { map, dataMap }（按种类缓存）；没有 Canvas 2D 时返回 null（材质退回纯色）。
export function getGroundTextures(kind) {
  const key = normalizeKind(kind);
  if (textureCache.has(key)) return textureCache.get(key);
  const size = GROUND_TEXTURE_SIZE;
  const color = createCanvas2D(size);
  let textures = null;
  if (color) {
    paintGround(key, color.ctx, size, GROUND_COLORS[key]);
    const map = repeatingTexture(color.canvas, 8);
    map.colorSpace = THREE.SRGBColorSpace;
    let dataMap = null;
    const data = createCanvas2D(size);
    if (data) {
      try {
        const source = color.ctx.getImageData(0, 0, size, size);
        const image = data.ctx.createImageData(size, size);
        image.data.set(heightRoughnessPixels(source.data, GROUND_ROUGHNESS[key]));
        data.ctx.putImageData(image, 0, 0);
        dataMap = repeatingTexture(data.canvas, 4);
      } catch {
        dataMap = null;
      }
    }
    textures = { map, dataMap };
  }
  textureCache.set(key, textures);
  return textures;
}

// 地面材质：kind ∈ GROUND_KINDS（未知按草坪）；repeatM = 贴图每多少米重复一次（默认 GROUND_TILE_METRES）。
// 同 (kind, repeatM) 共用一个材质对象；有贴图时颜色走贴图（底色白），无 Canvas 时退回底色纯色。
export function getGroundMaterial(kind, { repeatM } = {}) {
  const key = normalizeKind(kind);
  const tile = Number.isFinite(repeatM) && repeatM > 0 ? repeatM : GROUND_TILE_METRES[key];
  const cacheKey = `${key}:${tile}`;
  if (materialCache.has(cacheKey)) return materialCache.get(cacheKey);
  const textures = getGroundTextures(key);
  const material = new THREE.MeshStandardMaterial({
    color: textures ? "#ffffff" : GROUND_COLORS[key],
    map: textures?.map || null,
    bumpMap: textures?.dataMap || null,
    bumpScale: GROUND_BUMP_SCALE[key],
    roughnessMap: textures?.dataMap || null,
    roughness: textures?.dataMap ? 1 : GROUND_ROUGHNESS[key],
    metalness: 0
  });
  material.name = `ground:${cacheKey}`;
  if (textures) applyGroundShader(material, tile);
  materialCache.set(cacheKey, material);
  return material;
}

// 释放并清空缓存（测试 / 热更新用）。
export function resetGroundMaterials() {
  for (const textures of textureCache.values()) {
    textures?.map?.dispose();
    textures?.dataMap?.dispose();
  }
  for (const material of materialCache.values()) material.dispose();
  textureCache.clear();
  materialCache.clear();
}
