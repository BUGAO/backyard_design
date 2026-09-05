// 观赏草 / 球根组画笔（B4 所有）。键归属见 ../STYLE.md 第 6 节：
//   叶：blade（狼尾草 / 细叶芒叶丛，按物种分缓存）、fine-blade（金边苔草）
//   花：bottlebrush-plume（狼尾草瓶刷穗）、silver-plume（细叶芒银穗）、cup-tulip（郁金香）、
//       narcissus-corona（洋水仙正面）、allium-sphere（大花葱球）、trumpet-recurved（百合花簇）
// 每个画笔：(ctx, size, { color, species, seed, random }) => void，画满 512px 透明卡；只碰 ctx，随机数全部来自 random。
// 球根的叶画笔（sword / strap / linear / lanceolate）归宿根组，配方里直接引用，这里不复制。

import { bakeRadial, bakeShade, clamp, dot, drawFloret, drawLeaf, drawStem, leafOutline, mix, rgba, shade, tint, tracePath } from "./common.js";

const TAU = Math.PI * 2;
const CULM = "#a89a6a"; // 草秆（STYLE.md 色表）
const BULB_STEM = "#7fa06a";

// —— 小工具 ——

// 二次贝塞尔上的点与单位切线（穗轴 / 花序分枝）
function quadPoint(p0, p1, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}

function quadTangent(p0, p1, p2, t) {
  const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
  const dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

// 由外向内的绘制顺序：中间的叶最后画、压在最前（与 leafClusterPainter 一致）
function outsideIn(count) {
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, index) => index).sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
}

