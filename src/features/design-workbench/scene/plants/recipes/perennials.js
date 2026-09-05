// 宿根组配方（18 种；B3 所有，B0 已完成 lavender 样例）。格式见 ./index.js 与 ../STYLE.md。

const SPIKE_STEMS = { kind: "stems", color: "#5f7a45", count: [10, 16], radius: 0.005 };

export const perennialRecipes = {
  peony: {
    silhouette: "clump",
    leaf: { painter: "lobed-peony", color: "#3f6a3a", cards: 44, size: 0.26 },
    bloom: { painter: "peony-bomb", color: "selection", count: [4, 7], size: 0.16, placement: "tips", layout: "facing2" },
    stem: { kind: "stems", color: "#5f7a45", count: [4, 7], radius: 0.006 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  perennial: {
    silhouette: "spike-clump",
    leaf: { painter: "linear-grey", color: "#6f8a62", cards: 26, size: 0.2, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.16, placement: "tips", layout: "cross", anchor: "base" },
    stem: SPIKE_STEMS,
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  iris: {
    silhouette: "fan",
    leaf: { painter: "sword", color: "#5b8a52", cards: 8, size: 0.32, anchor: "base" },
    bloom: { painter: "iris-flower", color: "selection", count: [2, 4], size: 0.14, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#5f7a45", count: [2, 4], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.6 }
  },
  daylily: {
    silhouette: "fountain",
    leaf: { painter: "strap", color: "#5b8a4a", cards: 24, size: 0.3, anchor: "base" },
    bloom: { painter: "trumpet", color: "selection", count: [4, 7], size: 0.12, placement: "tips", layout: "facing" },
    stem: { kind: "stems", color: "#5f7a45", count: [4, 7], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  hosta: {
    silhouette: "rosette",
    leaf: { painter: "broad-ribbed", color: "#6f9c61", cards: 14, size: 0.3, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.6 }
  },
  astilbe: {
    silhouette: "clump",
    leaf: { painter: "pinnate", color: "#3f6a3a", cards: 36, size: 0.22 },
    bloom: { painter: "plume", color: "selection", count: [5, 9], size: 0.2, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#5f7a45", count: [5, 9], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  heuchera: {
    silhouette: "rosette",
    leaf: { painter: "lobed-round", color: "#8a4a6b", cards: 14, size: 0.18, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.6 }
  },
  fern: {
    silhouette: "rosette",
    leaf: { painter: "frond", color: "#4a7340", cards: 16, size: 0.42, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.6 }
  },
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
  salvia: {
    silhouette: "spike-clump",
    leaf: { painter: "ovate", color: "#4f7344", cards: 24, size: 0.16, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.18, placement: "tips", layout: "cross", anchor: "base" },
    stem: SPIKE_STEMS,
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  catmint: {
    silhouette: "spike-clump",
    leaf: { painter: "small-ovate", color: "#7f9478", cards: 30, size: 0.16, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [10, 16], size: 0.15, placement: "tips", layout: "cross", anchor: "base" },
    stem: SPIKE_STEMS,
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  echinacea: {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [5, 9], size: 0.12, placement: "tips", layout: "flat" },
    stem: { kind: "stems", color: "#5f7a45", count: [5, 9], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  rudbeckia: {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [6, 10], size: 0.11, placement: "tips", layout: "flat" },
    stem: { kind: "stems", color: "#5f7a45", count: [6, 10], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  "shasta-daisy": {
    silhouette: "daisy-stems",
    leaf: { painter: "lanceolate", color: "#4f7a45", cards: 30, size: 0.2 },
    bloom: { painter: "cone-daisy", color: "selection", count: [6, 10], size: 0.11, placement: "tips", layout: "flat" },
    stem: { kind: "stems", color: "#5f7a45", count: [6, 10], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  phlox: {
    silhouette: "clump",
    leaf: { painter: "lanceolate", color: "#4a6f3f", cards: 36, size: 0.2 },
    bloom: { painter: "panicle-dome", color: "selection", count: [5, 9], size: 0.14, placement: "tips", layout: "cross3" },
    stem: { kind: "stems", color: "#5f7a45", count: [5, 9], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  delphinium: {
    silhouette: "spike-clump",
    leaf: { painter: "lobed", color: "#4a6f3f", cards: 22, size: 0.2, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [4, 7], size: 0.34, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#5f7a45", count: [4, 7], radius: 0.006, height: [0.5, 0.65] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.5 }
  },
  sedum: {
    silhouette: "mound",
    leaf: { painter: "fleshy-round", color: "#7fa06a", cards: 40, size: 0.14 },
    bloom: { painter: "umbel-flat", color: "selection", count: [8, 14], size: 0.11, placement: "surface", layout: "flat", minY: 0.35 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.01,
    lod: { farCards: 0.5 }
  },
  dianthus: {
    silhouette: "mound",
    leaf: { painter: "linear", color: "#7f9a86", cards: 30, size: 0.12 },
    bloom: { painter: "button", color: "selection", count: [10, 18], size: 0.06, placement: "surface", layout: "flat", minY: 0.2 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.5 }
  }
};
