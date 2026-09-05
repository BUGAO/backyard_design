// 画笔公共工具：确定性随机、调色、叶形 / 花瓣轮廓、叶脉、烘焙明暗、通用占位画笔。
//
// 画笔约定（详见 ../STYLE.md）：painter(ctx, size, { color, species, seed, random }) 把一张 512px 的透明卡画满，
// 纯函数——只碰传入的 ctx，不读 document / window，同样的输入画出同样的像素（随机数全部来自 random）。
// 画布坐标 y 向下：卡顶 = 画布顶（贴图 flipY），植物"上"就是画布"上"。

export function hashSeed(...parts) {
  let hash = 2166136261 >>> 0;
  const text = parts.map((part) => String(part ?? "")).join("|");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash || 1;
}

// 线性同余伪随机：同一 seed 每次生成同一序列
export function createRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function between(random, min, max) {
  return min + (max - min) * random();
}

// base × [1 − spread/2, 1 + spread/2]
export function jitter(random, base, spread = 0.2) {
  return base * (1 - spread / 2 + random() * spread);
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// —— 调色 ——

export function hexToRgb(hex) {
  const value = typeof hex === "string" && hex.startsWith("#") ? hex.slice(1) : "4f7344";
  const expanded = value.length === 3 ? value.split("").map((char) => char + char).join("") : value;
  const num = parseInt(expanded, 16);
  if (Number.isNaN(num) || expanded.length !== 6) return [79, 115, 68];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex([r, g, b]) {
  const channel = (c) => clamp(Math.round(c), 0, 255);
  return `#${((channel(r) << 16) | (channel(g) << 8) | channel(b)).toString(16).padStart(6, "0")}`;
}

// 明暗：各通道乘以 factor（<1 变暗，>1 变亮）
export function shade(hex, factor) {
  return rgbToHex(hexToRgb(hex).map((c) => c * factor));
}

// 提亮：向白色混合 amount（0..1）
export function tint(hex, amount) {
  return mix(hex, "#ffffff", clamp(amount, 0, 1));
}

export function mix(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((c, index) => c + (cb[index] - c) * t));
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// 灰化：向中性灰混合（薰衣草 / 猫薄荷等灰绿叶）
export function desaturate(hex, amount) {
  const l = Math.round(luminance(hex) * 255);
  return mix(hex, rgbToHex([l, l, l]), clamp(amount, 0, 1));
}

// —— 叶形轮廓 ——
// 半宽曲线 f(t)：t=0 叶基，t=1 叶尖，返回 0..1 的半宽比例。

export const LEAF_PROFILES = {
  ovate: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9),
  obovate: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 1.35)), 0.9),
  lanceolate: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 1.6),
  linear: (t) => Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.16) * (0.72 + 0.28 * Math.sin(Math.PI * t)),
  blade: (t) => Math.min(1, t / 0.05) * (1 - t * 0.9),
  round: (t) => Math.pow(Math.sin(Math.PI * t), 0.7),
  heart: (t) => Math.pow(Math.sin(Math.PI * (0.18 + 0.82 * t)), 0.85) * (t < 0.08 ? 0.75 + t * 3 : 1),
  lobed: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9) * (0.62 + 0.38 * Math.abs(Math.cos(3 * Math.PI * t)))
};

// 生成叶片轮廓点列（局部坐标：叶基在 (0, +length/2)，叶尖在 (0, −length/2)，向上）。
// serration 0..1 锯齿深度，teeth 锯齿数（沿单侧）。
export function leafOutline({ length, width, shape = "ovate", serration = 0, teeth = 16, samples = 44, random = () => 0.5 }) {
  const profile = LEAF_PROFILES[shape] || LEAF_PROFILES.ovate;
  const half = length / 2;
  const right = [];
  const left = [];
  for (let index = 0; index <= samples; index += 1) {
    const t = index / samples;
    const y = half - t * length;
    let hw = (width / 2) * clamp(profile(t), 0, 1.2);
    if (serration > 0 && t > 0.06 && t < 0.96) {
      const phase = Math.sin(t * teeth * Math.PI * 2);
      hw += phase * serration * width * 0.045 * Math.sqrt(Math.sin(Math.PI * t)) * (0.85 + random() * 0.3);
    }
    hw = Math.max(0, hw);
    right.push([hw, y]);
    left.push([-hw, y]);
  }
  return [...right, ...left.reverse()];
}