// 草叶：从基点 (x, y) 出发、长 length、基宽 width、朝 angle 方向、curve 向左右弯。
// 与 common.drawBlade 的区别：根部可指定另一色（草丛基部偏绿）、叶缘可指定另一色（苔草绿边）、
// 沿叶中线可画一条浅色中脉（细叶芒 / 金边苔草的标志）。
function drawGrassBlade(ctx, { x, y, angle = 0, length, width, curve = 0, color, rootColor, tipTint = 0.22, edge = 0.35, edgeColor, edgeWidth = 0.12, midrib = 0 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const bend = curve * length * 0.5;
  const gradient = ctx.createLinearGradient(0, 0, bend, -length);
  gradient.addColorStop(0, rootColor || shade(color, 0.7));
  gradient.addColorStop(0.45, color);
  gradient.addColorStop(1, tint(color, tipTint));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(-width / 2, 0);
  ctx.quadraticCurveTo(-width * 0.35 + bend * 0.35, -length * 0.5, bend, -length);
  ctx.quadraticCurveTo(width * 0.35 + bend * 0.35, -length * 0.5, width / 2, 0);
  ctx.closePath();
  ctx.fill();
  if (edge > 0) {
    ctx.strokeStyle = rgba(edgeColor || shade(color, 0.6), edge);
    ctx.lineWidth = Math.max(1, width * edgeWidth);
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  if (midrib > 0) {
    ctx.strokeStyle = rgba(tint(color, 0.55), midrib);
    ctx.lineWidth = Math.max(1, width * 0.16);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -length * 0.05);
    ctx.quadraticCurveTo(bend * 0.35, -length * 0.5, bend * 0.97, -length * 0.94);
    ctx.stroke();
  }
  ctx.restore();
}

// —— 叶画笔 ——

// 观赏草叶丛（狼尾草组合 / 细叶芒）：二十余根细长草叶从底部中央扇开并向外拱垂，外侧短而暗、中间长而亮，
// 根部偏绿、丛底几片枯叶鞘；细叶芒（species "miscanthus"）叶更直更长、带醒目的白色中脉。卡底部为基点（base 锚）。
export function paintBlade(ctx, size, { color, species, random }) {
  const miscanthus = species === "miscanthus";
  const origin = { x: size * 0.5, y: size * 0.985 };
  const root = mix(shade(color, 0.62), "#4f6a3a", 0.45);
  const blades = miscanthus ? 22 : 24;
  for (const index of outsideIn(blades)) {
    const t = (index / (blades - 1)) * 2 - 1;
    const angle = t * (miscanthus ? 0.72 : 0.85) + (random() - 0.5) * 0.16;
    const length = size * ((miscanthus ? 0.54 : 0.46) + (1 - Math.abs(t)) * 0.36 + random() * 0.07);
    const width = size * (miscanthus ? 0.03 : 0.026) * (0.85 + random() * 0.3);
    drawGrassBlade(ctx, {
      x: origin.x + t * size * 0.04,
      y: origin.y,
      angle,
      length,
      width,
      curve: t * (miscanthus ? 0.3 : 0.55) + (random() - 0.5) * 0.24,
      // 叶色明暗上限 1.12（STYLE.md 第 3 节；2C 复审 V2：浅色选色下 1.14 + 叶尖提白把草丛漂成近白）
      color: shade(color, Math.min(1.12, 0.84 + (1 - Math.abs(t)) * 0.2 + random() * 0.1)),
      rootColor: root,
      tipTint: miscanthus ? 0.16 : 0.22,
      midrib: miscanthus ? 0.7 : 0.3,
      edge: 0.35
    });
  }
  // 基部枯叶鞘：几根短而暗的叶做丛底
  for (let index = 0; index < 5; index += 1) {
    const t = (index / 4) * 2 - 1;
    drawGrassBlade(ctx, {
      x: origin.x + t * size * 0.03,
      y: origin.y,
      angle: t * 1.15,
      length: size * (0.13 + random() * 0.06),
      width: size * 0.022,
      curve: t * 0.3,
      color: shade(root, 0.9),
      rootColor: shade(root, 0.7),
      tipTint: 0.05,
      edge: 0.3
    });
  }
  bakeShade(ctx, size, { bottom: 0.45, top: 0.1 });
}
paintBlade.bySpecies = true;

// 金边苔草叶丛（Carex 'Evergold'）：近三十根极细的叶从底部中央喷泉状散开、强烈拱垂；
// 叶中央一道奶黄纵条纹、两缘偏绿——金边苔草的标志。卡底部为基点（base 锚）。
export function paintFineBlade(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const edgeGreen = mix(color, "#4f7344", 0.55);
  const root = mix(shade(color, 0.6), "#4f6a3a", 0.5);
  const blades = 28;
  for (const index of outsideIn(blades)) {
    const t = (index / (blades - 1)) * 2 - 1;
    const angle = t * 0.95 + (random() - 0.5) * 0.2;
    const length = size * (0.4 + (1 - Math.abs(t)) * 0.44 + random() * 0.08);
    const width = size * 0.018 * (0.85 + random() * 0.3);
    drawGrassBlade(ctx, {
      x: origin.x + t * size * 0.03,
      y: origin.y,
      angle,
      length,
      width,
      curve: t * 0.7 + (random() - 0.5) * 0.3,
      color: shade(color, 0.86 + (1 - Math.abs(t)) * 0.18 + random() * 0.1),
      rootColor: root,
      tipTint: 0.28,
      edge: 0.55,
      edgeColor: edgeGreen,
      edgeWidth: 0.3,
      midrib: 0.55
    });
  }
  bakeShade(ctx, size, { bottom: 0.42, top: 0.1 });
}

// —— 花 / 穗画笔 ——

// 狼尾草瓶刷穗：草秆从卡底升到中部，上面一支略微低垂的圆柱形毛刷穗——
// 先铺一条实心穗体（alpha 裁剪下有稳定轮廓），再沿穗轴两侧画上百根向上外斜的细芒，末端带小籽点，穗尖一簇短芒。
// 卡底部为基点（base 锚），穗在中央竖条上。
export function paintBottlebrushPlume(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const p0 = [cx, size * 0.5];
  const p1 = [cx + size * 0.015, size * 0.27];
  const p2 = [cx + size * 0.075, size * 0.07];
  drawStem(ctx, { x0: cx, y0: size, x1: cx + size * 0.006, y1: size * 0.5, width: size * 0.018, color: CULM, curve: size * 0.012 });
  // 穗体半宽：底部略圆、四成高处最宽、向尖收窄
  const halfWidth = (t) => size * (0.06 + 0.035 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.05))) * (1 - t * 0.3);
  const steps = 16;
  ctx.fillStyle = shade(color, 0.9);
  ctx.beginPath();
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const [x, y] = quadPoint(p0, p1, p2, t);
    const hw = halfWidth(t) * (index === 0 ? 0.35 : index === steps ? 0.3 : 1);
    if (index === 0) ctx.moveTo(x - hw, y);
    else ctx.lineTo(x - hw, y);
  }
  for (let index = steps; index >= 0; index -= 1) {
    const t = index / steps;
    const [x, y] = quadPoint(p0, p1, p2, t);
    const hw = halfWidth(t) * (index === 0 ? 0.35 : index === steps ? 0.3 : 1);
    ctx.lineTo(x + hw, y);
  }
  ctx.closePath();
  ctx.fill();
  // 细芒：每级两侧各两根，沿法线伸出并向穗尖方向斜，末端籽点；左侧（受光）略亮
  const levels = 30;
  ctx.lineCap = "round";
  for (let level = 0; level < levels; level += 1) {
    const t = level / (levels - 1);
    const [x, y] = quadPoint(p0, p1, p2, t);
    const [tx, ty] = quadTangent(p0, p1, p2, t);
    const hw = halfWidth(t);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k += 1) {
        const reach = hw * (1.1 + random() * 0.4);
        const lift = size * (0.03 + random() * 0.028) * (1 - t * 0.25);
        const nx = -ty * side;
        const ny = tx * side;
        const ex = x + nx * reach + tx * lift;
        const ey = y + ny * reach + ty * lift;
        const tone = shade(color, 0.78 + random() * 0.3 + (side < 0 ? 0.08 : 0));
        ctx.strokeStyle = rgba(tone, 0.85);
        ctx.lineWidth = Math.max(1.5, size * 0.0045);
        ctx.beginPath();
        ctx.moveTo(x + nx * hw * 0.2, y + ny * hw * 0.2);
        ctx.quadraticCurveTo(x + nx * reach * 0.55, y + ny * reach * 0.55 + ty * lift * 0.5, ex, ey);
        ctx.stroke();
        dot(ctx, ex, ey, size * 0.0065, tint(tone, 0.35));
      }
    }
  }
  // 穗尖一簇短芒
  for (let index = 0; index < 7; index += 1) {
    const a = -Math.PI / 2 + (index / 6 - 0.5) * 1.4 + (random() - 0.5) * 0.2;
    const len = size * (0.03 + random() * 0.025);
    const tone = shade(color, 0.85 + random() * 0.2);
    const ex = p2[0] + Math.cos(a) * len;
    const ey = p2[1] + Math.sin(a) * len;
    drawStem(ctx, { x0: p2[0], y0: p2[1], x1: ex, y1: ey, width: Math.max(1.5, size * 0.0045), color: rgba(tone, 0.85) });
    dot(ctx, ex, ey, size * 0.006, tint(tone, 0.35));
  }
  bakeShade(ctx, size, { bottom: 0.25, top: 0.16 });
}

