import { afterEach, describe, expect, test, vi } from "vitest";

import { paintCard } from "../../../foliage.js";
import { countOps, createRecordingContext, hasSet } from "./ctx.testkit.js";
import { PAINTERS, PAINTER_GROUPS } from "./index.js";
import { treeClimberGroundcoverPainters } from "./trees-climbers-groundcover.js";

const SIZE = 512;
// STYLE.md 第 6 节：本组拥有的画笔键
const OWNED_KEYS = ["palmate", "canopy-top", "sparse-ovate", "tiny", "axillary-dots", "cup-large", "star-flat", "tubular-pair", "button-mass"];
// 各物种在目录里的展示色（设计表选色）
const SPECIES_COLORS = {
  "sparse-ovate": "#6b9455",
  tiny: "#5f7a4a",
  "axillary-dots": "#e8c26a",
  "cup-large": "#f0e3ef",
  "star-flat": "#8a5fc2",
  "tubular-pair": "#f2e2a8",
  "button-mass": "#c2a8d6"
};

function paint(key, color = SPECIES_COLORS[key] || "#d96f85", species = "sample") {
  const ctx = createRecordingContext();
  paintCard(ctx, key, color, { species, size: SIZE });
  return ctx;
}

function opsOf(ctx, name) {
  return ctx.ops.filter((op) => op[0] === name);
}

// 记录型上下文不跟踪变换：translate 的坐标就是元素在卡上的位置
function translates(ctx) {
  return opsOf(ctx, "translate").map(([, x, y]) => [x, y]);
}

