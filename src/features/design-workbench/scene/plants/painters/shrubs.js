// 灌木组画笔（B1 所有；B0 已完成 broad-serrate / mophead 样例，其余为占位，替换时保持键名）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void，画满 512px 透明卡；见 ../STYLE.md。

import { bakeRadial, bakeShade, bloomPainter, drawFloret, drawLeaf, leafClusterPainter, shade } from "./common.js";

// 绣球 / 木绣球叶：5 片宽卵形锯齿叶从底部中心扇开，外侧先画、中间最后压在最前
export function paintBroadSerrate(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.84 };
  for (const index of [0, 4, 1, 3, 2]) {
    const spread = (index - 2) / 2;
    const angle = spread * 0.88 + (random() - 0.5) * 0.12;
    const length = size * (0.5 + (1 - Math.abs(spread)) * 0.14 + random() * 0.05);
    const width = length * (0.6 + random() * 0.08);
    drawLeaf(ctx, {
      x: origin.x + Math.sin(angle) * length * 0.5,
      y: origin.y - Math.cos(angle) * length * 0.5,
      angle,
      length,
      width,
      shape: "ovate",
      color: shade(color, 0.9 + (1 - Math.abs(spread)) * 0.12 + random() * 0.08),
      serration: 0.95,
      teeth: 22,
      veins: 6,
      edge: 0.5,
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.32, top: 0.12 });
}

// 绣球花球：数十朵四瓣小花密铺成圆，外圈小而暗、中心大而亮，左上高光 / 右下压暗做出球体感
export function paintMophead(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.43;
  const florets = [];
  for (let index = 0; index < 74; index += 1) {
    const angle = random() * Math.PI * 2;
    const r = radius * Math.sqrt(random()) * 0.96;
    florets.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, d: r / radius });
  }
  florets.sort((a, b) => b.d - a.d);
  for (const floret of florets) {
    const r = size * (0.052 + random() * 0.018) * (1 - floret.d * 0.28);
    drawFloret(ctx, {
      x: floret.x,
      y: floret.y,
      radius: r,
      color: shade(color, 0.78 + (1 - floret.d) * 0.26 + random() * 0.12),
      petals: 4,
      spin: random() * Math.PI,
      centerTint: 0.4
    });
  }
  bakeRadial(ctx, size, { cx: cx - radius * 0.28, cy: cy - radius * 0.32, radius: radius * 1.28, highlight: 0.22, shadow: 0.4 });
}

export const shrubPainters = {
  "broad-serrate": paintBroadSerrate,
  mophead: paintMophead,
  // —— 占位（B1 替换）——
  "pinnate-glossy": leafClusterPainter({ shape: "ovate", count: 7, length: 0.36, width: 0.16, serration: 0.5, teeth: 14, gloss: 0.6, spread: 1.1 }),
  "tiny-glossy": leafClusterPainter({ shape: "round", count: 13, length: 0.2, width: 0.13, gloss: 0.7, spread: 1.3, veins: 1 }),
  "glossy-ovate": leafClusterPainter({ shape: "ovate", count: 5, length: 0.48, width: 0.22, gloss: 0.8, veins: 5 }),
  "small-ovate": leafClusterPainter({ shape: "ovate", count: 9, length: 0.3, width: 0.15, veins: 2, spread: 1.2 }),
  heart: leafClusterPainter({ shape: "heart", count: 4, length: 0.5, width: 0.4, veins: 5, spread: 0.8 }),
  ovate: leafClusterPainter({ shape: "ovate", count: 5, length: 0.46, width: 0.24, veins: 4 }),
  "pinnate-red": leafClusterPainter({ shape: "lanceolate", count: 9, length: 0.4, width: 0.11, veins: 2, spread: 1.2, tone: 1 }),
  "rose-layered": bloomPainter({ kind: "layered" }),
  "funnel-mass": bloomPainter({ kind: "cluster", petals: 5, count: 16, radius: 0.44 }),
  panicle: bloomPainter({ kind: "plume", count: 30 }),
  "tubular-cluster": bloomPainter({ kind: "cluster", petals: 5, count: 14, radius: 0.4 }),
  "corymb-flat": bloomPainter({ kind: "cluster", petals: 5, count: 30, radius: 0.46 }),
  "berry-cluster": bloomPainter({ kind: "berries", count: 26, radius: 0.38 })
};