// 细叶芒银穗：秆升到卡中下部，顶端散出一把 9 支羽状总状花序——各支先向上再向外侧垂落，
// 沿枝两侧密生短绢毛，基部泛淡粉、末端银白；整把穗略偏向一侧，像一把羽毛扇。卡底部为基点（base 锚）。
export function paintSilverPlume(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const fork = [cx, size * 0.46];
  drawStem(ctx, { x0: cx, y0: size, x1: fork[0], y1: fork[1], width: size * 0.016, color: "#b8a879", curve: size * 0.01 });
  const branches = 9;
  const drift = 0.12; // 整把穗偏向右侧
  ctx.lineCap = "round";
  for (let index = 0; index < branches; index += 1) {
    const t = (index / (branches - 1)) * 2 - 1;
    const outward = t * 0.3 + (random() - 0.5) * 0.05;
    const height = 0.36 - Math.abs(t) * 0.1 + random() * 0.05;
    const p0 = fork;
    const p1 = [fork[0] + outward * size * 0.35, fork[1] - height * size * 1.05];
    const p2 = [fork[0] + outward * size + drift * size * Math.abs(t), fork[1] - height * size * 0.8 + Math.abs(t) * size * 0.1];
    const tone = shade(color, 0.86 + (1 - Math.abs(t)) * 0.12 + random() * 0.08);
    const pink = mix(tone, "#c9a3a3", 0.4);
    // 主枝
    ctx.strokeStyle = rgba(shade(tone, 0.8), 0.9);
    ctx.lineWidth = Math.max(1.5, size * 0.005);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
    ctx.stroke();
    // 绢毛：沿枝 22 段，每段两侧各一根短毛，斜向前
    const hairs = 22;
    ctx.lineWidth = Math.max(1.2, size * 0.0035);
    for (let hair = 0; hair < hairs; hair += 1) {
      const u = 0.08 + (hair / (hairs - 1)) * 0.9;
      const [x, y] = quadPoint(p0, p1, p2, u);
      const [dx, dy] = quadTangent(p0, p1, p2, u);
      const len = size * (0.02 + random() * 0.02) * (0.5 + u * 0.5);
      const hairTone = u < 0.35 ? mix(pink, tone, u / 0.35) : tint(tone, (u - 0.35) * 0.4);
      ctx.strokeStyle = rgba(hairTone, 0.8);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (-dy * side * 0.75 + dx * 0.6) * len, y + (dx * side * 0.75 + dy * 0.6) * len);
        ctx.stroke();
      }
    }
  }
  bakeShade(ctx, size, { bottom: 0.2, top: 0.18 });
}

