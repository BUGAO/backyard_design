// 植物贴图烘焙（阶段 2C 模块 C 的无依赖工具，配合 scripts/normalize-plant-model.mjs --pack --base-color）
//
// 扫描类 CC0 资产（Poly Haven 等）通常把「漫反射 / 透明度 / AO」拆成三张图，而 glTF 的 alphaMode:MASK 需要一张
// 自带 alpha 的 RGBA 底色贴图（JPEG 没有 alpha，直接打包会把叶片卡渲成不透明矩形）。本脚本只用 pngjs（已是 devDependency）：
//   RGB = 漫反射 × (1 − aoStrength + aoStrength × AO)   —— 把 AO 烘进底色，和画笔植物「烘焙明暗」的约定一致
//   A   = 独立 alpha 图（灰度）或漫反射自带的 alpha
//   → 可选按 alpha 加权做整数倍缩小（避免透明像素把黑边混进颜色）
//   → 可选把不透明颜色向透明区外扩几圈（edge padding，避免 alphaTest 边缘发黑）
//   → 写出 8 位 RGBA PNG（deflate 9）。
//
// 用法：
//   node scripts/bake-plant-texture.mjs --diffuse <png> [--alpha <png>] [--ao <png>] [--ao-strength 0.6]
//        [--size 1024] [--pad 4] [--alpha-threshold 128] --out <png>
// 退出码：0 成功；1 用法 / 输入错误。

import { readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const USAGE = `用法：node scripts/bake-plant-texture.mjs --diffuse <png> [--alpha <png>] [--ao <png>] [--ao-strength 0.6]
       [--size 1024] [--pad 4] [--alpha-threshold 128] --out <png>`;

export function parseArgs(argv) {
  const options = { diffuse: null, alpha: null, ao: null, aoStrength: 0.6, size: 0, pad: 4, alphaThreshold: 128, out: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} 需要一个值`);
      return argv[index];
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--diffuse") options.diffuse = next();
    else if (arg === "--alpha") options.alpha = next();
    else if (arg === "--ao") options.ao = next();
    else if (arg === "--ao-strength") options.aoStrength = Number(next());
    else if (arg === "--size") options.size = Number(next());
    else if (arg === "--pad") options.pad = Number(next());
    else if (arg === "--alpha-threshold") options.alphaThreshold = Number(next());
    else if (arg === "--out") options.out = next();
    else throw new Error(`未知选项 ${arg}`);
  }
  if (!options.help) {
    if (!options.diffuse) throw new Error("--diffuse 必填");
    if (!options.out) throw new Error("--out 必填");
    if (!(options.aoStrength >= 0 && options.aoStrength <= 1)) throw new Error("--ao-strength 必须在 0–1 之间");
    if (!(Number.isInteger(options.size) && options.size >= 0)) throw new Error("--size 必须是非负整数（0 = 不缩放）");
    if (!(Number.isInteger(options.pad) && options.pad >= 0)) throw new Error("--pad 必须是非负整数");
    if (!(options.alphaThreshold >= 0 && options.alphaThreshold <= 255)) throw new Error("--alpha-threshold 必须在 0–255 之间");
  }
  return options;
}

// —— 纯函数：图像都是 { width, height, data: RGBA 8 位（Uint8Array / Buffer）} ——

function assertSameSize(a, b, label) {
  if (b && (b.width !== a.width || b.height !== a.height)) {
    throw new Error(`${label} 尺寸 ${b.width}×${b.height} 与漫反射 ${a.width}×${a.height} 不一致`);
  }
}

// 合成 RGBA：alpha 图 / AO 图都按灰度（取 R 通道）读取。
export function combineChannels({ diffuse, alpha = null, ao = null, aoStrength = 0.6 }) {
  assertSameSize(diffuse, alpha, "alpha 图");
  assertSameSize(diffuse, ao, "AO 图");
  const { width, height } = diffuse;
  const out = new Uint8Array(width * height * 4);
  const strength = Math.min(Math.max(aoStrength, 0), 1);
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    const shade = ao ? 1 - strength + (strength * ao.data[offset]) / 255 : 1;
    out[offset] = Math.round(diffuse.data[offset] * shade);
    out[offset + 1] = Math.round(diffuse.data[offset + 1] * shade);
    out[offset + 2] = Math.round(diffuse.data[offset + 2] * shade);
    out[offset + 3] = alpha ? alpha.data[offset] : diffuse.data[offset + 3];
  }
  return { width, height, data: out };
}

// 整数倍盒式缩小；RGB 按 alpha 加权平均（全透明块退回普通平均），alpha 普通平均。
export function downsample(image, factor) {
  if (!(Number.isInteger(factor) && factor >= 1)) throw new Error("缩放倍数必须是 ≥ 1 的整数");
  if (factor === 1) return image;
  if (image.width % factor !== 0 || image.height % factor !== 0) throw new Error(`尺寸 ${image.width}×${image.height} 不能被 ${factor} 整除`);
  const width = image.width / factor;
  const height = image.height / factor;
  const out = new Uint8Array(width * height * 4);
  const block = factor * factor;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let weight = 0;
      let plainR = 0;
      let plainG = 0;
      let plainB = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        for (let dx = 0; dx < factor; dx += 1) {
          const offset = ((y * factor + dy) * image.width + (x * factor + dx)) * 4;
          const alpha = image.data[offset + 3];
          r += image.data[offset] * alpha;
          g += image.data[offset + 1] * alpha;
          b += image.data[offset + 2] * alpha;
          plainR += image.data[offset];
          plainG += image.data[offset + 1];
          plainB += image.data[offset + 2];
          a += alpha;
          weight += alpha;
        }
      }
      const offset = (y * width + x) * 4;
      if (weight > 0) {
        out[offset] = Math.round(r / weight);
        out[offset + 1] = Math.round(g / weight);
        out[offset + 2] = Math.round(b / weight);
      } else {
        out[offset] = Math.round(plainR / block);
        out[offset + 1] = Math.round(plainG / block);
        out[offset + 2] = Math.round(plainB / block);
      }
      out[offset + 3] = Math.round(a / block);
    }
  }
  return { width, height, data: out };
}

// 边缘外扩：alpha < threshold 的像素若有 ≥ threshold 的 8 邻域像素，取它们的平均颜色（alpha 不变）；重复 passes 圈。
export function padEdges(image, passes = 4, threshold = 128) {
  if (passes <= 0) return image;
  const { width, height } = image;
  let current = new Uint8Array(image.data);
  const opaque = new Uint8Array(width * height);
  for (let index = 0; index < width * height; index += 1) opaque[index] = current[index * 4 + 3] >= threshold ? 1 : 0;
  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Uint8Array(current);
    const filled = new Uint8Array(opaque);
    let changed = false;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (opaque[index]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
            const neighbour = ny * width + nx;
            if (!opaque[neighbour]) continue;
            r += current[neighbour * 4];
            g += current[neighbour * 4 + 1];
            b += current[neighbour * 4 + 2];
            count += 1;
          }
        }
        if (count === 0) continue;
        next[index * 4] = Math.round(r / count);
        next[index * 4 + 1] = Math.round(g / count);
        next[index * 4 + 2] = Math.round(b / count);
        filled[index] = 1;
        changed = true;
      }
    }
    current = next;
    opaque.set(filled);
    if (!changed) break;
  }
  return { width, height, data: current };
}

// 一条龙：合成 → 缩小到 size（0 = 不缩放）→ 边缘外扩。返回 { width, height, data }。
export function bakeRgba({ diffuse, alpha, ao, aoStrength = 0.6, size = 0, pad = 4, alphaThreshold = 128 }) {
  let image = combineChannels({ diffuse, alpha, ao, aoStrength });
  if (size > 0 && size < image.width) {
    if (image.width % size !== 0) throw new Error(`--size ${size} 必须能整除原图宽度 ${image.width}`);
    image = downsample(image, image.width / size);
  }
  return padEdges(image, pad, alphaThreshold);
}

// 透明像素占比与 alpha 直方图两端（用于打印自检）
export function alphaStats(image, threshold = 128) {
  let opaque = 0;
  const total = image.width * image.height;
  for (let index = 0; index < total; index += 1) if (image.data[index * 4 + 3] >= threshold) opaque += 1;
  return { opaque, transparent: total - opaque, opaqueRatio: total ? opaque / total : 0 };
}

async function loadPng() {
  const module = await import("pngjs");
  return module.PNG || module.default?.PNG;
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    return 1;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const PNG = await loadPng();
  const read = (path) => (path ? PNG.sync.read(readFileSync(resolve(path))) : null);
  let baked;
  try {
    baked = bakeRgba({
      diffuse: read(options.diffuse),
      alpha: read(options.alpha),
      ao: read(options.ao),
      aoStrength: options.aoStrength,
      size: options.size,
      pad: options.pad,
      alphaThreshold: options.alphaThreshold
    });
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const png = new PNG({ width: baked.width, height: baked.height });
  png.data = Buffer.from(baked.data);
  const outPath = resolve(options.out);
  writeFileSync(outPath, PNG.sync.write(png, { colorType: 6, deflateLevel: 9, filterType: -1 }));
  const stats = alphaStats(baked, options.alphaThreshold);
  console.log(`写出 ${outPath}：${baked.width}×${baked.height} RGBA，${(statSync(outPath).size / 1024).toFixed(0)} KiB，不透明像素 ${(stats.opaqueRatio * 100).toFixed(1)}%`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error?.stack || error);
      process.exit(1);
    }
  );
}

export const SCRIPT_PATH = fileURLToPath(import.meta.url);
