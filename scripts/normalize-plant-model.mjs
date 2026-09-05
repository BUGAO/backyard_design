// 植物 glTF 资产归一化（阶段 2C 模块 C，设计文档 03 §4）
//
// 把 src/assets/plants/incoming/ 里的原始 .gltf/.glb 变成可直接打包的 src/assets/plants/models/<id>.glb：
//   dedup → prune → flatten → [join] → weld → 归一化（包围盒底面中心到原点、高 1 m）→ [贴图 webp ≤ 1024]
//   → simplify → meshopt 压缩 → 写出 → 打印 manifest.json 片段。
// 依赖 @gltf-transform/core + extensions + functions（未安装时打印安装命令并以 2 退出，不会自动安装），
// meshoptimizer 已随 three 一起装好；贴图压缩需要可选的 sharp，缺少时跳过（打印提示）。
//
// 用法：
//   node scripts/normalize-plant-model.mjs <speciesId> [input] [选项]
//     input        原始文件（.gltf/.glb）或目录；缺省依次找 incoming/<id>.glb、incoming/<id>.gltf、incoming/<id>*/ 下的第一个
//     --keep-nodes 不合并节点：每个根节点各自归一化（对应清单 variants，多株轮换不同变体）
//     --ratio 0.75 simplify 目标比例（1 = 不减面）
//     --max-texture 1024   贴图最长边
//     --out <path> 输出路径（缺省 src/assets/plants/models/<id>.glb）
//     --license CC0-1.0 --source <url> --author <name>   写进 manifest 片段
//     --pack       仅打包：无依赖地把 .gltf + .bin + 外部贴图无损合成单个 .glb（不归一化、不减面；
//                  运行时 PlantModel 会自己量包围盒归一化）。gltf-transform 缺席时的兜底路径。
//     --dry-run    只打印将执行的步骤与 manifest 片段，不写文件
//     --help
// 退出码：0 成功；1 用法 / 输入错误；2 缺少 @gltf-transform（附安装说明）。

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const INCOMING_DIR = join(ROOT, "src/assets/plants/incoming");
export const MODELS_DIR = join(ROOT, "src/assets/plants/models");
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const INSTALL_HINT = [
  "缺少 @gltf-transform（core / extensions / functions），本脚本不会自动安装。请在仓库根目录执行一次：",
  "  npm i -D @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions",
  "可选（贴图转 webp / 缩放）：npm i -D sharp",
  "然后重新运行本脚本；或用 --pack 走无依赖的仅打包路径。"
].join("\n");

const USAGE = `用法：node scripts/normalize-plant-model.mjs <speciesId> [input] [--keep-nodes] [--ratio 0.75] [--max-texture 1024] [--out path]
       [--license CC0-1.0] [--source url] [--author name] [--pack] [--dry-run] [--help]`;