// 郁金香：短花梗顶着一只六瓣杯——后排三瓣略暗（中间一瓣最高、露出瓣尖），前排三瓣（中间一瓣最短），
// 瓣基泛绿、瓣缘提亮，前瓣上有淡淡纵纹与一点光泽。卡底部为基点（base 锚），杯占卡的上七成。
export function paintCupTulip(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cupBottom = size * 0.8;
  const cupHeight = size * 0.7;
  const cupWidth = size * 0.42;
  drawStem(ctx, { x0: cx, y0: size, x1: cx, y1: cupBottom - size * 0.02, width: size * 0.028, color: BULB_STEM, curve: size * 0.01 });
  const baseGreen = mix(shade(color, 0.72), BULB_STEM, 0.4);
  const petal = ({ offset, height, depth, veins = false }) => {
    const length = cupHeight * height;
    const width = cupWidth * 0.5;
    ctx.save();
    ctx.translate(cx + offset * cupWidth * 0.5, cupBottom - length * 0.5);
    ctx.rotate(offset * 0.12);
    tracePath(ctx, leafOutline({ length, width, shape: "obovate", random, samples: 30 }));
    const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
    gradient.addColorStop(0, baseGreen);
    gradient.addColorStop(0.22, shade(color, 0.82 * depth));
    gradient.addColorStop(0.65, shade(color, depth));
    gradient.addColorStop(1, tint(shade(color, depth), 0.22));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.58), 0.45);
    ctx.lineWidth = Math.max(1, size * 0.006);
    ctx.lineJoin = "round";
    ctx.stroke();
    if (veins) {
      ctx.strokeStyle = rgba(tint(color, 0.4), 0.3);
      ctx.lineWidth = Math.max(1, size * 0.004);
      ctx.beginPath();
      for (const vx of [-0.3, 0, 0.3]) {
        ctx.moveTo(vx * width * 0.5, length * 0.4);
        ctx.quadraticCurveTo(vx * width * 0.75, 0, vx * width * 0.45, -length * 0.38);
      }
      ctx.stroke();
    }
    ctx.restore();
  };
  // 后排：左右两瓣 + 中间一瓣（最高，露出瓣尖）
  petal({ offset: -0.5, height: 0.96, depth: 0.8 });
  petal({ offset: 0.5, height: 0.96, depth: 0.8 });
  petal({ offset: 0, height: 1, depth: 0.88 });
  // 前排：左右两瓣 + 中间最短一瓣
  petal({ offset: -0.78, height: 0.9, depth: 0.98, veins: true });
  petal({ offset: 0.78, height: 0.9, depth: 0.94, veins: true });
  petal({ offset: 0, height: 0.8, depth: 1.04, veins: true });
  // 前瓣光泽：左上一道浅色斜条
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = tint(color, 0.7);
  ctx.beginPath();
  ctx.ellipse(cx - cupWidth * 0.22, cupBottom - cupHeight * 0.5, cupWidth * 0.05, cupHeight * 0.18, 0.2, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  bakeShade(ctx, size, { bottom: 0.22, top: 0.16 });
}

