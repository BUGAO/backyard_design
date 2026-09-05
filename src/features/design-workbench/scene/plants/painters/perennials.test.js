import { afterEach, describe, expect, test, vi } from "vitest";

import { paintCard, textureKey } from "../../../foliage.js";
import { shade } from "./common.js";
import { countOps, createRecordingContext, hasSet } from "./ctx.testkit.js";
import { PAINTERS } from "./index.js";
import { DAISY_VARIANTS, SPIKE_VARIANTS, perennialPainters } from "./perennials.js";

const SIZE = 512;
const CX = SIZE / 2;

// STYLE.md 第 6 节：宿根组拥有的画笔键（含 B0 的两个样例）
const OWNED_KEYS = [
  "linear-grey",
  "spike-lavender",
  "lobed-peony",
  "peony-bomb",
  "spike",
  "sword",
  "iris-flower",
  "strap",
  "trumpet",
  "broad-ribbed",
  "pinnate",
  "plume",
  "lobed-round",
  "frond",
  "lanceolate",
  "cone-daisy",
  "panicle-dome",
  "lobed",
  "fleshy-round",
  "umbel-flat",
  "linear",
  "button"
];
// 叶从卡底部中央长出的画笔（base 锚）
const BASE_ANCHORED_LEAVES = ["linear-grey", "linear", "sword", "strap", "broad-ribbed", "frond", "lobed", "lobed-round"];
// 花穗 / 花梗从卡底部中央升起的画笔（tips + cross + base 锚）
const BASE_ANCHORED_BLOOMS = ["spike-lavender", "spike", "plume", "iris-flower"];

function paint(key, color = "#d96f85", species = "sample") {
  const ctx = createRecordingContext();
  paintCard(ctx, key, color, { species, size: SIZE });
  return ctx;
}

function drawOps(ctx) {
  return countOps(ctx, "fill") + countOps(ctx, "stroke") + countOps(ctx, "fillRect");
}

function ops(ctx, name) {
  return ctx.ops.filter((op) => op[0] === name);
}

describe("宿根组画笔注册表", () => {
  test("正好 22 个键，全部是函数并原样进入 PAINTERS", () => {
    expect(Object.keys(perennialPainters).sort()).toEqual([...OWNED_KEYS].sort());
    for (const key of OWNED_KEYS) {
      expect(typeof perennialPainters[key], key).toBe("function");
      expect(PAINTERS[key], key).toBe(perennialPainters[key]);
    }
  });

  test("没有占位画笔残留（leafClusterPainter / bloomPainter 的通用闭包）", () => {
    for (const [key, painter] of Object.entries(perennialPainters)) {
      expect(painter.name, `${key} 仍是占位画笔`).not.toMatch(/^(paintLeafCluster|paintBloom)$/);
      expect(painter.name, key).toMatch(/^paint[A-Z]/);
    }
  });

  test("按物种缓存：只有 cone-daisy 与 spike 标记 bySpecies，贴图键随之带物种", () => {
    for (const key of OWNED_KEYS) {
      const flagged = key === "cone-daisy" || key === "spike";
      expect(Boolean(perennialPainters[key].bySpecies), key).toBe(flagged);
      const withSpecies = textureKey(key, "#d96f85", "echinacea");
      if (flagged) expect(withSpecies).toContain("echinacea");
      else expect(withSpecies).toBe(textureKey(key, "#d96f85", null));
    }
    expect(Object.keys(DAISY_VARIANTS).sort()).toEqual(["default", "echinacea", "rudbeckia", "shasta-daisy"]);
    expect(Object.keys(SPIKE_VARIANTS).sort()).toEqual(["catmint", "default", "delphinium", "perennial", "salvia"]);
  });
});

