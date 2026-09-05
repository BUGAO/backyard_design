import { describe, expect, test } from "vitest";

import { alphaStats, bakeRgba, combineChannels, downsample, padEdges, parseArgs } from "./bake-plant-texture.mjs";

// 4×4 RGBA 测试图：左半不透明红，右半透明黑（alpha 图 / AO 图都用灰度存在 R 通道）
function rgba(width, height, fill) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fill(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const pixel = (image, x, y) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

describe("bake-plant-texture helpers", () => {
  test("parseArgs: required flags and ranges", () => {
    expect(parseArgs(["--diffuse", "d.png", "--alpha", "a.png", "--ao", "o.png", "--ao-strength", "0.4", "--size", "512", "--pad", "2", "--out", "x.png"])).toMatchObject({
      diffuse: "d.png",
      alpha: "a.png",
      ao: "o.png",
      aoStrength: 0.4,
      size: 512,
      pad: 2,
      out: "x.png"
    });
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(() => parseArgs(["--out", "x.png"])).toThrow("--diffuse");
    expect(() => parseArgs(["--diffuse", "d.png"])).toThrow("--out");
    expect(() => parseArgs(["--diffuse", "d.png", "--out", "x.png", "--ao-strength", "2"])).toThrow("--ao-strength");
    expect(() => parseArgs(["--diffuse", "d.png", "--out", "x.png", "--size", "-1"])).toThrow("--size");
    expect(() => parseArgs(["--diffuse", "d.png", "--out", "x.png", "--bogus"])).toThrow("未知选项");
    expect(() => parseArgs(["--diffuse"])).toThrow("需要一个值");
  });

  test("combineChannels: alpha comes from the alpha map, AO darkens RGB by strength, size mismatch is rejected", () => {
    const diffuse = rgba(2, 1, () => [200, 100, 50, 255]);
    const alpha = rgba(2, 1, (x) => [x === 0 ? 255 : 0, 0, 0, 255]);
    const ao = rgba(2, 1, (x) => [x === 0 ? 255 : 0, 0, 0, 255]);
    const out = combineChannels({ diffuse, alpha, ao, aoStrength: 0.5 });
    expect(pixel(out, 0, 0)).toEqual([200, 100, 50, 255]);
    expect(pixel(out, 1, 0)).toEqual([100, 50, 25, 0]); // AO = 0，强度 0.5 → 颜色减半；alpha 图为 0 → 透明
    const plain = combineChannels({ diffuse: rgba(1, 1, () => [10, 20, 30, 40]) });
    expect(pixel(plain, 0, 0)).toEqual([10, 20, 30, 40]); // 没有 alpha 图时沿用漫反射自带 alpha
    expect(() => combineChannels({ diffuse, alpha: rgba(1, 1, () => [0, 0, 0, 0]) })).toThrow("尺寸");
  });

  test("downsample: alpha-weighted box filter keeps opaque colour from bleeding into transparent texels", () => {
    // 2×2 块：一个不透明红 + 三个透明黑 → 颜色应是纯红（按 alpha 加权），alpha 为平均 64
    const image = rgba(4, 2, (x, y) => (x === 0 && y === 0 ? [255, 0, 0, 255] : x < 2 ? [0, 0, 0, 0] : [0, 0, 255, 255]));
    const out = downsample(image, 2);
    expect(out.width).toBe(2);
    expect(out.height).toBe(1);
    expect(pixel(out, 0, 0)).toEqual([255, 0, 0, 64]);
    expect(pixel(out, 1, 0)).toEqual([0, 0, 255, 255]);
    // 全透明块退回普通平均
    const clear = downsample(rgba(2, 2, (x) => [x * 100, 0, 0, 0]), 2);
    expect(pixel(clear, 0, 0)).toEqual([50, 0, 0, 0]);
    expect(downsample(image, 1)).toBe(image);
    expect(() => downsample(image, 3)).toThrow("整除");
    expect(() => downsample(image, 0.5)).toThrow("整数");
  });

  test("padEdges: transparent texels next to opaque ones take the neighbours' colour, alpha untouched, passes grow outward", () => {
    const image = rgba(4, 1, (x) => (x === 0 ? [0, 200, 0, 255] : [0, 0, 0, 0]));
    const one = padEdges(image, 1);
    expect(pixel(one, 1, 0)).toEqual([0, 200, 0, 0]);
    expect(pixel(one, 2, 0)).toEqual([0, 0, 0, 0]);
    const two = padEdges(image, 2);
    expect(pixel(two, 2, 0)).toEqual([0, 200, 0, 0]);
    expect(pixel(two, 3, 0)).toEqual([0, 0, 0, 0]);
    expect(padEdges(image, 0)).toBe(image);
    expect(pixel(padEdges(image, 8), 3, 0)).toEqual([0, 200, 0, 0]); // 提前收敛也不会越界
    expect(image.data[4]).toBe(0); // 输入不被改动
  });

  test("bakeRgba composes the pipeline deterministically and alphaStats counts opaque texels", () => {
    const diffuse = rgba(4, 4, (x, y) => [x < 2 ? 220 : 0, 120, 30, y < 2 ? 255 : 0]);
    const alpha = rgba(4, 4, (x) => [x < 2 ? 255 : 0, 0, 0, 255]);
    const baked = bakeRgba({ diffuse, alpha, size: 2, pad: 1 });
    expect(baked.width).toBe(2);
    expect(pixel(baked, 0, 0)).toEqual([220, 120, 30, 255]);
    expect(pixel(baked, 1, 0)[3]).toBe(0);
    expect(pixel(baked, 1, 0).slice(0, 3)).toEqual([220, 120, 30]); // 外扩把颜色带进透明列
    expect(bakeRgba({ diffuse, alpha, size: 2, pad: 1 })).toEqual(baked);
    expect(alphaStats(baked)).toEqual({ opaque: 2, transparent: 2, opaqueRatio: 0.5 });
    expect(() => bakeRgba({ diffuse, size: 3 })).toThrow("整除");
    expect(bakeRgba({ diffuse, size: 8, pad: 0 }).width).toBe(4); // size 大于原图 = 不缩放
  });
});
