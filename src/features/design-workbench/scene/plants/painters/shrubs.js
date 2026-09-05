// 灌木组画笔（B1 所有；broad-serrate / mophead 是 B0 样例）。
// 每个画笔：(ctx, size, { color, species, seed, random }) => void，画满 512px 透明卡；约定见 ../STYLE.md：
// 只碰 ctx、随机数全部来自 random、叶簇画到边缘附近（≤ 6% 边距）、花穗留在中央竖条、画完烘焙明暗。
// 键归属（STYLE.md 第 6 节）：broad-serrate, mophead, pinnate-glossy, tiny-glossy, glossy-ovate, small-ovate, heart, ovate,
// pinnate-red, rose-layered, funnel-mass, panicle, tubular-cluster, corymb-flat, berry-cluster。
// ovate / small-ovate / glossy-ovate / pinnate-glossy / rose-layered / panicle 被别组配方与 type:form 兜底引用，构图保持通用。

import { bakeRadial, bakeShade, dot, drawFloret, drawLeaf, drawPetal, drawStem, mix, rgba, shade, tint } from "./common.js";

const TAU = Math.PI * 2;
// 细枝 / 叶柄的木色（STYLE.md 颜色表：绣球茎 #6b5a3e）
const TWIG = "#6b5a3e";
// 花萼 / 花梗绿
const CALYX = "#5f7a45";

// —— 复合叶工具 ——

// 一枚羽状复叶：叶轴从 (x, y) 朝 angle（0 = 向上，顺时针）伸出 length，pairs 对侧生小叶从 from 处起沿轴分布，
// 顶端一枚顶生小叶。spread 是小叶与叶轴的夹角，droop 让小叶再向外下垂；leafletColor(t) 给沿轴位置 t 的小叶取色。
function drawPinnateLeaf(
  ctx,
  { x, y, angle = 0, length, pairs = 2, from = 0.3, leafletLength, leafletWidth, spread = 0.9, droop = 0, shape = "ovate", serration = 0, teeth = 14, veins = 3, gloss = 0, edge = 0.45, rachisColor, leafletColor, random }
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  drawStem(ctx, { x0: 0, y0: 0, x1: 0, y1: -length, width: Math.max(1.5, leafletWidth * 0.1), color: rachisColor });
  const ratio = leafletWidth / leafletLength;
  for (let pair = 0; pair < pairs; pair += 1) {
    const t = from + ((1 - from) * (pair + 1)) / (pairs + 1);
    const py = -length * t;
    const len = leafletLength * (0.82 + t * 0.18) * (0.94 + random() * 0.12);
    for (const side of [-1, 1]) {
      const a = side * (spread + droop) + (random() - 0.5) * 0.12;
      drawLeaf(ctx, {
        x: Math.sin(a) * len * 0.5,
        y: py - Math.cos(a) * len * 0.5,
        angle: a,
        length: len,
        width: len * ratio,
        shape,
        color: leafletColor(t),
        serration,
        teeth,
        veins,
        gloss,
        edge,
        random
      });
    }
  }
  const tipLength = leafletLength * (0.96 + random() * 0.1);
  drawLeaf(ctx, {
    x: 0,
    y: -length - tipLength * 0.5,
    angle: (random() - 0.5) * 0.1,
    length: tipLength,
    width: tipLength * ratio,
    shape,
    color: leafletColor(1),
    serration,
    teeth,
    veins,
    gloss,
    edge,
    random
  });
  ctx.restore();
}

// 一根着生对叶的枝条：从 (x, y) 朝 angle 伸出 length（带弧度 curve），pairs 对叶 + 顶端一片；leaf(t, side) 返回每片叶的
// { length, width, color }，叶片与枝的夹角 spread，petiole 是叶柄长度（叶长的比例）。用于对生叶的灌木（黄杨等）。
function drawLeafyTwig(
  ctx,
  { x, y, angle = 0, length, curve = 0, pairs, from = 0.2, to = 0.9, spread = 0.95, shape = "ovate", serration = 0, teeth = 16, veins = 2, gloss = 0, edge = 0.45, twigWidth, twigColor, petiole = 0, leaf, random }
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  drawStem(ctx, { x0: 0, y0: 0, x1: 0, y1: -length, width: twigWidth, color: twigColor, curve });
  // 枝是二次贝塞尔（控制点在中段偏 curve），叶着生点跟着弧线走
  const place = (t) => [2 * (1 - t) * t * curve, -length * t];
  for (let pair = 0; pair < pairs; pair += 1) {
    const t = from + ((to - from) * pair) / Math.max(pairs - 1, 1);
    const [px, py] = place(t);
    for (const side of [-1, 1]) {
      const spec = leaf(t, side);
      const a = side * spread + (random() - 0.5) * 0.2;
      const stalk = spec.length * petiole;
      if (stalk > 0) drawStem(ctx, { x0: px, y0: py, x1: px + Math.sin(a) * stalk, y1: py - Math.cos(a) * stalk, width: twigWidth * 0.7, color: twigColor });
      drawLeaf(ctx, {
        x: px + Math.sin(a) * (stalk + spec.length * 0.5),
        y: py - Math.cos(a) * (stalk + spec.length * 0.5),
        angle: a,
        length: spec.length,
        width: spec.width,
        shape,
        color: spec.color,
        serration,
        teeth,
        veins,
        gloss,
        edge,
        random
      });
    }
  }
  const tip = leaf(1, 0);
  const [tx, ty] = place(1);
  const tipAngle = (random() - 0.5) * 0.16;
  drawLeaf(ctx, {
    x: tx + Math.sin(tipAngle) * tip.length * 0.5,
    y: ty - Math.cos(tipAngle) * tip.length * 0.5,
    angle: tipAngle,
    length: tip.length,
    width: tip.width,
    shape,
    color: tip.color,
    serration,
    teeth,
    veins,
    gloss,
    edge,
    random
  });
  ctx.restore();
}

