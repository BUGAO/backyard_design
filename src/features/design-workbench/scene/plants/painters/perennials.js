// 宿根组画笔（B3 所有；B0 已完成 linear-grey / spike-lavender 样例）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void；纯函数、只碰 ctx、随机数全部来自 random；见 ../STYLE.md。
//
// 构图约定（与样例一致）：
//   - 叶簇卡：叶从卡底部中央（base 锚）或卡下部中央（center 锚，同 broad-serrate）扇开，画到边缘附近；
//   - 花穗卡（tips + cross + base 锚）：卡底部是茎顶，茎从卡底延伸上去、花穗在中央竖条上；
//   - 单朵 / 花团卡（facing / flat / cross3）：构图居中，径向烘焙。
// 按物种缓存的画笔（bySpecies）：cone-daisy（松果菊 / 金光菊 / 大滨菊各自的花心与花瓣数）、spike（鼠尾草 / 猫薄荷 / 飞燕草 / 组合各自的穗形）。

import {
  bakeRadial,
  bakeShade,
  desaturate,
  dot,
  drawBlade,
  drawFloret,
  drawLeaf,
  drawPetal,
  drawStem,
  leafOutline,
  mix,
  rgba,
  shade,
  tint,
  tracePath
} from "./common.js";

const TAU = Math.PI * 2;

// 自定义植物的 id 带 custom- 前缀，按物种查变体时去掉
function speciesKey(species) {
  const id = String(species || "");
  return id.startsWith("custom-") ? id.slice("custom-".length) : id;
}

function pick(table, species) {
  return table[speciesKey(species)] || table.default;
}

// 沿 drawBlade 的同一条二次曲线画一条中脉（龙骨线）：lineColor 已含 alpha
function drawMidrib(ctx, { x, y, angle, length, width, curve, lineColor, lineWidth }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const bend = curve * length * 0.5;
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, -width * 0.2);
  ctx.quadraticCurveTo(bend * 0.35, -length * 0.5, bend * 0.97, -length * 0.93);
  ctx.stroke();
  ctx.restore();
}

// 掌状裂叶：lobes 个披针形裂片从叶心放射（飞燕草 / 矾根类的叶用），裂片各自带基暗尖亮渐变与描边
function drawCutLeaf(ctx, { x, y, radius, angle = 0, lobes = 5, span = Math.PI * 1.15, lobeWidth = 0.34, serration = 0.8, teeth = 7, color, random }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  for (let index = 0; index < lobes; index += 1) {
    const t = lobes === 1 ? 0 : (index / (lobes - 1)) * 2 - 1;
    const lobeAngle = (t * span) / 2;
    const length = radius * (1 - Math.abs(t) * 0.35) * (0.92 + random() * 0.16);
    const width = length * lobeWidth;
    ctx.save();
    ctx.translate(Math.sin(lobeAngle) * length * 0.48, -Math.cos(lobeAngle) * length * 0.48);
    ctx.rotate(lobeAngle);
    tracePath(ctx, leafOutline({ length, width, shape: "lanceolate", serration, teeth, random, samples: 30 }));
    const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
    gradient.addColorStop(0, shade(color, 0.7));
    gradient.addColorStop(0.5, color);
    gradient.addColorStop(1, tint(color, 0.18));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.55), 0.5);
    ctx.lineWidth = Math.max(1, width * 0.04);
    ctx.lineJoin = "round";
    ctx.stroke();
    // 裂片中脉
    ctx.strokeStyle = rgba(tint(color, 0.4), 0.5);
    ctx.lineWidth = Math.max(1, width * 0.05);
    ctx.beginPath();
    ctx.moveTo(0, length * 0.45);
    ctx.lineTo(0, -length * 0.4);
    ctx.stroke();
    ctx.restore();
  }
  dot(ctx, 0, 0, radius * 0.09, shade(color, 0.8));
  ctx.restore();
}

// 五角星形小花（景天的小花单位）：五片细长瓣 + 浅色花心
function drawStarFloret(ctx, { x, y, radius, color, spin = 0 }) {
  for (let index = 0; index < 5; index += 1) {
    const angle = spin + (index / 5) * TAU;
    ctx.fillStyle = shade(color, index % 2 ? 0.94 : 1.02);
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(angle) * radius * 0.55, y + Math.sin(angle) * radius * 0.55, radius * 0.5, radius * 0.2, angle, 0, TAU);
    ctx.fill();
  }
  dot(ctx, x, y, radius * 0.24, tint(color, 0.45));
  dot(ctx, x + radius * 0.1, y - radius * 0.1, radius * 0.1, shade(color, 0.7));
}

// ============================================================================
// 叶画笔
// ============================================================================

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

// 石竹 / 洋水仙叶丛：二十根细而挺的线形叶从底部中心扇开，比薰衣草叶更细更绿、弧度更小
export function paintLinear(ctx, size, { color, random }) {
  const base = desaturate(color, 0.12);
  const origin = { x: size * 0.5, y: size * 0.985 };
  const leaves = 20;
  for (let index = 0; index < leaves; index += 1) {
    const t = (index / (leaves - 1)) * 2 - 1;
    const angle = t * 1.0 + (random() - 0.5) * 0.14;
    const length = size * (0.46 + (1 - Math.abs(t)) * 0.44 + random() * 0.08);
    const width = size * (0.02 + random() * 0.01);
    drawBlade(ctx, {
      x: origin.x + t * size * 0.05,
      y: origin.y,
      angle,
      length,
      width,
      curve: t * 0.22 + (random() - 0.5) * 0.16,
      color: shade(base, 0.84 + (1 - Math.abs(t)) * 0.18 + random() * 0.12),
      tipTint: 0.26,
      edge: 0.3
    });
  }
  bakeShade(ctx, size, { bottom: 0.4, top: 0.1 });
}

// 鸢尾 / 郁金香剑叶：七片宽而挺的剑形叶在一个平面内扇开（鸢尾的扇形叶丛），每片带一条浅色龙骨线
export function paintSword(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const blades = 7;
  const order = [0, 6, 1, 5, 2, 4, 3];
  for (const index of order) {
    const t = (index / (blades - 1)) * 2 - 1;
    const angle = t * 0.46 + (random() - 0.5) * 0.08;
    const length = size * (0.6 + (1 - Math.abs(t)) * 0.34 + random() * 0.05);
    const width = size * (0.085 + random() * 0.02);
    const curve = t * 0.16 + (random() - 0.5) * 0.08;
    const fill = shade(color, 0.86 + (1 - Math.abs(t)) * 0.16 + random() * 0.1);
    const x = origin.x + t * size * 0.1;
    drawBlade(ctx, { x, y: origin.y, angle, length, width, curve, color: fill, tipTint: 0.22, edge: 0.4 });
    drawMidrib(ctx, { x, y: origin.y, angle, length, width, curve, lineColor: rgba(tint(fill, 0.4), 0.55), lineWidth: Math.max(1, width * 0.14) });
  }
  bakeShade(ctx, size, { bottom: 0.38, top: 0.12 });
}

