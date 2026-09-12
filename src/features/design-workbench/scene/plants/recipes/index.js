// 物种配方注册表：四个物种组文件合并成 RECIPES，外加按 type:form / type 兜底的默认配方与解析规则。
//
// 配方格式（../STYLE.md 第 3 节有逐字段说明）：
//   {
//     silhouette: "shrub-mound",                       // ../parts.js SILHOUETTES 的键：体型模板
//     leaf:  { painter, color, cards, size, anchor? },  // 叶画笔（PAINTERS 键）、叶色、每株叶卡数、卡边长（米）、"center"|"base"
//     bloom?: { painter, color: "selection"|hex, count: [min, max], size, placement: "surface"|"tips"|"scatter",
//               layout?: "cross"|"cross3"|"facing"|"facing2"|"flat", anchor?, minY? },
//     stem?: { kind: "twiggy"|"canes"|"stems"|"trunk"|"frame", color, count?, radius?, height? },
//     colorTarget: "bloom"|"leaf",                     // 组选色染哪一部分；其余部分用配方自带颜色
//     plan: { disc: true },                            // 每株一张水平足迹卡（正交俯视留色块）
//     wind: 0.02,                                      // 风摆幅度（米）
//     lod: { farCards: 0.4 },                          // 远距离保留的实例比例
//     skeleton?: "tree-upright"                        // 乔木骨架 id（manifest.json 里 role=skeleton 的条目）：树干 / 分枝用
//                                                      // 扫描件网格，叶卡 / 花卡落在扫描件的叶位上；缺失或未打包时退回 silhouette
//   }
// 解析：recipeFor(profile) = RECIPES[id] → RECIPES[去掉 "custom-" 前缀的 id] → FORM_DEFAULTS[type:form] → TYPE_DEFAULTS[type]。

import { grassBulbRecipes } from "./grasses-bulbs.js";
import { perennialRecipes } from "./perennials.js";
import { shrubRecipes } from "./shrubs.js";
import { treeClimberGroundcoverRecipes } from "./trees-climbers-groundcover.js";

export const RECIPE_GROUPS = {
  shrubs: shrubRecipes,
  "trees-climbers-groundcover": treeClimberGroundcoverRecipes,
  perennials: perennialRecipes,
  "grasses-bulbs": grassBulbRecipes
};

export const RECIPES = Object.assign({}, ...Object.values(RECIPE_GROUPS));

export const COLOR_TARGETS = ["bloom", "leaf"];
export const BLOOM_PLACEMENTS = ["surface", "tips", "scatter"];
export const BLOOM_LAYOUTS = ["cross", "cross3", "facing", "facing2", "flat"];
export const DEFAULT_WIND = 0.02;
export const DEFAULT_FAR_CARDS = 0.5;
export const DEFAULT_LEAF_COLOR = "#4f7344";
export const DEFAULT_STEM_COLOR = "#5f7a45";
export const DEFAULT_BARK_COLOR = "#5b3a26";
export const DEFAULT_FRAME_COLOR = "#8a6f4d";
// 法线弯向株心的强度（叶 / 花 / 足迹卡）
export const BEND = { leaf: 0.65, bloom: 0.35, disc: 0.5 };

const STEMS = (count, radius = 0.005) => ({ kind: "stems", color: DEFAULT_STEM_COLOR, count, radius });

