// 观赏草 / 球根组画笔（B4 所有；本轮全部为占位，替换时保持键名）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void；见 ../STYLE.md。

import { bloomPainter, leafClusterPainter } from "./common.js";

export const grassBulbPainters = {
  blade: leafClusterPainter({ shape: "blade", count: 17, length: 0.92, width: 0.05, veins: 0, spread: 1.15 }),
  "fine-blade": leafClusterPainter({ shape: "blade", count: 25, length: 0.9, width: 0.03, veins: 0, spread: 1.25 }),
  "bottlebrush-plume": bloomPainter({ kind: "plume", count: 30 }),
  "silver-plume": bloomPainter({ kind: "plume", count: 30, tone: 1.08 }),
  "cup-tulip": bloomPainter({ kind: "cup" }),
  "narcissus-corona": bloomPainter({ kind: "disc", petals: 6, radius: 0.42, center: "#e9a63a" }),
  "allium-sphere": bloomPainter({ kind: "sphere", count: 26 }),
  "trumpet-recurved": bloomPainter({ kind: "cup", tone: 1.02 })
};