// 萱草 / 大花葱带状叶：十一片窄长带叶从底部中心喷泉状拱出，外侧弯得更厉害，中央一条深色折线（叶片对折的龙骨）
export function paintStrap(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const blades = 11;
  for (let step = 0; step < blades; step += 1) {
    // 外侧先画，中间最后压前
    const index = step % 2 === 0 ? step / 2 : blades - 1 - (step - 1) / 2;
    const t = (index / (blades - 1)) * 2 - 1;
    const angle = t * 0.7 + (random() - 0.5) * 0.12;
    const length = size * (0.55 + (1 - Math.abs(t)) * 0.38 + random() * 0.06);
    const width = size * (0.05 + random() * 0.016);
    const curve = t * 0.85 + (random() - 0.5) * 0.14;
    const fill = shade(color, 0.84 + (1 - Math.abs(t)) * 0.18 + random() * 0.1);
    const x = origin.x + t * size * 0.06;
    drawBlade(ctx, { x, y: origin.y, angle, length, width, curve, color: fill, tipTint: 0.26, edge: 0.35 });
    drawMidrib(ctx, { x, y: origin.y, angle, length, width, curve, lineColor: rgba(shade(fill, 0.62), 0.5), lineWidth: Math.max(1, width * 0.12) });
  }
  bakeShade(ctx, size, { bottom: 0.4, top: 0.12 });
}