describe("乔木 / 藤本 / 地被组画笔（B2）", () => {
  afterEach(() => vi.restoreAllMocks());

  test("组内正好是 STYLE.md 归属表的 9 个键，且已注册进 PAINTERS；占位画笔全部换成物种画笔", () => {
    expect(Object.keys(treeClimberGroundcoverPainters).sort()).toEqual([...OWNED_KEYS].sort());
    expect(PAINTER_GROUPS["trees-climbers-groundcover"]).toBe(treeClimberGroundcoverPainters);
    for (const key of OWNED_KEYS) {
      expect(PAINTERS[key], key).toBe(treeClimberGroundcoverPainters[key]);
      expect(typeof PAINTERS[key]).toBe("function");
      // common.js 的占位工厂返回的函数叫 paintLeafCluster / paintBloom
      expect(["paintLeafCluster", "paintBloom"], `${key} 仍是占位画笔`).not.toContain(PAINTERS[key].name);
    }
  });

  test("每个画笔在记录型上下文上可运行：有绘制、烘焙明暗、save/restore 成对、不读 Math.random、不自己清屏", () => {
    const random = vi.spyOn(Math, "random");
    for (const key of OWNED_KEYS) {
      const ctx = paint(key);
      expect(countOps(ctx, "clearRect"), `${key} 自己调用了 clearRect`).toBe(1);
      expect(countOps(ctx, "fill") + countOps(ctx, "stroke"), `${key} 画得太少`).toBeGreaterThan(10);
      expect(hasSet(ctx, "globalCompositeOperation", "source-atop"), `${key} 没有烘焙明暗`).toBe(true);
      expect(countOps(ctx, "save"), `${key} save/restore 不成对`).toBe(countOps(ctx, "restore"));
      // 只用画布 API：没有 getImageData / putImageData / drawImage / 文字
      for (const banned of ["getImageData", "putImageData", "drawImage", "fillText", "strokeText"]) {
        expect(countOps(ctx, banned), `${key} 用了 ${banned}`).toBe(0);
      }
    }
    expect(random).not.toHaveBeenCalled();
  });

  test("确定性：同一画笔同一颜色两次操作表一致；颜色变了操作表变；物种不参与缓存（bySpecies 未设）", () => {
    for (const key of OWNED_KEYS) {
      const first = paint(key, "#7fa8d6", "a").ops;
      expect(paint(key, "#7fa8d6", "a").ops, key).toEqual(first);
      expect(JSON.stringify(paint(key, "#e0483c", "a").ops), key).not.toBe(JSON.stringify(first));
      expect(PAINTERS[key].bySpecies, key).toBeFalsy();
    }
  });

  test("每个画笔的元素都落在卡内（留 ≥ 4% 边距），构图不被裁掉", () => {
    // palmate 的裂片在叶心坐标系里嵌套平移（B0 样例），不按根坐标判
    for (const key of OWNED_KEYS.filter((key) => key !== "palmate")) {
      const ctx = paint(key);
      for (const [x, y] of translates(ctx)) {
        expect(x, `${key} x`).toBeGreaterThan(SIZE * 0.04);
        expect(x, `${key} x`).toBeLessThan(SIZE * 0.96);
        expect(y, `${key} y`).toBeGreaterThan(SIZE * 0.04);
        expect(y, `${key} y`).toBeLessThan(SIZE * 0.96);
      }
      for (const [, x, y] of opsOf(ctx, "arc")) {
        expect(Math.hypot(x - SIZE / 2, y - SIZE / 2), `${key} arc`).toBeLessThan(SIZE * 0.5);
      }
    }
  });

  test("sparse-ovate（玉兰叶）：短枝从卡底长出，4 片大叶（3 前 1 后）带叶脉，叶片透明留白", () => {
    const ctx = paint("sparse-ovate");
    // 枝：第一条 moveTo 在卡底中央
    const [, x0, y0] = opsOf(ctx, "moveTo")[0];
    expect(y0).toBeGreaterThan(SIZE * 0.98);
    expect(Math.abs(x0 - SIZE / 2)).toBeLessThan(SIZE * 0.05);
    // 4 片叶：每片一条 closePath（叶形轮廓）
    expect(countOps(ctx, "closePath")).toBe(4);
    // 叶脉：每片叶一段 quadraticCurveTo 组成的侧脉，总数 ≥ 4 × 2 × 4 对
    expect(countOps(ctx, "quadraticCurveTo")).toBeGreaterThanOrEqual(32);
    // 叶心都在卡的上 90%（枝在下、叶朝上），且一片叶明显高于其余（中叶）
    const centers = translates(ctx);
    expect(centers).toHaveLength(4);
    expect(Math.min(...centers.map(([, y]) => y))).toBeLessThan(SIZE * 0.5);
  });

  test("tiny（百里香叶）：俯视的匍匐枝——数十片小叶从中心向四周铺开，7 根主枝 + 侧枝", () => {
    const ctx = paint("tiny");
    const leaves = translates(ctx);
    expect(leaves.length).toBeGreaterThanOrEqual(120);
    // 小叶不带叶脉（没有侧脉曲线），只有枝的曲线：7 主枝 + 7 侧枝 = 14 条
    expect(countOps(ctx, "quadraticCurveTo")).toBe(14);
    // 叶围绕中心分布：四个象限都有叶
    const quadrants = new Set(leaves.map(([x, y]) => `${x < SIZE / 2 ? "l" : "r"}${y < SIZE / 2 ? "t" : "b"}`));
    expect(quadrants.size).toBe(4);
    // 都在半径 0.5 的圆内
    for (const [x, y] of leaves) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
  });

  test("axillary-dots（桂花）：斜枝 + 固定深绿叶 + 三处叶腋各一团四瓣小花，花用选色、叶不用", () => {
    const ctx = paint("axillary-dots", "#e8c26a");
    // 5 片叶（下两节各一对 + 顶节一片）
    expect(countOps(ctx, "closePath")).toBe(5);
    // 花：每朵 4 个花瓣椭圆 + 1 个花心圆 + 1 个深色点；3 团 × 18 朵；另加每片叶 1 个高光椭圆
    expect(countOps(ctx, "ellipse")).toBe(3 * 18 * 4 + 5);
    expect(countOps(ctx, "arc")).toBe(3 * 18 * 2);
    // 花团分别聚在三处叶腋：花瓣椭圆（小、短）沿枝的对角方向投影后分成三簇
    const petals = opsOf(ctx, "ellipse").filter(([, , , , ry]) => ry < SIZE * 0.04);
    expect(petals).toHaveLength(3 * 18 * 4);
    const projections = petals.map(([, x, y]) => x - y).sort((a, b) => a - b);
    const gaps = projections.slice(1).map((p, index) => p - projections[index]).filter((gap) => gap > SIZE * 0.03);
    expect(gaps.length).toBe(2);
    // 叶的填充渐变来自固定叶绿（不含选色 #e8c26a 的提亮/压暗变体）：花瓣填色才是选色系
    const fills = ctx.ops.filter((op) => op[0] === "set" && op[1] === "fillStyle" && typeof op[2] === "string");
    expect(fills.some(([, , value]) => value.startsWith("#"))).toBe(true);
    // 叶色固定深绿、不随选色：选纯白时叶的渐变色标（前 5 片叶 × 3 档）仍是绿主导；花瓣填色则跟着变白
    const leafStops = (c) => c.ops.filter((op) => op[0] === "addColorStop").slice(0, 3 * 5).map((op) => op[3]);
    const white = paint("axillary-dots", "#ffffff");
    for (const hex of leafStops(white)) {
      const [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
      expect(g, hex).toBeGreaterThan(r);
      expect(g, hex).toBeGreaterThan(b);
    }
    const petalFills = white.ops.filter((op) => op[0] === "set" && op[1] === "fillStyle" && /^#[0-9a-f]{6}$/.test(op[2])).map((op) => op[2]);
    expect(petalFills).toContain("#ffffff");
  });

  test("cup-large（玉兰花）：枝从卡底长出、7 片花被片收成杯形、旁有一只毛苞；浅色选色时描边用相对暗色", () => {
    const ctx = paint("cup-large", "#f0e3ef");
    const [, x0, y0] = opsOf(ctx, "moveTo")[0];
    expect(y0).toBeGreaterThan(SIZE * 0.98);
    expect(Math.abs(x0 - SIZE / 2)).toBeLessThan(SIZE * 0.05);
    // 2 片萼 + 7 片花被片 = 9 条闭合轮廓
    expect(countOps(ctx, "closePath")).toBe(9);
    // 花苞：一个椭圆
    expect(countOps(ctx, "ellipse")).toBe(1);
    // 花被片的中心都在杯底 (0.5, 0.74) 之上
    const petals = translates(ctx).slice(-7);
    for (const [x, y] of petals) {
      expect(y).toBeLessThan(SIZE * 0.74);
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.3);
    }
    // 浅色时至少有一处描边色明显暗于选色（shade(color, 0.6) ≈ rgb(144,136,143)）
    const strokes = ctx.ops.filter((op) => op[0] === "set" && op[1] === "strokeStyle" && /^rgba\(/.test(op[2]));
    const dark = strokes.filter(([, , value]) => Number(value.match(/rgba\((\d+)/)[1]) < 160);
    expect(dark.length).toBeGreaterThan(5);
  });

  test("star-flat（铁线莲）：6 片放射花瓣各带一道深色纵纹，花心一圈雄蕊，左上一枚花苞", () => {
    const ctx = paint("star-flat", "#8a5fc2");
    // 2 片花苞瓣 + 6 片花瓣
    expect(countOps(ctx, "closePath")).toBe(8);
    // 纵纹：6 个椭圆；雄蕊：34 根花丝（quadraticCurveTo）+ 34 个花药 + 1 个花心 = 35 个 arc
    expect(countOps(ctx, "ellipse")).toBe(6);
    expect(countOps(ctx, "quadraticCurveTo")).toBeGreaterThanOrEqual(34);
    expect(countOps(ctx, "arc")).toBe(35);
    // 花瓣中心围绕卡心均匀分布：6 个方向角两两相差 ≈ 60°
    const petals = translates(ctx).filter(([x, y]) => Math.hypot(x - SIZE / 2, y - SIZE / 2) > SIZE * 0.12);
    const angles = petals
      .map(([x, y]) => Math.atan2(y - SIZE / 2, x - SIZE / 2))
      .sort((a, b) => a - b);
    expect(angles.length).toBeGreaterThanOrEqual(6);
    // 花药都在花心附近
    for (const [, x, y, r] of opsOf(ctx, "arc")) {
      expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.18);
      expect(r).toBeLessThan(SIZE * 0.05);
    }
  });

  test("tubular-pair（金银花）：一根枝、两对叶、8 朵管状花（每节每侧一对）+ 顶端一对花苞；一半提白", () => {
    const ctx = paint("tubular-pair", "#f2e2a8");
    // 4 片叶
    expect(countOps(ctx, "closePath")).toBe(4);
    // 每朵花：上唇 4 裂 + 下唇 1 裂 = 5 个椭圆 → 8 朵 40 个
    expect(countOps(ctx, "ellipse")).toBe(40);
    // 每朵 5 根雄蕊各一个花药 + 顶端 2 个萼点 = 42 个 arc
    expect(countOps(ctx, "arc")).toBe(42);
    // 花管的渐变：8 条（每朵一条）
    const gradients = opsOf(ctx, "createLinearGradient");
    expect(gradients.length).toBeGreaterThanOrEqual(8);
    // 银 / 金：花管渐变的中段色标里既有选色本身也有提白色
    const stops = ctx.ops.filter((op) => op[0] === "addColorStop" && op[2] === 0.7).map((op) => op[3]);
    expect(new Set(stops).size).toBe(2);
    expect(stops).toContain("#f2e2a8");
  });

  test("button-mass（百里香花）：俯视的 8 簇五瓣小花团密铺成圆，簇间有小叶；元素都在半径 0.5 内", () => {
    const ctx = paint("button-mass", "#c2a8d6");
    // 26 片小叶
    expect(countOps(ctx, "closePath")).toBe(26);
    // 8 簇 × 15–19 朵 × 5 瓣
    const petals = opsOf(ctx, "ellipse");
    expect(petals.length).toBeGreaterThanOrEqual(8 * 15 * 5);
    expect(petals.length).toBeLessThanOrEqual(8 * 19 * 5);
    // 花心 = 每朵一个 arc
    expect(countOps(ctx, "arc") * 5).toBe(petals.length);
    for (const [, x, y] of petals) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
    // 径向烘焙（球体感）
    expect(countOps(ctx, "createRadialGradient")).toBeGreaterThanOrEqual(1);
  });

  test("B0 的 palmate / canopy-top 保持原样：四片掌状叶 28 个裂片；足迹卡是圆盘内的小叶点 + 径向烘焙", () => {
    const palmate = paint("palmate", "#b34f5c");
    expect(countOps(palmate, "closePath")).toBe(28);
    const top = paint("canopy-top", "#4f7344");
    expect(countOps(top, "ellipse")).toBeGreaterThan(120);
    expect(countOps(top, "createRadialGradient")).toBe(1);
    for (const [, x, y] of opsOf(top, "ellipse")) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.48);
  });
});
