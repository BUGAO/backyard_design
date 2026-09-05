import { afterEach, describe, expect, test, vi } from "vitest";

import { paintCard, textureKey } from "../../../foliage.js";
import { shade } from "./common.js";
import { countOps, createRecordingContext, hasSet } from "./ctx.testkit.js";
import { shrubPainters } from "./shrubs.js";

const SIZE = 512;
// STYLE.md 第 6 节分给灌木组的画笔键（其中 ovate / small-ovate / glossy-ovate / pinnate-glossy / rose-layered / panicle 被别组引用）
const SHRUB_KEYS = [
  "broad-serrate",
  "mophead",
  "pinnate-glossy",
  "tiny-glossy",
  "glossy-ovate",
  "small-ovate",
  "heart",
  "ovate",
  "pinnate-red",
  "rose-layered",
  "funnel-mass",
  "panicle",
  "tubular-cluster",
  "corymb-flat",
  "berry-cluster"
];
const LEAF_KEYS = ["broad-serrate", "pinnate-glossy", "tiny-glossy", "glossy-ovate", "small-ovate", "heart", "ovate", "pinnate-red"];
const BLOOM_KEYS = ["mophead", "rose-layered", "funnel-mass", "panicle", "tubular-cluster", "corymb-flat", "berry-cluster"];

function paint(key, color = "#d96f85", species = "rose") {
  const ctx = createRecordingContext();
  paintCard(ctx, key, color, { species, size: SIZE });
  return ctx;
}

function opsOf(ctx, name) {
  return ctx.ops.filter((op) => op[0] === name);
}

describe("灌木组画笔：注册表", () => {
  test("正好是 STYLE.md 分给灌木组的 15 个键，没有占位画笔残留", () => {
    expect(Object.keys(shrubPainters).sort()).toEqual([...SHRUB_KEYS].sort());
    for (const [key, painter] of Object.entries(shrubPainters)) {
      expect(typeof painter, key).toBe("function");
      // common.js 的占位工厂返回 paintLeafCluster / paintBloom；物种画笔都是具名函数
      expect(["paintLeafCluster", "paintBloom", ""], `${key} 仍是占位画笔`).not.toContain(painter.name);
    }
  });

  test("只有 rose-layered 按物种分别缓存贴图（月季 / 山茶 / 栀子构图不同）", () => {
    expect(shrubPainters["rose-layered"].bySpecies).toBe(true);
    for (const key of SHRUB_KEYS.filter((k) => k !== "rose-layered")) expect(shrubPainters[key].bySpecies, key).toBeFalsy();
    expect(textureKey("rose-layered", "#c2455a", "camellia")).toBe("rose-layered:#c2455a:camellia");
    expect(textureKey("glossy-ovate", "#2f5233", "camellia")).toBe("glossy-ovate:#2f5233:");
  });
});

describe("灌木组画笔：每个画笔在记录型上下文上可运行、确定性、有烘焙", () => {
  afterEach(() => vi.restoreAllMocks());

  test("画了足够多的形状、烘焙了明暗、save/restore 成对、不读 Math.random", () => {
    const random = vi.spyOn(Math, "random");
    for (const key of SHRUB_KEYS) {
      const ctx = paint(key);
      expect(ctx.ops[0], key).toEqual(["clearRect", 0, 0, SIZE, SIZE]);
      expect(countOps(ctx, "fill") + countOps(ctx, "stroke"), `${key} 画得太少`).toBeGreaterThan(10);
      expect(hasSet(ctx, "globalCompositeOperation", "source-atop"), `${key} 没有烘焙明暗`).toBe(true);
      expect(countOps(ctx, "save"), `${key} save/restore 不成对`).toBe(countOps(ctx, "restore"));
      // 烘焙必须是最后一步（最后一个 fillRect 覆盖整卡）
      const fillRects = opsOf(ctx, "fillRect");
      expect(fillRects.at(-1), key).toEqual(["fillRect", 0, 0, SIZE, SIZE]);
    }
    expect(random).not.toHaveBeenCalled();
  });

  test("同一键同一颜色同一物种两次操作表一致；颜色变了操作表变", () => {
    for (const key of SHRUB_KEYS) {
      const first = paint(key, "#7fa8d6", "sample").ops;
      const second = paint(key, "#7fa8d6", "sample").ops;
      expect(second, key).toEqual(first);
      expect(JSON.stringify(paint(key, "#e0483c", "sample").ops), key).not.toBe(JSON.stringify(first));
    }
  });

  test("叶画笔用 bakeShade（底暗顶亮），花团 / 果串用 bakeRadial（左上高光）", () => {
    for (const key of LEAF_KEYS) {
      expect(countOps(paint(key, "#4f7344"), "createLinearGradient"), key).toBeGreaterThan(0);
      const last = opsOf(paint(key, "#4f7344"), "createLinearGradient").at(-1);
      expect(last.slice(1, 5), `${key} 最后一个渐变应是纵向烘焙`).toEqual([0, SIZE, 0, 0]);
    }
    for (const key of ["mophead", "rose-layered", "funnel-mass", "tubular-cluster", "corymb-flat", "berry-cluster"]) {
      expect(countOps(paint(key), "createRadialGradient"), key).toBeGreaterThan(0);
    }
  });
});