// 玉簪大叶：三片宽卵形大叶由叶柄从底部中心托起，弧形平行叶脉（玉簪的标志）从叶基弯向叶尖
function drawRibbedLeaf(ctx, { x, y, angle, length, width, color, random }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  tracePath(ctx, leafOutline({ length, width, shape: "heart", random, samples: 48 }));
  const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
  gradient.addColorStop(0, shade(color, 0.72));
  gradient.addColorStop(0.5, color);
  gradient.addColorStop(1, tint(color, 0.16));
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, 0.55), 0.5);
  ctx.lineWidth = Math.max(1, width * 0.02);
  ctx.lineJoin = "round";
  ctx.stroke();
  // 弧形叶脉：从叶基汇聚点出发、向外鼓、在叶尖汇合
  ctx.strokeStyle = rgba(tint(color, 0.42), 0.5);
  ctx.lineWidth = Math.max(1, width * 0.022);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, length * 0.46);
  ctx.lineTo(0, -length * 0.44);
  for (let pair = 1; pair <= 4; pair += 1) {
    const k = pair / 4;
    const reach = width * 0.5 * k * 0.92;
    ctx.moveTo(0, length * 0.44);
    ctx.quadraticCurveTo(reach * 1.25, length * 0.02, reach * 0.12, -length * 0.44 + k * length * 0.05);
    ctx.moveTo(0, length * 0.44);
    ctx.quadraticCurveTo(-reach * 1.25, length * 0.02, -reach * 0.12, -length * 0.44 + k * length * 0.05);
  }
  ctx.stroke();
  // 微光泽
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = tint(color, 0.7);
  ctx.beginPath();
  ctx.ellipse(width * 0.14, -length * 0.12, width * 0.12, length * 0.2, 0.3, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

export function paintBroadRibbed(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const stemColor = shade(color, 0.7);
  const leaves = [
    { t: -1, rise: 0.36, len: 0.5, tone: 0.86 },
    { t: 1, rise: 0.34, len: 0.48, tone: 0.9 },
    { t: 0, rise: 0.4, len: 0.56, tone: 1.02 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.t * 0.62 + (random() - 0.5) * 0.1;
    const petiole = size * leaf.rise;
    const length = size * leaf.len * (0.96 + random() * 0.08);
    const width = length * (0.74 + random() * 0.08);
    const bx = origin.x + Math.sin(angle) * petiole;
    const by = origin.y - Math.cos(angle) * petiole;
    drawStem(ctx, { x0: origin.x + leaf.t * size * 0.03, y0: origin.y, x1: bx, y1: by, width: Math.max(1.5, size * 0.016), color: stemColor, curve: leaf.t * size * 0.03 });
    drawRibbedLeaf(ctx, {
      x: bx + Math.sin(angle) * length * 0.42,
      y: by - Math.cos(angle) * length * 0.42,
      angle,
      length,
      width,
      color: shade(color, leaf.tone + random() * 0.06),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// 落新妇羽状复叶：三枝复叶从卡下部中央扇开，每枝一根叶轴带两对侧生小叶 + 一片顶生小叶，小叶卵形带锯齿、古铜偏暗
export function paintPinnate(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.88 };
  const rachisColor = shade(mix(color, "#7a4f4a", 0.35), 0.8);
  for (const t of [-1, 1, 0]) {
    const angle = t * 0.78 + (random() - 0.5) * 0.12;
    const rachis = size * (0.5 + (1 - Math.abs(t)) * 0.16 + random() * 0.05);
    const ex = origin.x + Math.sin(angle) * rachis;
    const ey = origin.y - Math.cos(angle) * rachis;
    drawStem(ctx, { x0: origin.x + t * size * 0.02, y0: origin.y, x1: ex, y1: ey, width: Math.max(1.2, size * 0.011), color: rachisColor });
    const tone = 0.86 + (1 - Math.abs(t)) * 0.14;
    // 两对侧生小叶（沿叶轴 40% / 68% 处）+ 顶生小叶
    const leaflets = [
      { along: 0.4, side: -1, len: 0.2 },
      { along: 0.4, side: 1, len: 0.2 },
      { along: 0.68, side: -1, len: 0.23 },
      { along: 0.68, side: 1, len: 0.23 },
      { along: 1, side: 0, len: 0.27 }
    ];
    for (const leaflet of leaflets) {
      const px = origin.x + Math.sin(angle) * rachis * leaflet.along;
      const py = origin.y - Math.cos(angle) * rachis * leaflet.along;
      const leafAngle = angle + leaflet.side * 0.9 + (random() - 0.5) * 0.16;
      const length = size * leaflet.len * (0.92 + random() * 0.16);
      drawLeaf(ctx, {
        x: px + Math.sin(leafAngle) * length * 0.48,
        y: py - Math.cos(leafAngle) * length * 0.48,
        angle: leafAngle,
        length,
        width: length * 0.56,
        shape: "ovate",
        color: shade(color, tone + random() * 0.1),
        serration: 0.85,
        teeth: 12,
        veins: 3,
        edge: 0.5,
        random
      });
    }
  }
  bakeShade(ctx, size, { bottom: 0.34, top: 0.12 });
}

// 芍药二回三出复叶：三枝复叶从卡下部中央扇开，每枝三片小叶、每片小叶深裂成三条披针形裂片，深绿微光
export function paintLobedPeony(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.9 };
  const petioleColor = shade(mix(color, "#6b4a3a", 0.3), 0.85);
  for (const t of [-1, 1, 0]) {
    const angle = t * 0.72 + (random() - 0.5) * 0.12;
    const petiole = size * (0.3 + (1 - Math.abs(t)) * 0.08 + random() * 0.04);
    const px = origin.x + Math.sin(angle) * petiole;
    const py = origin.y - Math.cos(angle) * petiole;
    drawStem(ctx, { x0: origin.x + t * size * 0.02, y0: origin.y, x1: px, y1: py, width: Math.max(1.5, size * 0.013), color: petioleColor, curve: t * size * 0.02 });
    const tone = 0.88 + (1 - Math.abs(t)) * 0.12;
    // 三片小叶：两侧 ±0.8 rad、顶生沿叶柄方向；每片小叶 = 三条裂片
    for (const side of [-1, 1, 0]) {
      const leafletAngle = angle + side * 0.82 + (random() - 0.5) * 0.14;
      const leafletLength = size * (side === 0 ? 0.3 : 0.26) * (0.94 + random() * 0.12);
      const stalk = size * 0.04;
      const lx = px + Math.sin(leafletAngle) * stalk;
      const ly = py - Math.cos(leafletAngle) * stalk;
      for (const cut of [-1, 1, 0]) {
        const cutAngle = leafletAngle + cut * 0.36;
        const length = leafletLength * (cut === 0 ? 1 : 0.8);
        drawLeaf(ctx, {
          x: lx + Math.sin(cutAngle) * length * 0.48,
          y: ly - Math.cos(cutAngle) * length * 0.48,
          angle: cutAngle,
          length,
          width: length * 0.3,
          shape: "lanceolate",
          color: shade(color, tone + random() * 0.08),
          veins: 1,
          gloss: 0.3,
          edge: 0.5,
          random
        });
      }
    }
  }
  bakeShade(ctx, size, { bottom: 0.32, top: 0.14 });
}

// 菊科 / 福禄考的披针叶簇：七片粗糙带齿的披针形叶从卡下部中央扇开，外侧短而暗、中央最长压前
export function paintLanceolate(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.86 };
  const leaves = 7;
  const order = [0, 6, 1, 5, 2, 4, 3];
  for (const index of order) {
    const t = (index / (leaves - 1)) * 2 - 1;
    const angle = t * 1.02 + (random() - 0.5) * 0.14;
    const length = size * (0.46 + (1 - Math.abs(t)) * 0.3 + random() * 0.06);
    const width = length * (0.24 + random() * 0.05);
    drawLeaf(ctx, {
      x: origin.x + Math.sin(angle) * length * 0.5 + t * size * 0.03,
      y: origin.y - Math.cos(angle) * length * 0.5,
      angle,
      length,
      width,
      shape: "lanceolate",
      color: shade(color, 0.86 + (1 - Math.abs(t)) * 0.16 + random() * 0.1),
      serration: 0.55,
      teeth: 14,
      veins: 3,
      edge: 0.5,
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.34, top: 0.12 });
}

// 飞燕草掌状深裂叶：四片叶由叶柄从底部中心托起，每片五条披针形裂片、裂片带齿
export function paintLobed(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const petioleColor = shade(color, 0.7);
  const leaves = [
    { t: -1, rise: 0.3, r: 0.2 },
    { t: 1, rise: 0.32, r: 0.21 },
    { t: -0.35, rise: 0.46, r: 0.24 },
    { t: 0.4, rise: 0.5, r: 0.25 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.t * 0.8 + (random() - 0.5) * 0.1;
    const petiole = size * leaf.rise;
    const bx = origin.x + Math.sin(angle) * petiole;
    const by = origin.y - Math.cos(angle) * petiole;
    drawStem(ctx, { x0: origin.x + leaf.t * size * 0.02, y0: origin.y, x1: bx, y1: by, width: Math.max(1.2, size * 0.011), color: petioleColor, curve: leaf.t * size * 0.03 });
    const radius = size * leaf.r * (0.94 + random() * 0.12);
    drawCutLeaf(ctx, {
      x: bx + Math.sin(angle) * radius * 0.4,
      y: by - Math.cos(angle) * radius * 0.4,
      radius,
      angle,
      lobes: 5,
      span: Math.PI * 1.15,
      lobeWidth: 0.3,
      serration: 0.8,
      teeth: 7,
      color: shade(color, 0.88 + (1 - Math.abs(leaf.t)) * 0.12 + random() * 0.08),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.34, top: 0.12 });
}

// 矾根圆形浅裂叶：五片圆形扇贝边叶由细叶柄从底部中心托起，深色放射叶脉 + 叶心银斑（彩叶质感）
function drawScallopedLeaf(ctx, { x, y, radius, angle, color, random }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const lobes = 7;
  const samples = 84;
  ctx.beginPath();
  for (let index = 0; index <= samples; index += 1) {
    const a = (index / samples) * TAU;
    // 基部（a≈π/2，朝叶柄）留一个心形缺口
    const notch = 1 - 0.22 * Math.max(0, Math.cos(a - Math.PI / 2)) ** 6;
    const r = radius * (0.84 + 0.16 * Math.cos(lobes * a)) * notch * (0.98 + random() * 0.04);
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r * 0.92;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const gradient = ctx.createRadialGradient(0, 0, radius * 0.05, 0, 0, radius);
  gradient.addColorStop(0, tint(color, 0.3));
  gradient.addColorStop(0.55, color);
  gradient.addColorStop(1, shade(color, 0.72));
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, 0.5), 0.55);
  ctx.lineWidth = Math.max(1, radius * 0.04);
  ctx.lineJoin = "round";
  ctx.stroke();
  // 放射叶脉（深色）
  ctx.strokeStyle = rgba(shade(color, 0.5), 0.6);
  ctx.lineWidth = Math.max(1, radius * 0.035);
  ctx.beginPath();
  for (let index = 0; index < lobes; index += 1) {
    const a = (index / lobes) * TAU + Math.PI / 2 + Math.PI / lobes;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.8);
  }
  ctx.stroke();
  ctx.restore();
}

export function paintLobedRound(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  const petioleColor = shade(mix(color, "#6b5a4a", 0.3), 0.8);
  const leaves = [
    { t: -1, rise: 0.36, r: 0.17 },
    { t: 1, rise: 0.34, r: 0.17 },
    { t: -0.5, rise: 0.56, r: 0.19 },
    { t: 0.5, rise: 0.58, r: 0.19 },
    { t: 0, rise: 0.42, r: 0.21 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.t * 0.95 + (random() - 0.5) * 0.12;
    const petiole = size * leaf.rise;
    const bx = origin.x + Math.sin(angle) * petiole;
    const by = origin.y - Math.cos(angle) * petiole;
    drawStem(ctx, { x0: origin.x + leaf.t * size * 0.02, y0: origin.y, x1: bx, y1: by, width: Math.max(1.2, size * 0.01), color: petioleColor, curve: leaf.t * size * 0.04 });
    const radius = size * leaf.r * (0.94 + random() * 0.12);
    drawScallopedLeaf(ctx, {
      x: bx + Math.sin(angle) * radius * 0.8,
      y: by - Math.cos(angle) * radius * 0.8,
      radius,
      angle: angle + (random() - 0.5) * 0.3,
      color: shade(color, 0.86 + (1 - Math.abs(leaf.t)) * 0.14 + random() * 0.1),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.12 });
}

// 观赏蕨羽状复叶：三支羽叶从底部中心拱出（中央最高），每支叶轴两侧 12 对小羽片，中段最宽、向叶尖收窄
function drawFrondBlade(ctx, { x, y, angle, length, color, random }) {
  const rachisColor = shade(color, 0.55);
  const tipX = x + Math.sin(angle) * length;
  const tipY = y - Math.cos(angle) * length;
  drawStem(ctx, { x0: x, y0: y, x1: tipX, y1: tipY, width: Math.max(1.2, length * 0.014), color: rachisColor });
  const pairs = 12;
  for (let index = 0; index < pairs; index += 1) {
    const along = 0.14 + (index / (pairs - 1)) * 0.82;
    const profile = Math.sin(Math.PI * Math.min(1, (along - 0.08) / 0.98)) ** 0.7;
    const pinna = length * (0.08 + 0.2 * profile) * (0.92 + random() * 0.16);
    const px = x + Math.sin(angle) * length * along;
    const py = y - Math.cos(angle) * length * along;
    for (const side of [-1, 1]) {
      const pinnaAngle = angle + side * (1.12 - along * 0.35);
      drawLeaf(ctx, {
        x: px + Math.sin(pinnaAngle) * pinna * 0.5,
        y: py - Math.cos(pinnaAngle) * pinna * 0.5,
        angle: pinnaAngle,
        length: pinna,
        width: pinna * 0.34,
        shape: "lanceolate",
        color: shade(color, 0.88 + (1 - along) * 0.06 + random() * 0.14),
        serration: 0.7,
        teeth: 7,
        veins: 0,
        edge: 0.4,
        random
      });
    }
  }
}

export function paintFrond(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.985 };
  for (const [t, len, tone] of [[-1, 0.74, 0.86], [1, 0.72, 0.9], [0, 0.94, 1.0]]) {
    drawFrondBlade(ctx, {
      x: origin.x + t * size * 0.05,
      y: origin.y,
      angle: t * 0.55 + (random() - 0.5) * 0.1,
      length: size * len * (0.96 + random() * 0.06),
      color: shade(color, tone),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.4, top: 0.12 });
}

// 八宝景天肉质叶：三根直立肉茎从卡下部中央长出，每根三轮对生的圆形肉质叶（灰绿、有光泽、边缘微齿）
export function paintFleshyRound(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.9 };
  const stemColor = shade(color, 0.72);
  for (const [t, top] of [[-1, 0.3], [1, 0.28], [0, 0.12]]) {
    const angle = t * 0.42 + (random() - 0.5) * 0.08;
    const length = size * (0.9 - top) / Math.cos(angle);
    const ex = origin.x + Math.sin(angle) * length;
    const ey = origin.y - Math.cos(angle) * length;
    drawStem(ctx, { x0: origin.x + t * size * 0.03, y0: origin.y, x1: ex, y1: ey, width: Math.max(1.5, size * 0.016), color: stemColor });
    const whorls = 4;
    for (let whorl = 0; whorl < whorls; whorl += 1) {
      const along = 0.22 + (whorl / (whorls - 1)) * 0.7;
      const px = origin.x + Math.sin(angle) * length * along;
      const py = origin.y - Math.cos(angle) * length * along;
      const leafLength = size * (0.16 + (1 - along) * 0.06) * (0.9 + random() * 0.2);
      for (const side of [-1, 1]) {
        const leafAngle = angle + side * (0.95 - along * 0.25) + (random() - 0.5) * 0.14;
        drawLeaf(ctx, {
          x: px + Math.sin(leafAngle) * leafLength * 0.42,
          y: py - Math.cos(leafAngle) * leafLength * 0.42,
          angle: leafAngle,
          length: leafLength,
          width: leafLength * 0.8,
          shape: "round",
          color: shade(color, 0.86 + along * 0.14 + random() * 0.08),
          serration: 0.3,
          teeth: 6,
          veins: 0,
          gloss: 0.5,
          edge: 0.35,
          random
        });
      }
    }
    // 茎顶一簇小叶
    dot(ctx, ex, ey, size * 0.028, tint(color, 0.12));
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// ============================================================================
// 花画笔
// ============================================================================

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

// 穗状花序（按物种换穗形）：
//   lipped（鼠尾草 / 组合 / 默认）：轮生的二唇形小花，深色萼片、下唇更亮；
//   loose（猫薄荷）：稀疏轮生的细小花，灰绿萼片，穗形松散；
//   open（飞燕草）：大而开展的五瓣小花密排成粗穗，花心一撮浅色"蜜蜂"。
const SPIKE_VARIANTS = {
  default: { style: "lipped", whorls: 9, florets: 5, floret: 0.03, halfWidth: 0.085, taper: 0.55, floretsFrom: 0.5, stem: "#5f7a45", calyx: "#4f5f3f" },
  salvia: { style: "lipped", whorls: 11, florets: 6, floret: 0.026, halfWidth: 0.074, taper: 0.5, floretsFrom: 0.52, stem: "#4f6a45", calyx: "#4f4058" },
  perennial: { style: "lipped", whorls: 9, florets: 5, floret: 0.029, halfWidth: 0.09, taper: 0.5, floretsFrom: 0.5, stem: "#6f8a62", calyx: "#5f6a58" },
  catmint: { style: "loose", whorls: 8, florets: 4, floret: 0.024, halfWidth: 0.105, taper: 0.4, floretsFrom: 0.5, stem: "#8b9a7c", calyx: "#8b9a7c" },
  delphinium: { style: "open", whorls: 10, florets: 3, floret: 0.05, halfWidth: 0.095, taper: 0.4, floretsFrom: 0.72, stem: "#5f7a45", calyx: "#3f5a3a" }
};

export function paintSpike(ctx, size, { color, species, random }) {
  const variant = pick(SPIKE_VARIANTS, species);
  const x = size * 0.5;
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.008, y1: size * variant.floretsFrom, width: size * 0.02, color: variant.stem, curve: size * 0.015 });
  const span = variant.floretsFrom - 0.1;
  for (let whorl = 0; whorl < variant.whorls; whorl += 1) {
    const t = whorl / (variant.whorls - 1);
    const y = size * (variant.floretsFrom - t * span);
    const halfWidth = size * variant.halfWidth * (1 - t * variant.taper);
    const r = size * variant.floret * (1 - t * 0.3);
    if (variant.style === "open") {
      for (let index = 0; index < variant.florets; index += 1) {
        const u = variant.florets === 1 ? 0 : (index / (variant.florets - 1)) * 2 - 1;
        const fx = x + u * halfWidth + (random() - 0.5) * size * 0.02;
        const fy = y + (random() - 0.5) * size * 0.03;
        const radius = r * (0.85 + random() * 0.3);
        drawFloret(ctx, { x: fx, y: fy, radius, color: shade(color, 0.8 + (1 - Math.abs(u)) * 0.28 + random() * 0.1), petals: 5, spin: random() * Math.PI, centerTint: 0.1, edge: 0.4 });
        // "蜜蜂"：花心一撮浅色小瓣
        dot(ctx, fx, fy, radius * 0.2, mix(tint(color, 0.75), "#f3efe0", 0.6));
      }
      continue;
    }
    // 萼片：每轮下方一对深色小点
    dot(ctx, x - halfWidth * 0.55, y + size * 0.018, size * 0.011, variant.calyx);
    dot(ctx, x + halfWidth * 0.55, y + size * 0.018, size * 0.011, variant.calyx);
    for (let index = 0; index < variant.florets; index += 1) {
      const u = variant.florets === 1 ? 0 : (index / (variant.florets - 1)) * 2 - 1;
      const gap = variant.style === "loose" ? (random() - 0.5) * size * 0.03 : (random() - 0.5) * size * 0.012;
      const fx = x + u * halfWidth + gap;
      const fy = y + (random() - 0.5) * size * (variant.style === "loose" ? 0.04 : 0.024);
      const radius = r * (0.82 + random() * 0.3);
      const fill = shade(color, 0.78 + (1 - Math.abs(u)) * 0.3 + random() * 0.1);
      // 花管：斜向外的椭圆
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(fx, fy, radius * 0.66, radius, u * 0.65, 0, TAU);
      ctx.fill();
      // 下唇：外端一片更亮的小圆
      dot(ctx, fx + u * radius * 0.45, fy + radius * 0.35, radius * 0.4, tint(fill, 0.3));
      dot(ctx, fx - radius * 0.15, fy - radius * 0.35, radius * 0.16, tint(color, 0.55));
    }
  }
  // 顶端花苞
  for (const [dx, dy] of [[-0.018, 0.085], [0.018, 0.08], [0, 0.055]]) {
    dot(ctx, x + dx * size, dy * size, size * 0.015, shade(color, 0.7));
  }
  bakeShade(ctx, size, { bottom: 0.22, top: 0.14 });
}
paintSpike.bySpecies = true;

// 落新妇羽状花序：红褐花梗托起一支金字塔形绒穗——十级交错侧枝，每枝一串绒毛小点，顶端收尖
export function paintPlume(ctx, size, { color, random }) {
  const x = size * 0.5;
  const stemColor = "#7a4f4a";
  const base = size * 0.56;
  const tip = size * 0.06;
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.006, y1: base, width: size * 0.018, color: stemColor, curve: size * 0.012 });
  // 主轴
  drawStem(ctx, { x0: x, y0: base, x1: x, y1: tip + size * 0.02, width: size * 0.01, color: shade(color, 0.6) });
  const branches = 10;
  const fuzz = (fx, fy, r, tone) => {
    dot(ctx, fx, fy, r * 1.5, rgba(shade(color, tone), 0.6));
    dot(ctx, fx, fy, r, shade(color, tone + 0.08));
    dot(ctx, fx - r * 0.3, fy - r * 0.3, r * 0.35, tint(color, 0.4));
  };
  for (let index = 0; index < branches; index += 1) {
    const t = index / (branches - 1);
    const y = base - (base - tip) * t * 0.9;
    const side = index % 2 === 0 ? -1 : 1;
    const reach = size * (0.16 - t * 0.12);
    const branchAngle = 0.72 + t * 0.2;
    const ex = x + side * Math.sin(branchAngle) * reach;
    const ey = y - Math.cos(branchAngle) * reach;
    drawStem(ctx, { x0: x, y0: y, x1: ex, y1: ey, width: Math.max(1, size * 0.006), color: shade(color, 0.6) });
    const beads = Math.max(3, Math.round(9 - t * 5));
    for (let bead = 0; bead < beads; bead += 1) {
      const along = 0.15 + (bead / (beads - 1)) * 0.9;
      const fx = x + (ex - x) * along + (random() - 0.5) * size * 0.02;
      const fy = y + (ey - y) * along + (random() - 0.5) * size * 0.02;
      fuzz(fx, fy, size * (0.014 - t * 0.004) * (0.8 + random() * 0.4), 0.8 + (1 - along) * 0.1 + random() * 0.12);
    }
  }
  // 主轴上的绒毛与顶尖
  for (let index = 0; index < 14; index += 1) {
    const t = index / 13;
    fuzz(x + (random() - 0.5) * size * 0.03, base - (base - tip) * t + (random() - 0.5) * size * 0.02, size * (0.013 - t * 0.005) * (0.8 + random() * 0.4), 0.86 + t * 0.12);
  }
  bakeShade(ctx, size, { bottom: 0.22, top: 0.16 });
}

// 芍药重瓣花（bomb 型）：外圈九片宽大的护瓣，向内三圈越来越小、越来越亮的皱瓣，中央一团浅色碎瓣
export function paintPeonyBomb(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rings = [
    { count: 9, radius: 0.3, length: 0.36, width: 0.3, tone: 0.86, shape: "round" },
    { count: 10, radius: 0.2, length: 0.28, width: 0.24, tone: 0.94, shape: "round" },
    { count: 12, radius: 0.11, length: 0.2, width: 0.16, tone: 1.02, shape: "obovate" },
    { count: 14, radius: 0.045, length: 0.13, width: 0.09, tone: 1.08, shape: "obovate" }
  ];
  rings.forEach((ring, ringIndex) => {
    for (let index = 0; index < ring.count; index += 1) {
      const angle = (index / ring.count) * TAU + ringIndex * 0.45 + (random() - 0.5) * 0.24;
      drawPetal(ctx, {
        x: cx + Math.cos(angle) * ring.radius * size,
        y: cy + Math.sin(angle) * ring.radius * size,
        angle: angle + Math.PI / 2,
        length: ring.length * size * (0.92 + random() * 0.16),
        width: ring.width * size * (0.9 + random() * 0.2),
        shape: ring.shape,
        color: shade(color, ring.tone + random() * 0.08),
        edgeTint: 0.2,
        edge: 0.32,
        random
      });
    }
  });
  // 中央碎瓣
  for (let index = 0; index < 9; index += 1) {
    const angle = random() * TAU;
    const r = size * 0.035 * Math.sqrt(random());
    dot(ctx, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, size * (0.012 + random() * 0.01), tint(color, 0.28 + random() * 0.2));
  }
  bakeRadial(ctx, size, { cx: cx - size * 0.1, cy: cy - size * 0.12, radius: size * 0.52, highlight: 0.2, shadow: 0.34 });
}

// 鸢尾花：花梗从卡底升起，旁生一枚花苞；三片垂瓣向下外翻（带金黄髯毛）、三片旗瓣向上立起（更亮）
export function paintIrisFlower(ctx, size, { color, random }) {
  const x = size * 0.5;
  const stemColor = "#5f7a45";
  const center = { x, y: size * 0.36 };
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.01, y1: center.y + size * 0.04, width: size * 0.02, color: stemColor, curve: size * 0.015 });
  // 花苞：花梗一侧的细长苞
  ctx.save();
  ctx.translate(x + size * 0.07, size * 0.7);
  ctx.rotate(0.35);
  const bud = ctx.createLinearGradient(0, size * 0.07, 0, -size * 0.07);
  bud.addColorStop(0, stemColor);
  bud.addColorStop(0.5, shade(color, 0.75));
  bud.addColorStop(1, shade(color, 0.85));
  ctx.fillStyle = bud;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.024, size * 0.075, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 垂瓣：向下外翻的三片（外侧两片先画）
  const fallColor = shade(color, 0.84);
  for (const spread of [-0.95, 0.95, 0]) {
    const angle = Math.PI + spread;
    const length = size * 0.32 * (0.95 + random() * 0.1);
    const width = size * 0.2;
    const px = center.x + Math.sin(angle) * length * 0.45;
    const py = center.y - Math.cos(angle) * length * 0.45;
    drawPetal(ctx, { x: px, y: py, angle, length, width, shape: "obovate", color: shade(fallColor, 0.95 + random() * 0.1), edgeTint: 0.22, edge: 0.35, random });
    // 髯毛：沿垂瓣中线的一串金黄绒点
    for (let index = 0; index < 6; index += 1) {
      const t = 0.12 + index * 0.1;
      const bx = center.x + Math.sin(angle) * length * t + (random() - 0.5) * size * 0.01;
      const by = center.y - Math.cos(angle) * length * t + (random() - 0.5) * size * 0.01;
      dot(ctx, bx, by, size * (0.016 - index * 0.0015), index % 2 ? "#f2d36a" : "#e2a83a");
    }
  }
  // 旗瓣：向上立起的三片（更亮），中央一片最后画
  const standardColor = tint(color, 0.1);
  for (const spread of [-0.6, 0.6, 0]) {
    const length = size * 0.32 * (0.95 + random() * 0.1);
    const width = size * 0.21;
    const px = center.x + Math.sin(spread) * length * 0.42;
    const py = center.y - Math.cos(spread) * length * 0.42;
    drawPetal(ctx, { x: px, y: py, angle: spread, length, width, shape: "obovate", color: shade(standardColor, 0.94 + random() * 0.1), edgeTint: 0.3, edge: 0.3, random });
  }
  // 花心：花柱臂
  dot(ctx, center.x, center.y, size * 0.03, shade(color, 0.7));
  dot(ctx, center.x - size * 0.008, center.y - size * 0.01, size * 0.012, tint(color, 0.5));
  bakeShade(ctx, size, { bottom: 0.24, top: 0.12 });
}

// 萱草喇叭花（正面）：六片花被（三宽三窄）星状展开、尖端外卷，黄绿喉部、一圈深色眼环、六根花蕊；左下角一枚花苞
export function paintTrumpet(ctx, size, { color, random }) {
  const cx = size * 0.52;
  const cy = size * 0.47;
  const outer = size * 0.44;
  // 花苞 + 短花梗（左下）
  drawStem(ctx, { x0: size * 0.16, y0: size * 0.98, x1: size * 0.3, y1: size * 0.78, width: size * 0.016, color: "#5f7a45" });
  ctx.save();
  ctx.translate(size * 0.3, size * 0.7);
  ctx.rotate(-0.55);
  const bud = ctx.createLinearGradient(0, size * 0.09, 0, -size * 0.09);
  bud.addColorStop(0, "#7f9a52");
  bud.addColorStop(0.55, mix(color, "#7f9a52", 0.35));
  bud.addColorStop(1, shade(color, 0.85));
  ctx.fillStyle = bud;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.03, size * 0.09, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 六片花被：偶数窄（萼片）先画、奇数宽（花瓣）压前
  const tepals = [];
  for (let index = 0; index < 6; index += 1) tepals.push(index);
  tepals.sort((a, b) => (a % 2) - (b % 2));
  for (const index of tepals) {
    const angle = (index / 6) * TAU - Math.PI / 2 + (random() - 0.5) * 0.08;
    const wide = index % 2 === 1;
    const length = outer * (wide ? 0.92 : 0.86);
    const width = outer * (wide ? 0.42 : 0.3);
    drawPetal(ctx, {
      x: cx + Math.cos(angle) * length * 0.5,
      y: cy + Math.sin(angle) * length * 0.5,
      angle: angle + Math.PI / 2,
      length,
      width,
      shape: wide ? "obovate" : "lanceolate",
      color: shade(color, (wide ? 0.98 : 0.9) + random() * 0.1),
      edgeTint: 0.3,
      edge: 0.32,
      random
    });
  }
  // 喉部：黄绿到花色的径向渐变
  const throat = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer * 0.4);
  throat.addColorStop(0, "#dfe07a");
  throat.addColorStop(0.35, mix("#dfe07a", color, 0.5));
  throat.addColorStop(1, rgba(color, 0));
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = throat;
  ctx.beginPath();
  ctx.arc(cx, cy, outer * 0.4, 0, TAU);
  ctx.fill();
  // 眼环
  ctx.strokeStyle = rgba(mix(color, "#6a2438", 0.5), 0.45);
  ctx.lineWidth = outer * 0.06;
  ctx.beginPath();
  ctx.arc(cx, cy, outer * 0.24, 0, TAU);
  ctx.stroke();
  ctx.restore();
  // 花蕊：六根细丝从喉部向左上伸出，顶端深色花药
  for (let index = 0; index < 6; index += 1) {
    const angle = -2.2 + (index / 5) * 0.9;
    const len = outer * (0.32 + random() * 0.1);
    const ex = cx + Math.cos(angle) * len;
    const ey = cy + Math.sin(angle) * len;
    drawStem(ctx, { x0: cx, y0: cy, x1: ex, y1: ey, width: Math.max(1, size * 0.006), color: "#e9d27a", curve: -size * 0.02 });
    dot(ctx, ex, ey, size * 0.012, "#6b4a2a");
  }
  bakeRadial(ctx, size, { cx: cx - size * 0.08, cy: cy - size * 0.1, radius: size * 0.5, highlight: 0.14, shadow: 0.24 });
}