// 洋水仙正面：六片尖卵形花被片绕成一圈（交替明暗、略带扭转、各有中脉），中央一只喇叭形副冠——
// 口缘细波褶、杯壁纵褶纹、喉部更深、几粒花蕊；副冠取深橙黄并略带花被色，花后方露出一片枯黄纸质苞片。卡心为原点。
export function paintNarcissusCorona(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const outer = size * 0.46;
  const corona = mix("#e8922c", color, 0.28);
  // 苞片（花后方）
  ctx.save();
  ctx.translate(cx - outer * 0.55, cy + outer * 0.5);
  ctx.rotate(-0.9);
  tracePath(ctx, leafOutline({ length: outer * 0.9, width: outer * 0.22, shape: "lanceolate", random, samples: 24 }));
  ctx.fillStyle = "#b9ad7e";
  ctx.fill();
  ctx.strokeStyle = rgba("#7d7350", 0.5);
  ctx.lineWidth = Math.max(1, size * 0.004);
  ctx.stroke();
  ctx.restore();
  // 花被片
  for (let index = 0; index < 6; index += 1) {
    const angle = -Math.PI / 2 + (index / 6) * TAU + (random() - 0.5) * 0.12;
    const length = outer * (0.92 + random() * 0.08);
    const width = outer * 0.42;
    const tone = shade(color, index % 2 ? 0.9 : 1);
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * length * 0.48, cy + Math.sin(angle) * length * 0.48);
    ctx.rotate(angle + Math.PI / 2 + (random() - 0.5) * 0.15);
    tracePath(ctx, leafOutline({ length, width, shape: "ovate", random, samples: 30 }));
    const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
    gradient.addColorStop(0, shade(tone, 0.78));
    gradient.addColorStop(0.5, tone);
    gradient.addColorStop(1, tint(tone, 0.25));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.6), 0.4);
    ctx.lineWidth = Math.max(1, size * 0.005);
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.strokeStyle = rgba(tint(color, 0.45), 0.35);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.beginPath();
    ctx.moveTo(0, length * 0.42);
    ctx.lineTo(0, -length * 0.36);
    ctx.stroke();
    ctx.restore();
  }
  // 副冠：波褶口缘的杯 + 杯壁径向明暗 + 纵褶纹 + 喉部与花蕊
  const r = outer * 0.42;
  const frills = 14;
  ctx.fillStyle = shade(corona, 0.92);
  ctx.beginPath();
  for (let index = 0; index <= frills * 4; index += 1) {
    const a = (index / (frills * 4)) * TAU;
    const rr = r * (1 + 0.06 * Math.sin(a * frills));
    if (index === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(shade(corona, 0.6), 0.5);
  ctx.lineWidth = Math.max(1, size * 0.005);
  ctx.stroke();
  const wall = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r);
  wall.addColorStop(0, shade(corona, 0.55));
  wall.addColorStop(0.6, corona);
  wall.addColorStop(1, tint(corona, 0.2));
  ctx.fillStyle = wall;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.96, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(shade(corona, 0.7), 0.35);
  ctx.lineWidth = Math.max(1, size * 0.003);
  ctx.beginPath();
  for (let index = 0; index < 12; index += 1) {
    const a = (index / 12) * TAU;
    ctx.moveTo(cx + Math.cos(a) * r * 0.35, cy + Math.sin(a) * r * 0.35);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
  }
  ctx.stroke();
  dot(ctx, cx, cy, r * 0.28, shade(corona, 0.5));
  for (let index = 0; index < 6; index += 1) {
    const a = (index / 6) * TAU + 0.3;
    dot(ctx, cx + Math.cos(a) * r * 0.16, cy + Math.sin(a) * r * 0.16, r * 0.06, "#f3e3a0");
  }
  bakeRadial(ctx, size, { cx: cx - outer * 0.25, cy: cy - outer * 0.3, radius: outer * 1.25, highlight: 0.16, shadow: 0.3 });
}

