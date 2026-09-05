import { afterEach, describe, expect, test, vi } from "vitest";

import { paintCard } from "../../../foliage.js";
import { createRandom, hashSeed } from "./common.js";
import { countOps, createRecordingContext, hasSet } from "./ctx.testkit.js";
import { grassBulbPainters } from "./grasses-bulbs.js";
import { PAINTERS } from "./index.js";

const SIZE = 512;
// STYLE.md 第 6 节分配给观赏草 / 球根组的画笔键
const OWNED_KEYS = ["blade", "fine-blade", "bottlebrush-plume", "silver-plume", "cup-tulip", "narcissus-corona", "allium-sphere", "trumpet-recurved"];

function paint(key, color = "#c5a36b", species = "grass") {
  const ctx = createRecordingContext();
  paintCard(ctx, key, color, { species, size: SIZE });
  return ctx;
}

// 直接调用画笔（绕过 paintCard 的按物种取种子），用来比较"物种不同、种子相同"的两次绘制
function paintDirect(key, { color = "#c5a36b", species = "grass", seed = 7 } = {}) {
  const ctx = createRecordingContext();
  grassBulbPainters[key](ctx, SIZE, { color, species, seed, random: createRandom(seed) });
  return ctx;
}

function pointsOf(ctx, name) {
  return ctx.ops.filter((op) => op[0] === name).map((op) => op.slice(1));
}

describe("观赏草 / 球根组画笔：注册与占位替换", () => {
  test("正好是 STYLE.md 分配的 8 个键，且都注册进了 PAINTERS", () => {
    expect(Object.keys(grassBulbPainters).sort()).toEqual([...OWNED_KEYS].sort());
    for (const key of OWNED_KEYS) expect(PAINTERS[key], key).toBe(grassBulbPainters[key]);
  });

  test("没有留下通用占位画笔（leafClusterPainter / bloomPainter）", () => {
    for (const [key, painter] of Object.entries(grassBulbPainters)) {
      expect(typeof painter, key).toBe("function");
      expect(painter.name, `${key} 仍是占位画笔`).not.toMatch(/^(paintLeafCluster|paintBloom)$/);
      expect(painter.name, key).toMatch(/^paint[A-Z]/);
    }
  });

  test("blade 按物种分缓存（细叶芒有白中脉），其余画笔同色只有一张贴图", () => {
    expect(grassBulbPainters.blade.bySpecies).toBe(true);
    for (const key of OWNED_KEYS.filter((k) => k !== "blade")) expect(Boolean(grassBulbPainters[key].bySpecies), key).toBe(false);
  });
});

describe("观赏草 / 球根组画笔：在记录型上下文上可运行、确定、有烘焙", () => {
  afterEach(() => vi.restoreAllMocks());

  test("每个画笔都画了形状、烘焙了明暗、save/restore 成对、不读 Math.random", () => {
    const random = vi.spyOn(Math, "random");
    for (const key of OWNED_KEYS) {
      const ctx = paint(key);
      expect(countOps(ctx, "clearRect"), key).toBe(1);
      // 最简的郁金香也有 6 瓣 × (填充 + 描边) + 纵纹 + 花梗 + 光泽 = 17 次
      expect(countOps(ctx, "fill") + countOps(ctx, "stroke"), `${key} 画得太少`).toBeGreaterThan(12);
      expect(hasSet(ctx, "globalCompositeOperation", "source-atop"), `${key} 没有烘焙明暗`).toBe(true);
      expect(countOps(ctx, "save"), `${key} save/restore 不成对`).toBe(countOps(ctx, "restore"));
      // 烘焙是最后一步：最后一个 fillRect 覆盖整卡
      const fillRects = pointsOf(ctx, "fillRect");
      expect(fillRects[fillRects.length - 1], key).toEqual([0, 0, SIZE, SIZE]);
    }
    expect(random).not.toHaveBeenCalled();
  });

  test("确定性：同输入两次操作表一致；颜色变了操作表变", () => {
    for (const key of OWNED_KEYS) {
      const first = paint(key, "#9a5fc2").ops;
      expect(paint(key, "#9a5fc2").ops, key).toEqual(first);
      expect(JSON.stringify(paint(key, "#e0483c").ops), key).not.toBe(JSON.stringify(first));
    }
  });

  test("物种参数：blade 对 miscanthus 画出不同的叶丛，其余画笔忽略物种", () => {
    const grassOps = JSON.stringify(paintDirect("blade", { species: "grass" }).ops);
    const miscanthusOps = JSON.stringify(paintDirect("blade", { species: "miscanthus" }).ops);
    expect(miscanthusOps).not.toBe(grassOps);
    expect(JSON.stringify(paintDirect("blade", { species: "custom-grass-1" }).ops)).toBe(grassOps);
    for (const key of OWNED_KEYS.filter((k) => k !== "blade")) {
      expect(JSON.stringify(paintDirect(key, { species: "tulip" }).ops), key).toBe(JSON.stringify(paintDirect(key, { species: "lily" }).ops));
    }
  });

  test("烘焙方向：叶丛与穗 / 杯用纵向 bakeShade，正面花与球用径向 bakeRadial", () => {
    for (const key of ["blade", "fine-blade", "bottlebrush-plume", "silver-plume", "cup-tulip", "trumpet-recurved"]) {
      expect(countOps(paint(key), "createLinearGradient"), key).toBeGreaterThan(0);
      expect(countOps(paint(key), "createRadialGradient"), key).toBe(key === "trumpet-recurved" ? 2 : 0);
    }
    for (const key of ["narcissus-corona", "allium-sphere"]) expect(countOps(paint(key), "createRadialGradient"), key).toBeGreaterThanOrEqual(2);
  });
});