// 菊形头状花序（俯视，按物种换花瓣数与花心）：
//   松果菊：十六片窄瓣、橙褐色球锥花心带刺点；金光菊：十三片宽瓣、深褐圆锥花心；大滨菊：二十四片细瓣、扁平金黄花心。
const DAISY_VARIANTS = {
  default: { petals: 14, length: 0.4, width: 0.11, shape: "obovate", center: "#7a4a2a", centerR: 0.13, cone: "dome" },
  echinacea: { petals: 16, length: 0.42, width: 0.09, shape: "lanceolate", center: "#b8622c", centerR: 0.15, cone: "spiky" },
  rudbeckia: { petals: 13, length: 0.4, width: 0.12, shape: "obovate", center: "#3a2416", centerR: 0.13, cone: "dome" },
  "shasta-daisy": { petals: 24, length: 0.4, width: 0.075, shape: "lanceolate", center: "#e9bd3c", centerR: 0.12, cone: "flat" }
};

export function paintConeDaisy(ctx, size, { color, species, random }) {
  const variant = pick(DAISY_VARIANTS, species);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const outer = size * 0.46;
  for (let index = 0; index < variant.petals; index += 1) {
    const angle = (index / variant.petals) * TAU + random() * 0.08;
    const length = outer * variant.length * 2 * (0.92 + random() * 0.14);
    const width = outer * variant.width * 2;
    drawPetal(ctx, {
      x: cx + Math.cos(angle) * (variant.centerR * size * 0.7 + length * 0.5),
      y: cy + Math.sin(angle) * (variant.centerR * size * 0.7 + length * 0.5),
      angle: angle + Math.PI / 2,
      length,
      width,
      shape: variant.shape,
      color: shade(color, 0.9 + random() * 0.16),
      edgeTint: 0.22,
      edge: 0.3,
      random
    });
  }
  // 花心：底盘 + 叶序螺旋排列的小点
  const centerR = size * variant.centerR;
  const centerGradient = ctx.createRadialGradient(cx - centerR * 0.3, cy - centerR * 0.3, centerR * 0.1, cx, cy, centerR);
  centerGradient.addColorStop(0, tint(variant.center, variant.cone === "flat" ? 0.25 : 0.15));
  centerGradient.addColorStop(1, shade(variant.center, 0.7));
  ctx.fillStyle = centerGradient;
  ctx.beginPath();
  ctx.arc(cx, cy, centerR, 0, TAU);
  ctx.fill();
  const seeds = variant.cone === "flat" ? 60 : 48;
  for (let index = 0; index < seeds; index += 1) {
    const angle = index * 2.39996;
    const r = centerR * 0.95 * Math.sqrt(index / seeds);
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (variant.cone === "spiky") {
      // 刺状小苞：外圈更长更深
      const k = r / centerR;
      dot(ctx, px, py, centerR * 0.07, k > 0.6 ? shade(variant.center, 0.55) : tint(variant.center, 0.3));
      dot(ctx, px + Math.cos(angle) * centerR * 0.05, py + Math.sin(angle) * centerR * 0.05, centerR * 0.035, tint(variant.center, 0.55));
    } else {
      dot(ctx, px, py, centerR * (variant.cone === "flat" ? 0.06 : 0.065), index % 3 === 0 ? tint(variant.center, 0.3) : shade(variant.center, 0.75));
    }
  }
  if (variant.cone === "flat") {
    ctx.strokeStyle = rgba(tint(variant.center, 0.45), 0.8);
    ctx.lineWidth = centerR * 0.12;
    ctx.beginPath();
    ctx.arc(cx, cy, centerR * 0.86, 0, TAU);
    ctx.stroke();
  }
  bakeRadial(ctx, size, { cx: cx - size * 0.08, cy: cy - size * 0.1, radius: size * 0.5, highlight: 0.12, shadow: 0.22 });
}
paintConeDaisy.bySpecies = true;

