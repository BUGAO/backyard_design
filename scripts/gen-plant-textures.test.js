import { describe, expect, test } from "vitest";

import {
  DEFAULT_OUT_DIR,
  KEY_ENV,
  PROVIDERS,
  SUBJECTS,
  backgroundMask,
  backgroundRatio,
  borderReference,
  isBackgroundLike,
  isNearWhite,
  keyOutBackground,
  outputName,
  parseArgs,
  pollinationsUrl,
  promptFor
} from "./gen-plant-textures.mjs";
import { PAINTERS } from "../src/features/design-workbench/scene/plants/painters/index.js";

// 合成一张 w×h 的 RGBA 图：fill(x, y) → [r, g, b]
function image(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = fill(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return data;
}

describe("gen-plant-textures：提示词与参数", () => {
  test("每个画笔键都有主体描述，提示词以白底 / 无文字收尾；未知键退回通用描述", () => {
    for (const key of Object.keys(PAINTERS)) expect(SUBJECTS[key], key).toBeTruthy();
    expect(promptFor("peony-bomb")).toMatch(/peony.*pure white background.*no watermark/);
    expect(promptFor("nope-key")).toMatch(/nope key.*pure white background/);
    expect(promptFor("mophead", "custom prompt")).toBe("custom prompt");
  });

  test("输出文件名与画笔键 / tint 对应，与 foliage 的覆盖文件名约定一致", () => {
    expect(outputName("peony-bomb", false)).toBe("peony-bomb.png");
    expect(outputName("peony-bomb", true)).toBe("peony-bomb.tint.png");
  });

  test("parseArgs：缺省 pollinations / 512 / 目录；非法供应商与尺寸报错；--from 只处理一个键", () => {
    const options = parseArgs(["peony-bomb", "mophead", "--seed", "3", "--tint"]);
    expect(options).toMatchObject({ keys: ["peony-bomb", "mophead"], provider: "pollinations", seed: 3, size: 512, tint: true, out: DEFAULT_OUT_DIR });
    expect(() => parseArgs(["a", "--provider", "midjourney"])).toThrow(/provider/);
    expect(() => parseArgs(["a", "--size", "10"])).toThrow(/size/);
    expect(() => parseArgs(["a", "b", "--from", "x.png"])).toThrow(/--from/);
    expect(() => parseArgs(["a", "--bogus"])).toThrow(/未知选项/);
    expect(PROVIDERS).toEqual(["pollinations", "openai", "gemini"]);
    expect(KEY_ENV).toEqual({ openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY" });
  });

  test("Pollinations URL 编码提示词并带尺寸 / 种子 / 去标参数", () => {
    const url = pollinationsUrl("a b, c", { seed: 9, size: 256 });
    expect(url.startsWith("https://image.pollinations.ai/prompt/a%20b%2C%20c?")).toBe(true);
    expect(url).toContain("width=256");
    expect(url).toContain("seed=9");
    expect(url).toContain("nologo=true");
  });
});

describe("gen-plant-textures：白底抠图", () => {
  test("背景判定：纯白 / 暖灰底是背景，浅粉 / 浅黄花瓣与深色不是；参考色取边框中位数", () => {
    expect(isNearWhite(255, 255, 255)).toBe(true);
    expect(isNearWhite(240, 238, 236)).toBe(true);
    expect(isNearWhite(250, 215, 225)).toBe(false);
    expect(isNearWhite(255, 250, 210)).toBe(false);
    expect(isNearWhite(120, 160, 80)).toBe(false);
    // 生成图常见的 200–230 暖灰底：按参考色判定
    const reference = [205, 198, 190];
    expect(isBackgroundLike(210, 203, 195, reference)).toBe(true);
    expect(isBackgroundLike(236, 190, 200, reference)).toBe(false); // 浅粉花瓣：饱和度 46 > 32
    expect(isBackgroundLike(120, 160, 80, reference)).toBe(false);
    expect(isBackgroundLike(140, 138, 135, reference)).toBe(false); // 太暗（min < 150）
    const data = image(6, 6, (x, y) => (x === 0 || y === 0 || x === 5 || y === 5 ? [200, 195, 190] : [90, 150, 70]));
    expect(borderReference(data, 6, 6, 0)).toEqual([200, 195, 190]);
  });

  test("洪泛蒙版只抠与边界相连的白：花心里的白色不被抠掉", () => {
    // 10×10：中央 6×6 绿色方块，方块正中 2×2 是白色（白色花心）
    const width = 10;
    const height = 10;
    const data = image(width, height, (x, y) => {
      const inside = x >= 2 && x < 8 && y >= 2 && y < 8;
      const core = x >= 4 && x < 6 && y >= 4 && y < 6;
      if (!inside) return [255, 255, 255];
      return core ? [255, 255, 255] : [90, 150, 70];
    });
    const mask = backgroundMask(data, width, height, { reference: [255, 255, 255] });
    expect(mask[0]).toBe(1);
    expect(mask[4 * width + 4]).toBe(0);
    expect(mask[3 * width + 3]).toBe(0);
    expect(backgroundRatio(mask)).toBeCloseTo((100 - 36) / 100);

    const { data: out } = keyOutBackground(data, width, height, { reference: [255, 255, 255] });
    expect(out[3]).toBe(0);
    expect(out[(4 * width + 4) * 4 + 3]).toBe(255);
    // 紧邻背景的绿色边缘像素保留（绿色离白很远 → alpha 仍是 255）
    expect(out[(2 * width + 2) * 4 + 3]).toBe(255);
    // 内部像素不动
    expect(out[(3 * width + 3) * 4 + 3]).toBe(255);
  });

  test("边缘的近白抗锯齿像素被羽化，不留白圈；暖灰底按边框参考色抠", () => {
    const width = 6;
    const height = 3;
    // 一行：灰底 灰底 浅粉边缘 绿 绿 灰底（底色 205/198/190）
    const data = image(width, height, (x) => {
      if (x === 2) return [236, 186, 196];
      if (x === 3 || x === 4) return [90, 150, 70];
      return [205, 198, 190];
    });
    const { data: out, reference } = keyOutBackground(data, width, height);
    expect(reference).toEqual([205, 198, 190]);
    const alphaAt = (x) => out[(1 * width + x) * 4 + 3];
    expect(alphaAt(0)).toBe(0);
    expect(alphaAt(2)).toBeLessThan(255);
    expect(alphaAt(2)).toBeGreaterThanOrEqual(Math.round(255 * 0.35));
    expect(alphaAt(3)).toBe(255);
  });
});