describe("宿根组画笔：在记录型上下文上可运行、确定、烘焙明暗", () => {
  afterEach(() => vi.restoreAllMocks());

  test("每个画笔都画了足够多的形状、烘焙了明暗、save/restore 成对；不读 Math.random / document", () => {
    const random = vi.spyOn(Math, "random");
    const createElement = vi.spyOn(document, "createElement");
    for (const key of OWNED_KEYS) {
      const ctx = paint(key);
      expect(countOps(ctx, "clearRect"), key).toBe(1);
      expect(drawOps(ctx), `${key} 画得太少`).toBeGreaterThan(10);
      expect(hasSet(ctx, "globalCompositeOperation", "source-atop"), `${key} 没有烘焙明暗`).toBe(true);
      expect(countOps(ctx, "save"), `${key} save/restore 不成对`).toBe(countOps(ctx, "restore"));
      // 画完后合成模式与透明度都还原（烘焙在 save/restore 里）
      const lastComposite = ops(ctx, "set").filter((op) => op[1] === "globalCompositeOperation").at(-1);
      expect(lastComposite?.[2], key).toBe("source-atop");
    }
    expect(random).not.toHaveBeenCalled();
    expect(createElement).not.toHaveBeenCalled();
  });

  test("确定性：同色同物种两次操作表一致；换颜色操作表不同", () => {
    for (const key of OWNED_KEYS) {
      const first = paint(key, "#7fa8d6", "sample").ops;
      const second = paint(key, "#7fa8d6", "sample").ops;
      expect(second, key).toEqual(first);
      expect(JSON.stringify(paint(key, "#e0483c", "sample").ops), `${key} 颜色没有生效`).not.toBe(JSON.stringify(first));
    }
  });

  test("大面积半透明禁止：画笔里设置的 globalAlpha 要么恢复为 1，要么只用于小块高光", () => {
    for (const key of OWNED_KEYS) {
      const ctx = paint(key);
      const alphas = ops(ctx, "set").filter((op) => op[1] === "globalAlpha").map((op) => op[2]);
      for (const alpha of alphas) expect(alpha, `${key} globalAlpha ${alpha}`).toBeGreaterThan(0.1);
      if (alphas.length) expect(alphas.at(-1), `${key} 画完后 globalAlpha 未恢复`).toBe(1);
    }
  });
});