// 大花葱：粗花梗顶着一颗致密的球形伞形花序——先铺一层由亮到暗的球体底色，由中心放射的细花柄隐约可见，
// 再画八十余朵六芒星小花（靠近左上受光处更亮），球缘一圈侧视的细星略探出轮廓使边缘毛茸；左上高光、右下压暗。
// 卡底部为基点（base 锚），球占卡的上七成。
export function paintAlliumSphere(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const r = size * 0.36;
  const scy = size * 0.42;
  drawStem(ctx, { x0: cx, y0: size, x1: cx, y1: scy + r * 0.6, width: size * 0.026, color: BULB_STEM });
  // 球体底色（2C 复审 V8：0.85→0.5 再叠径向压暗后整颗球发黑 → 0.95→0.7，径向高光 0.24 / 压暗 0.2）
  const body = ctx.createRadialGradient(cx - r * 0.3, scy - r * 0.3, r * 0.1, cx, scy, r);
  body.addColorStop(0, shade(color, 1.05));
  body.addColorStop(1, shade(color, 0.8));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, scy, r * 0.94, 0, TAU);
  ctx.fill();
  // 花柄：从球心放射
  ctx.strokeStyle = rgba(mix(color, "#9fb47a", 0.5), 0.5);
  ctx.lineWidth = Math.max(1, size * 0.003);
  ctx.beginPath();
  for (let index = 0; index < 40; index += 1) {
    const a = random() * TAU;
    const d = 0.5 + random() * 0.5;
    ctx.moveTo(cx + Math.cos(a) * r * 0.12, scy + Math.sin(a) * r * 0.12);
    ctx.lineTo(cx + Math.cos(a) * r * d, scy + Math.sin(a) * r * d);
  }
  ctx.stroke();
  // 小花：球内 84 朵 + 球缘 24 颗侧视细星；缘先画，中心最后
  const florets = [];
  for (let index = 0; index < 84; index += 1) florets.push({ a: random() * TAU, d: Math.sqrt(random()), rim: false });
  for (let index = 0; index < 24; index += 1) florets.push({ a: (index / 24) * TAU + random() * 0.2, d: 0.96 + random() * 0.08, rim: true });
  florets.sort((p, q) => q.d - p.d);
  ctx.lineCap = "round";
  for (const floret of florets) {
    const x = cx + Math.cos(floret.a) * r * floret.d;
    const y = scy + Math.sin(floret.a) * r * floret.d;
    const light = clamp(1 - Math.hypot(Math.cos(floret.a) * floret.d + 0.3, Math.sin(floret.a) * floret.d + 0.35) / 1.6, 0, 1);
    const tone = shade(color, 0.92 + light * 0.28 + random() * 0.08);
    if (floret.rim) {
      const radius = size * 0.018 * (0.85 + random() * 0.3);
      const spin = random() * Math.PI;
      for (let arm = 0; arm < 3; arm += 1) {
        const a = spin + (arm / 3) * Math.PI;
        drawStem(ctx, { x0: x - Math.cos(a) * radius, y0: y - Math.sin(a) * radius, x1: x + Math.cos(a) * radius, y1: y + Math.sin(a) * radius, width: Math.max(1.5, size * 0.004), color: rgba(tone, 0.9) });
      }
      dot(ctx, x, y, radius * 0.3, tint(tone, 0.4));
      continue;
    }
    drawFloret(ctx, { x, y, radius: size * (0.03 - floret.d * 0.008) * (0.85 + random() * 0.3), color: tone, petals: 6, spin: random() * Math.PI, centerTint: 0.45, edge: 0.3 });
  }
  bakeRadial(ctx, size, { cx: cx - r * 0.3, cy: scy - r * 0.35, radius: r * 1.32, highlight: 0.26, shadow: 0.14 });
}

