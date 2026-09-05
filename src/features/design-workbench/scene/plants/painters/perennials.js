// 宿根组画笔（B3 所有；B0 已完成 linear-grey / spike-lavender 样例，其余为占位）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void；见 ../STYLE.md。

import { bakeShade, bloomPainter, desaturate, dot, drawBlade, drawStem, leafClusterPainter, shade, tint } from "./common.js";

// 薰衣草叶丛：二十余片灰绿线形叶从底部中心扇开，外侧短而暗、中间长而亮；卡底部为基点（base 锚）
export function paintLinearGrey(ctx, size, { color, random }) {
  const base = desaturate(color, 0.35);
  const origin = { x: size * 0.5, y: size * 0.985 };
  const leaves = 24;
  for (let index = 0; index < leaves; index += 1) {
    const t = (index / (leaves - 1)) * 2 - 1;
    const angle = t * 0.95 + (random() - 0.5) * 0.18;
    const length = size * (0.5 + (1 - Math.abs(t)) * 0.36 + random() * 0.1);
    const width = size * (0.03 + random() * 0.012);
    drawBlade(ctx, {
      x: origin.x + t * size * 0.07,
      y: origin.y,
      angle,
      length,
      width,
      curve: t * 0.3 + (random() - 0.5) * 0.2,
      color: shade(base, 0.82 + (1 - Math.abs(t)) * 0.2 + random() * 0.12),
      tipTint: 0.3,
      edge: 0.3
    });
  }
  bakeShade(ctx, size, { bottom: 0.42, top: 0.1 });
}

// 薰衣草花穗：灰绿花梗托着一支细长花穗——8 轮小花由下而上收窄，顶端一簇花苞；颜色 = 组选色
export function paintSpikeLavender(ctx, size, { color, random }) {
  const x = size * 0.5;
  const stemColor = "#8b9a7c";
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.012, y1: size * 0.46, width: size * 0.022, color: stemColor, curve: size * 0.02 });
  const whorls = 8;
  for (let whorl = 0; whorl < whorls; whorl += 1) {
    const t = whorl / (whorls - 1);
    const y = size * (0.46 - t * 0.36);
    const halfWidth = size * (0.078 - t * 0.032);
    // 萼片：每轮下方一对灰绿小点
    dot(ctx, x - halfWidth * 0.5, y + size * 0.02, size * 0.012, stemColor);
    dot(ctx, x + halfWidth * 0.5, y + size * 0.02, size * 0.012, stemColor);
    const florets = 5;
    for (let index = 0; index < florets; index += 1) {
      const u = (index / (florets - 1)) * 2 - 1;
      const fx = x + u * halfWidth + (random() - 0.5) * size * 0.012;
      const fy = y + (random() - 0.5) * size * 0.024;
      const r = size * (0.03 - t * 0.008) * (0.82 + random() * 0.3);
      ctx.fillStyle = shade(color, 0.78 + (1 - Math.abs(u)) * 0.32 + random() * 0.1);
      ctx.beginPath();
      ctx.ellipse(fx, fy, r * 0.72, r, u * 0.6, 0, Math.PI * 2);
      ctx.fill();
      dot(ctx, fx - r * 0.2, fy - r * 0.3, r * 0.22, tint(color, 0.5));
    }
  }
  // 顶端花苞
  for (const [dx, dy] of [[-0.02, 0.09], [0.02, 0.085], [0, 0.06]]) {
    dot(ctx, x + dx * size, dy * size, size * 0.016, shade(color, 0.7));
  }
  bakeShade(ctx, size, { bottom: 0.22, top: 0.14 });
}

export const perennialPainters = {
  "linear-grey": paintLinearGrey,
  "spike-lavender": paintSpikeLavender,
  // —— 占位（B3 替换）——
  "lobed-peony": leafClusterPainter({ shape: "lobed", count: 5, length: 0.48, width: 0.26, veins: 3, gloss: 0.3 }),
  "peony-bomb": bloomPainter({ kind: "layered" }),
  spike: bloomPainter({ kind: "spike" }),
  sword: leafClusterPainter({ shape: "linear", count: 5, length: 0.9, width: 0.09, veins: 0, spread: 0.5 }),
  "iris-flower": bloomPainter({ kind: "cup", stem: "#6f8a4d" }),
  strap: leafClusterPainter({ shape: "blade", count: 9, length: 0.88, width: 0.07, veins: 0, spread: 1.1 }),
  trumpet: bloomPainter({ kind: "cup" }),
  "broad-ribbed": leafClusterPainter({ shape: "heart", count: 3, length: 0.56, width: 0.44, veins: 7, spread: 0.7 }),
  pinnate: leafClusterPainter({ shape: "lanceolate", count: 9, length: 0.36, width: 0.1, serration: 0.6, veins: 2, spread: 1.2 }),
  plume: bloomPainter({ kind: "plume" }),
  "lobed-round": leafClusterPainter({ shape: "lobed", count: 5, length: 0.4, width: 0.34, veins: 4, spread: 1.0 }),
  frond: leafClusterPainter({ shape: "lanceolate", count: 7, length: 0.86, width: 0.14, serration: 1, teeth: 26, veins: 0, spread: 0.9 }),
  lanceolate: leafClusterPainter({ shape: "lanceolate", count: 7, length: 0.52, width: 0.14, veins: 2, spread: 1.0 }),
  "cone-daisy": bloomPainter({ kind: "disc", petals: 13, radius: 0.44, center: "#7a4a2a" }),
  "panicle-dome": bloomPainter({ kind: "cluster", petals: 5, count: 26, radius: 0.42 }),
  lobed: leafClusterPainter({ shape: "lobed", count: 5, length: 0.44, width: 0.3, veins: 3 }),
  "fleshy-round": leafClusterPainter({ shape: "round", count: 9, length: 0.26, width: 0.2, veins: 0, gloss: 0.4, spread: 1.3 }),
  "umbel-flat": bloomPainter({ kind: "cluster", petals: 5, count: 36, radius: 0.46 }),
  linear: leafClusterPainter({ shape: "linear", count: 15, length: 0.6, width: 0.045, veins: 0, spread: 1.3 }),
  button: bloomPainter({ kind: "disc", petals: 5, radius: 0.34, center: "#f2e6c8" })
};
