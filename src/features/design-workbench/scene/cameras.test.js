import { describe, expect, test } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { NO_INSETS, PLAN_CAMERA_HEIGHT, cameraPresetsFor, cameraSnapshot, planFit } from "./cameras.jsx";

const template = createBuiltinTemplate(); // 12.8 × 8.6
const desktop = { width: 1440, height: 1000 };
// 设计文档 A3：左栏 360+14+14、右栏 400+14+14、顶 110、底 64
const bothPanels = { left: 388, right: 428, top: 110, bottom: 64 };

describe("planFit：按自由矩形拟合", () => {
  test("两栏都打开（1440×1000）：zoom≈42.16，注视点偏向右下让花园落在自由区中心", () => {
    const fit = planFit({ template, size: desktop, insets: bothPanels });
    // freeW = 624, freeH = 826 → min(624/14.8, 826/10.6)
    expect(fit.zoom).toBe(42.16);
    expect(fit.target[0]).toBeCloseTo(20 / 42.16, 3);
    expect(fit.target[1]).toBe(0);
    expect(fit.target[2]).toBeCloseTo(-23 / 42.16, 3);
    // 花园投影 540×363px 完整落在自由矩形里
    expect(12.8 * fit.zoom).toBeLessThanOrEqual(624);
    expect(8.6 * fit.zoom).toBeLessThanOrEqual(826);
  });

  test("左栏收成图标栏 → zoom≈63；两栏都收起 → 受高度限制≈77.9", () => {
    const iconBar = planFit({ template, size: desktop, insets: { left: 76, right: 428, top: 110, bottom: 64 } });
    expect(iconBar.zoom).toBeCloseTo(936 / 14.8, 1);
    const wide = planFit({ template, size: desktop, insets: { left: 76, right: 0, top: 110, bottom: 64 } });
    expect(wide.zoom).toBeCloseTo(826 / 10.6, 1);
  });

  test("自由矩形不足 240px 时忽略 insets，按整幅画布拟合（移动端兜底）", () => {
    const mobile = { width: 390, height: 900 };
    const squeezed = planFit({ template, size: mobile, insets: { left: 200, right: 0, top: 110, bottom: 64 } });
    expect(squeezed).toEqual(planFit({ template, size: mobile, insets: NO_INSETS }));
    expect(squeezed.target).toEqual([0, 0, 0]);
    expect(squeezed.zoom).toBeCloseTo(390 / 14.8, 1);
  });

  test("无 insets 时居中；无模板时按默认 12.8×8.6；零尺寸画布不产生 NaN", () => {
    const centered = planFit({ template, size: desktop });
    expect(centered.target).toEqual([0, 0, 0]);
    expect(centered.zoom).toBeCloseTo(1000 / 10.6, 1);
    expect(planFit({ template: null, size: desktop })).toEqual(centered);
    const empty = planFit({ template, size: { width: 0, height: 0 } });
    expect(Number.isFinite(empty.zoom)).toBe(true);
    expect(empty.target.every(Number.isFinite)).toBe(true);
  });
});

describe("cameraPresetsFor：透视预设不变", () => {
  test("内置模板（12.8×8.6）的三个预设与拆分前一致", () => {
    const size = 12.8;
    expect(cameraPresetsFor(template)).toEqual({
      orbit: { position: [size * 0.6, size * 0.5, size * 0.75], target: [0, 0.55, 0] },
      front: { position: [0, size * 0.27, size * 0.85], target: [0, 0.6, -size * 0.12] },
      top: { position: [0, size * 1.25, 0.02], target: [0, 0, 0] }
    });
  });

  test("小花园按 8m 下限取景", () => {
    const presets = cameraPresetsFor({ widthM: 4, depthM: 3 });
    expect(presets.orbit.position).toEqual([8 * 0.6, 8 * 0.5, 8 * 0.75]);
    expect(presets.top.position[1]).toBe(10);
  });
});

describe("cameraSnapshot：写进 data-camera 的相机快照", () => {
  test("正交相机：kind / zoom / target / position 四舍五入到毫米", () => {
    const camera = { isOrthographicCamera: true, zoom: 42.16449, position: { x: 0.4744, y: PLAN_CAMERA_HEIGHT, z: -0.54554 } };
    expect(cameraSnapshot(camera, [0.4744, 0, -0.54554])).toEqual({
      kind: "orthographic",
      zoom: 42.164,
      target: [0.474, 0, -0.546],
      position: [0.474, 60, -0.546]
    });
  });

  test("透视相机：kind=perspective，缺 zoom 时记 1", () => {
    const camera = { isPerspectiveCamera: true, position: { x: 7.68, y: 6.4, z: 9.6 } };
    expect(cameraSnapshot(camera, [0, 0.55, 0])).toEqual({
      kind: "perspective",
      zoom: 1,
      target: [0, 0.55, 0],
      position: [7.68, 6.4, 9.6]
    });
  });
});