// —— 参数 ——
export function parseArgs(argv) {
  const options = {
    id: null,
    input: null,
    out: null,
    keepNodes: false,
    ratio: 0.75,
    maxTexture: 1024,
    license: "CC0-1.0",
    source: "",
    author: "",
    pack: false,
    dryRun: false,
    help: false
  };
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} 需要一个值`);
      return argv[index];
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--keep-nodes") options.keepNodes = true;
    else if (arg === "--pack") options.pack = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--ratio") options.ratio = Number(next());
    else if (arg === "--max-texture") options.maxTexture = Number(next());
    else if (arg === "--out") options.out = next();
    else if (arg === "--license") options.license = next();
    else if (arg === "--source") options.source = next();
    else if (arg === "--author") options.author = next();
    else if (arg.startsWith("--")) throw new Error(`未知选项 ${arg}`);
    else positional.push(arg);
  }
  [options.id = null, options.input = null] = positional;
  if (!options.help) {
    if (!options.id || !/^[a-z][a-z0-9-]*$/.test(options.id)) throw new Error("speciesId 必须是小写字母 / 数字 / 连字符");
    if (!(options.ratio > 0 && options.ratio <= 1)) throw new Error("--ratio 必须在 (0, 1]");
    if (!(options.maxTexture >= 64)) throw new Error("--max-texture 至少 64");
  }
  return options;
}

// —— 输入定位 ——
const MODEL_EXTENSIONS = [".glb", ".gltf"];

function firstModelIn(directory) {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) return null;
  const names = readdirSync(directory).sort();
  const glb = names.find((name) => extname(name).toLowerCase() === ".glb");
  const gltf = names.find((name) => extname(name).toLowerCase() === ".gltf");
  const pick = glb || gltf;
  return pick ? join(directory, pick) : null;
}

export function findInput(id, explicit, incomingDir = INCOMING_DIR) {
  if (explicit) {
    const path = resolve(explicit);
    if (!existsSync(path)) throw new Error(`输入不存在：${path}`);
    if (statSync(path).isDirectory()) {
      const found = firstModelIn(path);
      if (!found) throw new Error(`目录里没有 .glb / .gltf：${path}`);
      return found;
    }
    if (!MODEL_EXTENSIONS.includes(extname(path).toLowerCase())) throw new Error(`输入必须是 .glb / .gltf：${path}`);
    return path;
  }
  for (const extension of MODEL_EXTENSIONS) {
    const candidate = join(incomingDir, `${id}${extension}`);
    if (existsSync(candidate)) return candidate;
  }
  if (existsSync(incomingDir)) {
    const directories = readdirSync(incomingDir)
      .filter((name) => name === id || name.startsWith(`${id}_`) || name.startsWith(`${id}-`))
      .sort();
    for (const name of directories) {
      const found = firstModelIn(join(incomingDir, name));
      if (found) return found;
    }
  }
  throw new Error(`找不到 ${id} 的原始模型：请放到 ${incomingDir}/${id}.glb（或 .gltf、或 ${id}_*/ 目录）`);
}

// —— 列主序 4×4 矩阵（与 gltf-transform / gl-matrix 一致）——
export function mat4Multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

// 包围盒 {min, max} → 归一化矩阵：pivot（底面中心 / 中心）平移到原点，高度（或 xz 最大边）缩放到 1 m
export function normalizationMat4(bounds, { pivot = "ground-center", fit = "height" } = {}) {
  const size = [0, 1, 2].map((axis) => bounds.max[axis] - bounds.min[axis]);
  const center = [0, 1, 2].map((axis) => (bounds.max[axis] + bounds.min[axis]) / 2);
  const extent = fit === "spread" ? Math.max(size[0], size[2]) : size[1];
  const scale = extent > 1e-6 ? 1 / extent : 1;
  const pivotPoint = pivot === "center" ? center : [center[0], bounds.min[1], center[2]];
  return [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, -pivotPoint[0] * scale, -pivotPoint[1] * scale, -pivotPoint[2] * scale, 1];
}

export function boundsSize(bounds) {
  return {
    width: bounds.max[0] - bounds.min[0],
    height: bounds.max[1] - bounds.min[1],
    depth: bounds.max[2] - bounds.min[2]
  };
}

const round = (value, digits = 3) => Number(value.toFixed(digits));

// manifest.json 片段：heightM / spreadM 来自归一化前的真实包围盒
export function manifestSnippet({ id, file, bounds, triangles, variants, license, source, author, alphaTest }) {
  const size = boundsSize(bounds);
  const entry = {
    file,
    source: source || "",
    author: author || "",
    license: license || "CC0-1.0",
    heightM: round(size.height),
    spreadM: round(Math.max(size.width, size.depth)),
    pivot: "ground-center",
    yaw: 0,
    fit: "height",
    castShadow: true,
    triangles: triangles || 0
  };
  if (variants && variants.length > 0) entry.variants = variants;
  if (alphaTest !== undefined) entry.alphaTest = alphaTest;
  return { [id]: entry };
}

// —— 无依赖打包：.gltf + .bin + 外部贴图 → 单个 .glb（无损，不改几何）——
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const MIME_BY_EXTENSION = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ktx2": "image/ktx2" };

function padTo4(length) {
  return (4 - (length % 4)) % 4;
}

function decodeDataUri(uri) {
  const comma = uri.indexOf(",");
  if (comma < 0) throw new Error("data URI 格式错误");
  const header = uri.slice(0, comma);
  const payload = uri.slice(comma + 1);
  return header.endsWith(";base64") ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload), "utf8");
}

// resolve(uri) → Buffer：相对 .gltf 所在目录读取；data: URI 直接解码。
export function packGltf(gltfJson, resolveResource) {
  const json = JSON.parse(JSON.stringify(gltfJson));
  if (!json.asset || json.asset.version !== "2.0") throw new Error("只支持 glTF 2.0");
  const chunks = [];
  let total = 0;
  const append = (bytes) => {
    const offset = total;
    chunks.push(bytes);
    total += bytes.length;
    const pad = padTo4(total);
    if (pad) {
      chunks.push(Buffer.alloc(pad, 0));
      total += pad;
    }
    return offset;
  };
  const load = (uri) => (uri.startsWith("data:") ? decodeDataUri(uri) : resolveResource(uri));

  const bufferOffsets = (json.buffers || []).map((buffer) => {
    if (typeof buffer.uri !== "string") throw new Error("buffer 缺少 uri（输入已是 GLB？直接用原文件即可）");
    const bytes = load(buffer.uri);
    if (bytes.length !== buffer.byteLength) throw new Error(`buffer 长度不符：${buffer.uri} ${bytes.length} != ${buffer.byteLength}`);
    return append(bytes);
  });
  json.bufferViews = (json.bufferViews || []).map((view) => ({
    ...view,
    buffer: 0,
    byteOffset: (view.byteOffset || 0) + bufferOffsets[view.buffer || 0]
  }));
  json.images = (json.images || []).map((image) => {
    if (typeof image.uri !== "string") return image;
    const bytes = load(image.uri);
    const byteOffset = append(bytes);
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length });
    const { uri, ...rest } = image;
    return {
      ...rest,
      mimeType: image.mimeType || MIME_BY_EXTENSION[extname(uri).toLowerCase()] || "image/png",
      bufferView: json.bufferViews.length - 1
    };
  });
  json.buffers = [{ byteLength: total }];

  const binary = Buffer.concat(chunks, total);
  let jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const jsonPad = padTo4(jsonBytes.length);
  if (jsonPad) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBytes.length + (binary.length ? 8 + binary.length : 0), 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBytes.length, 0);
  jsonHeader.writeUInt32LE(CHUNK_JSON, 4);
  const parts = [header, jsonHeader, jsonBytes];
  if (binary.length) {
    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(binary.length, 0);
    binHeader.writeUInt32LE(CHUNK_BIN, 4);
    parts.push(binHeader, binary);
  }
  return { glb: Buffer.concat(parts), json };
}

// GLB 结构自检（打包后 / 测试用）：返回 { json, binaryLength }
export function readGlb(buffer) {
  if (buffer.length < 12 || buffer.readUInt32LE(0) !== GLB_MAGIC) throw new Error("不是 GLB 文件");
  if (buffer.readUInt32LE(4) !== 2) throw new Error("GLB 版本必须是 2");
  if (buffer.readUInt32LE(8) !== buffer.length) throw new Error("GLB 总长度不符");
  let offset = 12;
  let json = null;
  let binaryLength = 0;
  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === CHUNK_JSON) json = JSON.parse(data.toString("utf8"));
    else if (type === CHUNK_BIN) binaryLength = length;
    offset += 8 + length;
  }
  if (!json) throw new Error("GLB 缺少 JSON chunk");
  for (const view of json.bufferViews || []) {
    if ((view.byteOffset || 0) + view.byteLength > binaryLength) throw new Error("bufferView 越界");
  }
  return { json, binaryLength };
}

export function gltfTriangles(json) {
  let triangles = 0;
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      const accessor = primitive.indices !== undefined ? json.accessors?.[primitive.indices] : json.accessors?.[primitive.attributes?.POSITION];
      if (accessor) triangles += Math.floor(accessor.count / 3);
    }
  }
  return triangles;
}

// .gltf JSON 的场景包围盒（按节点平移，忽略旋转 / 缩放以外的层级——足够给 manifest 填 heightM）
export function gltfBounds(json) {
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const nodes = json.nodes || [];
  const visit = (nodeIndex, parentTranslation) => {
    const node = nodes[nodeIndex];
    if (!node) return;
    const translation = [0, 1, 2].map((axis) => parentTranslation[axis] + (node.translation?.[axis] || 0));
    const scale = node.scale || [1, 1, 1];
    if (node.mesh !== undefined) {
      for (const primitive of json.meshes?.[node.mesh]?.primitives || []) {
        const accessor = json.accessors?.[primitive.attributes?.POSITION];
        if (!accessor?.min || !accessor?.max) continue;
        for (let axis = 0; axis < 3; axis += 1) {
          bounds.min[axis] = Math.min(bounds.min[axis], accessor.min[axis] * scale[axis] + translation[axis]);
          bounds.max[axis] = Math.max(bounds.max[axis], accessor.max[axis] * scale[axis] + translation[axis]);
        }
      }
    }
    for (const child of node.children || []) visit(child, translation);
  };
  const scene = json.scenes?.[json.scene || 0];
  for (const nodeIndex of scene?.nodes || []) visit(nodeIndex, [0, 0, 0]);
  if (!Number.isFinite(bounds.min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return bounds;
}

// —— gltf-transform 路径 ——
// 用变量做动态 import（@vite-ignore）：包不存在时 Node 才在运行时报错，vitest / vite 的静态分析不会把缺包当成构建错误。
const importOptional = (name) => import(/* @vite-ignore */ name);

async function loadTransformLibraries() {
  try {
    const [core, extensions, functions, meshoptimizer] = await Promise.all([
      importOptional("@gltf-transform/core"),
      importOptional("@gltf-transform/extensions"),
      importOptional("@gltf-transform/functions"),
      importOptional("meshoptimizer")
    ]);
    return { core, extensions, functions, meshoptimizer };
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" || /Cannot find (module|package)/.test(String(error?.message))) return null;
    throw error;
  }
}

async function loadSharp() {
  try {
    const module = await importOptional("sharp");
    return module.default || module;
  } catch {
    return null;
  }
}

async function normalizeWithTransform(options, inputPath, outputPath, libraries) {
  const { NodeIO, getBounds } = libraries.core;
  const { ALL_EXTENSIONS } = libraries.extensions;
  const { dedup, prune, flatten, join: joinMeshes, weld, simplify, meshopt, textureCompress, transformMesh } = libraries.functions;
  const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = libraries.meshoptimizer;
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "meshopt.decoder": MeshoptDecoder,
    "meshopt.encoder": MeshoptEncoder
  });
  const document = await io.read(inputPath);
  const root = document.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  if (!scene) throw new Error("模型没有场景");

  const originalBounds = getBounds(scene);
  const steps = [dedup(), prune(), flatten()];
  if (!options.keepNodes) steps.push(joinMeshes());
  steps.push(weld());
  await document.transform(...steps);

  // 归一化：整体（或 --keep-nodes 时逐根节点）把包围盒底面中心移到原点、高度缩放到 1 m，烘焙进顶点
  const variants = [];
  const normalizeNodes = (nodes, bounds) => {
    const normalize = normalizationMat4(bounds, { pivot: "ground-center", fit: "height" });
    for (const node of nodes) {
      const stack = [node];
      while (stack.length) {
        const current = stack.pop();
        const mesh = current.getMesh();
        if (mesh) {
          const matrix = mat4Multiply(normalize, current.getWorldMatrix());
          transformMesh(mesh, matrix);
          current.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
        }
        stack.push(...current.listChildren());
      }
    }
  };
  if (options.keepNodes) {
    for (const node of scene.listChildren()) {
      normalizeNodes([node], getBounds(node));
      variants.push(node.getName());
    }
  } else {
    normalizeNodes(scene.listChildren(), originalBounds);
  }

  const sharp = await loadSharp();
  if (sharp) {
    await document.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [options.maxTexture, options.maxTexture] }));
  } else {
    console.warn("未安装 sharp：跳过贴图压缩 / 缩放（可 npm i -D sharp）");
  }
  if (options.ratio < 1) await document.transform(simplify({ simplifier: MeshoptSimplifier, ratio: options.ratio, error: 0.001 }));
  await document.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));

  const finalBounds = getBounds(scene);
  let triangles = 0;
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const indices = primitive.getIndices();
      const count = indices ? indices.getCount() : primitive.getAttribute("POSITION")?.getCount() || 0;
      triangles += Math.floor(count / 3);
    }
  }
  const alphaTest = root.listMaterials().some((material) => material.getAlphaMode() === "MASK") ? 0.5 : undefined;
  if (!options.dryRun) {
    mkdirSync(dirname(outputPath), { recursive: true });
    await io.write(outputPath, document);
  }
  return { originalBounds, finalBounds, triangles, variants, alphaTest };
}

// —— 无依赖打包路径 ——
function packOnly(options, inputPath, outputPath) {
  if (extname(inputPath).toLowerCase() === ".glb") {
    const glb = readFileSync(inputPath);
    const { json } = readGlb(glb);
    if (!options.dryRun) {
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, glb);
    }
    return { json, bytes: glb.length };
  }
  const json = JSON.parse(readFileSync(inputPath, "utf8"));
  const base = dirname(inputPath);
  const { glb, json: packed } = packGltf(json, (uri) => readFileSync(join(base, decodeURIComponent(uri))));
  readGlb(glb);
  if (!options.dryRun) {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, glb);
  }
  return { json: packed, bytes: glb.length };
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
  let inputPath;
  try {
    inputPath = findInput(options.id, options.input);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const outputPath = options.out ? resolve(options.out) : join(MODELS_DIR, `${options.id}.glb`);
  const file = basename(outputPath);
  console.log(`输入：${inputPath}\n输出：${outputPath}${options.dryRun ? "（dry-run，不写文件）" : ""}`);

  let snippet;
  let bytes = 0;
  if (options.pack) {
    const result = packOnly(options, inputPath, outputPath);
    bytes = result.bytes;
    const json = result.json;
    const variants = (json.scenes?.[json.scene || 0]?.nodes || []).map((index) => json.nodes?.[index]?.name).filter(Boolean);
    snippet = manifestSnippet({
      id: options.id,
      file,
      bounds: gltfBounds(json),
      triangles: gltfTriangles(json),
      variants: options.keepNodes ? variants : [],
      license: options.license,
      source: options.source,
      author: options.author,
      alphaTest: (json.materials || []).some((material) => material.alphaMode === "MASK") ? 0.5 : undefined
    });
    console.log("仅打包（未归一化、未减面）：运行时 PlantModel 会按包围盒归一化。");
  } else {
    const libraries = await loadTransformLibraries();
    if (!libraries) {
      console.error(INSTALL_HINT);
      return 2;
    }
    const result = await normalizeWithTransform(options, inputPath, outputPath, libraries);
    const finalSize = boundsSize(result.finalBounds);
    console.log(`归一化后包围盒：宽 ${round(finalSize.width)} × 高 ${round(finalSize.height)} × 深 ${round(finalSize.depth)} m，三角形 ${result.triangles}`);
    snippet = manifestSnippet({
      id: options.id,
      file,
      bounds: result.originalBounds,
      triangles: result.triangles,
      variants: result.variants,
      license: options.license,
      source: options.source,
      author: options.author,
      alphaTest: result.alphaTest
    });
    if (!options.dryRun) bytes = statSync(outputPath).size;
  }
  if (bytes) console.log(`文件大小：${(bytes / 1024).toFixed(0)} KiB`);
  if (bytes > MAX_FILE_BYTES) {
    console.error(`超过 ${MAX_FILE_BYTES / 1024 / 1024} MB 上限，请降低 --max-texture 或 --ratio 后重试`);
    return 1;
  }
  console.log("manifest.json 片段（合并进 models）：");
  console.log(JSON.stringify(snippet, null, 2));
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
