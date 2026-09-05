// 乔木 / 藤本 / 地被组画笔（B2 所有；B0 已完成 palmate 样例与 canopy-top 足迹画笔，其余为占位）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void；见 ../STYLE.md。

import { bakeRadial, bakeShade, bloomPainter, dot, drawStem, leafClusterPainter, leafOutline, rgba, shade, tint, tracePath } from "./common.js";

// 一片掌状叶：lobes 个披针形裂片从掌心放射，中裂片最长；裂片各自填色后从掌心画放射叶脉
function drawPalmateLeaf(ctx, { x, y, radius, angle = 0, lobes = 7, color, random }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const span = Math.PI * 1.3;
  const tips = [];
  for (let index = 0; index < lobes; index += 1) {
    const t = (index / (lobes - 1)) * 2 - 1;
    const lobeAngle = (t * span) / 2;
    const length = radius * (1 - Math.abs(t) * 0.45) * (0.94 + random() * 0.12);
    const width = length * 0.36;
    const cx = Math.sin(lobeAngle) * length * 0.48;
    const cy = -Math.cos(lobeAngle) * length * 0.48;
    tips.push([Math.sin(lobeAngle) * length * 0.9, -Math.cos(lobeAngle) * length * 0.9]);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(lobeAngle);
    tracePath(ctx, leafOutline({ length, width, shape: "lanceolate", serration: 0.9, teeth: 11, random, samples: 36 }));
    const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
    gradient.addColorStop(0, shade(color, 0.72));
    gradient.addColorStop(0.5, color);
    gradient.addColorStop(1, tint(color, 0.22));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.55), 0.5);
    ctx.lineWidth = Math.max(1, width * 0.03);
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
  }
  dot(ctx, 0, 0, radius * 0.11, shade(color, 0.85));
  ctx.strokeStyle = rgba(tint(color, 0.45), 0.6);
  ctx.lineWidth = Math.max(1, radius * 0.02);
  ctx.beginPath();
  for (const [tx, ty] of tips) {
    ctx.moveTo(0, 0);
    ctx.lineTo(tx, ty);
  }
  ctx.stroke();
  // 叶柄
  drawStem(ctx, { x0: 0, y0: radius * 0.05, x1: 0, y1: radius * 0.42, width: Math.max(1, radius * 0.035), color: shade(color, 0.6) });
  ctx.restore();
}

// 鸡爪槭叶簇：一大三小四片掌状叶，小叶在后、大叶压前
export function paintPalmate(ctx, size, { color, random }) {
  const leaves = [
    { x: 0.27, y: 0.4, r: 0.22, a: -0.7 },
    { x: 0.74, y: 0.36, r: 0.21, a: 0.6 },
    { x: 0.5, y: 0.2, r: 0.19, a: 0.05 },
    { x: 0.5, y: 0.58, r: 0.31, a: 0 }
  ];
  for (const leaf of leaves) {
    drawPalmateLeaf(ctx, {
      x: leaf.x * size,
      y: leaf.y * size,
      radius: leaf.r * size * (0.95 + random() * 0.1),
      angle: leaf.a + (random() - 0.5) * 0.2,
      lobes: 7,
      color: shade(color, 0.9 + random() * 0.2),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.16 });
}

// 树冠顶视 / 平面足迹卡：圆盘内密铺小叶点，中心亮、边缘暗且渐疏（每株一张水平卡，正交俯视留下色块）
export function paintCanopyTop(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.47;
  for (let index = 0; index < 190; index += 1) {
    const angle = random() * Math.PI * 2;
    const r = radius * Math.sqrt(random());
    const d = r / radius;
    if (d > 0.82 && random() < (d - 0.82) * 3) continue;
    const length = size * (0.05 + random() * 0.045) * (1 - d * 0.3);
    ctx.fillStyle = shade(color, 0.78 + random() * 0.42 - d * 0.15);
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, length * 0.42, length, random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  bakeRadial(ctx, size, { cx: cx - radius * 0.22, cy: cy - radius * 0.26, radius: radius * 1.3, highlight: 0.16, shadow: 0.34 });
}

export const treeClimberGroundcoverPainters = {
  palmate: paintPalmate,
  "canopy-top": paintCanopyTop,
  // —— 占位（B2 替换）——
  "sparse-ovate": leafClusterPainter({ shape: "obovate", count: 4, length: 0.5, width: 0.26, veins: 5, spread: 1.0 }),
  tiny: leafClusterPainter({ shape: "round", count: 15, length: 0.16, width: 0.11, veins: 0, spread: 1.4, anchor: "center" }),
  "axillary-dots": bloomPainter({ kind: "cluster", petals: 4, count: 20, radius: 0.34 }),
  "cup-large": bloomPainter({ kind: "cup" }),
  "star-flat": bloomPainter({ kind: "disc", petals: 6, radius: 0.44, center: "#e9d98a" }),
  "tubular-pair": bloomPainter({ kind: "cluster", petals: 3, count: 10, radius: 0.36 }),
  "button-mass": bloomPainter({ kind: "cluster", petals: 5, count: 34, radius: 0.46 })
};