// 一朵盛开的百合（正面略侧视）：六片披针形花被片向外反卷（瓣尖一弯浅色卷边、各有浅色中脉），
// 喉部泛黄带深色斑点，六枚花丝托着锈褐色花药，中央一根柱头
function drawLilyFlower(ctx, { x, y, r, tilt, color, random }) {
  const throat = mix(tint(color, 0.35), "#e9d878", 0.5);
  for (let index = 0; index < 6; index += 1) {
    const angle = tilt + (index / 6) * TAU + (random() - 0.5) * 0.12;
    const length = r * (0.92 + random() * 0.08);
    const width = r * 0.36;
    const tone = shade(color, 0.9 + (index % 2) * 0.1 + random() * 0.06);
    ctx.save();
    ctx.translate(x + Math.cos(angle) * length * 0.5, y + Math.sin(angle) * length * 0.5);
    ctx.rotate(angle + Math.PI / 2);
    tracePath(ctx, leafOutline({ length, width, shape: "lanceolate", random, samples: 30 }));
    const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
    gradient.addColorStop(0, throat);
    gradient.addColorStop(0.3, shade(tone, 0.85));
    gradient.addColorStop(0.7, tone);
    gradient.addColorStop(1, tint(tone, 0.3));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.58), 0.4);
    ctx.lineWidth = Math.max(1, r * 0.02);
    ctx.lineJoin = "round";
    ctx.stroke();
    // 中脉
    ctx.strokeStyle = rgba(tint(color, 0.5), 0.35);
    ctx.lineWidth = Math.max(1, r * 0.015);
    ctx.beginPath();
    ctx.moveTo(0, length * 0.3);
    ctx.lineTo(0, -length * 0.3);
    ctx.stroke();
    // 反卷的瓣尖：一小片横向浅色卷边
    ctx.fillStyle = tint(tone, 0.3);
    ctx.beginPath();
    ctx.ellipse(0, -length * 0.4, width * 0.28, width * 0.1, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // 喉部与斑点
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 0.4);
  glow.addColorStop(0, rgba(throat, 0.95));
  glow.addColorStop(1, rgba(throat, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.4, 0, TAU);
  ctx.fill();
  for (let index = 0; index < 16; index += 1) {
    const a = random() * TAU;
    const d = r * 0.42 * Math.sqrt(random());
    dot(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.018 + random() * 0.016), shade(color, 0.45));
  }
  // 花丝 + 花药，柱头
  for (let index = 0; index < 6; index += 1) {
    const a = tilt + ((index + 0.5) / 6) * TAU + (random() - 0.5) * 0.1;
    const len = r * (0.5 + random() * 0.1);
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    drawStem(ctx, { x0: x, y0: y, x1: ex, y1: ey, width: Math.max(1, r * 0.018), color: tint(color, 0.5) });
    ctx.fillStyle = "#7a3e1c";
    ctx.beginPath();
    ctx.ellipse(ex, ey, r * 0.1, r * 0.04, a + Math.PI / 2 + 0.5, 0, TAU);
    ctx.fill();
  }
  const sa = tilt + 0.2;
  drawStem(ctx, { x0: x, y0: y, x1: x + Math.cos(sa) * r * 0.62, y1: y + Math.sin(sa) * r * 0.62, width: Math.max(1, r * 0.022), color: tint(color, 0.4) });
  dot(ctx, x + Math.cos(sa) * r * 0.62, y + Math.sin(sa) * r * 0.62, r * 0.05, "#8a5a4a");
}

