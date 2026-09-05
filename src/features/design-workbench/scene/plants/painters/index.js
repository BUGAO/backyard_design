// 画笔注册表：四个物种组文件合并成 PAINTERS（键 = 配方里的 leaf.painter / bloom.painter）。
// 键在各组之间必须唯一（recipes.test 锁定）；跨组共用的键归首个需要它的组所有（见 ../STYLE.md 的归属表）。
// 画笔签名：(ctx, size, { color, species, seed, random }) => void；标记 painter.bySpecies = true 的画笔
// 会按物种分别缓存贴图（默认同一画笔 × 同一颜色只有一张贴图）。

import { grassBulbPainters } from "./grasses-bulbs.js";
import { perennialPainters } from "./perennials.js";
import { shrubPainters } from "./shrubs.js";
import { treeClimberGroundcoverPainters } from "./trees-climbers-groundcover.js";

export const PAINTER_GROUPS = {
  shrubs: shrubPainters,
  "trees-climbers-groundcover": treeClimberGroundcoverPainters,
  perennials: perennialPainters,
  "grasses-bulbs": grassBulbPainters
};

export const PAINTERS = Object.assign({}, ...Object.values(PAINTER_GROUPS));

export function hasPainter(key) {
  return typeof PAINTERS[key] === "function";
}

export function painterFor(key) {
  return PAINTERS[key] || null;
}
