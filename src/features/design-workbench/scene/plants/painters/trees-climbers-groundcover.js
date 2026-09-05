// 乔木 / 藤本 / 地被组画笔（B2 所有；B0 已完成 palmate 样例与 canopy-top 足迹画笔——后者保留勿改）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void，画满 512px 透明卡；见 ../STYLE.md。
//
// 键归属（STYLE.md 第 6 节）：palmate（鸡爪槭叶）、canopy-top（足迹）、sparse-ovate（玉兰叶）、tiny（百里香叶）、
// axillary-dots（桂花）、cup-large（玉兰花）、star-flat（铁线莲）、tubular-pair（金银花）、button-mass（百里香花）。
// 其余物种（紫薇 / 藤本月季 / 筋骨草）直接引用灌木组与宿根组的键。

import { bakeRadial, bakeShade, dot, drawFloret, drawLeaf, drawPetal, drawStem, leafOutline, mix, rgba, shade, tint, tracePath } from "./common.js";

const TAU = Math.PI * 2;

// —— 小工具（画布角：x 向右、y 向下，phi 是方向角；drawLeaf / drawPetal 的 angle 以"尖朝上"为 0，所以加 π/2）——

// drawStem 那条二次贝塞尔（控制点 = 中点 + curve）上参数 t 处的点与单位切向
function alongStem({ x0, y0, x1, y1, curve = 0 }, t) {
  const cx = (x0 + x1) / 2 + curve;
  const cy = (y0 + y1) / 2;
  const u = 1 - t;
  const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
  const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
  const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
  const dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
  const len = Math.hypot(dx, dy) || 1;
  return { x, y, dx: dx / len, dy: dy / len };
}

// 从基点 (x, y) 沿 phi 长出一片长 length 的叶（基点落在 (x, y)，尖在 (x, y) + length·(cos phi, sin phi)）
function leafFrom(ctx, { x, y, phi, length, ...rest }) {
  drawLeaf(ctx, { x: x + Math.cos(phi) * length * 0.5, y: y + Math.sin(phi) * length * 0.5, angle: phi + Math.PI / 2, length, ...rest });
}

function petalFrom(ctx, { x, y, phi, length, ...rest }) {
  drawPetal(ctx, { x: x + Math.cos(phi) * length * 0.5, y: y + Math.sin(phi) * length * 0.5, angle: phi + Math.PI / 2, length, ...rest });
}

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

