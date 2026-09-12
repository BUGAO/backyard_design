import manifest from "../../../../assets/plants/manifest.json";

// —— glTF 植物模型清单 ——
// `src/assets/plants/manifest.json` 按物种 id 登记已归一化的 .glb（由 scripts/normalize-plant-model.mjs 产出，
// 放在 `src/assets/plants/models/`）。这里只做两件事：
//   1. 用 import.meta.glob 把 models/*.glb 变成打包后的 URL（构建期确定，运行时无任何 CDN / 网络请求）；
//   2. 校验清单条目（schema 与文件存在性），非法条目视为"没有模型"，运行时退回程序化配方。
// 条目格式（version 1）：
//   {
//     file: "fern.glb",              // 相对 models/ 的文件名（必填）
//     source: "https://…",          // 来源页面（建议）
//     author: "…",                   // 作者（CC-BY 必填，写进 CREDITS.md）
//     license: "CC0-1.0",            // 必填，只接受 ACCEPTED_LICENSES
//     heightM: 0.43,                 // 资产的真实高度（米，必填，> 0）
//     spreadM: 0.95,                 // 真实冠幅（米，可选）
//     pivot: "ground-center",        // 必填；运行时把包围盒底面中心放到原点（"center" = 包围盒中心）
//     yaw: 0,                        // 可选，绕 Y 轴的固定偏转（弧度）
//     fit: "height" | "spread",      // 可选，默认 height：按成株高度（或冠幅）缩放
//     variants: ["node_a", "node_b"],// 可选：节点名列表，每株按序号轮流使用一个节点（多株同种不重样）
//     tint: { "materialName": "selection" | "#hex" }, // 可选：按材质名染色，"selection" = 该组的选色
//     alphaTest: 0.5,                // 可选：覆盖材质 alpha 裁剪阈值
//     castShadow: true,              // 可选，默认 true
//     receiveShadow: true,           // 可选，默认 true
//     triangles: 6232,               // 可选，信息用
//     role: "model" | "skeleton",    // 可选，默认 model：model = 整株 glTF（PlantModelCluster，按物种 id 命中）；
//                                    //   skeleton = 乔木骨架（scripts/extract-tree-skeleton.mjs 产出：真实树干 / 分枝网格 +
//                                    //   leaf_sites 叶位点，叶 / 花仍由画笔卡贴上），由配方 recipe.skeleton 引用，id 与物种无关
//     sites: 3000                    // 可选（skeleton），叶位数，信息用
//   }
// hasPlantModel / resolvePlantModel / listPlantModelIds 只看 role=model；骨架用 resolveSkeleton / listSkeletonIds。

export const MANIFEST_VERSION = 1;
export const REQUIRED_FIELDS = ["file", "heightM", "pivot", "license"];
export const ACCEPTED_LICENSES = ["CC0-1.0", "CC-BY-4.0", "CC-BY-3.0", "MIT"];
export const PIVOTS = ["ground-center", "center"];
export const FITS = ["height", "spread"];
export const ROLES = ["model", "skeleton"];

const MODEL_URLS = import.meta.glob("../../../../assets/plants/models/*.glb", { eager: true, query: "?url", import: "default" });

export const PLANT_MODEL_MANIFEST = manifest;

// 打包后的 URL（models/<file> → vite 资源 URL）；文件不存在时返回 null。
export function modelUrlFor(file, urls = MODEL_URLS) {
  if (typeof file !== "string" || !file) return null;
  const suffix = `/models/${file}`;
  for (const [key, url] of Object.entries(urls)) {
    if (key.endsWith(suffix)) return url;
  }
  return null;
}

export function listBundledModelFiles(urls = MODEL_URLS) {
  return Object.keys(urls).map((key) => key.slice(key.lastIndexOf("/") + 1)).sort();
}

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isHex = (value) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