describe("宿根组画笔：按物种变体", () => {
  test("cone-daisy：松果菊 / 金光菊 / 大滨菊三种花心与花瓣数不同；custom- 前缀复用本种；未知物种走默认", () => {
    const echinacea = paint("cone-daisy", "#c65d8a", "echinacea").ops;
    const rudbeckia = paint("cone-daisy", "#c65d8a", "rudbeckia").ops;
    const shasta = paint("cone-daisy", "#c65d8a", "shasta-daisy").ops;
    expect(JSON.stringify(rudbeckia)).not.toBe(JSON.stringify(echinacea));
    expect(JSON.stringify(shasta)).not.toBe(JSON.stringify(echinacea));
    expect(JSON.stringify(shasta)).not.toBe(JSON.stringify(rudbeckia));
    // 花瓣数 = 每朵 closePath 数（花心用 arc）；paintCard 的 seed 含物种字符串，所以只比结构不比逐像素
    expect(countOps(paint("cone-daisy", "#c65d8a", "echinacea"), "closePath")).toBe(DAISY_VARIANTS.echinacea.petals);
    expect(countOps(paint("cone-daisy", "#e8b23c", "rudbeckia"), "closePath")).toBe(DAISY_VARIANTS.rudbeckia.petals);
    expect(countOps(paint("cone-daisy", "#f5f3e8", "shasta-daisy"), "closePath")).toBe(DAISY_VARIANTS["shasta-daisy"].petals);
    // custom- 前缀复用本种变体；未知物种走默认变体
    // 花心颜色进入花心圆盘渐变（外圈 = shade(center, 0.7)）：松果菊橙褐、大滨菊金黄、默认褐
    const coneRim = (variant) => shade(variant.center, 0.7);
    const custom = paint("cone-daisy", "#c65d8a", "custom-echinacea");
    expect(countOps(custom, "closePath")).toBe(DAISY_VARIANTS.echinacea.petals);
    expect(JSON.stringify(custom.ops)).toContain(coneRim(DAISY_VARIANTS.echinacea));
    for (const species of ["no-such-species", "sample", null]) {
      const fallback = paint("cone-daisy", "#c65d8a", species);
      expect(countOps(fallback, "closePath"), String(species)).toBe(DAISY_VARIANTS.default.petals);
      expect(JSON.stringify(fallback.ops), String(species)).toContain(coneRim(DAISY_VARIANTS.default));
    }
    expect(JSON.stringify(echinacea)).toContain(coneRim(DAISY_VARIANTS.echinacea));
    expect(JSON.stringify(shasta)).toContain(coneRim(DAISY_VARIANTS["shasta-daisy"]));
    expect(JSON.stringify(shasta)).not.toContain(coneRim(DAISY_VARIANTS.echinacea));
  });

  test("spike：鼠尾草 / 猫薄荷 / 飞燕草 / 蓝紫组合各自穗形不同，且都在中央竖条上、位于茎顶之上", () => {
    const variants = ["salvia", "catmint", "delphinium", "perennial", "sample"];
    const tables = variants.map((species) => JSON.stringify(paint("spike", "#5d55a8", species).ops));
    expect(new Set(tables.slice(0, 4)).size).toBe(4);
    // custom- 前缀复用本种变体：小花数（ellipse）与鼠尾草一致、与默认变体不同
    const lippedFlorets = (species) => countOps(paint("spike", "#5d55a8", species), "ellipse");
    expect(lippedFlorets("custom-salvia")).toBe(lippedFlorets("salvia"));
    expect(lippedFlorets("salvia")).toBe(SPIKE_VARIANTS.salvia.whorls * SPIKE_VARIANTS.salvia.florets);
    expect(lippedFlorets("sample")).toBe(SPIKE_VARIANTS.default.whorls * SPIKE_VARIANTS.default.florets);
    expect(lippedFlorets("no-such-species")).toBe(lippedFlorets("sample"));
    for (const species of variants) {
      const ctx = paint("spike", "#5d55a8", species);
      const florets = ops(ctx, "ellipse");
      expect(florets.length, species).toBeGreaterThan(20);
      for (const [, x, y] of florets) {
        expect(Math.abs(x - CX), `${species} 小花偏离中央竖条`).toBeLessThan(SIZE * 0.16);
        expect(y, species).toBeLessThan(SIZE * 0.76);
        expect(y, species).toBeGreaterThan(SIZE * 0.05);
      }
      // 飞燕草是五瓣开展的大花（drawFloret 5 瓣 × 每轮 3 朵 × 10 轮）
      if (species === "delphinium") expect(florets.length).toBe(SPIKE_VARIANTS.delphinium.whorls * SPIKE_VARIANTS.delphinium.florets * 5);
    }
  });
});

