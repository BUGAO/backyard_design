// 乔木 4 + 藤本 3 + 地被 2 配方（B2 所有，B0 已完成 maple 样例）。格式见 ./index.js 与 ../STYLE.md。

export const treeClimberGroundcoverRecipes = {
  // —— 乔木 ——
  osmanthus: {
    silhouette: "tree-round-dense",
    leaf: { painter: "glossy-ovate", color: "#2f5a35", cards: 240, size: 0.28 },
    bloom: { painter: "axillary-dots", color: "selection", count: [14, 22], size: 0.12, placement: "scatter", layout: "facing" },
    stem: { kind: "trunk", color: "#5a4636" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.4 }
  },
  maple: {
    silhouette: "tree-layered",
    leaf: { painter: "palmate", color: "#b34f5c", cards: 240, size: 0.34 },
    stem: { kind: "trunk", color: "#4a3b33" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.028,
    lod: { farCards: 0.4 }
  },
  "crape-myrtle": {
    silhouette: "tree-vase",
    leaf: { painter: "ovate", color: "#4f7a45", cards: 200, size: 0.24 },
    bloom: { painter: "panicle", color: "selection", count: [10, 18], size: 0.22, placement: "surface", layout: "cross", minY: 0.35 },
    stem: { kind: "trunk", color: "#a58a6d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  magnolia: {
    silhouette: "tree-upright",
    leaf: { painter: "sparse-ovate", color: "#5b7e4c", cards: 180, size: 0.3 },
    bloom: { painter: "cup-large", color: "selection", count: [14, 24], size: 0.2, placement: "surface", layout: "facing", minY: 0.2 },
    stem: { kind: "trunk", color: "#6d6258" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  // —— 藤本（方尖碑花架）——
  clematis: {
    silhouette: "obelisk",
    leaf: { painter: "ovate", color: "#4a7040", cards: 90, size: 0.18 },
    bloom: { painter: "star-flat", color: "selection", count: [8, 14], size: 0.13, placement: "surface", layout: "facing" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  "climbing-rose": {
    silhouette: "obelisk",
    leaf: { painter: "pinnate-glossy", color: "#3f6a3a", cards: 110, size: 0.2 },
    bloom: { painter: "rose-layered", color: "selection", count: [10, 18], size: 0.11, placement: "surface", layout: "facing2" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  honeysuckle: {
    silhouette: "obelisk",
    leaf: { painter: "ovate", color: "#537a47", cards: 110, size: 0.17 },
    bloom: { painter: "tubular-pair", color: "selection", count: [10, 16], size: 0.12, placement: "surface", layout: "facing" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  // —— 地被 ——
  ajuga: {
    silhouette: "spike-clump",
    leaf: { painter: "small-ovate", color: "#3f4a3a", cards: 18, size: 0.12, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [5, 8], size: 0.12, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#4f6a3f", count: [5, 8], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.5 }
  },
  thyme: {
    silhouette: "mat",
    leaf: { painter: "tiny", color: "#5f7a4a", cards: 40, size: 0.1 },
    bloom: { painter: "button-mass", color: "selection", count: [10, 16], size: 0.08, placement: "surface", layout: "flat" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.006,
    lod: { farCards: 0.5 }
  }
};