// 天蓝绣球圆锥花序：五瓣小花密铺成穹顶（上圆下平），每朵带深色花眼；外围小而暗、顶部大而亮
export function paintPanicleDome(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.54;
  const rx = size * 0.45;
  const ry = size * 0.46;
  const florets = [];
  while (florets.length < 58) {
    const angle = random() * TAU;
    const d = Math.sqrt(random()) * 0.97;
    const x = cx + Math.cos(angle) * rx * d;
    const y = cy + Math.sin(angle) * ry * d;
    // 穹顶：底部截平
    if (y > cy + ry * 0.62) continue;
    florets.push({ x, y, d: Math.hypot((x - cx) / rx, (y - (cy - ry * 0.15)) / ry) });
  }
  florets.sort((a, b) => b.d - a.d);
  for (const floret of florets) {
    const r = size * (0.05 + random() * 0.016) * (1 - floret.d * 0.25);
    const fill = shade(color, 0.8 + (1 - floret.d) * 0.26 + random() * 0.1);
    drawFloret(ctx, { x: floret.x, y: floret.y, radius: r, color: fill, petals: 5, spin: random() * Math.PI, centerTint: 0.1, edge: 0.4 });
    // 花眼：深色小环 + 亮心
    dot(ctx, floret.x, floret.y, r * 0.2, shade(color, 0.55));
    dot(ctx, floret.x, floret.y, r * 0.08, tint(color, 0.6));
  }
  // 底缘几粒花苞
  for (let index = 0; index < 6; index += 1) {
    const t = (index / 5) * 2 - 1;
    dot(ctx, cx + t * rx * 0.7, cy + ry * 0.66 + (random() - 0.5) * size * 0.03, size * 0.02, shade(color, 0.68));
  }
  bakeRadial(ctx, size, { cx: cx - rx * 0.26, cy: cy - ry * 0.4, radius: size * 0.58, highlight: 0.2, shadow: 0.38 });
}

