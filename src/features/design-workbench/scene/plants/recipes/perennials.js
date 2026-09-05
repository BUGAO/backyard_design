// 宿根组配方（18 种；B3 所有，B0 已完成 lavender 样例）。格式见 ./index.js 与 ../STYLE.md。
//
// 体型 / 画笔按设计表（03-plant-fidelity-design.md 第 3 节）：
//   芍药 clump / lobed-peony / peony-bomb；天蓝绣球 clump / lanceolate / panicle-dome；八宝景天 mound / fleshy-round / umbel-flat；
//   薰衣草 spike-clump / linear-grey / spike-lavender；蓝紫组合 / 鼠尾草 / 猫薄荷 / 飞燕草 → spike-clump 变体（spike 画笔按物种换穗形）；
//   鸢尾 fan / sword / iris-flower；萱草 fountain / strap / trumpet；玉簪 rosette / broad-ribbed；矾根 rosette / lobed-round（染叶）；
//   观赏蕨 rosette / frond（染叶；有 glTF 资产时本配方是 Suspense 的 fallback）；落新妇 clump / pinnate / plume；
//   松果菊 / 金光菊 / 大滨菊 daisy-stems / lanceolate / cone-daisy（花心按物种）；石竹 mound / linear / button。
// 密度对照 STYLE.md 第 4 节（宿根：叶 14–44、花 2–24 朵、茎 ≤ 24、每株 ≤ 200 实例；鸢尾扇形叶丛例外取 10 张宽剑叶卡）。
// 尺寸（size）按目录成株尺寸估：体型模板会按 dims.height / sizeRef 做 0.5–2 倍缩放（parts.js bladeBody / clumpBody / ellipsoidBody）。

const STEM_GREEN = "#5f7a45";
const STEMS = (count, radius = 0.005, extra = {}) => ({ kind: "stems", color: STEM_GREEN, count, radius, ...extra });