// —— 叶画笔 ——

// 绣球 / 木绣球叶：5 片宽卵形锯齿叶从底部中心扇开，外侧先画、中间最后压在最前（B0 样例）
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

// 月季 / 藤本月季叶：三枚羽状复叶（2 对侧生 + 1 顶生小叶）从底部中心扇开，小叶锯齿、深绿有光泽，叶轴带红褐
export function paintPinnateGlossy(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.9 };
  const rachis = mix(shade(color, 0.7), "#8a5a4a", 0.45);
  const leaves = [
    { angle: -0.7, length: 0.46, leaflet: 0.18, tone: 0.88 },
    { angle: 0.7, length: 0.46, leaflet: 0.18, tone: 0.9 },
    { angle: 0, length: 0.62, leaflet: 0.2, tone: 1.02 }
  ];
  for (const leaf of leaves) {
    drawPinnateLeaf(ctx, {
      x: origin.x,
      y: origin.y,
      angle: leaf.angle + (random() - 0.5) * 0.1,
      length: size * leaf.length * (0.95 + random() * 0.1),
      pairs: 2,
      from: 0.3,
      leafletLength: size * leaf.leaflet,
      leafletWidth: size * leaf.leaflet * 0.58,
      spread: 0.9,
      shape: "ovate",
      serration: 0.7,
      teeth: 14,
      veins: 3,
      gloss: 0.6,
      edge: 0.5,
      rachisColor: rachis,
      leafletColor: (t) => shade(color, leaf.tone * (0.9 + t * 0.14) + random() * 0.08),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.32, top: 0.14 });
}