describe("观赏草 / 球根组画笔：构图", () => {
  test("blade / fine-blade：草叶从卡底部中央长出（base 锚），叶数在 15–30 根 + 叶鞘", () => {
    for (const [key, species, expected] of [["blade", "grass", 24 + 5], ["blade", "miscanthus", 22 + 5], ["fine-blade", "carex", 28]]) {
      const ctx = paint(key, "#c5a36b", species);
      const translates = pointsOf(ctx, "translate");
      expect(translates.length, `${key}/${species}`).toBe(expected);
      for (const [x, y] of translates) {
        expect(y, `${key} 叶基不在底部`).toBeGreaterThan(SIZE * 0.95);
        expect(Math.abs(x - SIZE / 2), `${key} 叶基不在中央`).toBeLessThan(SIZE * 0.06);
      }
      // 叶尖不出卡：所有贝塞尔终点落在卡内
      for (const op of ctx.ops.filter((o) => o[0] === "quadraticCurveTo")) {
        // 局部坐标系里叶尖 y 为负、长度不超过卡高
        expect(Math.abs(op[4]), key).toBeLessThanOrEqual(SIZE);
      }
      // 中脉：细叶芒 / 苔草的中脉笔画比狼尾草多
      expect(countOps(ctx, "stroke"), key).toBeGreaterThan(expected);
    }
    const plain = paint("blade", "#c5a36b", "grass");
    const miscanthus = paint("blade", "#c5a36b", "miscanthus");
    expect(countOps(miscanthus, "translate")).toBeLessThan(countOps(plain, "translate"));
  });

  test("bottlebrush-plume：秆从卡底中央升起，穗体与细芒都在中央竖条的上半部", () => {
    const ctx = paint("bottlebrush-plume", "#d8bea3");
    const moves = pointsOf(ctx, "moveTo");
    expect(moves[0]).toEqual([SIZE / 2, SIZE]);
    // 籽点（arc）全部在穗区：上半卡、中央 ±30%
    const seeds = pointsOf(ctx, "arc");
    expect(seeds.length).toBeGreaterThan(100);
    for (const [x, y] of seeds) {
      expect(y).toBeLessThan(SIZE * 0.56);
      expect(y).toBeGreaterThan(0);
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.3);
    }
    // 穗体是一条闭合多边形（实心，alpha 裁剪下轮廓稳定）
    expect(countOps(ctx, "closePath")).toBeGreaterThanOrEqual(1);
    expect(countOps(ctx, "stroke")).toBeGreaterThan(120);
  });

  test("silver-plume：9 支分枝从秆顶散开，绢毛几百根，全部落在卡内", () => {
    const ctx = paint("silver-plume", "#e6dccb");
    expect(pointsOf(ctx, "moveTo")[0]).toEqual([SIZE / 2, SIZE]);
    expect(countOps(ctx, "quadraticCurveTo")).toBeGreaterThanOrEqual(9 + 1);
    expect(countOps(ctx, "stroke")).toBeGreaterThan(300);
    for (const [x, y] of pointsOf(ctx, "lineTo")) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(SIZE);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(SIZE * 0.5);
    }
  });

  test("cup-tulip：六片花瓣、花梗从卡底中央升起、杯在卡的上八成", () => {
    const ctx = paint("cup-tulip", "#e0483c");
    expect(pointsOf(ctx, "moveTo")[0]).toEqual([SIZE / 2, SIZE]);
    const petals = pointsOf(ctx, "translate");
    expect(petals).toHaveLength(6);
    for (const [x, y] of petals) {
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.2);
      expect(y).toBeLessThan(SIZE * 0.6);
      expect(y).toBeGreaterThan(SIZE * 0.3);
    }
    expect(countOps(ctx, "closePath")).toBe(6);
    // 每瓣一条基暗尖亮的渐变（4 个色标）
    expect(countOps(ctx, "createLinearGradient")).toBe(6 + 1);
  });

  test("narcissus-corona：六片花被片绕卡心一圈，副冠在卡心，另有一片苞片", () => {
    const ctx = paint("narcissus-corona", "#f2d23c");
    const translates = pointsOf(ctx, "translate");
    expect(translates).toHaveLength(7);
    const petals = translates.slice(1);
    for (const [x, y] of petals) {
      const distance = Math.hypot(x - SIZE / 2, y - SIZE / 2);
      expect(distance).toBeGreaterThan(SIZE * 0.18);
      expect(distance).toBeLessThan(SIZE * 0.26);
    }
    // 副冠：卡心的圆（喉部 + 杯壁）
    const arcs = pointsOf(ctx, "arc").filter(([x, y]) => x === SIZE / 2 && y === SIZE / 2);
    expect(arcs.length).toBeGreaterThanOrEqual(2);
    // 副冠色不等于花被色（深橙黄）
    const fills = ctx.ops.filter((op) => op[0] === "set" && op[1] === "fillStyle").map((op) => op[2]);
    expect(fills.some((fill) => typeof fill === "string" && fill !== "#f2d23c" && /^#[0-9a-f]{6}$/.test(fill))).toBe(true);
  });

  test("allium-sphere：花梗从卡底中央升起，花球位于卡的上部，小花全部落在球内", () => {
    const ctx = paint("allium-sphere", "#9a5fc2");
    expect(pointsOf(ctx, "moveTo")[0]).toEqual([SIZE / 2, SIZE]);
    const cx = SIZE / 2;
    const scy = SIZE * 0.42;
    const r = SIZE * 0.36;
    const florets = pointsOf(ctx, "ellipse");
    expect(florets.length).toBeGreaterThanOrEqual(84 * 6);
    for (const [x, y] of florets) expect(Math.hypot(x - cx, y - scy)).toBeLessThan(r * 1.12);
    for (const [x, y] of pointsOf(ctx, "arc")) expect(Math.hypot(x - cx, y - scy)).toBeLessThan(r * 1.12);
  });

  test("trumpet-recurved：三根茎从卡底中央出发，两朵花各六瓣 + 六枚花药，一枚花蕾", () => {
    const ctx = paint("trumpet-recurved", "#f2a8c2");
    const stems = pointsOf(ctx, "moveTo").filter(([x, y]) => x === SIZE / 2 && y === SIZE * 0.98);
    expect(stems).toHaveLength(3);
    // 花被片 12 + 花蕾 1 + 小叶 2 = 15 个闭合轮廓
    expect(countOps(ctx, "closePath")).toBe(15);
    // 花药：每朵 6 枚椭圆 + 每瓣一片卷边椭圆
    expect(countOps(ctx, "ellipse")).toBeGreaterThanOrEqual(12 + 12);
    expect(ctx.ops.some((op) => op[0] === "set" && op[1] === "fillStyle" && op[2] === "#7a3e1c")).toBe(true);
  });

  test("hashSeed 让 paintCard 对同一画笔同色同物种给出同一种子", () => {
    expect(hashSeed("blade", "#c5a36b", "grass")).toBe(hashSeed("blade", "#c5a36b", "grass"));
    expect(hashSeed("blade", "#c5a36b", "grass")).not.toBe(hashSeed("blade", "#c5a36b", "miscanthus"));
  });
});