export function tracePath(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index][0], points[index][1]);
  ctx.closePath();
}

// 叶脉：主脉 + pairs 对侧脉，浅色半透明
export function drawVeins(ctx, { length, width, pairs = 4, color, alpha = 0.5, lineWidth }) {
  ctx.strokeStyle = rgba(tint(color, 0.42), alpha);
  ctx.lineWidth = lineWidth || Math.max(1, width * 0.035);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, length * 0.48);
  ctx.lineTo(0, -length * 0.42);
  for (let index = 1; index <= pairs; index += 1) {
    const t = index / (pairs + 1);
    const y = length * 0.45 - t * length * 0.82;
    const reach = width * 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.05));
    const rise = length * 0.11;
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(reach * 0.5, y - rise * 0.55, reach, y - rise);
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(-reach * 0.5, y - rise * 0.55, -reach, y - rise);
  }
  ctx.stroke();
}

// 一片叶：中心 (x, y)，angle 顺时针弧度（0 = 叶尖朝上），基暗尖亮的渐变 + 叶脉 + 深色描边。
export function drawLeaf(
  ctx,
  { x, y, angle = 0, length, width, shape = "ovate", color, serration = 0, teeth = 16, veins = 4, gloss = 0, edge = 0.45, random = () => 0.5 }
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  tracePath(ctx, leafOutline({ length, width, shape, serration, teeth, random }));
  const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
  gradient.addColorStop(0, shade(color, 0.7));
  gradient.addColorStop(0.55, color);
  gradient.addColorStop(1, tint(color, 0.14 + gloss * 0.22));
  ctx.fillStyle = gradient;
  ctx.fill();
  if (edge > 0) {
    ctx.strokeStyle = rgba(shade(color, 0.58), edge);
    ctx.lineWidth = Math.max(1, width * 0.028);
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  if (veins > 0) drawVeins(ctx, { length, width, pairs: veins, color });
  if (gloss > 0) {
    // 高光：叶尖一侧的浅色斜条
    ctx.globalAlpha = gloss * 0.35;
    ctx.fillStyle = tint(color, 0.7);
    ctx.beginPath();
    ctx.ellipse(width * 0.14, -length * 0.14, width * 0.1, length * 0.22, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// 草叶 / 线形叶：从基点 (x, y) 出发、长 length、基宽 width、朝 angle 方向、curve 弯曲（正负为左右）
export function drawBlade(ctx, { x, y, angle = 0, length, width, curve = 0, color, tipTint = 0.2, edge = 0.35 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const bend = curve * length * 0.5;
  const gradient = ctx.createLinearGradient(0, 0, bend, -length);
  gradient.addColorStop(0, shade(color, 0.72));
  gradient.addColorStop(0.55, color);
  gradient.addColorStop(1, tint(color, tipTint));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(-width / 2, 0);
  ctx.quadraticCurveTo(-width * 0.35 + bend * 0.35, -length * 0.5, bend, -length);
  ctx.quadraticCurveTo(width * 0.35 + bend * 0.35, -length * 0.5, width / 2, 0);
  ctx.closePath();
  ctx.fill();
  if (edge > 0) {
    ctx.strokeStyle = rgba(shade(color, 0.6), edge);
    ctx.lineWidth = Math.max(1, width * 0.12);
    ctx.stroke();
  }
  ctx.restore();
}

// 花瓣：基部收窄的倒卵形，基暗缘亮
export function drawPetal(ctx, { x, y, angle = 0, length, width, color, shape = "obovate", edgeTint = 0.28, edge = 0.3, random = () => 0.5 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  tracePath(ctx, leafOutline({ length, width, shape, random, samples: 32 }));
  const gradient = ctx.createLinearGradient(0, length / 2, 0, -length / 2);
  gradient.addColorStop(0, shade(color, 0.72));
  gradient.addColorStop(0.5, color);
  gradient.addColorStop(1, tint(color, edgeTint));
  ctx.fillStyle = gradient;
  ctx.fill();
  if (edge > 0) {
    ctx.strokeStyle = rgba(shade(color, 0.62), edge);
    ctx.lineWidth = Math.max(1, width * 0.03);
    ctx.stroke();
  }
  ctx.restore();
}

// 小花：petals 片圆瓣围着一个浅色花心（绣球 / 丁香 / 福禄考的小花单位）
export function drawFloret(ctx, { x, y, radius, color, petals = 4, spin = 0, centerTint = 0.35, edge = 0.4 }) {
  for (let index = 0; index < petals; index += 1) {
    const angle = spin + (index / petals) * Math.PI * 2;
    ctx.fillStyle = shade(color, index % 2 === 0 ? 1 : 0.9);
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(angle) * radius * 0.5, y + Math.sin(angle) * radius * 0.5, radius * 0.56, radius * 0.42, angle, 0, Math.PI * 2);
    ctx.fill();
    if (edge > 0) {
      ctx.strokeStyle = rgba(shade(color, 0.6), edge);
      ctx.lineWidth = Math.max(1, radius * 0.08);
      ctx.stroke();
    }
  }
  ctx.fillStyle = tint(color, centerTint);
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

export function dot(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

// 茎：略带弧度的粗线，两端圆头
export function drawStem(ctx, { x0, y0, x1, y1, width, color, curve = 0 }) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo((x0 + x1) / 2 + curve, (y0 + y1) / 2, x1, y1);
  ctx.stroke();
}

// —— 烘焙明暗（只影响已画的像素：source-atop）——

// 纵向：底部压暗 bottom、顶部提亮 top
export function bakeShade(ctx, size, { bottom = 0.3, top = 0.12, mid = 0.5 } = {}) {
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  const gradient = ctx.createLinearGradient(0, size, 0, 0);
  gradient.addColorStop(0, `rgba(0,0,0,${clamp(bottom, 0, 1)})`);
  gradient.addColorStop(mid, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(255,255,255,${clamp(top, 0, 1)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

// 径向：(cx, cy) 处高光、radius 外围压暗（花球 / 树冠顶视）
export function bakeRadial(ctx, size, { cx, cy, radius, highlight = 0.18, shadow = 0.32 } = {}) {
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  const gradient = ctx.createRadialGradient(cx, cy, radius * 0.05, cx, cy, radius);
  gradient.addColorStop(0, `rgba(255,255,255,${clamp(highlight, 0, 1)})`);
  gradient.addColorStop(0.45, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${clamp(shadow, 0, 1)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

// 边缘柔化：沿已画像素外缘叠一圈半透明同色描边（alphaTest 0.4 下只留柔和过渡，不出白边）
export function softenEdges(ctx, size, color, amount = 0.35) {
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.globalAlpha = clamp(amount, 0, 1);
  ctx.fillStyle = shade(color, 0.6);
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

// —— 通用占位画笔（B1–B4 按物种替换）——

// 叶簇：count 片叶从底部中心扇形展开（anchor "bottom"）或围绕中心散布（"center"）
export function leafClusterPainter({
  shape = "ovate",
  count = 5,
  length = 0.5,
  width = 0.24,
  serration = 0,
  teeth = 16,
  veins = 4,
  gloss = 0,
  spread = 0.9,
  anchor = "bottom",
  tone = 1,
  bake = { bottom: 0.32, top: 0.12 }
} = {}) {
  return function paintLeafCluster(ctx, size, { color, random }) {
    const base = shade(color, tone);
    const origin = anchor === "bottom" ? { x: size * 0.5, y: size * 0.86 } : { x: size * 0.5, y: size * 0.5 };
    const order = Array.from({ length: count }, (_, index) => index).sort((a, b) => Math.abs(b - (count - 1) / 2) - Math.abs(a - (count - 1) / 2));
    for (const index of order) {
      const t = count === 1 ? 0 : (index / (count - 1)) * 2 - 1;
      const angle = t * spread + (random() - 0.5) * 0.16;
      const len = size * length * (0.8 + (1 - Math.abs(t)) * 0.2 + random() * 0.08);
      const wid = len * (width / length) * (0.9 + random() * 0.2);
      const cx = anchor === "bottom" ? origin.x + Math.sin(angle) * len * 0.5 : origin.x + (random() - 0.5) * size * 0.4;
      const cy = anchor === "bottom" ? origin.y - Math.cos(angle) * len * 0.5 : origin.y + (random() - 0.5) * size * 0.4;
      drawLeaf(ctx, {
        x: cx,
        y: cy,
        angle: anchor === "bottom" ? angle : random() * Math.PI * 2,
        length: len,
        width: wid,
        shape,
        color: shade(base, 0.9 + random() * 0.2),
        serration,
        teeth,
        veins,
        gloss,
        random
      });
    }
    bakeShade(ctx, size, bake);
  };
}

// 花：kind 决定构图 —— cluster（小花团）/ spike（花穗）/ disc（菊形）/ cup（杯形）/ layered（重瓣）/ sphere（球形花序）/ plume（羽状）/ berries（果串）
export function bloomPainter({ kind = "cluster", petals = 5, count = 24, radius = 0.42, center = "#e6c35a", tone = 1, stem = "#6f8a4d" } = {}) {
  return function paintBloom(ctx, size, { color, random }) {
    const base = shade(color, tone);
    const cx = size / 2;
    const cy = size / 2;
    if (kind === "cluster" || kind === "berries") {
      const items = [];
      for (let index = 0; index < count; index += 1) {
        const angle = random() * Math.PI * 2;
        const r = radius * size * Math.sqrt(random()) * 0.95;
        items.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r * 0.85, d: r / (radius * size) });
      }
      items.sort((a, b) => b.d - a.d);
      for (const item of items) {
        const r = size * (kind === "berries" ? 0.045 : 0.06) * (1 - item.d * 0.3) * (0.85 + random() * 0.3);
        const fill = shade(base, 0.8 + (1 - item.d) * 0.25 + random() * 0.1);
        if (kind === "berries") {
          dot(ctx, item.x, item.y, r, fill);
          dot(ctx, item.x - r * 0.3, item.y - r * 0.3, r * 0.28, tint(fill, 0.5));
        } else {
          drawFloret(ctx, { x: item.x, y: item.y, radius: r, color: fill, petals, spin: random() * Math.PI });
        }
      }
      bakeRadial(ctx, size, { cx: cx - size * 0.1, cy: cy - size * 0.12, radius: size * 0.55 });
      return;
    }
    if (kind === "spike" || kind === "plume") {
      drawStem(ctx, { x0: cx, y0: size, x1: cx, y1: size * 0.5, width: size * 0.02, color: stem });
      const whorls = kind === "plume" ? 12 : 9;
      for (let whorl = 0; whorl < whorls; whorl += 1) {
        const t = whorl / (whorls - 1);
        const y = size * (0.52 - t * 0.44);
        const halfWidth = size * (kind === "plume" ? 0.16 : 0.09) * (1 - t * 0.7);
        const florets = kind === "plume" ? 7 : 5;
        for (let index = 0; index < florets; index += 1) {
          const u = florets === 1 ? 0 : (index / (florets - 1)) * 2 - 1;
          const x = cx + u * halfWidth + (random() - 0.5) * size * 0.012;
          const r = size * (kind === "plume" ? 0.02 : 0.03) * (1 - t * 0.35) * (0.8 + random() * 0.4);
          const fill = shade(base, 0.82 + (1 - Math.abs(u)) * 0.25 + random() * 0.1);
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(x, y + (random() - 0.5) * size * 0.015, r * 0.7, r, u * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      bakeShade(ctx, size, { bottom: 0.25, top: 0.14 });
      return;
    }
    if (kind === "disc") {
      const outer = size * radius;
      for (let index = 0; index < petals; index += 1) {
        const angle = (index / petals) * Math.PI * 2 + random() * 0.1;
        drawPetal(ctx, {
          x: cx + Math.cos(angle) * outer * 0.55,
          y: cy + Math.sin(angle) * outer * 0.55,
          angle: angle + Math.PI / 2,
          length: outer * 0.9,
          width: outer * 0.3,
          color: shade(base, 0.92 + random() * 0.16),
          random
        });
      }
      dot(ctx, cx, cy, outer * 0.22, shade(center, 0.85));
      for (let index = 0; index < 18; index += 1) {
        const angle = random() * Math.PI * 2;
        const r = outer * 0.2 * Math.sqrt(random());
        dot(ctx, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, outer * 0.025, index % 2 ? tint(center, 0.3) : shade(center, 0.7));
      }
      bakeRadial(ctx, size, { cx: cx - size * 0.08, cy: cy - size * 0.1, radius: size * 0.5, highlight: 0.12, shadow: 0.22 });
      return;
    }
    if (kind === "cup") {
      drawStem(ctx, { x0: cx, y0: size, x1: cx, y1: size * 0.62, width: size * 0.024, color: stem });
      const cupHeight = size * 0.46;
      const cupWidth = size * 0.36;
      const top = size * 0.16;
      // 后排两瓣、前排三瓣
      for (const [offset, depth] of [[-0.5, 0.86], [0.5, 0.86], [-0.85, 1], [0, 1], [0.85, 1]]) {
        ctx.save();
        ctx.translate(cx + offset * cupWidth * 0.5, top + cupHeight * 0.5);
        tracePath(ctx, leafOutline({ length: cupHeight, width: cupWidth * 0.48, shape: "obovate", random, samples: 30 }));
        const gradient = ctx.createLinearGradient(0, cupHeight / 2, 0, -cupHeight / 2);
        gradient.addColorStop(0, shade(base, 0.7 * depth));
        gradient.addColorStop(0.6, shade(base, depth));
        gradient.addColorStop(1, tint(base, 0.25));
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.strokeStyle = rgba(shade(base, 0.6), 0.35);
        ctx.lineWidth = Math.max(1, size * 0.006);
        ctx.stroke();
        ctx.restore();
      }
      bakeShade(ctx, size, { bottom: 0.2, top: 0.16 });
      return;
    }
    if (kind === "layered") {
      // 重瓣：三圈由外向内收拢的花瓣
      const rings = [
        { count: 8, radius: 0.36, petal: 0.3 },
        { count: 6, radius: 0.22, petal: 0.24 },
        { count: 5, radius: 0.1, petal: 0.17 }
      ];
      rings.forEach((ring, ringIndex) => {
        for (let index = 0; index < ring.count; index += 1) {
          const angle = (index / ring.count) * Math.PI * 2 + ringIndex * 0.6 + random() * 0.2;
          drawPetal(ctx, {
            x: cx + Math.cos(angle) * ring.radius * size,
            y: cy + Math.sin(angle) * ring.radius * size,
            angle: angle + Math.PI / 2,
            length: ring.petal * size * 1.6,
            width: ring.petal * size * 1.3,
            shape: "round",
            color: shade(base, 0.82 + ringIndex * 0.1 + random() * 0.08),
            random
          });
        }
      });
      dot(ctx, cx, cy, size * 0.06, shade(base, 0.7));
      bakeRadial(ctx, size, { cx: cx - size * 0.08, cy: cy - size * 0.1, radius: size * 0.5, highlight: 0.2, shadow: 0.3 });
      return;
    }
    if (kind === "sphere") {
      drawStem(ctx, { x0: cx, y0: size, x1: cx, y1: size * 0.7, width: size * 0.02, color: stem });
      const r = size * 0.32;
      const scy = size * 0.4;
      for (let index = 0; index < count * 2; index += 1) {
        const angle = random() * Math.PI * 2;
        const d = Math.sqrt(random());
        const x = cx + Math.cos(angle) * r * d;
        const y = scy + Math.sin(angle) * r * d;
        const fill = shade(base, 0.75 + (1 - d) * 0.35 + random() * 0.1);
        for (let arm = 0; arm < 6; arm += 1) {
          const a = (arm / 6) * Math.PI * 2 + random() * 0.4;
          drawStem(ctx, { x0: x, y0: y, x1: x + Math.cos(a) * size * 0.025, y1: y + Math.sin(a) * size * 0.025, width: Math.max(1, size * 0.005), color: fill });
        }
        dot(ctx, x, y, size * 0.012, tint(fill, 0.3));
      }
      bakeRadial(ctx, size, { cx: cx - r * 0.3, cy: scy - r * 0.35, radius: r * 1.3, highlight: 0.2, shadow: 0.35 });
      return;
    }
    // 兜底：单朵五瓣花
    for (let index = 0; index < petals; index += 1) {
      const angle = (index / petals) * Math.PI * 2;
      drawPetal(ctx, { x: cx + Math.cos(angle) * size * 0.2, y: cy + Math.sin(angle) * size * 0.2, angle: angle + Math.PI / 2, length: size * 0.42, width: size * 0.26, color: base, random });
    }
    dot(ctx, cx, cy, size * 0.08, center);
  };
}