// 有 form 的物种类型兜底（自定义植物按 type:form 命中）
export const FORM_DEFAULTS = {
  "shrub:globe": { silhouette: "shrub-mound", leaf: { painter: "broad-serrate", color: DEFAULT_LEAF_COLOR, cards: 110, size: 0.24 }, bloom: { painter: "mophead", color: "selection", count: [5, 9], size: 0.2, placement: "surface", layout: "cross3" }, stem: { kind: "twiggy", color: "#6b5a3e" }, colorTarget: "bloom" },
  "shrub:dome": { silhouette: "dome", leaf: { painter: "small-ovate", color: DEFAULT_LEAF_COLOR, cards: 100, size: 0.18 }, bloom: { painter: "rose-layered", color: "selection", count: [6, 12], size: 0.1, placement: "surface", layout: "facing2" }, colorTarget: "bloom" },
  "shrub:round": { silhouette: "shrub-ovoid", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 120, size: 0.22 }, colorTarget: "leaf" },
  "tree:round": { silhouette: "tree-round", skeleton: "tree-upright", leaf: { painter: "ovate", color: "#728c5a", cards: 220, size: 0.34 }, stem: { kind: "trunk", color: DEFAULT_BARK_COLOR }, colorTarget: "leaf" },
  "tree:layered": { silhouette: "tree-layered", skeleton: "tree-spreading", leaf: { painter: "palmate", color: "#b34f5c", cards: 240, size: 0.34 }, stem: { kind: "trunk", color: "#4a3b33" }, colorTarget: "leaf" },
  "tree:vase": { silhouette: "tree-vase", skeleton: "tree-upright", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 200, size: 0.26 }, stem: { kind: "trunk", color: DEFAULT_BARK_COLOR }, colorTarget: "leaf" },
  "tree:upright": { silhouette: "tree-upright", skeleton: "tree-upright", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 200, size: 0.3 }, stem: { kind: "trunk", color: DEFAULT_BARK_COLOR }, colorTarget: "leaf" },
  "perennial:spike": { silhouette: "spike-clump", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 24, size: 0.16, anchor: "base" }, bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.18, placement: "tips", layout: "cross", anchor: "base" }, stem: STEMS([10, 16]), colorTarget: "bloom" },
  "perennial:daisy": { silhouette: "daisy-stems", leaf: { painter: "lanceolate", color: DEFAULT_LEAF_COLOR, cards: 30, size: 0.2 }, bloom: { painter: "cone-daisy", color: "selection", count: [5, 9], size: 0.12, placement: "tips", layout: "flat" }, stem: STEMS([5, 9]), colorTarget: "bloom" },
  "perennial:globe": { silhouette: "clump", leaf: { painter: "lanceolate", color: DEFAULT_LEAF_COLOR, cards: 36, size: 0.2 }, bloom: { painter: "panicle-dome", color: "selection", count: [5, 9], size: 0.14, placement: "tips", layout: "cross3" }, stem: STEMS([5, 9]), colorTarget: "bloom" },
  "perennial:cup": { silhouette: "fountain", leaf: { painter: "strap", color: DEFAULT_LEAF_COLOR, cards: 24, size: 0.3, anchor: "base" }, bloom: { painter: "trumpet", color: "selection", count: [4, 7], size: 0.12, placement: "tips", layout: "facing" }, stem: STEMS([4, 7]), colorTarget: "bloom" },
  "perennial:plume": { silhouette: "clump", leaf: { painter: "pinnate", color: DEFAULT_LEAF_COLOR, cards: 36, size: 0.22 }, bloom: { painter: "plume", color: "selection", count: [5, 9], size: 0.2, placement: "tips", layout: "cross", anchor: "base" }, stem: STEMS([5, 9]), colorTarget: "bloom" },
  "perennial:rosette": { silhouette: "rosette", leaf: { painter: "broad-ribbed", color: "#6f9c61", cards: 14, size: 0.3, anchor: "base" }, colorTarget: "leaf" },
  "perennial:fan": { silhouette: "fan", leaf: { painter: "sword", color: "#5b8a52", cards: 8, size: 0.32, anchor: "base" }, bloom: { painter: "iris-flower", color: "selection", count: [2, 4], size: 0.14, placement: "tips", layout: "cross", anchor: "base" }, stem: STEMS([2, 4]), colorTarget: "bloom" },
  "perennial:mound": { silhouette: "mound", leaf: { painter: "linear", color: "#7f9a86", cards: 30, size: 0.12 }, bloom: { painter: "button", color: "selection", count: [10, 18], size: 0.06, placement: "surface", layout: "flat", minY: 0.2 }, colorTarget: "bloom" },
  "grass:blade": { silhouette: "fountain", leaf: { painter: "blade", color: "#8fa35c", cards: 30, size: 0.34, anchor: "base" }, bloom: { painter: "bottlebrush-plume", color: "selection", count: [5, 8], size: 0.2, placement: "tips", layout: "cross", anchor: "base" }, stem: { kind: "stems", color: "#a89a6a", count: [5, 8], radius: 0.004, height: [0.95, 1.15] }, colorTarget: "leaf" },
  "bulb:cup": { silhouette: "bulb-stem", leaf: { painter: "sword", color: "#6f9a62", cards: 5, size: 0.2, anchor: "base" }, bloom: { painter: "cup-tulip", color: "selection", count: [1, 3], size: 0.1, placement: "tips", layout: "cross", anchor: "base" }, stem: { kind: "stems", color: "#6f9a62", count: [1, 3], radius: 0.004 }, colorTarget: "bloom" },
  "bulb:globe": { silhouette: "bulb-stem", leaf: { painter: "strap", color: "#6f9a62", cards: 5, size: 0.24, anchor: "base" }, bloom: { painter: "allium-sphere", color: "selection", count: [1, 2], size: 0.18, placement: "tips", layout: "cross", anchor: "base" }, stem: { kind: "stems", color: "#7fa06a", count: [1, 2], radius: 0.006, height: [0.75, 0.85] }, colorTarget: "bloom" },
  "groundcover:spike": { silhouette: "spike-clump", leaf: { painter: "small-ovate", color: "#3f4a3a", cards: 18, size: 0.12, anchor: "base" }, bloom: { painter: "spike", color: "selection", count: [5, 8], size: 0.12, placement: "tips", layout: "cross", anchor: "base" }, stem: STEMS([5, 8], 0.004), colorTarget: "bloom" },
  "groundcover:mound": { silhouette: "mat", leaf: { painter: "tiny", color: "#5f7a4a", cards: 40, size: 0.1 }, bloom: { painter: "button-mass", color: "selection", count: [10, 16], size: 0.08, placement: "surface", layout: "flat" }, colorTarget: "bloom" },
  "climber:obelisk": { silhouette: "obelisk", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 100, size: 0.18 }, bloom: { painter: "star-flat", color: "selection", count: [8, 14], size: 0.13, placement: "surface", layout: "facing" }, stem: { kind: "frame", color: DEFAULT_FRAME_COLOR }, colorTarget: "bloom" }
};

