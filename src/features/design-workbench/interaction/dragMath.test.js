import { describe, expect, test } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { SURFACE_Y, plantCenter, withNormalizedState } from "../geometry.js";
import { ndcOf, orbitCamera } from "./cameras.testkit.js";
import { rayFromCamera } from "./cameraRay.js";
import {
  applyGrabOffset,
  computeGrabOffset,
  dragTargetBaseY,
  dragTargetCenter,
  nextDropPoint,
  roundTo
} from "./dragMath.js";
import { groundHitAlongRay } from "./pointerToGround.js";

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const plantsById = { hydrangea: { spacingM: 1.25, matureHeightM: 1.2, matureSpreadM: 1.2 } };
const terrace = template.terraces[0];

describe("拖拽数学", () => {
  test("抓取偏移往返", () => {
    const offset = computeGrabOffset({ x: 1, z: -2 }, { x: 0.4, z: -2.5, y: 0 });
    expect(offset).toEqual({ dx: 0.6, dz: 0.5 });
    expect(applyGrabOffset({ x: 3, z: 3, y: 0.82 }, offset)).toEqual({ x: 3.6, z: 3.5, y: 0.82 });
    expect(computeGrabOffset(null, null)).toEqual({ dx: 0, dz: 0 });
  });

  test("抓花头不跳心：抓取高度让花头始终留在指针射线上，跨标高也成立", () => {
    const camera = orbitCamera(template);
    const grabHeight = 1.2;
    const center0 = { x: -0.7, z: -1.65 };
    const baseY = terrace.elevation;
    const head0 = [center0.x, baseY + grabHeight, center0.z];

    const ndc0 = ndcOf(camera, head0);
    const ray0 = rayFromCamera(camera, ndc0);
    const hit0 = groundHitAlongRay(template, ray0.origin, ray0.direction, { grabHeight });
    expect(hit0.y).toBe(baseY);
    const offset = computeGrabOffset(center0, hit0);
    expect(Math.hypot(offset.dx, offset.dz)).toBeLessThan(1e-3);

    // 同一台地上平移 ~100px
    const ndc1 = { x: ndc0.x + 0.15, y: ndc0.y - 0.1 };
    const ray1 = rayFromCamera(camera, ndc1);
    const hit1 = groundHitAlongRay(template, ray1.origin, ray1.direction, { grabHeight });
    const center1 = applyGrabOffset(hit1, offset);
    const head1 = ndcOf(camera, [center1.x, hit1.y + grabHeight, center1.z]);
    expect(Math.abs(head1.x - ndc1.x)).toBeLessThan(2e-3);
    expect(Math.abs(head1.y - ndc1.y)).toBeLessThan(2e-3);

    // 跨标高：指针指向草坪上 1.2m 高处
    const ndc2 = ndcOf(camera, [2, grabHeight, 3]);
    const ray2 = rayFromCamera(camera, ndc2);
    const hit2 = groundHitAlongRay(template, ray2.origin, ray2.direction, { grabHeight });
    expect(hit2.y).toBe(0);
    const center2 = applyGrabOffset(hit2, offset);
    expect(Math.abs(center2.x - 2)).toBeLessThan(1e-3);
    expect(Math.abs(center2.z - 3)).toBeLessThan(1e-3);
    const head2 = ndcOf(camera, [center2.x, hit2.y + grabHeight, center2.z]);
    expect(Math.abs(head2.x - ndc2.x)).toBeLessThan(2e-3);
    expect(Math.abs(head2.y - ndc2.y)).toBeLessThan(2e-3);
  });

  test("dragTargetCenter / dragTargetBaseY：单株、整组、结构、台地", () => {
    const hydrangea = state.plants.find((plant) => plant.plantId === "hydrangea");
    const single = dragTargetCenter(state, template, { kind: "plant", id: "hydrangea", index: 1, scope: "single" }, plantsById);
    expect(single).toEqual({ x: hydrangea.specimens[1].x, z: hydrangea.specimens[1].z });
    const cluster = dragTargetCenter(state, template, { kind: "plant", id: "hydrangea", index: 1, scope: "cluster" }, plantsById);
    const [cx, cz] = plantCenter(hydrangea);
    expect(cluster).toEqual({ x: cx, z: cz });
    expect(dragTargetBaseY(template, { kind: "plant", id: "hydrangea", index: 1, scope: "single" }, single)).toBe(terrace.elevation);

    const stairs = template.structures.find((structure) => structure.kind === "stairs");
    expect(dragTargetCenter(state, template, { kind: "structure", id: stairs.id })).toEqual({ x: stairs.x, z: stairs.z });
    expect(dragTargetBaseY(template, { kind: "structure", id: stairs.id }, { x: stairs.x, z: stairs.z })).toBe(0);
    const fence = template.structures.find((structure) => structure.kind === "fence");
    expect(dragTargetBaseY(template, { kind: "structure", id: fence.id }, { x: fence.x, z: fence.z })).toBe(terrace.elevation);

    expect(dragTargetCenter(state, template, { kind: "terrace", id: terrace.id })).toEqual({ x: terrace.x, z: terrace.z });
    expect(dragTargetBaseY(template, { kind: "terrace", id: terrace.id }, { x: terrace.x, z: terrace.z })).toBe(0);

    expect(dragTargetCenter(state, template, { kind: "structure", id: "missing" })).toBeNull();
    expect(dragTargetCenter(state, template, { kind: "plant", id: "missing", index: 0 })).toBeNull();
  });

  test("dragTargetCenter / dragTargetBaseY：多边形顶点 = 该顶点绝对坐标，插入手柄 = 边中点 at，基座 = 区域顶面", () => {
    const vertex = { kind: "vertex", areaKind: "surface", id: "stair-path", index: 0 };
    // 锚点 + 偏移带浮点尾巴（0.65 + (−1.15)）
    const first = dragTargetCenter(state, template, vertex);
    expect(first.x).toBeCloseTo(-0.95, 9);
    expect(first.z).toBeCloseTo(-0.5, 9);
    const fourth = dragTargetCenter(state, template, { ...vertex, index: 3 });
    expect(fourth.x).toBeCloseTo(0.75, 9);
    expect(fourth.z).toBeCloseTo(1.8, 9);
    expect(dragTargetCenter(state, template, { ...vertex, index: 1, insert: true, at: { x: 0, z: -0.5 } })).toEqual({ x: 0, z: -0.5 });
    expect(dragTargetCenter(state, template, { ...vertex, index: 9 })).toBeNull();
    expect(dragTargetCenter(state, template, { kind: "vertex", areaKind: "area", id: "sunny-west-bed", index: 0 })).toBeNull();
    expect(dragTargetBaseY(template, vertex, { x: -0.95, z: -0.5 })).toBeCloseTo(SURFACE_Y);
    expect(dragTargetBaseY(template, { ...vertex, id: "missing" }, { x: 0, z: -2 })).toBeCloseTo(terrace.elevation);
  });

  test("roundTo：0.05 取整且无浮点尾巴", () => {
    expect(roundTo(1.234, 0.05)).toBe(1.25);
    expect(roundTo(-0.026)).toBe(-0.05);
    expect(roundTo(0.1 + 0.2, 0.05)).toBe(0.3);
    expect(roundTo(2.675, 0.01)).toBe(2.68);
  });

  test("nextDropPoint：连续三次添加同一床位的簇不重叠", () => {
    const profile = { spacingM: 1 };
    let current = { ...state, plants: [] };
    const points = [];
    for (let index = 0; index < 3; index += 1) {
      const point = nextDropPoint(template, current, profile);
      points.push(point);
      current = {
        ...current,
        plants: [...current.plants, { plantId: `p${index}`, x: point.x, z: point.z, count: 1, enabled: true, specimens: [] }]
      };
    }
    const bed = template.plantableAreas[0];
    expect(points[0]).toEqual({ x: bed.x, z: bed.z });
    for (let a = 0; a < points.length; a += 1) {
      for (let b = a + 1; b < points.length; b += 1) {
        expect(Math.hypot(points[a].x - points[b].x, points[a].z - points[b].z)).toBeGreaterThanOrEqual(1 - 1e-6);
      }
    }
    // 关闭的簇不占位
    const disabled = { ...state, plants: [{ plantId: "off", x: bed.x, z: bed.z, count: 1, enabled: false, specimens: [] }] };
    expect(nextDropPoint(template, disabled, profile)).toEqual({ x: bed.x, z: bed.z });
  });
});