describe("宿根组画笔：构图", () => {
  test("base 锚的叶簇：叶片 / 叶柄从卡底部中央长出", () => {
    for (const key of BASE_ANCHORED_LEAVES) {
      const ctx = paint(key, "#5b8a52");
      // 草叶类：每次 translate 都在底部中央；叶柄类：至少三条叶柄的 moveTo 在底部中央
      const translates = ops(ctx, "translate").filter(([, , y]) => y > SIZE * 0.95);
      const moves = ops(ctx, "moveTo").filter(([, x, y]) => y > SIZE * 0.95 && Math.abs(x - CX) < SIZE * 0.1);
      expect(translates.length + moves.length, `${key} 没有从底部中央长出`).toBeGreaterThanOrEqual(3);
      for (const [, x] of translates) expect(Math.abs(x - CX), key).toBeLessThan(SIZE * 0.12);
    }
    // 剑叶 / 带叶 / 线形叶：每片叶一条闭合轮廓
    expect(countOps(paint("sword"), "closePath")).toBe(7);
    expect(countOps(paint("strap"), "closePath")).toBe(11);
    expect(countOps(paint("linear"), "closePath")).toBe(20);
    expect(countOps(paint("linear-grey"), "closePath")).toBe(24);
  });

  test("base 锚的花穗 / 花梗：茎从卡底中央升起，花在上半部", () => {
    for (const key of BASE_ANCHORED_BLOOMS) {
      const ctx = paint(key, "#9a7fd1");
      const stemStarts = ops(ctx, "moveTo").filter(([, x, y]) => y >= SIZE * 0.99 && Math.abs(x - CX) < 2);
      expect(stemStarts.length, `${key} 茎没有从卡底中央开始`).toBeGreaterThanOrEqual(1);
    }
    // 落新妇绒穗：绒点全部在中央竖条内、金字塔形（越高越窄）
    const plume = paint("plume", "#d97a9b");
    const beads = ops(plume, "arc").filter(([, , y]) => y < SIZE * 0.6);
    expect(beads.length).toBeGreaterThan(120);
    for (const [, x, y] of beads) {
      const allowed = SIZE * (0.06 + 0.16 * (y / (SIZE * 0.56)));
      expect(Math.abs(x - CX), "绒点超出金字塔").toBeLessThan(allowed + SIZE * 0.05);
    }
    // 鸢尾：三片垂瓣 + 三片旗瓣 = 6 片花瓣轮廓，髯毛是金黄小点
    const iris = paint("iris-flower", "#7a68b5");
    expect(countOps(iris, "closePath")).toBe(6);
    expect(JSON.stringify(iris.ops)).toContain("#f2d36a");
  });

  test("居中构图的花：花瓣 / 小花都落在以卡心为圆心的圆内", () => {
    const peony = paint("peony-bomb", "#f0d7d2");
    const petals = ops(peony, "translate");
    expect(petals.length).toBe(9 + 10 + 12 + 14);
    for (const [, x, y] of petals) expect(Math.hypot(x - CX, y - CX)).toBeLessThan(SIZE * 0.36);
    expect(countOps(peony, "closePath")).toBe(45);

    const dome = paint("panicle-dome", "#d96f9b");
    const florets = ops(dome, "ellipse");
    expect(florets.length).toBe(58 * 5);
    for (const [, x, y] of florets) {
      expect(Math.abs(x - CX)).toBeLessThan(SIZE * 0.5);
      expect(y, "穹顶底部应截平").toBeLessThan(SIZE * 0.9);
      expect(y).toBeGreaterThan(SIZE * 0.02);
    }

    const umbel = paint("umbel-flat", "#d98a9b");
    const stars = ops(umbel, "ellipse");
    expect(stars.length).toBe(78 * 5);
    for (const [, x, y] of stars) expect(Math.hypot(x - CX, y - CX)).toBeLessThan(SIZE * 0.5);

    const daisy = paint("cone-daisy", "#c65d8a", "echinacea");
    for (const [, x, y] of ops(daisy, "translate")) expect(Math.hypot(x - CX, y - CX)).toBeLessThan(SIZE * 0.42);
    const centerArc = ops(daisy, "arc").find(([, x, y, r]) => x === CX && y === CX && r > SIZE * 0.1);
    expect(centerArc, "花心圆盘").toBeTruthy();

    // 石竹：主花 + 两朵侧花 = 15 片流苏瓣；萱草：六片花被 + 喉部径向渐变
    expect(countOps(paint("button", "#d95d7a"), "closePath")).toBe(15);
    const trumpet = paint("trumpet", "#e8a13c");
    expect(countOps(trumpet, "closePath")).toBe(6);
    expect(countOps(trumpet, "createRadialGradient")).toBeGreaterThanOrEqual(2);
  });

  test("复叶 / 裂叶 / 大叶的小叶数量符合构图", () => {
    expect(countOps(paint("lobed-peony", "#3f6a3a"), "closePath")).toBe(3 * 3 * 3);
    expect(countOps(paint("pinnate", "#4a6e3d"), "closePath")).toBe(3 * 5);
    expect(countOps(paint("frond", "#4a7340"), "closePath")).toBe(3 * 12 * 2);
    expect(countOps(paint("lobed", "#4a6f3f"), "closePath")).toBe(4 * 5);
    expect(countOps(paint("lobed-round", "#8a4a6b"), "closePath")).toBe(5);
    expect(countOps(paint("fleshy-round", "#7fa06a"), "closePath")).toBe(3 * 4 * 2);
    expect(countOps(paint("lanceolate", "#4a6f3f"), "closePath")).toBe(7);
    // 玉簪：三片大叶各 1 主脉 + 4 对弧形侧脉（quadraticCurveTo）+ 三条叶柄
    const hosta = paint("broad-ribbed", "#6f9c61");
    expect(countOps(hosta, "closePath")).toBe(3);
    expect(countOps(hosta, "quadraticCurveTo")).toBe(3 * 8 + 3);
  });
});