// 八宝景天平顶伞状花序（俯视）：数十朵五角星形小花密铺成微拱的圆盘，缝隙里嵌着未开的深色花苞
export function paintUmbelFlat(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.46;
  const items = [];
  for (let index = 0; index < 78; index += 1) {
    const angle = random() * TAU;
    const d = Math.sqrt(random()) * 0.96;
    items.push({ x: cx + Math.cos(angle) * radius * d, y: cy + Math.sin(angle) * radius * d, d });
  }
  items.sort((a, b) => b.d - a.d);
  // 花苞先铺一层
  for (let index = 0; index < 22; index += 1) {
    const angle = random() * TAU;
    const d = Math.sqrt(random()) * 0.9;
    dot(ctx, cx + Math.cos(angle) * radius * d, cy + Math.sin(angle) * radius * d, size * (0.014 + random() * 0.008), shade(color, 0.62 + random() * 0.1));
  }
  for (const item of items) {
    const r = size * (0.042 + random() * 0.014) * (1 - item.d * 0.2);
    drawStarFloret(ctx, { x: item.x, y: item.y, radius: r, color: shade(color, 0.82 + (1 - item.d) * 0.22 + random() * 0.1), spin: random() * TAU });
  }
  bakeRadial(ctx, size, { cx: cx - radius * 0.25, cy: cy - radius * 0.3, radius: radius * 1.25, highlight: 0.16, shadow: 0.3 });
}