// 玉兰叶簇（sparse-ovate）：一段灰褐短枝上三片大而疏的倒卵形全缘叶（主脉粗、侧脉 6 对、微光泽），
// 后面躲一片浅色新叶；卡内故意留大片透明——先花后叶的疏冠远看是透的
export function paintSparseOvate(ctx, size, { color, random }) {
  const twig = "#6d6258";
  const node = { x: size * 0.5, y: size * 0.88 };
  drawStem(ctx, { x0: size * 0.49, y0: size * 0.995, x1: node.x, y1: node.y, width: size * 0.024, color: twig, curve: size * 0.01 });
  const leaves = [
    { phi: -Math.PI / 2 + 0.36, length: 0.4, width: 0.5, tone: 1.1, veins: 4 }, // 后排新叶（浅）
    { phi: -Math.PI / 2 - 0.82, length: 0.56, width: 0.52, tone: 0.86, veins: 6 },
    { phi: -Math.PI / 2 + 0.78, length: 0.55, width: 0.52, tone: 0.9, veins: 6 },
    { phi: -Math.PI / 2 - 0.02, length: 0.7, width: 0.5, tone: 1.02, veins: 7 } // 中叶最大最前
  ];
  for (const leaf of leaves) {
    const phi = leaf.phi + (random() - 0.5) * 0.12;
    const total = size * leaf.length * (0.96 + random() * 0.08);
    const petiole = total * 0.14;
    drawStem(ctx, {
      x0: node.x,
      y0: node.y,
      x1: node.x + Math.cos(phi) * petiole,
      y1: node.y + Math.sin(phi) * petiole,
      width: Math.max(1.5, size * 0.011),
      color: shade(color, 0.55)
    });
    leafFrom(ctx, {
      x: node.x + Math.cos(phi) * petiole * 0.9,
      y: node.y + Math.sin(phi) * petiole * 0.9,
      phi,
      length: total - petiole,
      width: (total - petiole) * (leaf.width + random() * 0.05),
      shape: "obovate",
      color: shade(color, leaf.tone + random() * 0.06),
      veins: leaf.veins,
      gloss: 0.2,
      edge: 0.5,
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// 铺地百里香叶簇（tiny）：俯视的一枝匍匐枝——五根细木质枝从中心向四周伸出，沿枝对生椭圆小叶（每枝 5–6 对），
// 枝端叶小而亮、中心一圈小叶盖住枝的交点；mat 体型的卡大多朝上，所以按俯视构图
export function paintTiny(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const stemColor = "#7d6a4e";
  const runners = 7;
  const spin = random() * TAU;
  // 一根枝：沿枝对生小叶（每枝 pairs 对），枝端叶更小更亮
  const runner = (stem, pairs, leafBase) => {
    drawStem(ctx, { ...stem, width: Math.max(1.5, size * 0.011), color: stemColor });
    for (let pair = 0; pair < pairs; pair += 1) {
      const t = 0.14 + (pair / (pairs - 1)) * 0.82;
      const point = alongStem(stem, t);
      const phiStem = Math.atan2(point.dy, point.dx);
      const leafLength = size * (leafBase - t * 0.03) * (0.9 + random() * 0.2);
      for (const side of [-1, 1]) {
        leafFrom(ctx, {
          x: point.x,
          y: point.y,
          phi: phiStem + side * (0.9 + (random() - 0.5) * 0.3),
          length: leafLength,
          width: leafLength * 0.6,
          shape: "ovate",
          veins: 0,
          edge: 0.45,
          color: shade(color, 0.84 + t * 0.2 + random() * 0.12),
          random
        });
      }
    }
  };
  for (let index = 0; index < runners; index += 1) {
    const angle = spin + (index / runners) * TAU + (random() - 0.5) * 0.4;
    const length = size * (0.3 + random() * 0.1);
    const stem = { x0: cx, y0: cy, x1: cx + Math.cos(angle) * length, y1: cy + Math.sin(angle) * length, curve: (random() - 0.5) * size * 0.14 };
    runner(stem, 6 + Math.floor(random() * 2), 0.1);
    // 每根枝中段分出一根短侧枝，填满枝与枝之间的空隙
    const fork = alongStem(stem, 0.42 + random() * 0.2);
    const forkAngle = Math.atan2(fork.dy, fork.dx) + (index % 2 === 0 ? 1 : -1) * (0.7 + random() * 0.3);
    const forkLength = size * (0.13 + random() * 0.05);
    runner({ x0: fork.x, y0: fork.y, x1: fork.x + Math.cos(forkAngle) * forkLength, y1: fork.y + Math.sin(forkAngle) * forkLength, curve: (random() - 0.5) * size * 0.05 }, 4, 0.085);
  }
  // 中心一圈小叶盖住枝的交点
  for (let index = 0; index < 8; index += 1) {
    const phi = spin + (index / 8) * TAU + 0.3 + (random() - 0.5) * 0.3;
    const leafLength = size * (0.07 + random() * 0.02);
    leafFrom(ctx, { x: cx, y: cy, phi, length: leafLength, width: leafLength * 0.6, shape: "ovate", veins: 0, edge: 0.45, color: shade(color, 0.95 + random() * 0.15), random });
  }
  bakeRadial(ctx, size, { cx: cx - size * 0.1, cy: cy - size * 0.12, radius: size * 0.56, highlight: 0.16, shadow: 0.34 });
}

// 桂花（axillary-dots）：一段斜枝，两对革质深绿叶（固定色）压在枝上，三处叶腋各聚一团十余朵四瓣小花（组选色）——
// 花团外圈小而暗、中心大而亮，花心一点深色
export function paintAxillaryDots(ctx, size, { color, random }) {
  const leafColor = "#2f5a35";
  const twigColor = "#5a4636";
  const twig = { x0: size * 0.16, y0: size * 0.9, x1: size * 0.76, y1: size * 0.14, curve: size * 0.05 };
  drawStem(ctx, { ...twig, width: size * 0.024, color: twigColor });
  const nodes = [0.24, 0.52, 0.8];
  const points = nodes.map((t) => alongStem(twig, t));
  // 叶：下两节一对、顶节只朝外一片（顶部留白）
  points.forEach((point, nodeIndex) => {
    const phiStem = Math.atan2(point.dy, point.dx);
    const sides = nodeIndex === 2 ? [1] : [-1, 1];
    for (const side of sides) {
      const length = size * (0.36 - nodeIndex * 0.04) * (0.94 + random() * 0.12);
      leafFrom(ctx, {
        x: point.x,
        y: point.y,
        phi: phiStem + side * (1.05 + (random() - 0.5) * 0.25),
        length,
        width: length * (0.36 + random() * 0.06),
        shape: "ovate",
        color: shade(leafColor, 0.9 + random() * 0.2),
        veins: 4,
        gloss: 0.7,
        edge: 0.5,
        random
      });
    }
  });
  // 花团（集成复审：藏在 250 张叶卡的密冠里，团要大、小花要粗才看得见 → 团半径 0.12、小花半径 0.036，仍是 3 团 × 18 朵）
  points.forEach((point, nodeIndex) => {
    const ball = size * (0.12 - nodeIndex * 0.01);
    const florets = [];
    for (let index = 0; index < 18; index += 1) {
      const angle = random() * TAU;
      const r = ball * Math.sqrt(random());
      florets.push({ x: point.x + Math.cos(angle) * r, y: point.y + Math.sin(angle) * r * 0.9, d: r / ball });
    }
    florets.sort((a, b) => b.d - a.d);
    for (const floret of florets) {
      const r = size * (0.036 + random() * 0.009) * (1 - floret.d * 0.25);
      const fill = shade(color, 0.8 + (1 - floret.d) * 0.24 + random() * 0.1);
      drawFloret(ctx, { x: floret.x, y: floret.y, radius: r, color: fill, petals: 4, spin: random() * Math.PI, centerTint: 0.3, edge: 0.4 });
      dot(ctx, floret.x, floret.y, r * 0.16, shade(color, 0.62));
    }
  });
  bakeShade(ctx, size, { bottom: 0.3, top: 0.12 });
}

// 一片杯形花的花被片：基部收窄、上部展宽的匙形，基部带一抹暖色（浅色选色时靠它和深色描边分出瓣与瓣）
function drawTepal(ctx, { x, y, phi, length, width, color, blush, dark, random }) {
  ctx.save();
  ctx.translate(x + Math.cos(phi) * length * 0.5, y + Math.sin(phi) * length * 0.5);
  ctx.rotate(phi + Math.PI / 2);
  tracePath(ctx, leafOutline({ length, width, shape: "obovate", random, samples: 34 }));
  const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
  gradient.addColorStop(0, shade(blush, 0.78));
  gradient.addColorStop(0.32, mix(color, blush, 0.35));
  gradient.addColorStop(0.72, color);
  gradient.addColorStop(1, tint(color, 0.2));
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = rgba(dark, 0.5);
  ctx.lineWidth = Math.max(1, width * 0.028);
  ctx.lineJoin = "round";
  ctx.stroke();
  // 中脉：一条浅色细线
  ctx.strokeStyle = rgba(tint(color, 0.5), 0.45);
  ctx.lineWidth = Math.max(1, width * 0.02);
  ctx.beginPath();
  ctx.moveTo(0, length * 0.46);
  ctx.quadraticCurveTo(width * 0.04, 0, 0, -length * 0.3);
  ctx.stroke();
  ctx.restore();
}

// 玉兰的毛苞：灰褐色椭圆苞片，外缘几缕浅色绒毛
function drawFuzzyBud(ctx, { x, y, phi, length, random }) {
  const budColor = "#9a8c78";
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(phi + Math.PI / 2);
  const gradient = ctx.createLinearGradient(-length * 0.2, 0, length * 0.25, 0);
  gradient.addColorStop(0, shade(budColor, 0.72));
  gradient.addColorStop(0.55, budColor);
  gradient.addColorStop(1, tint(budColor, 0.28));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(0, -length * 0.5, length * 0.24, length * 0.5, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(shade(budColor, 0.55), 0.6);
  ctx.lineWidth = Math.max(1, length * 0.03);
  ctx.stroke();
  ctx.strokeStyle = rgba(tint(budColor, 0.55), 0.7);
  ctx.lineWidth = Math.max(1, length * 0.018);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let index = 0; index < 9; index += 1) {
    const t = -0.94 + (index / 8) * 0.9;
    const side = index % 2 === 0 ? -1 : 1;
    const bx = side * length * 0.24 * Math.sqrt(Math.max(0, 1 - t * t));
    const by = t * length * 0.5 - length * 0.5;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + side * length * (0.05 + random() * 0.03), by - length * 0.03);
  }
  ctx.stroke();
  ctx.restore();
}

// 玉兰花（cup-large）：一枝短粗的灰褐枝托一朵直立高脚杯形大花——后 3 瓣、外 2 瓣外翻、前 2 瓣收拢，共 7 片匙形花被片，
// 瓣基一抹暖粉；旁边一只毛茸茸的灰褐花苞。浅色选色时描边与花心用 shade(color, 0.6)
export function paintCupLarge(ctx, size, { color, random }) {
  const twig = "#6d6258";
  const cx = size * 0.5;
  const base = { x: cx, y: size * 0.74 };
  const dark = shade(color, 0.6);
  const blush = mix(color, "#c9789a", 0.42);
  drawStem(ctx, { x0: cx - size * 0.012, y0: size * 0.995, x1: base.x, y1: base.y + size * 0.03, width: size * 0.032, color: twig, curve: size * 0.02 });
  // 侧枝 + 毛苞
  const budBase = { x: cx + size * 0.02, y: size * 0.9 };
  const budTip = { x: cx + size * 0.31, y: size * 0.6 };
  drawStem(ctx, { x0: budBase.x, y0: budBase.y, x1: budTip.x, y1: budTip.y, width: size * 0.018, color: twig, curve: size * 0.03 });
  drawFuzzyBud(ctx, { x: budTip.x, y: budTip.y, phi: Math.atan2(budTip.y - budBase.y, budTip.x - budBase.x) - 0.15, length: size * 0.15, random });
  // 花萼：基部两片深色小苞
  for (const side of [-1, 1]) {
    petalFrom(ctx, { x: base.x, y: base.y + size * 0.01, phi: -Math.PI / 2 + side * 1.15, length: size * 0.1, width: size * 0.05, shape: "lanceolate", color: "#8a7c6a", edge: 0.4, edgeTint: 0.1, random });
  }
  const rows = [
    { angles: [-0.36, 0, 0.36], length: 0.52, width: 0.2, tone: 0.78 },
    { angles: [-0.66, 0.66], length: 0.44, width: 0.21, tone: 0.9 },
    { angles: [-0.2, 0.2], length: 0.48, width: 0.24, tone: 1 }
  ];
  for (const row of rows) {
    for (const angle of row.angles) {
      const phi = -Math.PI / 2 + angle + (random() - 0.5) * 0.06;
      const length = size * row.length * (0.96 + random() * 0.08);
      drawTepal(ctx, { x: base.x, y: base.y, phi, length, width: size * row.width * (0.95 + random() * 0.1), color: shade(color, row.tone), blush, dark, random });
    }
  }
  // 杯底暗部：花被片交汇处一小片深色，让杯子有厚度
  ctx.save();
  ctx.globalAlpha = 0.45;
  dot(ctx, base.x, base.y - size * 0.03, size * 0.045, dark);
  ctx.globalAlpha = 1;
  ctx.restore();
  // 白花的烘焙明暗要浅（验收复审：0.22 / 0.14 让背光面的杯子在场景里发灰）
  bakeShade(ctx, size, { bottom: 0.12, top: 0.08 });
}

// 铁线莲（star-flat）：一朵平展的大星形花——6 片尖头卵形瓣从花心放射，瓣中央一道深色纵纹、瓣缘提亮；
// 花心一圈奶黄色雄蕊（深色花药尖）绕着淡绿花心；左上角躲一枚半开的花苞
export function paintStarFlat(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const petals = 6;
  const outer = size * 0.44;
  const spin = random() * TAU;
  // 花苞（在花瓣之后）
  const bud = { x: size * 0.17, y: size * 0.27 };
  drawStem(ctx, { x0: bud.x + size * 0.06, y0: bud.y + size * 0.1, x1: bud.x, y1: bud.y, width: Math.max(1.5, size * 0.008), color: "#5f7a45" });
  petalFrom(ctx, { x: bud.x + size * 0.02, y: bud.y + size * 0.03, phi: -Math.PI / 2 - 0.6, length: size * 0.16, width: size * 0.07, shape: "lanceolate", color: shade(color, 0.72), edge: 0.4, edgeTint: 0.15, random });
  petalFrom(ctx, { x: bud.x + size * 0.02, y: bud.y + size * 0.03, phi: -Math.PI / 2 - 0.35, length: size * 0.15, width: size * 0.06, shape: "lanceolate", color: shade(color, 0.82), edge: 0.4, edgeTint: 0.2, random });
  for (let index = 0; index < petals; index += 1) {
    const phi = spin + (index / petals) * TAU + (random() - 0.5) * 0.08;
    const length = outer * 0.95 * (0.96 + random() * 0.08);
    const width = outer * 0.44 * (0.95 + random() * 0.1);
    const origin = { x: cx + Math.cos(phi) * size * 0.03, y: cy + Math.sin(phi) * size * 0.03 };
    petalFrom(ctx, { ...origin, phi, length, width, shape: "ovate", color: shade(color, 0.94 + random() * 0.1), edgeTint: 0.3, edge: 0.35, random });
    // 瓣中央深色纵纹
    ctx.save();
    ctx.translate(origin.x, origin.y);
    ctx.rotate(phi + Math.PI / 2);
    ctx.fillStyle = rgba(shade(color, 0.7), 0.5);
    ctx.beginPath();
    ctx.ellipse(0, -length * 0.46, width * 0.11, length * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // 雄蕊环
  const stamen = "#efe0a0";
  const anther = "#6b4a4a";
  for (let index = 0; index < 34; index += 1) {
    const angle = random() * TAU;
    const r0 = size * 0.03;
    const r1 = size * (0.1 + random() * 0.06);
    drawStem(ctx, {
      x0: cx + Math.cos(angle) * r0,
      y0: cy + Math.sin(angle) * r0,
      x1: cx + Math.cos(angle) * r1,
      y1: cy + Math.sin(angle) * r1,
      width: Math.max(1, size * 0.006),
      color: stamen,
      curve: (random() - 0.5) * size * 0.012
    });
    dot(ctx, cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1, size * 0.009, anther);
  }
  dot(ctx, cx, cy, size * 0.04, "#cfd6a0");
  bakeRadial(ctx, size, { cx: cx - size * 0.08, cy: cy - size * 0.1, radius: size * 0.5, highlight: 0.14, shadow: 0.26 });
}

// 金银花的一朵管状花：细长花管从 (x, y) 沿 phi 伸出、末端向 curl 弯，口部二唇形（上唇 4 裂后翻、下唇 1 裂下卷），
// 细长雄蕊探出口外、顶端一点花药
function drawTube(ctx, { x, y, phi, length, curl, side, color, dark, random }) {
  const x1 = x + Math.cos(phi) * length;
  const y1 = y + Math.sin(phi) * length;
  const control = { x: (x + x1) / 2 + curl.x, y: (y + y1) / 2 + curl.y };
  const gradient = ctx.createLinearGradient(x, y, x1, y1);
  gradient.addColorStop(0, shade(color, 0.78));
  gradient.addColorStop(0.7, color);
  gradient.addColorStop(1, tint(color, 0.18));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = length * 0.11;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(control.x, control.y, x1, y1);
  ctx.stroke();
  ctx.strokeStyle = rgba(dark, 0.4);
  ctx.lineWidth = Math.max(1, length * 0.012);
  ctx.stroke();
  const mouth = Math.atan2(y1 - control.y, x1 - control.x);
  const lobe = length * 0.2;
  // 上唇 4 裂（朝 side 的反向翻）
  for (const spread of [-0.85, -0.45, -0.05, 0.35]) {
    const a = mouth + side * spread;
    ctx.save();
    ctx.translate(x1 + Math.cos(a) * lobe * 0.5, y1 + Math.sin(a) * lobe * 0.5);
    ctx.rotate(a);
    ctx.fillStyle = tint(color, 0.12);
    ctx.beginPath();
    ctx.ellipse(0, 0, lobe * 0.52, lobe * 0.24, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(dark, 0.45);
    ctx.lineWidth = Math.max(1, lobe * 0.05);
    ctx.stroke();
    ctx.restore();
  }
  // 下唇 1 裂（向另一侧下卷）
  const lower = mouth + side * 1.35;
  ctx.save();
  ctx.translate(x1 + Math.cos(lower) * lobe * 0.55, y1 + Math.sin(lower) * lobe * 0.55);
  ctx.rotate(lower);
  ctx.fillStyle = shade(color, 0.92);
  ctx.beginPath();
  ctx.ellipse(0, 0, lobe * 0.6, lobe * 0.2, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(dark, 0.45);
  ctx.lineWidth = Math.max(1, lobe * 0.05);
  ctx.stroke();
  ctx.restore();
  // 雄蕊 5 根 + 花药
  for (let index = 0; index < 5; index += 1) {
    const a = mouth + side * (-0.5 + index * 0.16) + (random() - 0.5) * 0.1;
    const reach = length * (0.28 + random() * 0.12);
    drawStem(ctx, { x0: x1, y0: y1, x1: x1 + Math.cos(a) * reach, y1: y1 + Math.sin(a) * reach, width: Math.max(1, length * 0.018), color: tint(color, 0.3) });
    dot(ctx, x1 + Math.cos(a) * reach, y1 + Math.sin(a) * reach, Math.max(1.5, length * 0.022), "#c9a24a");
  }
}

// 金银花（tubular-pair）：一根细枝，两处叶腋各一对下垂的卵形叶（固定绿）与一对细长管状花——同株上一半提白（银）、
// 一半用选色（金），顶端一对未开的花苞
export function paintTubularPair(ctx, size, { color, random }) {
  const leafColor = "#537a47";
  const twigColor = "#7a6a52";
  const dark = shade(color, 0.6);
  const silver = tint(color, 0.55);
  const twig = { x0: size * 0.5, y0: size * 0.985, x1: size * 0.54, y1: size * 0.28, curve: size * 0.03 };
  drawStem(ctx, { ...twig, width: size * 0.018, color: twigColor });
  const nodes = [0.44, 0.76].map((t) => alongStem(twig, t));
  // 叶：每节一对，向两侧下垂
  for (const point of nodes) {
    for (const side of [-1, 1]) {
      const length = size * (0.26 + random() * 0.04);
      leafFrom(ctx, {
        x: point.x,
        y: point.y,
        phi: side > 0 ? 0.62 + (random() - 0.5) * 0.2 : Math.PI - 0.62 + (random() - 0.5) * 0.2,
        length,
        width: length * (0.5 + random() * 0.06),
        shape: "ovate",
        color: shade(leafColor, 0.9 + random() * 0.2),
        veins: 4,
        edge: 0.5,
        random
      });
    }
  }
  // 花：每节每侧一对（一银一金）
  nodes.forEach((point, nodeIndex) => {
    for (const side of [-1, 1]) {
      const pair = [
        { phi: -Math.PI / 2 + side * 0.55, length: 0.3, curl: { x: side * size * 0.05, y: -size * 0.02 }, color: (nodeIndex + (side > 0 ? 1 : 0)) % 2 === 0 ? silver : color },
        { phi: -Math.PI / 2 + side * 0.95, length: 0.26, curl: { x: side * size * 0.03, y: -size * 0.05 }, color: (nodeIndex + (side > 0 ? 1 : 0)) % 2 === 0 ? color : silver }
      ];
      for (const flower of pair) {
        drawTube(ctx, {
          x: point.x,
          y: point.y,
          phi: flower.phi + (random() - 0.5) * 0.1,
          length: size * flower.length * (0.95 + random() * 0.1),
          curl: flower.curl,
          side,
          color: flower.color,
          dark,
          random
        });
      }
    }
  });
  // 顶端一对花苞：短管、绿色小萼
  const top = alongStem(twig, 1);
  for (const side of [-1, 1]) {
    const phi = -Math.PI / 2 + side * 0.4;
    const length = size * 0.11;
    drawStem(ctx, { x0: top.x, y0: top.y, x1: top.x + Math.cos(phi) * length, y1: top.y + Math.sin(phi) * length, width: length * 0.16, color: shade(side > 0 ? color : silver, 0.9) });
    dot(ctx, top.x + Math.cos(phi) * length * 0.2, top.y + Math.sin(phi) * length * 0.2, length * 0.12, leafColor);
  }
  bakeShade(ctx, size, { bottom: 0.26, top: 0.14 });
}

// 铺地百里香花（button-mass）：俯视的一片花团——中心一簇、外圈六簇圆头花序密铺成圆，每簇 9–12 朵五瓣小花，
// 簇间露出灰绿小叶；外圈簇小而暗、中心簇大而亮
export function paintButtonMass(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.45;
  const leafColor = "#6f8560";
  // 底层小叶
  for (let index = 0; index < 26; index += 1) {
    const angle = random() * TAU;
    const r = radius * 0.9 * Math.sqrt(random());
    const leafLength = size * (0.05 + random() * 0.03);
    leafFrom(ctx, {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
      phi: random() * TAU,
      length: leafLength,
      width: leafLength * 0.55,
      shape: "ovate",
      veins: 0,
      edge: 0.4,
      color: shade(leafColor, 0.85 + random() * 0.3),
      random
    });
  }
  const spin = random() * TAU;
  const clusters = [{ x: cx, y: cy, scale: 1.15, d: 0 }];
  for (let index = 0; index < 7; index += 1) {
    const angle = spin + (index / 7) * TAU + (random() - 0.5) * 0.3;
    const r = radius * (0.6 + random() * 0.08);
    clusters.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, scale: 0.9 + random() * 0.15, d: r / radius });
  }
  clusters.sort((a, b) => b.d - a.d);
  for (const cluster of clusters) {
    const ball = size * 0.095 * cluster.scale;
    const florets = [];
    const count = 15 + Math.floor(random() * 5);
    for (let index = 0; index < count; index += 1) {
      const angle = random() * TAU;
      const r = ball * Math.sqrt(random());
      florets.push({ x: cluster.x + Math.cos(angle) * r, y: cluster.y + Math.sin(angle) * r, d: r / ball });
    }
    florets.sort((a, b) => b.d - a.d);
    for (const floret of florets) {
      const r = size * 0.027 * (0.85 + random() * 0.3) * (1 - cluster.d * 0.2);
      drawFloret(ctx, {
        x: floret.x,
        y: floret.y,
        radius: r,
        color: shade(color, 0.8 + (1 - cluster.d) * 0.18 + (1 - floret.d) * 0.08 + random() * 0.1),
        petals: 5,
        spin: random() * Math.PI,
        centerTint: 0.35,
        edge: 0.4
      });
    }
  }
  bakeRadial(ctx, size, { cx: cx - radius * 0.25, cy: cy - radius * 0.3, radius: radius * 1.3, highlight: 0.2, shadow: 0.36 });
}

// 512px 贴图：乔木大叶卡 / 大杯花（足迹卡 canopy-top 只在平面模式用，保持默认 256px）
paintPalmate.textureSize = 512;
paintCupLarge.textureSize = 512;

export const treeClimberGroundcoverPainters = {
  palmate: paintPalmate,
  "canopy-top": paintCanopyTop,
  "sparse-ovate": paintSparseOvate,
  tiny: paintTiny,
  "axillary-dots": paintAxillaryDots,
  "cup-large": paintCupLarge,
  "star-flat": paintStarFlat,
  "tubular-pair": paintTubularPair,
  "button-mass": paintButtonMass
};