export const perennialRecipes = {
  // —— 丛生（叶团 + 花茎）——
  peony: {
    silhouette: "clump",
    leaf: { painter: "lobed-peony", color: "#3f6a3a", cards: 40, size: 0.26 },
    bloom: { painter: "peony-bomb", color: "selection", count: [4, 7], size: 0.17, placement: "tips", layout: "facing2" },
    stem: STEMS([4, 7], 0.006),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  phlox: {
    silhouette: "clump",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 36, size: 0.2 },
    bloom: { painter: "panicle-dome", color: "selection", count: [5, 9], size: 0.15, placement: "tips", layout: "cross3" },
    stem: STEMS([5, 9]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  astilbe: {
    silhouette: "clump",
    leaf: { painter: "pinnate", color: "#4a6e3d", cards: 34, size: 0.22 },
    bloom: { painter: "plume", color: "selection", count: [6, 10], size: 0.22, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#7a4f4a", count: [6, 10], radius: 0.005, height: [0.6, 0.8] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  // —— 菊形（叶团 + 高花茎 + 顶生头状花）——
  echinacea: {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [5, 9], size: 0.12, placement: "tips", layout: "flat" },
    stem: STEMS([5, 9]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  rudbeckia: {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [7, 12], size: 0.11, placement: "tips", layout: "flat" },
    stem: STEMS([7, 12]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  "shasta-daisy": {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4f7a45", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [7, 12], size: 0.1, placement: "tips", layout: "flat" },
    stem: STEMS([7, 12]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  // —— 穗状丛（基生叶 + 花穗）——
  lavender: {
    silhouette: "spike-clump",
    leaf: { painter: "linear-grey", color: "#8a9a80", cards: 28, size: 0.22, anchor: "base" },
    bloom: { painter: "spike-lavender", color: "selection", count: [16, 24], size: 0.2, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#8b9a7c", count: [16, 24], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.035,
    lod: { farCards: 0.5 }
  },
  perennial: {
    silhouette: "spike-clump",
    leaf: { painter: "linear-grey", color: "#6f8a62", cards: 26, size: 0.2, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.18, placement: "tips", layout: "cross", anchor: "base" },
    stem: STEMS([10, 16]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  salvia: {
    silhouette: "spike-clump",
    leaf: { painter: "ovate", color: "#4f7344", cards: 24, size: 0.16, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.2, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#4f6a45", count: [10, 16], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  // 猫薄荷（2C 复审 V14：灰绿叶 #7f9478 配浅蓝紫穗在阳光下发白 → 叶略深 #6f8a6a）
  catmint: {
    silhouette: "spike-clump",
    leaf: { painter: "small-ovate", color: "#6f8a6a", cards: 30, size: 0.15, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [12, 18], size: 0.16, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#8b9a7c", count: [12, 18], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  delphinium: {
    silhouette: "spike-clump",
    leaf: { painter: "lobed", color: "#4a6f3f", cards: 22, size: 0.2, anchor: "base" },
    // 集成复审：1.2 m 株高让体型模板把卡放大 2 倍，0.26 的穗卡成了 0.52 m 的蓝色大块 → 0.2（穗高约 0.4 m）
    // 2C 复审 V11：茎顶只到株高 55%、穗尖 0.88 H → 茎 [0.6, 0.75]，穗尖到约 1.05 H
    bloom: { painter: "spike", color: "selection", count: [4, 7], size: 0.2, placement: "tips", layout: "cross", anchor: "base" },
    stem: STEMS([4, 7], 0.006, { height: [0.6, 0.75] }),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  // —— 扇 / 喷泉 / 莲座（叶从基盘长出）——
  iris: {
    silhouette: "fan",
    leaf: { painter: "sword", color: "#5b8a52", cards: 10, size: 0.42, anchor: "base" },
    bloom: { painter: "iris-flower", color: "selection", count: [2, 4], size: 0.16, placement: "tips", layout: "cross", anchor: "base" },
    stem: STEMS([2, 4]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.6 }
  },
  daylily: {
    silhouette: "fountain",
    leaf: { painter: "strap", color: "#5b8a4a", cards: 26, size: 0.3, anchor: "base" },
    bloom: { painter: "trumpet", color: "selection", count: [4, 7], size: 0.13, placement: "tips", layout: "facing" },
    stem: STEMS([4, 7]),
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  //（2C 复审 V3：莲座体型把卡放得太平、太小（叶顶只到株高 57%）→ 玉簪 0.42 / 矾根 0.3，rosette 的倾角与 sizeRef 同步收紧，
  //  叶扇顶到约 1.05 × 株高、半径约 1.6 × 半冠幅——卡角比画出的叶尖高一截，实际叶尖略低于卡角）
  hosta: {
    silhouette: "rosette",
    leaf: { painter: "broad-ribbed", color: "#6f9c61", cards: 14, size: 0.42, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.6 }
  },
  heuchera: {
    silhouette: "rosette",
    leaf: { painter: "lobed-round", color: "#8a4a6b", cards: 16, size: 0.3, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.6 }
  },
  fern: {
    silhouette: "rosette",
    leaf: { painter: "frond", color: "#4a7340", cards: 16, size: 0.36, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.6 }
  },
  // —— 低矮垫状（花在冠层表面）——
  sedum: {
    silhouette: "mound",
    leaf: { painter: "fleshy-round", color: "#7fa06a", cards: 40, size: 0.2 },
    bloom: { painter: "umbel-flat", color: "selection", count: [8, 14], size: 0.2, placement: "surface", layout: "flat", minY: 0.35 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.01,
    lod: { farCards: 0.5 }
  },
  dianthus: {
    silhouette: "mound",
    leaf: { painter: "linear", color: "#7f9a86", cards: 30, size: 0.16 },
    bloom: { painter: "button", color: "selection", count: [10, 18], size: 0.1, placement: "surface", layout: "flat", minY: 0.2 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.5 }
  }
};
