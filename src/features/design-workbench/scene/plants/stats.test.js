import { describe, expect, test } from "vitest";

import { livePartCount, plantStats, registerPart } from "./stats.js";

describe("stats.js：window.__garden.stats() 的数据源", () => {
  test("没有部件、没有渲染器时全零", () => {
    expect(plantStats(undefined)).toEqual({ instances: 0, parts: 0, textures: { count: 0, bytes: 0 }, programs: 0 });
  });

  test("活着的部件按 count 汇总实例数，注销后归零；programs 读 gl.info.programs", () => {
    const first = registerPart({ count: 5 });
    const second = registerPart({ count: 7 });
    expect(livePartCount()).toBe(2);
    const stats = plantStats({ info: { programs: [{}, {}, {}] } });
    expect(stats.instances).toBe(12);
    expect(stats.parts).toBe(2);
    expect(stats.programs).toBe(3);
    expect(stats.textures).toEqual({ count: expect.any(Number), bytes: expect.any(Number) });
    first();
    expect(plantStats(null).instances).toBe(7);
    second();
    second();
    expect(livePartCount()).toBe(0);
    expect(plantStats({ info: {} }).programs).toBe(0);
  });
});
