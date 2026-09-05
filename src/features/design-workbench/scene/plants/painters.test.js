import { afterEach, describe, expect, test, vi } from "vitest";

import { paintCard } from "../../foliage.js";
import { LEAF_PROFILES, createRandom, desaturate, hashSeed, hexToRgb, jitter, leafOutline, luminance, mix, rgba, rgbToHex, shade, tint } from "./painters/common.js";
import { countOps, createRecordingContext, hasSet } from "./painters/ctx.testkit.js";
import { PAINTERS } from "./painters/index.js";

const SIZE = 512;

function paint(key, color = "#d96f85", species = "sample") {
  const ctx = createRecordingContext();
  paintCard(ctx, key, color, { species, size: SIZE });
  return ctx;
}

describe("画笔：每个注册画笔都能在记录型上下文上运行", () => {
  afterEach(() => vi.restoreAllMocks());

  test("每个画笔都画了形状并烘焙了明暗；不读 Math.random", () => {
    const random = vi.spyOn(Math, "random");
    for (const key of Object.keys(PAINTERS)) {
      const ctx = paint(key);
      expect(countOps(ctx, "clearRect"), key).toBe(1);
      expect(countOps(ctx, "fill") + countOps(ctx, "stroke") + countOps(ctx, "fillRect"), `${key} 什么都没画`).toBeGreaterThan(3);
      expect(hasSet(ctx, "globalCompositeOperation", "source-atop"), `${key} 没有烘焙明暗（bakeShade / bakeRadial）`).toBe(true);
      // save / restore 成对，画完后状态干净
      expect(countOps(ctx, "save"), `${key} save/restore 不成对`).toBe(countOps(ctx, "restore"));
    }
    expect(random).not.toHaveBeenCalled();
  });

  test("确定性：同一画笔同一颜色同一物种两次操作表一致；颜色变了操作表变", () => {
    for (const key of ["broad-serrate", "mophead", "palmate", "linear-grey", "spike-lavender", "canopy-top", "ovate", "spike", "allium-sphere"]) {
      const first = paint(key, "#7fa8d6").ops;
      const second = paint(key, "#7fa8d6").ops;
      expect(second, key).toEqual(first);
      expect(JSON.stringify(paint(key, "#e0483c").ops), key).not.toBe(JSON.stringify(first));
    }
  });

  test("样例画笔的构图：叶簇从卡底部扇开（base 锚点在底部中央）、花球居中、花穗在中央竖条上", () => {
    // linear-grey：所有 translate 的 y 都接近画布底部（叶从底部中心长出）
    const linear = paint("linear-grey", "#8a9a80");
    const translates = linear.ops.filter((op) => op[0] === "translate");
    expect(translates.length).toBeGreaterThan(15);
    for (const [, x, y] of translates) {
      expect(y).toBeGreaterThan(SIZE * 0.95);
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.1);
    }
    // mophead：小花团的圆都落在以画布中心为圆心的球内
    const mophead = paint("mophead", "#7fa8d6");
    const ellipses = mophead.ops.filter((op) => op[0] === "ellipse");
    expect(ellipses.length).toBeGreaterThan(200);
    for (const [, x, y] of ellipses) expect(Math.hypot(x - SIZE / 2, y - SIZE / 2)).toBeLessThan(SIZE * 0.5);
    // spike-lavender：花穗的小花 x 都在中央竖条内、y 由茎顶向上
    const spike = paint("spike-lavender", "#9a7fd1");
    const florets = spike.ops.filter((op) => op[0] === "ellipse");
    expect(florets.length).toBe(40);
    for (const [, x, y] of florets) {
      expect(Math.abs(x - SIZE / 2)).toBeLessThan(SIZE * 0.1);
      expect(y).toBeLessThan(SIZE * 0.5);
      expect(y).toBeGreaterThan(SIZE * 0.05);
    }
    // palmate：四片掌状叶 × 7 裂片 = 28 个裂片路径 + 叶脉
    const palmate = paint("palmate", "#b34f5c");
    expect(countOps(palmate, "closePath")).toBeGreaterThanOrEqual(28);
  });

  test("paintCard 对未知画笔键退回 ovate，并先清空画布", () => {
    const ctx = createRecordingContext();
    paintCard(ctx, "no-such-painter", "#4f7344", { size: SIZE });
    expect(ctx.ops[0]).toEqual(["clearRect", 0, 0, SIZE, SIZE]);
    expect(countOps(ctx, "fill")).toBeGreaterThan(0);
  });
});

describe("painters/common.js：调色与轮廓工具", () => {
  test("hashSeed / createRandom 确定性且落在 [0, 1)", () => {
    expect(hashSeed("a", 1, null)).toBe(hashSeed("a", 1, null));
    expect(hashSeed("a")).not.toBe(hashSeed("b"));
    const random = createRandom(hashSeed("x"));
    const values = Array.from({ length: 100 }, () => random());
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(90);
    expect(Array.from({ length: 5 }, createRandom(7))).toEqual(Array.from({ length: 5 }, createRandom(7)));
    expect(jitter(() => 0.5, 10, 0.2)).toBeCloseTo(10, 9);
    expect(jitter(() => 0, 10, 0.2)).toBeCloseTo(9, 9);
  });

  test("shade / tint / mix / desaturate / rgba / luminance", () => {
    expect(hexToRgb("#ff8000")).toEqual([255, 128, 0]);
    expect(hexToRgb("#f80")).toEqual([255, 136, 0]);
    expect(hexToRgb("bad")).toEqual([79, 115, 68]);
    expect(rgbToHex([255, 128, 0])).toBe("#ff8000");
    expect(shade("#808080", 0.5)).toBe("#404040");
    expect(shade("#808080", 4)).toBe("#ffffff");
    expect(tint("#000000", 0.5)).toBe("#808080");
    expect(mix("#000000", "#ffffff", 0.25)).toBe("#404040");
    expect(rgba("#ff0000", 0.5)).toBe("rgba(255,0,0,0.5)");
    expect(luminance("#ffffff")).toBeCloseTo(1, 6);
    expect(luminance("#000000")).toBe(0);
    const grey = desaturate("#ff0000", 1);
    const [r, g, b] = hexToRgb(grey);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  test("叶形轮廓：闭合、左右对称、基尖为零宽，锯齿只加不减总体形状", () => {
    for (const shape of Object.keys(LEAF_PROFILES)) {
      const outline = leafOutline({ length: 100, width: 40, shape, samples: 20 });
      expect(outline).toHaveLength(42);
      const right = outline.slice(0, 21);
      const left = outline.slice(21).reverse();
      right.forEach(([x, y], index) => {
        expect(left[index][1]).toBe(y);
        expect(left[index][0]).toBeCloseTo(-x, 9);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(24);
      });
      expect(right[0][1]).toBe(50);
      expect(right[20][1]).toBe(-50);
    }
    const plain = leafOutline({ length: 100, width: 40, shape: "ovate", samples: 40 });
    const toothed = leafOutline({ length: 100, width: 40, shape: "ovate", samples: 40, serration: 1, teeth: 10 });
    expect(JSON.stringify(toothed)).not.toBe(JSON.stringify(plain));
  });
});
