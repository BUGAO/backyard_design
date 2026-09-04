import { describe, expect, test } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { groundYAt } from "../geometry.js";
import { ndcOf, orbitCamera, orthoTopCamera } from "./cameras.testkit.js";
import { rayFromCamera } from "./cameraRay.js";
import {
  clientToNdc,
  defaultMaxDistance,
  groundElevations,
  groundHitAlongRay,
  intersectRayBox,
  terraceBox
} from "./pointerToGround.js";

const template = createBuiltinTemplate();
const terrace = template.terraces[0]; // z ∈ [-4.305, 0.145], elevation 0.82

function hitFromCamera(camera, ndc, options) {
  const ray = rayFromCamera(camera, ndc);
  return groundHitAlongRay(template, ray.origin, ray.direction, options);
}

describe("指针射线 ∩ 分段地面（解析求解）", () => {
  test("1. 垂直射线落草坪", () => {
    const hit = groundHitAlongRay(template, [3, 10, 3], [0, -1, 0]);
    expect(hit).toMatchObject({ x: 3, z: 3, y: 0, surface: "top" });
    expect(hit.t).toBeCloseTo(10);
  });

  test("2. 垂直射线落台地顶面", () => {
    const hit = groundHitAlongRay(template, [0, 10, -1.8], [0, -1, 0]);
    expect(hit).toMatchObject({ x: 0, z: -1.8, y: terrace.elevation, surface: "top" });
  });

  test("3. 斜视相机跨台地边缘往返：台地点与草坪点都回到原处（A1 / T1 / C 的根因修复）", () => {
    const camera = orbitCamera(template);
    for (const point of [
      [0.5, terrace.elevation, -1.0],
      [2, 0, 3],
      [-3, terrace.elevation, -0.5],
      [4, 0, 1.5]
    ]) {
      const hit = hitFromCamera(camera, ndcOf(camera, point));
      expect(hit).not.toBeNull();
      expect(hit.surface).toBe("top");
      expect(Math.abs(hit.x - point[0])).toBeLessThan(1e-3);
      expect(Math.abs(hit.z - point[2])).toBeLessThan(1e-3);
      expect(hit.y).toBe(point[1]);
    }
  });

  test("4. y=0 交点落在台地正下方被否决，侧面兜底返回墙顶边缘点", () => {
    const length = Math.hypot(0.2, 1);
    const hit = groundHitAlongRay(template, [0, 0.5, 2], [0, -0.2 / length, -1 / length]);
    expect(hit.surface).toBe("wall");
    expect(hit.terraceId).toBe(terrace.id);
    expect(hit.z).toBeCloseTo(0.145, 6);
    expect(hit.x).toBeCloseTo(0, 6);
    expect(hit.y).toBe(terrace.elevation);
  });

  test("5. 侧面兜底连续：沿屏幕竖直扫过台地南缘，相邻落点位移 < 0.1m", () => {
    const camera = orbitCamera(template);
    const edgeX = 0.5;
    const top = ndcOf(camera, [edgeX, terrace.elevation, -0.4]);
    const bottom = ndcOf(camera, [edgeX, 0, 1.6]);
    const steps = 300;
    let previous = null;
    const surfaces = new Set();
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps;
      const ndc = { x: top.x + (bottom.x - top.x) * t, y: top.y + (bottom.y - top.y) * t };
      const hit = hitFromCamera(camera, ndc);
      expect(hit).not.toBeNull();
      surfaces.add(hit.surface);
      if (previous) {
        expect(Math.hypot(hit.x - previous.x, hit.z - previous.z)).toBeLessThan(0.1);
      }
      previous = hit;
    }
    expect(surfaces.has("wall")).toBe(true);
    expect(surfaces.has("top")).toBe(true);
  });

  test("6. excludeTerraceId：拖台地时在「没有这块台地」的地形上求解", () => {
    const hit = groundHitAlongRay(template, [0, 10, -1.8], [0, -1, 0], { excludeTerraceId: terrace.id });
    expect(hit).toMatchObject({ x: 0, z: -1.8, y: 0, surface: "top" });
    expect(groundElevations(template)).toEqual([0, terrace.elevation]);
    expect(groundElevations(template, { excludeTerraceId: terrace.id })).toEqual([0]);
  });

  test("7. 正交俯视相机：台地内 0.82、外 0，永不返回 wall，且默认距离上限容得下 t≈60", () => {
    const camera = orthoTopCamera();
    const ray = rayFromCamera(camera, { x: 0, y: 0 });
    expect(ray.direction[1]).toBeCloseTo(-1, 6);
    expect(defaultMaxDistance(template)).toBeGreaterThanOrEqual(100);

    const onTerrace = hitFromCamera(camera, ndcOf(camera, [0.5, terrace.elevation, -1.8]));
    expect(onTerrace).toMatchObject({ y: terrace.elevation, surface: "top" });
    expect(onTerrace.x).toBeCloseTo(0.5, 4);
    expect(onTerrace.z).toBeCloseTo(-1.8, 4);
    expect(onTerrace.t).toBeGreaterThan(50);

    const onLawn = hitFromCamera(camera, ndcOf(camera, [2, 0, 3]));
    expect(onLawn).toMatchObject({ y: 0, surface: "top" });
    expect(onLawn.x).toBeCloseTo(2, 4);
    expect(onLawn.z).toBeCloseTo(3, 4);

    const top = ndcOf(camera, [0.5, 0, -0.4]);
    const bottom = ndcOf(camera, [0.5, 0, 1.6]);
    for (let index = 0; index <= 200; index += 1) {
      const t = index / 200;
      const hit = hitFromCamera(camera, { x: top.x, y: top.y + (bottom.y - top.y) * t });
      expect(hit.surface).toBe("top");
    }
  });

  test("8. 射线朝天 / 平行地面 / 超出 maxDistance → null", () => {
    expect(groundHitAlongRay(template, [0, 1, 0], [0, 1, 0])).toBeNull();
    expect(groundHitAlongRay(template, [0, 0.5, 5], [1, 0, 0])).toBeNull();
    const length = Math.hypot(1, 0.05);
    expect(groundHitAlongRay(template, [0, 2, 30], [0, -0.05 / length, -1 / length], { maxDistance: 5 })).toBeNull();
    expect(groundHitAlongRay(template, [0, 2, 30], [0, -0.05 / length, -1 / length], { maxDistance: 200 })).not.toBeNull();
  });

  test("9. 台地重叠：返回 groundYAt 的值（后者优先）", () => {
    const overlapping = {
      ...template,
      terraces: [
        { id: "big", x: 0, z: 0, width: 4, depth: 4, elevation: 1.0 },
        { id: "small", x: 0, z: 0, width: 2, depth: 2, elevation: 0.5 }
      ]
    };
    const inner = groundHitAlongRay(overlapping, [0, 10, 0], [0, -1, 0]);
    expect(inner.y).toBe(groundYAt(overlapping, 0, 0));
    expect(inner.y).toBe(0.5);
    const outer = groundHitAlongRay(overlapping, [1.5, 10, 1.5], [0, -1, 0]);
    expect(outer.y).toBe(1.0);
  });

  test("10. clientToNdc：像素 → NDC", () => {
    const rect = { left: 100, top: 50, width: 800, height: 600 };
    expect(clientToNdc(100, 50, rect)).toEqual({ x: -1, y: 1 });
    expect(clientToNdc(500, 350, rect)).toEqual({ x: 0, y: 0 });
    expect(clientToNdc(900, 650, rect)).toEqual({ x: 1, y: -1 });
  });

  test("11. intersectRayBox：进入面法线与擦边", () => {
    const box = terraceBox(terrace);
    expect(box).toMatchObject({ minY: 0, maxY: terrace.elevation });
    const fromWest = intersectRayBox([-10, 0.4, -2], [1, 0, 0], box);
    expect(fromWest.normal).toEqual([-1, 0, 0]);
    expect(fromWest.t).toBeCloseTo(10 - terrace.width / 2);
    const fromAbove = intersectRayBox([0, 5, -2], [0, -1, 0], box);
    expect(fromAbove.normal).toEqual([0, 1, 0]);
    expect(fromAbove.point[1]).toBeCloseTo(terrace.elevation);
    expect(intersectRayBox([0, 5, 2], [0, -1, 0], box)).toBeNull();
    expect(intersectRayBox([0, 0.4, -2], [1, 0, 0], box)).toBeNull(); // 起点在盒内，没有进入面
    expect(intersectRayBox([0, 5, -2], [0, 1, 0], box)).toBeNull(); // 盒子在射线背后
  });
});