describe("灌木组画笔：构图", () => {
  test("叶簇：每张卡 3–9 片叶（小叶 / 羽状小叶按复叶计），叶心都落在卡内", () => {
    // drawLeaf 每片叶一次 closePath（tracePath）；叶心 = translate 的坐标（无嵌套变换的画笔可直接检查）
    const expectedLeaves = { "broad-serrate": 5, "glossy-ovate": 6, "small-ovate": 11, heart: 5, ovate: 7 };
    for (const [key, count] of Object.entries(expectedLeaves)) {
      const ctx = paint(key, "#4f7344");
      expect(countOps(ctx, "closePath"), key).toBe(count);
      for (const [, x, y] of opsOf(ctx, "translate")) {
        expect(x, `${key} 叶心 x`).toBeGreaterThan(0);
        expect(x, `${key} 叶心 x`).toBeLessThan(SIZE);
        expect(y, `${key} 叶心 y`).toBeGreaterThan(0);
        expect(y, `${key} 叶心 y`).toBeLessThan(SIZE);
      }
    }
    // 羽状复叶：月季 3 枚 × (2 对 + 顶生) = 15 小叶；南天竹 3 枚 × (3 对 + 顶生) = 21 小叶
    expect(countOps(paint("pinnate-glossy", "#3f6a3a"), "closePath")).toBe(15);
    expect(countOps(paint("pinnate-red", "#c25545"), "closePath")).toBe(21);
    // 黄杨：5 根细枝 × (5–6 对 + 顶叶) ≥ 55 片小叶
    expect(countOps(paint("tiny-glossy", "#3f6b3f"), "closePath")).toBeGreaterThanOrEqual(55);
  });

  test("叶画笔都有叶脉与描边（精细感来源），革质叶有高光", () => {
    for (const key of LEAF_KEYS) {
      const ctx = paint(key, "#4f7344");
      expect(countOps(ctx, "quadraticCurveTo"), `${key} 没有侧脉`).toBeGreaterThan(0);
      expect(countOps(ctx, "stroke"), `${key} 没有描边`).toBeGreaterThan(0);
    }
    for (const key of ["tiny-glossy", "glossy-ovate", "pinnate-glossy"]) {
      // 高光是 drawLeaf 里 globalAlpha < 1 的椭圆
      expect(countOps(paint(key, "#2f5233"), "ellipse"), `${key} 没有高光`).toBeGreaterThan(0);
    }
  });

  test("重瓣花按物种换构图：月季旋心 + 花苞、山茶覆瓦 + 雄蕊、栀子两轮宽瓣；藤本月季与自定义物种走月季构图", () => {
    // 月季：25 瓣 + 1 花苞 + 7 萼片 = 33 个闭合轮廓
    expect(countOps(paint("rose-layered", "#d96f85", "rose"), "closePath")).toBe(33);
    expect(countOps(paint("rose-layered", "#d96f85", "climbing-rose"), "closePath")).toBe(33);
    expect(countOps(paint("rose-layered", "#d96f85", "custom-rose-2"), "closePath")).toBe(33);
    // 山茶：10 + 8 + 6 + 5 = 29 瓣，16 根雄蕊（花药 = arc）
    const camellia = paint("rose-layered", "#c2455a", "camellia");
    expect(countOps(camellia, "closePath")).toBe(29);
    expect(hasSet(camellia, "fillStyle", "#f5e39a")).toBe(true);
    // 栀子：6 + 6 = 12 瓣，淡黄雄蕊点
    const gardenia = paint("rose-layered", "#f5f2e6", "gardenia");
    expect(countOps(gardenia, "closePath")).toBe(12);
    expect(hasSet(gardenia, "fillStyle", "#d9c46a")).toBe(true);
    // 三种构图彼此不同
    const ops = (species) => JSON.stringify(paint("rose-layered", "#d96f85", species).ops);
    expect(ops("rose")).not.toBe(ops("camellia"));
    expect(ops("camellia")).not.toBe(ops("gardenia"));
    // 花瓣 / 萼片 / 花苞的中心都落在卡内（花苞刻意放在右下角）
    for (const species of ["rose", "camellia", "gardenia"]) {
      const translates = opsOf(paint("rose-layered", "#d96f85", species), "translate");
      expect(translates.length, species).toBeGreaterThan(10);
      for (const [, x, y] of translates) {
        expect(x, species).toBeGreaterThan(0);
        expect(x, species).toBeLessThan(SIZE);
        expect(y, species).toBeGreaterThan(0);
        expect(y, species).toBeLessThan(SIZE);
      }
    }
  });

  test("白花（栀子选很浅的色）：花瓣基部用相对暗色分瓣，不糊成一片", () => {
    const white = "#f5f2e6";
    const ctx = paint("rose-layered", white, "gardenia");
    const stops = ctx.ops.filter((op) => op[0] === "addColorStop").map((op) => op[3]);
    // drawPetal 的基部色 = shade(瓣色, 0.72)，瓣色本身是 shade(white, 0.92..1.08)，所以必然存在比白色明显暗的色标
    const darkStops = stops.filter((color) => typeof color === "string" && color.startsWith("#") && color <= shade(white, 0.8));
    expect(darkStops.length).toBeGreaterThan(10);
  });

  test("杜鹃花团：11 朵漏斗花（55 瓣）、斑点与雄蕊，都在卡内", () => {
    const ctx = paint("funnel-mass", "#e0527c");
    expect(countOps(ctx, "closePath")).toBe(55);
    // 每朵 7 个斑点 + 5 个花药 + 1 喉部 = 13 个 arc，共 143
    expect(countOps(ctx, "arc")).toBe(143);
    for (const [, x, y] of opsOf(ctx, "arc")) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(SIZE);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(SIZE);
    }
  });

  test("圆锥花序：花梗从卡底升起，小花在中央竖条内、由下而上收窄，顶端有花苞", () => {
    const ctx = paint("panicle", "#a48ac2");
    expect(ctx.ops.some((op) => op[0] === "moveTo" && op[1] === SIZE / 2 && op[2] === SIZE)).toBe(true);
    const florets = opsOf(ctx, "ellipse");
    // 78 朵四瓣小花 = 312 个椭圆
    expect(florets.length).toBe(312);
    for (const [, x, y] of florets) {
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.45);
      expect(y).toBeGreaterThan(SIZE * 0.04);
      expect(y).toBeLessThan(SIZE * 0.86);
      if (y < SIZE * 0.3) expect(Math.abs(x - SIZE / 2), "顶部应收窄").toBeLessThan(SIZE * 0.2);
    }
    const buds = opsOf(ctx, "arc").filter(([, , y]) => y < SIZE * 0.17);
    expect(buds.length).toBeGreaterThanOrEqual(7);
  });

  test("锦带花簇：7 朵放射漏斗花（各 5 裂片）+ 中央正面一朵 = 40 瓣，花筒是渐变四边形", () => {
    const ctx = paint("tubular-cluster", "#d97a9b");
    expect(countOps(ctx, "closePath")).toBe(40 + 7);
    // 7 个花筒渐变 + 40 瓣各一个渐变；烘焙是径向渐变
    expect(countOps(ctx, "createLinearGradient")).toBe(7 + 40);
    expect(countOps(ctx, "createRadialGradient")).toBe(1);
    expect(countOps(ctx, "lineTo")).toBeGreaterThanOrEqual(7 * 3);
  });

  test("绣线菊伞房花序：小花与花苞铺满以卡心为圆心的圆盘", () => {
    const ctx = paint("corymb-flat", "#e08aa8");
    const ellipses = opsOf(ctx, "ellipse");
    expect(ellipses.length).toBeGreaterThan(150);
    for (const [, x, y] of ellipses) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
    for (const [, x, y] of opsOf(ctx, "arc")) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
  });

  test("南天竹果串：果梗从卡底升起，34 颗果在上半中央、每颗带描边与高光点", () => {
    const ctx = paint("berry-cluster", "#c8382e");
    expect(ctx.ops.some((op) => op[0] === "moveTo" && op[1] === SIZE / 2 && op[2] === SIZE)).toBe(true);
    const arcs = opsOf(ctx, "arc");
    // 每颗果：果体 + 高光点 = 2 个 arc
    expect(arcs.length).toBe(68);
    for (const [, x, y] of arcs) {
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.36);
      expect(y).toBeGreaterThan(SIZE * 0.02);
      expect(y).toBeLessThan(SIZE * 0.74);
    }
    expect(countOps(ctx, "stroke")).toBeGreaterThanOrEqual(34 + 34 + 1);
  });

  test("绣球花球（B0 样例）：小花团的圆都落在以卡心为圆心的球内", () => {
    const ctx = paint("mophead", "#7fa8d6");
    const ellipses = opsOf(ctx, "ellipse");
    expect(ellipses.length).toBe(74 * 4);
    for (const [, x, y] of ellipses) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
  });

  test("南天竹叶：约四分之一小叶偏黄绿（新老叶层次），其余随组选色变化", () => {
    const red = paint("pinnate-red", "#c25545");
    const green = paint("pinnate-red", "#4f7344");
    expect(JSON.stringify(red.ops)).not.toBe(JSON.stringify(green.ops));
    // 每片小叶的渐变有 3 个色标；红色调下大多数色标偏红（r 通道 > g 通道）
    const stops = red.ops.filter((op) => op[0] === "addColorStop" && typeof op[3] === "string" && op[3].startsWith("#")).map((op) => op[3]);
    const reddish = stops.filter((hex) => parseInt(hex.slice(1, 3), 16) > parseInt(hex.slice(3, 5), 16));
    expect(reddish.length / stops.length).toBeGreaterThan(0.6);
  });
});