// 百合花簇：茎顶两朵盛开的反卷喇叭花 + 一枚花蕾，茎上一对披针小叶；后面的小花先画、主花最后压前。卡心为原点。
export function paintTrumpetRecurved(ctx, size, { color, random }) {
  const stemColor = "#5f7a45";
  const base = [size * 0.5, size * 0.98];
  const flowers = [
    { x: size * 0.74, y: size * 0.6, r: size * 0.24, tilt: 0.5 },
    { x: size * 0.4, y: size * 0.42, r: size * 0.3, tilt: -0.3 }
  ];
  const bud = { x: size * 0.26, y: size * 0.72, length: size * 0.3, width: size * 0.1, angle: -0.5 };
  for (const target of [...flowers, bud]) {
    drawStem(ctx, { x0: base[0], y0: base[1], x1: target.x, y1: target.y, width: size * 0.014, color: stemColor, curve: (target.x - base[0]) * 0.3 });
  }
  // 一对披针小叶
  drawLeaf(ctx, { x: size * 0.42, y: size * 0.86, angle: -1.1, length: size * 0.22, width: size * 0.07, shape: "lanceolate", color: "#4f7a45", veins: 1, edge: 0.4, random });
  drawLeaf(ctx, { x: size * 0.6, y: size * 0.8, angle: 0.9, length: size * 0.2, width: size * 0.065, shape: "lanceolate", color: "#4f7a45", veins: 1, edge: 0.4, random });
  // 花蕾：闭合的披针形，基部偏绿、尖端带花色，三条纵缝
  ctx.save();
  ctx.translate(bud.x, bud.y);
  ctx.rotate(bud.angle);
  tracePath(ctx, leafOutline({ length: bud.length, width: bud.width, shape: "lanceolate", random, samples: 26 }));
  const budGradient = ctx.createLinearGradient(0, bud.length / 2, 0, -bud.length / 2);
  budGradient.addColorStop(0, "#7fa06a");
  budGradient.addColorStop(0.5, mix(color, "#8aa870", 0.35));
  budGradient.addColorStop(1, tint(color, 0.1));
  ctx.fillStyle = budGradient;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, 0.55), 0.45);
  ctx.lineWidth = Math.max(1, size * 0.004);
  ctx.stroke();
  ctx.strokeStyle = rgba(tint(color, 0.4), 0.35);
  ctx.beginPath();
  for (const vx of [-0.2, 0, 0.2]) {
    ctx.moveTo(vx * bud.width, bud.length * 0.4);
    ctx.lineTo(vx * bud.width * 0.4, -bud.length * 0.42);
  }
  ctx.stroke();
  ctx.restore();
  for (const flower of flowers) drawLilyFlower(ctx, { ...flower, color, random });
  bakeShade(ctx, size, { bottom: 0.26, top: 0.14 });
}

// 512px 贴图：整丛草叶（卡边长 0.4–0.9 m）与细叶芒的银穗；其余默认 256px（见 foliage.js）
paintBlade.textureSize = 512;
paintSilverPlume.textureSize = 512;

export const grassBulbPainters = {
  blade: paintBlade,
  "fine-blade": paintFineBlade,
  "bottlebrush-plume": paintBottlebrushPlume,
  "silver-plume": paintSilverPlume,
  "cup-tulip": paintCupTulip,
  "narcissus-corona": paintNarcissusCorona,
  "allium-sphere": paintAlliumSphere,
  "trumpet-recurved": paintTrumpetRecurved
};
