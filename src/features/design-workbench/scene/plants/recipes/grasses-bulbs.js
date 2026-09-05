// 观赏草 3 + 球根 4 配方（B4 所有）。格式见 ./index.js 与 ../STYLE.md。

export const grassBulbRecipes = {
  grass: {
    silhouette: "fountain",
    leaf: { painter: "blade", color: "#8fa35c", cards: 30, size: 0.34, anchor: "base" },
    bloom: { painter: "bottlebrush-plume", color: "selection", count: [5, 8], size: 0.2, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#a89a6a", count: [5, 8], radius: 0.004, height: [0.95, 1.15] },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.04,
    lod: { farCards: 0.5 }
  },
  miscanthus: {
    silhouette: "fountain-tall",
    leaf: { painter: "blade", color: "#9aab63", cards: 36, size: 0.42, anchor: "base" },
    bloom: { painter: "silver-plume", color: "#e3d9c2", count: [6, 10], size: 0.26, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#b8a879", count: [6, 10], radius: 0.005, height: [0.9, 1.1] },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.05,
    lod: { farCards: 0.5 }
  },
  carex: {
    silhouette: "fountain-low",
    leaf: { painter: "fine-blade", color: "#c9b458", cards: 30, size: 0.26, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.6 }
  },
  tulip: {
    silhouette: "bulb-stem",
    leaf: { painter: "sword", color: "#6f9a62", cards: 5, size: 0.2, anchor: "base" },
    bloom: { painter: "cup-tulip", color: "selection", count: [1, 3], size: 0.1, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#6f9a62", count: [1, 3], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  },
  narcissus: {
    silhouette: "bulb-stem",
    leaf: { painter: "linear", color: "#6f9a62", cards: 7, size: 0.2, anchor: "base" },
    bloom: { painter: "narcissus-corona", color: "selection", count: [1, 3], size: 0.09, placement: "tips", layout: "facing" },
    stem: { kind: "stems", color: "#6f9a62", count: [1, 3], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  },
  allium: {
    silhouette: "bulb-stem",
    leaf: { painter: "strap", color: "#6f9a62", cards: 5, size: 0.24, anchor: "base" },
    bloom: { painter: "allium-sphere", color: "selection", count: [1, 2], size: 0.18, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#7fa06a", count: [1, 2], radius: 0.006, height: [0.75, 0.85] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.7 }
  },
  lily: {
    silhouette: "bulb-stem",
    leaf: { painter: "lanceolate", color: "#4f7a45", cards: 9, size: 0.18, anchor: "base" },
    bloom: { painter: "trumpet-recurved", color: "selection", count: [2, 4], size: 0.14, placement: "tips", layout: "facing2" },
    stem: { kind: "stems", color: "#5f7a45", count: [1, 2], radius: 0.006, height: [0.75, 0.9] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  }
};
