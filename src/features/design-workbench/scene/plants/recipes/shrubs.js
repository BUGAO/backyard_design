// 灌木组配方（12 种；B1 所有，B0 已完成 hydrangea 样例）。配方格式见 ./index.js 与 ../STYLE.md。
// silhouette 必须是 ../parts.js 的 SILHOUETTES 键，painter 必须是 ../painters 的 PAINTERS 键。

export const shrubRecipes = {
  hydrangea: {
    silhouette: "shrub-mound",
    leaf: { painter: "broad-serrate", color: "#4f7344", cards: 110, size: 0.24 },
    bloom: { painter: "mophead", color: "selection", count: [6, 10], size: 0.2, placement: "surface", layout: "cross3" },
    stem: { kind: "twiggy", color: "#6b5a3e" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  viburnum: {
    silhouette: "shrub-mound",
    leaf: { painter: "broad-serrate", color: "#4a6e3f", cards: 120, size: 0.26 },
    bloom: { painter: "mophead", color: "selection", count: [5, 8], size: 0.22, placement: "surface", layout: "cross3" },
    stem: { kind: "twiggy", color: "#6b5a3e" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  rose: {
    silhouette: "shrub-upright",
    leaf: { painter: "pinnate-glossy", color: "#3f6a3a", cards: 90, size: 0.2 },
    bloom: { painter: "rose-layered", color: "selection", count: [8, 14], size: 0.11, placement: "surface", layout: "facing2" },
    stem: { kind: "canes", color: "#5d5a3a" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  evergreen: {
    silhouette: "shrub-ovoid",
    leaf: { painter: "tiny-glossy", color: "#31543a", cards: 130, size: 0.2 },
    stem: { kind: "twiggy", color: "#4d3f2c" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  boxwood: {
    silhouette: "dome",
    leaf: { painter: "tiny-glossy", color: "#3f6b3f", cards: 100, size: 0.15 },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.008,
    lod: { farCards: 0.5 }
  },
  camellia: {
    silhouette: "dome",
    leaf: { painter: "glossy-ovate", color: "#2f5233", cards: 110, size: 0.22 },
    bloom: { painter: "rose-layered", color: "selection", count: [6, 12], size: 0.1, placement: "surface", layout: "facing2" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  azalea: {
    silhouette: "dome",
    leaf: { painter: "small-ovate", color: "#476b3d", cards: 90, size: 0.16 },
    bloom: { painter: "funnel-mass", color: "selection", count: [10, 16], size: 0.14, placement: "surface", layout: "facing2" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.5 }
  },
  gardenia: {
    silhouette: "dome",
    leaf: { painter: "glossy-ovate", color: "#2e5a35", cards: 90, size: 0.2 },
    bloom: { painter: "rose-layered", color: "selection", count: [5, 9], size: 0.1, placement: "surface", layout: "facing2" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  lilac: {
    silhouette: "tree-shrub",
    leaf: { painter: "heart", color: "#4b7040", cards: 120, size: 0.24 },
    bloom: { painter: "panicle", color: "selection", count: [8, 14], size: 0.22, placement: "surface", layout: "cross", minY: 0.3 },
    stem: { kind: "trunk", color: "#5b4a3a" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  weigela: {
    silhouette: "shrub-arching",
    leaf: { painter: "ovate", color: "#4d7442", cards: 100, size: 0.22 },
    bloom: { painter: "tubular-cluster", color: "selection", count: [10, 16], size: 0.13, placement: "surface", layout: "facing2" },
    stem: { kind: "canes", color: "#6a5a45" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  spirea: {
    silhouette: "shrub-mound-low",
    leaf: { painter: "small-ovate", color: "#5a8a48", cards: 90, size: 0.16 },
    bloom: { painter: "corymb-flat", color: "selection", count: [10, 18], size: 0.12, placement: "surface", layout: "flat", minY: 0.35 },
    stem: { kind: "twiggy", color: "#6a5a45" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  nandina: {
    silhouette: "shrub-cane",
    leaf: { painter: "pinnate-red", color: "#c25545", cards: 70, size: 0.24 },
    bloom: { painter: "berry-cluster", color: "#c8382e", count: [3, 5], size: 0.14, placement: "tips", layout: "cross" },
    stem: { kind: "canes", color: "#7a5a3a" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  }
};