// 黄杨 / 常绿结构灌木叶：五根细枝从底部中心扇开，每根着生 5–6 对圆钝小叶 + 顶叶，枝梢新叶偏亮、有光泽
export function paintTinyGlossy(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.95 };
  // 不透明的深色内叶团（2C 复审 V4：只有细枝与小叶时 alpha 裁剪后满是缝隙，从灌木中间能看穿背景）
  const inner = shade(color, 0.5);
  for (const [dx, dy, rx, ry] of [
    [0, -0.4, 0.3, 0.3],
    [-0.2, -0.26, 0.2, 0.18],
    [0.2, -0.26, 0.2, 0.18],
    [0, -0.62, 0.22, 0.18]
  ]) {
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.ellipse(origin.x + dx * size, origin.y + dy * size, rx * size, ry * size, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const sprigs = [
    { angle: -0.95, length: 0.5 },
    { angle: 0.95, length: 0.5 },
    { angle: -0.45, length: 0.68 },
    { angle: 0.45, length: 0.68 },
    { angle: 0.02, length: 0.8 }
  ];
  for (const sprig of sprigs) {
    const length = size * sprig.length * (0.94 + random() * 0.12);
    const pairs = 6 + Math.floor(random() * 2);
    drawLeafyTwig(ctx, {
      x: origin.x,
      y: origin.y,
      angle: sprig.angle + (random() - 0.5) * 0.14,
      length,
      curve: (random() - 0.5) * size * 0.06,
      pairs,
      from: 0.22,
      to: 0.92,
      spread: 0.95,
      shape: "round",
      veins: 1,
      // 高光 0.4 + 偏暖（2C 复审 V4：0.7 的冷白高光让深绿灌木泛蓝青）
      gloss: 0.4,
      edge: 0.5,
      twigWidth: Math.max(1.5, size * 0.007),
      twigColor: TWIG,
      leaf: (t) => {
        const len = size * (0.078 + random() * 0.022) * (1 - t * 0.18);
        return { length: len, width: len * 0.72, color: shade(mix(color, "#8a9a3a", 0.08), 0.86 + t * 0.24 + random() * 0.1) };
      },
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.36, top: 0.14 });
}

// 山茶 / 栀子 / 桂花叶：5 片厚实的椭圆形革质叶从底部中心扇开，细锯齿、粗主脉、明显高光；顶端一片黄绿嫩叶压在最前。
// 集成复审：叶片加宽（宽长比 0.44 → 0.58）并在扇心垫两块不透明的深色叶丛（内层叶影，只用 ellipse，不增加叶片数），
// 把卡的覆盖率从 ~35% 提到 ~55%——圆顶灌木（山茶 / 栀子）从侧面看不再是空心的。
export function paintGlossyOvate(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.9 };
  const petiole = shade(color, 0.55);
  const inner = shade(color, 0.5);
  for (const [dx, dy, rx, ry] of [
    [0, -0.36, 0.26, 0.24],
    [-0.14, -0.22, 0.16, 0.14],
    [0.14, -0.22, 0.16, 0.14]
  ]) {
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.ellipse(origin.x + dx * size, origin.y + dy * size, rx * size, ry * size, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const leaves = [
    { angle: -0.92, length: 0.48, tone: 0.86 },
    { angle: 0.92, length: 0.48, tone: 0.88 },
    { angle: -0.48, length: 0.64, tone: 0.95 },
    { angle: 0.48, length: 0.64, tone: 0.97 },
    { angle: 0, length: 0.72, tone: 1.04 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.angle + (random() - 0.5) * 0.1;
    const length = size * leaf.length * (0.95 + random() * 0.1);
    const width = length * (0.56 + random() * 0.06);
    const stalk = length * 0.16;
    drawStem(ctx, { x0: origin.x, y0: origin.y, x1: origin.x + Math.sin(angle) * stalk, y1: origin.y - Math.cos(angle) * stalk, width: size * 0.012, color: petiole });
    drawLeaf(ctx, {
      x: origin.x + Math.sin(angle) * (stalk + length * 0.5),
      y: origin.y - Math.cos(angle) * (stalk + length * 0.5),
      angle,
      length,
      width,
      shape: "ovate",
      color: shade(color, leaf.tone + random() * 0.08),
      serration: 0.35,
      teeth: 24,
      veins: 5,
      gloss: 0.85,
      edge: 0.55,
      random
    });
  }
  const young = mix(color, "#8fb04a", 0.5);
  drawLeaf(ctx, {
    x: origin.x + size * 0.07,
    y: origin.y - size * 0.3,
    angle: 0.28,
    length: size * 0.3,
    width: size * 0.14,
    shape: "ovate",
    color: shade(young, 1.05),
    veins: 3,
    gloss: 0.5,
    edge: 0.45,
    random
  });
  bakeShade(ctx, size, { bottom: 0.34, top: 0.16 });
}

// 杜鹃 / 绣线菊叶：11 片小卵形叶从枝梢一点轮生放射（上方的长而亮、下垂的短而暗），中心一粒芽
export function paintSmallOvate(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.58;
  const count = 11;
  const order = [0, 10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
  for (const index of order) {
    const t = (index / (count - 1)) * 2 - 1;
    const angle = t * 2.05 + (random() - 0.5) * 0.14;
    const length = size * (0.3 + (1 - Math.abs(t)) * 0.13 + random() * 0.05);
    const width = length * (0.5 + random() * 0.08);
    const gap = size * 0.04;
    drawLeaf(ctx, {
      x: cx + Math.sin(angle) * (gap + length * 0.5),
      y: cy - Math.cos(angle) * (gap + length * 0.5),
      angle,
      length,
      width,
      shape: "obovate",
      color: shade(color, 0.86 + (1 - Math.abs(t)) * 0.16 + random() * 0.08),
      veins: 2,
      edge: 0.4,
      random
    });
  }
  dot(ctx, cx, cy, size * 0.03, shade(color, 0.7));
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// 紫丁香叶：一根短枝上两对心形大叶 + 顶端一片，叶柄明显、无光泽、五对侧脉
export function paintHeart(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.96 };
  const top = size * 0.36;
  const stemLength = origin.y - top;
  drawStem(ctx, { x0: origin.x, y0: origin.y, x1: origin.x + size * 0.01, y1: top, width: size * 0.014, color: TWIG, curve: size * 0.02 });
  const leaves = [
    { t: 0.48, side: -1, angle: 1.05, length: 0.42, tone: 0.88 },
    { t: 0.48, side: 1, angle: 1.05, length: 0.42, tone: 0.9 },
    { t: 0.78, side: -1, angle: 0.72, length: 0.42, tone: 0.97 },
    { t: 0.78, side: 1, angle: 0.72, length: 0.42, tone: 0.99 },
    { t: 1, side: 0, angle: 0, length: 0.26, tone: 1.06 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.side * leaf.angle + (random() - 0.5) * 0.12;
    const length = size * leaf.length * (0.95 + random() * 0.1);
    const width = length * (0.86 + random() * 0.08);
    const base = { x: origin.x, y: origin.y - stemLength * leaf.t };
    const stalk = length * 0.22;
    drawStem(ctx, { x0: base.x, y0: base.y, x1: base.x + Math.sin(angle) * stalk, y1: base.y - Math.cos(angle) * stalk, width: size * 0.01, color: TWIG });
    drawLeaf(ctx, {
      x: base.x + Math.sin(angle) * (stalk + length * 0.5),
      y: base.y - Math.cos(angle) * (stalk + length * 0.5),
      angle,
      length,
      width,
      shape: "heart",
      color: shade(color, leaf.tone + random() * 0.06),
      veins: 5,
      edge: 0.45,
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.32, top: 0.12 });
}

// 通用卵形叶（锦带花 / 铁线莲 / 金银花 / 紫薇 / 鼠尾草 / 兜底）：一根枝上三对对生卵形叶 + 顶叶，浅锯齿、四对侧脉，
// 下方老叶暗、上方新叶亮
export function paintOvate(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.95 };
  const top = size * 0.34;
  const stemLength = origin.y - top;
  drawStem(ctx, { x0: origin.x, y0: origin.y, x1: origin.x + size * 0.015, y1: top, width: size * 0.012, color: shade(TWIG, 1.05), curve: size * 0.03 });
  const leaves = [
    { t: 0.3, side: -1, angle: 1.15, length: 0.36, tone: 0.86 },
    { t: 0.3, side: 1, angle: 1.15, length: 0.36, tone: 0.88 },
    { t: 0.6, side: -1, angle: 0.85, length: 0.4, tone: 0.95 },
    { t: 0.6, side: 1, angle: 0.85, length: 0.4, tone: 0.97 },
    { t: 0.86, side: -1, angle: 0.55, length: 0.34, tone: 1.02 },
    { t: 0.86, side: 1, angle: 0.55, length: 0.34, tone: 1.04 },
    { t: 1, side: 0, angle: 0, length: 0.26, tone: 1.08 }
  ];
  for (const leaf of leaves) {
    const angle = leaf.side * leaf.angle + (random() - 0.5) * 0.12;
    const length = size * leaf.length * (0.95 + random() * 0.1);
    const width = length * (0.5 + random() * 0.06);
    const base = { x: origin.x, y: origin.y - stemLength * leaf.t };
    const stalk = length * 0.12;
    drawStem(ctx, { x0: base.x, y0: base.y, x1: base.x + Math.sin(angle) * stalk, y1: base.y - Math.cos(angle) * stalk, width: size * 0.008, color: shade(TWIG, 1.05) });
    drawLeaf(ctx, {
      x: base.x + Math.sin(angle) * (stalk + length * 0.5),
      y: base.y - Math.cos(angle) * (stalk + length * 0.5),
      angle,
      length,
      width,
      shape: "ovate",
      color: shade(color, leaf.tone + random() * 0.06),
      serration: 0.35,
      teeth: 18,
      veins: 4,
      edge: 0.45,
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.32, top: 0.14 });
}

// 南天竹叶：三枚羽状复叶（3 对披针形小叶 + 顶生）从底部扇开、小叶略下垂，叶色 = 组选色（默认秋红），
// 约四分之一小叶偏黄绿做新老叶层次；叶轴暗红褐
export function paintPinnateRed(ctx, size, { color, random }) {
  const origin = { x: size * 0.5, y: size * 0.93 };
  const older = mix(color, "#7f8f3c", 0.45);
  const branches = [
    { angle: -0.7, length: 0.5 },
    { angle: 0.7, length: 0.5 },
    { angle: 0, length: 0.66 }
  ];
  for (const branch of branches) {
    drawPinnateLeaf(ctx, {
      x: origin.x,
      y: origin.y,
      angle: branch.angle + (random() - 0.5) * 0.1,
      length: size * branch.length * (0.94 + random() * 0.12),
      pairs: 3,
      from: 0.28,
      leafletLength: size * 0.2,
      leafletWidth: size * 0.062,
      spread: 0.8,
      droop: 0.15,
      shape: "lanceolate",
      veins: 1,
      gloss: 0.25,
      edge: 0.4,
      rachisColor: "#7a4a3a",
      leafletColor: (t) => (random() < 0.25 ? shade(older, 0.95 + random() * 0.1) : shade(color, 0.88 + t * 0.2 + random() * 0.08)),
      random
    });
  }
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// —— 花画笔 ——

// 重瓣花核心：rings 由外向内的花瓣圈 { count, radius, petal, aspect?, tone, edgeTint?, shape?, offset? }，
// 每圈花瓣中心落在 radius 圆上、瓣尖朝外（radius + petal/2 ≤ 0.47 保证不出卡）
function drawDoubleBloom(ctx, { cx, cy, size, color, rings, shape = "round", edge = 0.32, random }) {
  rings.forEach((ring, ringIndex) => {
    const offset = ring.offset ?? ringIndex * 0.45;
    for (let index = 0; index < ring.count; index += 1) {
      const angle = offset + (index / ring.count) * TAU + (random() - 0.5) * 0.14;
      const length = size * ring.petal * (0.94 + random() * 0.12);
      drawPetal(ctx, {
        x: cx + Math.cos(angle) * size * ring.radius,
        y: cy + Math.sin(angle) * size * ring.radius,
        angle: angle + Math.PI / 2,
        length,
        width: length * (ring.aspect ?? 0.95),
        shape: ring.shape || shape,
        color: shade(color, ring.tone + random() * 0.08),
        edgeTint: ring.edgeTint ?? 0.28,
        edge,
        random
      });
    }
  });
}

// 绿色萼片 / 苞片：从 (x, y) 朝 angle（画布方向角）伸出的披针形小叶
function drawSepal(ctx, { x, y, angle, length, random }) {
  drawLeaf(ctx, {
    x: x + Math.cos(angle) * length * 0.5,
    y: y + Math.sin(angle) * length * 0.5,
    angle: angle + Math.PI / 2,
    length,
    width: length * 0.3,
    shape: "lanceolate",
    color: CALYX,
    veins: 0,
    edge: 0.4,
    random
  });
}

// 月季（默认）：四圈由外向内收拢的重瓣 + 深色旋心，外瓣宽大、瓣缘提亮；花底探出萼片，右下角一枚带萼的花苞
function drawRoseBloom(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const bud = { x: size * 0.84, y: size * 0.8 };
  drawStem(ctx, { x0: bud.x - size * 0.06, y0: size, x1: bud.x, y1: bud.y + size * 0.06, width: size * 0.012, color: CALYX });
  drawPetal(ctx, { x: bud.x, y: bud.y, angle: 0.45, length: size * 0.2, width: size * 0.11, shape: "obovate", color: shade(color, 0.92), edgeTint: 0.2, random });
  for (const a of [-0.35, 0.05, 0.45]) {
    drawSepal(ctx, { x: bud.x - Math.sin(0.45) * size * 0.07, y: bud.y + Math.cos(0.45) * size * 0.07, angle: -Math.PI / 2 + 0.45 + a, length: size * 0.12, random });
  }
  for (const a of [1.9, 2.5, 3.3, 4.2]) drawSepal(ctx, { x: cx, y: cy, angle: a + (random() - 0.5) * 0.2, length: size * 0.42, random });
  drawDoubleBloom(ctx, {
    cx,
    cy,
    size,
    color,
    random,
    rings: [
      { count: 9, radius: 0.3, petal: 0.32, aspect: 0.95, tone: 0.94, edgeTint: 0.32 },
      { count: 7, radius: 0.19, petal: 0.24, aspect: 0.95, tone: 0.88 },
      { count: 5, radius: 0.1, petal: 0.17, aspect: 0.9, tone: 0.82 },
      { count: 4, radius: 0.04, petal: 0.1, aspect: 0.85, tone: 0.76 }
    ]
  });
  dot(ctx, cx, cy, size * 0.03, shade(color, 0.62));
  dot(ctx, cx - size * 0.012, cy - size * 0.012, size * 0.012, tint(color, 0.3));
}

// 山茶：四圈整齐覆瓦状的平展圆瓣 + 中心一束金黄雄蕊
function drawCamelliaBloom(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  drawDoubleBloom(ctx, {
    cx,
    cy,
    size,
    color,
    random,
    edge: 0.36,
    rings: [
      { count: 10, radius: 0.31, petal: 0.3, aspect: 1, tone: 0.9, edgeTint: 0.22 },
      { count: 8, radius: 0.21, petal: 0.24, aspect: 1, tone: 0.96, edgeTint: 0.22 },
      { count: 6, radius: 0.12, petal: 0.18, aspect: 1, tone: 1.02, edgeTint: 0.22 },
      { count: 5, radius: 0.05, petal: 0.12, aspect: 1, tone: 1.06, edgeTint: 0.22 }
    ]
  });
  dot(ctx, cx, cy, size * 0.04, shade(color, 0.8));
  const filament = "#e9d078";
  const anther = "#f5e39a";
  for (let index = 0; index < 16; index += 1) {
    const angle = random() * TAU;
    const reach = size * (0.05 + random() * 0.045);
    drawStem(ctx, { x0: cx, y0: cy, x1: cx + Math.cos(angle) * reach, y1: cy + Math.sin(angle) * reach, width: Math.max(1, size * 0.006), color: filament });
    dot(ctx, cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach, size * 0.012, anther);
  }
}

// 栀子：两轮各 6 枚宽阔蜡质的倒卵形花瓣（内轮错开 30°），奶油色花心与几粒淡黄雄蕊；白花靠更深的描边与基部分瓣
function drawGardeniaBloom(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  drawDoubleBloom(ctx, {
    cx,
    cy,
    size,
    color,
    random,
    edge: 0.5,
    rings: [
      { count: 6, radius: 0.28, petal: 0.36, aspect: 0.8, shape: "obovate", tone: 0.92, edgeTint: 0.18, offset: 0 },
      { count: 6, radius: 0.14, petal: 0.26, aspect: 0.85, shape: "obovate", tone: 1, edgeTint: 0.18, offset: Math.PI / 6 }
    ]
  });
  dot(ctx, cx, cy, size * 0.05, shade(color, 0.72));
  for (let index = 0; index < 5; index += 1) {
    const angle = (index / 5) * TAU + 0.3;
    dot(ctx, cx + Math.cos(angle) * size * 0.032, cy + Math.sin(angle) * size * 0.032, size * 0.013, "#d9c46a");
  }
}

// 重瓣花（月季 / 藤本月季 / 山茶 / 栀子）：按物种换构图，贴图按物种分别缓存（painter.bySpecies）
export function paintRoseLayered(ctx, size, { color, species, random }) {
  const id = String(species || "");
  if (/camellia/.test(id)) drawCamelliaBloom(ctx, size, { color, random });
  else if (/gardenia/.test(id)) drawGardeniaBloom(ctx, size, { color, random });
  else drawRoseBloom(ctx, size, { color, random });
  bakeRadial(ctx, size, { cx: size * 0.42, cy: size * 0.4, radius: size * 0.5, highlight: 0.2, shadow: 0.3 });
}
paintRoseLayered.bySpecies = true;

// 绣球花球：数十朵四瓣小花密铺成圆，外圈小而暗、中心大而亮，左上高光 / 右下压暗做出球体感（B0 样例）
export function paintMophead(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.43;
  // 不透明的底盘（2C 复审 V12：小花之间的缝隙经 alpha 裁剪成了透空的孔）
  ctx.fillStyle = shade(color, 0.7);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.93, 0, Math.PI * 2);
  ctx.fill();
  const florets = [];
  for (let index = 0; index < 74; index += 1) {
    const angle = random() * Math.PI * 2;
    const r = radius * Math.sqrt(random()) * 0.96;
    florets.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, d: r / radius });
  }
  florets.sort((a, b) => b.d - a.d);
  for (const floret of florets) {
    const r = size * (0.06 + random() * 0.02) * (1 - floret.d * 0.28);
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

// 一朵漏斗形杜鹃花：5 枚圆裂片、浅色喉部、上裂片一片深色斑点、5 根向上弯出的雄蕊（spin 指向上裂片）
function drawFunnelFlower(ctx, { x, y, radius, color, spin, random }) {
  for (let index = 0; index < 5; index += 1) {
    const angle = spin + (index / 5) * TAU;
    drawPetal(ctx, {
      x: x + Math.cos(angle) * radius * 0.52,
      y: y + Math.sin(angle) * radius * 0.52,
      angle: angle + Math.PI / 2,
      length: radius * 0.96,
      width: radius * 0.7,
      shape: "round",
      color: shade(color, 0.9 + random() * 0.14),
      edgeTint: 0.24,
      edge: 0.35,
      random
    });
  }
  dot(ctx, x, y, radius * 0.2, tint(color, 0.4));
  const blotch = shade(color, 0.5);
  for (let index = 0; index < 7; index += 1) {
    const d = radius * (0.22 + random() * 0.4);
    const angle = spin + (random() - 0.5) * 0.5;
    dot(ctx, x + Math.cos(angle) * d, y + Math.sin(angle) * d, radius * 0.04, blotch);
  }
  const filament = tint(color, 0.5);
  for (let index = 0; index < 5; index += 1) {
    const angle = spin + (index - 2) * 0.28 + (random() - 0.5) * 0.1;
    const reach = radius * (0.5 + random() * 0.2);
    const tipX = x + Math.cos(angle) * reach;
    const tipY = y + Math.sin(angle) * reach;
    drawStem(ctx, { x0: x, y0: y, x1: tipX, y1: tipY, width: Math.max(1, radius * 0.035), color: filament, curve: (random() - 0.5) * radius * 0.2 });
    dot(ctx, tipX, tipY, radius * 0.05, shade(color, 0.45));
  }
}

// 杜鹃花团：11 朵漏斗花挤成一团（外侧小而暗、先画；中心大而亮、后画），左上高光
export function paintFunnelMass(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const reach = size * 0.34;
  const flowers = [];
  for (let index = 0; index < 11; index += 1) {
    const angle = random() * TAU;
    const d = Math.sqrt(random());
    flowers.push({ x: cx + Math.cos(angle) * reach * d, y: cy + Math.sin(angle) * reach * d * 0.92, d });
  }
  flowers.sort((a, b) => b.d - a.d);
  for (const flower of flowers) {
    drawFunnelFlower(ctx, {
      x: flower.x,
      y: flower.y,
      radius: size * (0.14 + random() * 0.05) * (1 - flower.d * 0.2),
      color: shade(color, 0.9 + (1 - flower.d) * 0.12),
      spin: -Math.PI / 2 + (random() - 0.5) * 0.5,
      random
    });
  }
  bakeRadial(ctx, size, { cx: cx - size * 0.1, cy: cy - size * 0.12, radius: size * 0.56, highlight: 0.18, shadow: 0.34 });
}

// 圆锥花序（紫丁香 / 紫薇）：花梗从卡底升起，侧枝托着由下而上收窄的锥形花团——七十余朵四瓣小花，外缘暗、中轴亮，
// 顶端一撮深色花苞；画在中央竖条上，base 锚时花序正好站在冠层表面上
export function paintPanicle(ctx, size, { color, random }) {
  const x = size * 0.5;
  const top = size * 0.08;
  const bottom = size * 0.8;
  const halfWidthAt = (t) => size * (0.36 * (1 - t) + 0.04);
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.006, y1: size * 0.3, width: size * 0.02, color: CALYX, curve: size * 0.015 });
  for (let index = 0; index < 6; index += 1) {
    const t = index / 5;
    const y = bottom - t * (bottom - top) * 0.85;
    const hw = halfWidthAt(t) * 0.8;
    for (const side of [-1, 1]) drawStem(ctx, { x0: x, y0: y, x1: x + side * hw, y1: y - size * 0.06, width: Math.max(1, size * 0.008), color: CALYX });
  }
  const florets = [];
  for (let index = 0; index < 78; index += 1) {
    const t = Math.pow(random(), 0.85);
    const raw = random() * 2 - 1;
    const u = Math.sign(raw) * Math.pow(Math.abs(raw), 0.7);
    florets.push({ x: x + u * halfWidthAt(t), y: bottom - t * (bottom - top), u, r: size * (0.03 + random() * 0.014) * (1 - t * 0.3) });
  }
  florets.sort((a, b) => Math.abs(b.u) - Math.abs(a.u));
  for (const floret of florets) {
    drawFloret(ctx, {
      x: floret.x,
      y: floret.y,
      radius: floret.r,
      color: shade(color, 0.8 + (1 - Math.abs(floret.u)) * 0.22 + random() * 0.1),
      petals: 4,
      spin: random() * Math.PI,
      centerTint: 0.35,
      edge: 0.4
    });
  }
  for (let index = 0; index < 7; index += 1) dot(ctx, x + (random() - 0.5) * size * 0.06, top + random() * size * 0.08, size * 0.014, shade(color, 0.72));
  bakeShade(ctx, size, { bottom: 0.3, top: 0.14 });
}

// 一朵漏斗状锦带花：花筒从 (x, y) 朝 angle 伸出 length、口部张开成 5 枚圆裂片，喉部发白、露一点黄色柱头，基部两粒绿萼
function drawTubularFlower(ctx, { x, y, angle, length, mouth, color, random }) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const ex = x + dx * length;
  const ey = y + dy * length;
  const w0 = mouth * 0.28;
  const w1 = mouth * 0.62;
  ctx.save();
  const gradient = ctx.createLinearGradient(x, y, ex, ey);
  gradient.addColorStop(0, shade(color, 0.72));
  gradient.addColorStop(0.7, color);
  gradient.addColorStop(1, tint(color, 0.15));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(x + nx * w0, y + ny * w0);
  ctx.lineTo(ex + nx * w1, ey + ny * w1);
  ctx.lineTo(ex - nx * w1, ey - ny * w1);
  ctx.lineTo(x - nx * w0, y - ny * w0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, 0.6), 0.4);
  ctx.lineWidth = Math.max(1, mouth * 0.05);
  ctx.stroke();
  ctx.restore();
  for (const side of [-1, 1]) dot(ctx, x + dx * mouth * 0.15 + nx * side * w0 * 0.9, y + dy * mouth * 0.15 + ny * side * w0 * 0.9, mouth * 0.09, CALYX);
  for (let index = 0; index < 5; index += 1) {
    const a = angle + (index - 2) * 0.62;
    drawPetal(ctx, {
      x: ex + Math.cos(a) * mouth * 0.5,
      y: ey + Math.sin(a) * mouth * 0.5,
      angle: a + Math.PI / 2,
      length: mouth * 0.78,
      width: mouth * 0.62,
      shape: "round",
      color: shade(color, 0.94 + random() * 0.12),
      edgeTint: 0.25,
      edge: 0.32,
      random
    });
  }
  dot(ctx, ex, ey, mouth * 0.26, tint(color, 0.5));
  dot(ctx, ex + dx * mouth * 0.08, ey + dy * mouth * 0.08, mouth * 0.07, "#e9d078");
}

// 锦带花簇：7 朵漏斗花从叶腋一点向四周放射（朝上的在后、朝下的在前），中央一朵正对镜头
export function paintTubularCluster(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.52;
  const count = 7;
  const flowers = [];
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * TAU - Math.PI / 2 + (random() - 0.5) * 0.35;
    flowers.push({ angle, length: size * (0.2 + random() * 0.06), mouth: size * (0.14 + random() * 0.04) });
  }
  flowers.sort((a, b) => Math.sin(a.angle) - Math.sin(b.angle));
  for (const flower of flowers) {
    drawTubularFlower(ctx, {
      x: cx + Math.cos(flower.angle) * size * 0.03,
      y: cy + Math.sin(flower.angle) * size * 0.03,
      angle: flower.angle,
      length: flower.length,
      mouth: flower.mouth,
      color: shade(color, 0.92 + random() * 0.1),
      random
    });
  }
  const front = { x: cx, y: cy + size * 0.02, radius: size * 0.11 };
  const spin = random() * TAU;
  for (let index = 0; index < 5; index += 1) {
    const angle = spin + (index / 5) * TAU;
    drawPetal(ctx, {
      x: front.x + Math.cos(angle) * front.radius * 0.5,
      y: front.y + Math.sin(angle) * front.radius * 0.5,
      angle: angle + Math.PI / 2,
      length: front.radius * 0.95,
      width: front.radius * 0.8,
      shape: "round",
      color: shade(color, 1 + random() * 0.08),
      edgeTint: 0.25,
      edge: 0.32,
      random
    });
  }
  dot(ctx, front.x, front.y, front.radius * 0.3, tint(color, 0.5));
  dot(ctx, front.x + front.radius * 0.05, front.y - front.radius * 0.04, front.radius * 0.09, "#e9d078");
  bakeRadial(ctx, size, { cx: cx - size * 0.1, cy: cy - size * 0.12, radius: size * 0.55, highlight: 0.16, shadow: 0.32 });
}

// 绣线菊伞房花序（俯视）：六十余朵五瓣小花铺成圆盘，外圈小而暗、中心大而亮，夹杂深色花苞与淡色雄蕊点，蓬松感
export function paintCorymbFlat(ctx, size, { color, random }) {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radius = size * 0.44;
  const items = [];
  for (let index = 0; index < 92; index += 1) {
    const angle = random() * TAU;
    const r = radius * Math.sqrt(random()) * 0.95;
    items.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r * 0.92, d: r / radius });
  }
  items.sort((a, b) => b.d - a.d);
  for (const item of items) {
    const r = size * (0.046 + random() * 0.018) * (1 - item.d * 0.25);
    if (random() < 0.18) {
      dot(ctx, item.x, item.y, r * 0.5, shade(color, 0.72));
      dot(ctx, item.x - r * 0.15, item.y - r * 0.15, r * 0.2, tint(color, 0.2));
      continue;
    }
    drawFloret(ctx, {
      x: item.x,
      y: item.y,
      radius: r,
      color: shade(color, 0.84 + (1 - item.d) * 0.2 + random() * 0.1),
      petals: 5,
      spin: random() * TAU,
      centerTint: 0.45,
      edge: 0.35
    });
    for (let stamen = 0; stamen < 4; stamen += 1) {
      const angle = random() * TAU;
      dot(ctx, item.x + Math.cos(angle) * r * 0.5, item.y + Math.sin(angle) * r * 0.5, r * 0.1, tint(color, 0.6));
    }
  }
  bakeRadial(ctx, size, { cx: cx - radius * 0.25, cy: cy - radius * 0.3, radius: radius * 1.3, highlight: 0.2, shadow: 0.32 });
}