// 石竹花簇（俯视）：一朵主花 + 两朵半掩的侧花 + 一枚花苞；五片流苏边花瓣、深色花眼环、浅色花心
function drawFringedFlower(ctx, { x, y, radius, color, spin, random }) {
  for (let index = 0; index < 5; index += 1) {
    const angle = spin + (index / 5) * TAU;
    ctx.save();
    ctx.translate(x + Math.cos(angle) * radius * 0.5, y + Math.sin(angle) * radius * 0.5);
    ctx.rotate(angle + Math.PI / 2);
    tracePath(ctx, leafOutline({ length: radius * 1.0, width: radius * 0.78, shape: "obovate", serration: 1.3, teeth: 9, random, samples: 40 }));
    const gradient = ctx.createLinearGradient(0, radius * 0.5, 0, -radius * 0.5);
    gradient.addColorStop(0, shade(color, 0.66));
    gradient.addColorStop(0.45, shade(color, index % 2 ? 0.94 : 1.02));
    gradient.addColorStop(1, tint(color, 0.22));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(color, 0.6), 0.32);
    ctx.lineWidth = Math.max(1, radius * 0.025);
    ctx.stroke();
    ctx.restore();
  }
  // 花眼环 + 花心
  ctx.strokeStyle = rgba(shade(color, 0.5), 0.75);
  ctx.lineWidth = radius * 0.12;
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.24, 0, TAU);
  ctx.stroke();
  dot(ctx, x, y, radius * 0.14, tint(color, 0.5));
  dot(ctx, x - radius * 0.04, y - radius * 0.04, radius * 0.05, "#f3e7c8");
}