// 只有 type 的兜底
export const TYPE_DEFAULTS = {
  shrub: { silhouette: "shrub-mound", leaf: { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 100, size: 0.22 }, bloom: { painter: "rose-layered", color: "selection", count: [6, 12], size: 0.11, placement: "surface", layout: "facing2" }, stem: { kind: "twiggy", color: "#6b5a3e" }, colorTarget: "bloom" },
  tree: FORM_DEFAULTS["tree:round"],
  perennial: FORM_DEFAULTS["perennial:globe"],
  grass: FORM_DEFAULTS["grass:blade"],
  bulb: FORM_DEFAULTS["bulb:cup"],
  climber: FORM_DEFAULTS["climber:obelisk"],
  groundcover: FORM_DEFAULTS["groundcover:mound"]
};

export const PLANT_TYPES = Object.keys(TYPE_DEFAULTS);

const normalized = new WeakMap();

// 补齐缺省字段（plan.disc / wind / lod / colorTarget / bloom.layout…），同一原始对象只规范化一次。
export function normalizeRecipe(recipe) {
  if (!recipe || typeof recipe !== "object") return null;
  if (normalized.has(recipe)) return normalized.get(recipe);
  const leaf = { anchor: "center", ...(recipe.leaf || { painter: "ovate", color: DEFAULT_LEAF_COLOR, cards: 60, size: 0.2 }) };
  const bloom = recipe.bloom
    ? { placement: "surface", layout: "cross", anchor: "center", minY: 0.15, count: [4, 8], size: 0.12, color: "selection", ...recipe.bloom }
    : null;
  const stem = recipe.stem ? { ...recipe.stem } : null;
  const result = Object.freeze({
    ...recipe,
    leaf,
    bloom,
    stem,
    colorTarget: COLOR_TARGETS.includes(recipe.colorTarget) ? recipe.colorTarget : bloom ? "bloom" : "leaf",
    plan: { disc: true, ...(recipe.plan || {}) },
    wind: Number.isFinite(recipe.wind) ? recipe.wind : DEFAULT_WIND,
    lod: { farCards: DEFAULT_FAR_CARDS, ...(recipe.lod || {}) },
    // 乔木骨架 id：只透传字符串（清单是否有这条由 PlantBodies 用 resolveSkeleton 决定）
    skeleton: typeof recipe.skeleton === "string" && recipe.skeleton ? recipe.skeleton : null
  });
  normalized.set(recipe, result);
  return result;
}