// 单条校验：返回错误信息数组（空 = 合法）。`exists(file)` 判断 models/<file> 是否存在。
export function validateModelEntry(id, entry, { exists = (file) => modelUrlFor(file) != null } = {}) {
  const errors = [];
  const at = (message) => errors.push(`models.${id}: ${message}`);
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) at("物种 id 必须是小写字母 / 数字 / 连字符");
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    at("条目必须是对象");
    return errors;
  }
  for (const field of REQUIRED_FIELDS) {
    if (entry[field] === undefined || entry[field] === null || entry[field] === "") at(`缺少必填字段 ${field}`);
  }
  if (entry.file !== undefined) {
    if (typeof entry.file !== "string" || !/^[A-Za-z0-9_.-]+\.glb$/.test(entry.file)) at("file 必须是 models/ 下的 .glb 文件名（不含路径）");
    else if (!exists(entry.file)) at(`文件不存在：models/${entry.file}`);
  }
  if (entry.license !== undefined && !ACCEPTED_LICENSES.includes(entry.license)) at(`license 只接受 ${ACCEPTED_LICENSES.join(" / ")}`);
  if (typeof entry.license === "string" && entry.license.startsWith("CC-BY") && !entry.author) at("CC-BY 资产必须填写 author");
  if (entry.heightM !== undefined && !(isFiniteNumber(entry.heightM) && entry.heightM > 0)) at("heightM 必须是正数（米）");
  if (entry.spreadM !== undefined && !(isFiniteNumber(entry.spreadM) && entry.spreadM > 0)) at("spreadM 必须是正数（米）");
  if (entry.pivot !== undefined && !PIVOTS.includes(entry.pivot)) at(`pivot 只接受 ${PIVOTS.join(" / ")}`);
  if (entry.fit !== undefined && !FITS.includes(entry.fit)) at(`fit 只接受 ${FITS.join(" / ")}`);
  if (entry.yaw !== undefined && !isFiniteNumber(entry.yaw)) at("yaw 必须是数字（弧度）");
  if (entry.alphaTest !== undefined && !(isFiniteNumber(entry.alphaTest) && entry.alphaTest >= 0 && entry.alphaTest <= 1)) at("alphaTest 必须在 0–1 之间");
  if (entry.variants !== undefined) {
    if (!Array.isArray(entry.variants) || entry.variants.length === 0 || entry.variants.some((name) => typeof name !== "string" || !name)) {
      at("variants 必须是非空的节点名数组");
    }
  }
  if (entry.tint !== undefined) {
    if (!entry.tint || typeof entry.tint !== "object" || Array.isArray(entry.tint)) at("tint 必须是 { 材质名: 'selection' | '#rrggbb' }");
    else {
      for (const [name, value] of Object.entries(entry.tint)) {
        if (value !== "selection" && !isHex(value)) at(`tint.${name} 只接受 "selection" 或 #rrggbb`);
      }
    }
  }
  for (const flag of ["castShadow", "receiveShadow"]) {
    if (entry[flag] !== undefined && typeof entry[flag] !== "boolean") at(`${flag} 必须是布尔值`);
  }
  if (entry.triangles !== undefined && !(isFiniteNumber(entry.triangles) && entry.triangles >= 0)) at("triangles 必须是非负数");
  if (entry.role !== undefined && !ROLES.includes(entry.role)) at(`role 只接受 ${ROLES.join(" / ")}`);
  if (entry.sites !== undefined && !(isFiniteNumber(entry.sites) && entry.sites >= 0)) at("sites 必须是非负数");
  return errors;
}

export function entryRole(entry) {
  return entry?.role === "skeleton" ? "skeleton" : "model";
}

// 整份清单校验：版本号、models 对象、每条条目。
export function validateManifest(candidate = PLANT_MODEL_MANIFEST, options = {}) {
  const errors = [];
  if (!candidate || typeof candidate !== "object") return ["清单必须是对象"];
  if (candidate.version !== MANIFEST_VERSION) errors.push(`version 必须是 ${MANIFEST_VERSION}`);
  if (!candidate.models || typeof candidate.models !== "object" || Array.isArray(candidate.models)) {
    errors.push("models 必须是对象（物种 id → 条目）");
    return errors;
  }
  for (const [id, entry] of Object.entries(candidate.models)) errors.push(...validateModelEntry(id, entry, options));
  return errors;
}

const resolved = new Map();

// 任意 id → 合法条目（附 url 与 role），不看 role；非法 / 缺文件 / 未登记都返回 null。结果按 id 缓存（清单是静态的）。
function resolveEntry(id, candidate, urls) {
  if (typeof id !== "string" || !id) return null;
  const cacheable = candidate === PLANT_MODEL_MANIFEST && urls === MODEL_URLS;
  if (cacheable && resolved.has(id)) return resolved.get(id);
  let result = null;
  const entry = candidate?.models?.[id];
  if (entry && candidate.version === MANIFEST_VERSION) {
    const exists = (file) => modelUrlFor(file, urls) != null;
    const errors = validateModelEntry(id, entry, { exists });
    if (errors.length === 0) {
      result = Object.freeze({
        id,
        ...entry,
        role: entryRole(entry),
        pivot: entry.pivot || "ground-center",
        fit: entry.fit || "height",
        yaw: entry.yaw || 0,
        castShadow: entry.castShadow !== false,
        receiveShadow: entry.receiveShadow !== false,
        url: modelUrlFor(entry.file, urls)
      });
    }
  }
  if (cacheable) resolved.set(id, result);
  return result;
}

// 物种 id → 可用的整株模型条目（role=model）；骨架条目对物种 id 不生效。
export function resolvePlantModel(speciesId, candidate = PLANT_MODEL_MANIFEST, urls = MODEL_URLS) {
  const entry = resolveEntry(speciesId, candidate, urls);
  return entry && entry.role === "model" ? entry : null;
}

// 骨架 id → 可用的乔木骨架条目（role=skeleton），供配方 recipe.skeleton 引用。
export function resolveSkeleton(skeletonId, candidate = PLANT_MODEL_MANIFEST, urls = MODEL_URLS) {
  const entry = resolveEntry(skeletonId, candidate, urls);
  return entry && entry.role === "skeleton" ? entry : null;
}

export function listPlantModelIds(candidate = PLANT_MODEL_MANIFEST, urls = MODEL_URLS) {
  return Object.keys(candidate?.models || {}).filter((id) => resolvePlantModel(id, candidate, urls) != null);
}

export function listSkeletonIds(candidate = PLANT_MODEL_MANIFEST, urls = MODEL_URLS) {
  return Object.keys(candidate?.models || {}).filter((id) => resolveSkeleton(id, candidate, urls) != null);
}

// 测试用：清空解析缓存。
export function resetPlantModelCache() {
  resolved.clear();
}