export function paintButton(ctx, size, { color, random }) {
  const stemColor = "#7f9a86";
  // 侧花（半掩在主花后）
  drawFringedFlower(ctx, { x: size * 0.22, y: size * 0.68, radius: size * 0.2, color: shade(color, 0.9), spin: random() * TAU, random });
  drawFringedFlower(ctx, { x: size * 0.78, y: size * 0.66, radius: size * 0.2, color: shade(color, 0.92), spin: random() * TAU, random });
  // 花苞（右上）：灰绿花萼托着一点花色
  drawStem(ctx, { x0: size * 0.66, y0: size * 0.34, x1: size * 0.76, y1: size * 0.16, width: size * 0.012, color: stemColor });
  ctx.fillStyle = stemColor;
  ctx.beginPath();
  ctx.ellipse(size * 0.76, size * 0.15, size * 0.028, size * 0.05, 0.45, 0, TAU);
  ctx.fill();
  dot(ctx, size * 0.785, size * 0.115, size * 0.02, shade(color, 0.85));
  // 主花
  drawFringedFlower(ctx, { x: size * 0.48, y: size * 0.46, radius: size * 0.3, color, spin: random() * TAU, random });
  bakeRadial(ctx, size, { cx: size * 0.42, cy: size * 0.4, radius: size * 0.52, highlight: 0.16, shadow: 0.28 });
}

// 512px 贴图：大叶卡（鸢尾剑叶 0.42 m、玉簪 0.42 m、蕨叶 0.36 m）；其余默认 256px（见 foliage.js）
paintSword.textureSize = 512;
paintBroadRibbed.textureSize = 512;
paintFrond.textureSize = 512;

export const perennialPainters = {
  "linear-grey": paintLinearGrey,
  "spike-lavender": paintSpikeLavender,
  "lobed-peony": paintLobedPeony,
  "peony-bomb": paintPeonyBomb,
  spike: paintSpike,
  sword: paintSword,
  "iris-flower": paintIrisFlower,
  strap: paintStrap,
  trumpet: paintTrumpet,
  "broad-ribbed": paintBroadRibbed,
  pinnate: paintPinnate,
  plume: paintPlume,
  "lobed-round": paintLobedRound,
  frond: paintFrond,
  lanceolate: paintLanceolate,
  "cone-daisy": paintConeDaisy,
  "panicle-dome": paintPanicleDome,
  lobed: paintLobed,
  "fleshy-round": paintFleshyRound,
  "umbel-flat": paintUmbelFlat,
  linear: paintLinear,
  button: paintButton
};

export { SPIKE_VARIANTS, DAISY_VARIANTS };