// 配方命中的键：物种 id → 去掉 custom- 前缀的 id → type:form → type → null
export function recipeKeyFor(profile) {
  const id = String(profile?.id || "");
  if (RECIPES[id]) return id;
  const alias = id.startsWith("custom-") ? id.slice("custom-".length) : "";
  if (alias && RECIPES[alias]) return alias;
  const type = String(profile?.type || "");
  const form = String(profile?.form || "");
  if (form && FORM_DEFAULTS[`${type}:${form}`]) return `${type}:${form}`;
  if (TYPE_DEFAULTS[type]) return type;
  return null;
}

export function recipeFor(profile) {
  const key = recipeKeyFor(profile);
  const raw = (key && (RECIPES[key] || FORM_DEFAULTS[key] || TYPE_DEFAULTS[key])) || TYPE_DEFAULTS.perennial;
  return normalizeRecipe(raw);
}

// 各部件用哪个画笔 / 什么颜色 / 多大风摆：组选色只染 colorTarget 指向的部件，其余用配方颜色。
// 足迹卡（disc）跟叶色（叶被染色时也跟着染）。
export function resolvePartStyle(recipe, partName, selectionColor) {
  const normalizedRecipe = normalizeRecipe(recipe);
  const leafColor = normalizedRecipe.colorTarget === "leaf" && selectionColor ? selectionColor : normalizedRecipe.leaf.color;
  switch (partName) {
    case "leaf":
      return { painter: normalizedRecipe.leaf.painter, color: leafColor, wind: normalizedRecipe.wind, bend: BEND.leaf, anchor: normalizedRecipe.leaf.anchor };
    case "bloom": {
      const bloom = normalizedRecipe.bloom;
      if (!bloom) return null;
      const color = bloom.color === "selection" ? selectionColor || normalizedRecipe.leaf.color : bloom.color;
      return { painter: bloom.painter, color, wind: normalizedRecipe.wind * 0.8, bend: BEND.bloom, anchor: bloom.anchor };
    }
    case "disc":
      return { painter: "canopy-top", color: leafColor, wind: 0, bend: BEND.disc, anchor: "center" };
    case "stem": {
      const kind = normalizedRecipe.stem?.kind;
      const fallback = kind === "frame" ? DEFAULT_FRAME_COLOR : kind === "trunk" ? DEFAULT_BARK_COLOR : DEFAULT_STEM_COLOR;
      return { color: normalizedRecipe.stem?.color || fallback, roughness: kind === "frame" ? 0.85 : 0.9 };
    }
    case "trunk":
      return { color: normalizedRecipe.stem?.color || DEFAULT_BARK_COLOR, roughness: 0.95 };
    default:
      return null;
  }
}