// 南天竹果串：果梗从卡底升起，三十余颗红果聚成直立的卵形果穗（外侧小而暗、前排大而亮），每颗带深色描边与高光点；
// 颜色由配方固定为红色，不随组选色
export function paintBerryCluster(ctx, size, { color, random }) {
  const x = size * 0.5;
  const stalk = "#7a5a3a";
  const cy = size * 0.36;
  const rx = size * 0.3;
  const ry = size * 0.3;
  drawStem(ctx, { x0: x, y0: size, x1: x + size * 0.01, y1: cy + ry * 0.4, width: size * 0.02, color: stalk, curve: size * 0.02 });
  const berries = [];
  for (let index = 0; index < 34; index += 1) {
    const angle = random() * TAU;
    const d = Math.sqrt(random());
    berries.push({ x: x + Math.cos(angle) * rx * d, y: cy + Math.sin(angle) * ry * d * 1.05, d });
  }
  berries.sort((a, b) => b.d - a.d);
  for (const berry of berries) {
    drawStem(ctx, { x0: x + (berry.x - x) * 0.3, y0: cy + ry * 0.5, x1: berry.x, y1: berry.y, width: Math.max(1, size * 0.005), color: stalk });
  }
  for (const berry of berries) {
    const r = size * (0.042 + random() * 0.014) * (1 - berry.d * 0.2);
    const fill = shade(color, 0.8 + (1 - berry.d) * 0.25 + random() * 0.1);
    dot(ctx, berry.x, berry.y, r, fill);
    ctx.strokeStyle = rgba(shade(color, 0.55), 0.6);
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.stroke();
    dot(ctx, berry.x - r * 0.3, berry.y - r * 0.32, r * 0.26, tint(fill, 0.55));
  }
  bakeRadial(ctx, size, { cx: x - rx * 0.3, cy: cy - ry * 0.3, radius: rx * 1.5, highlight: 0.2, shadow: 0.35 });
}

// 512px 贴图：大叶卡（丁香心形叶 0.34 m）与细构图的花（绣球花球、重瓣花）；其余默认 256px（见 foliage.js）
paintHeart.textureSize = 512;
paintMophead.textureSize = 512;
paintRoseLayered.textureSize = 512;

export const shrubPainters = {
  "broad-serrate": paintBroadSerrate,
  mophead: paintMophead,
  "pinnate-glossy": paintPinnateGlossy,
  "tiny-glossy": paintTinyGlossy,
  "glossy-ovate": paintGlossyOvate,
  "small-ovate": paintSmallOvate,
  heart: paintHeart,
  ovate: paintOvate,
  "pinnate-red": paintPinnateRed,
  "rose-layered": paintRoseLayered,
  "funnel-mass": paintFunnelMass,
  panicle: paintPanicle,
  "tubular-cluster": paintTubularCluster,
  "corymb-flat": paintCorymbFlat,
  "berry-cluster": paintBerryCluster
};
