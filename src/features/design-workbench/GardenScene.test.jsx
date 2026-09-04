import { describe, expect, test } from "vitest";

import {
  BED_SLAB_HEIGHT,
  clampPlantPosition,
  clampTemplateItemPosition,
  groundYAt,
  nextTemplateDropPoint,
  roundTo,
  specimenFootprint,
  structureBaseY,
  surfaceYAt,
  templateBounds,
  withNormalizedState
} from "./geometry.js";
import { createBuiltinTemplate, createDefaultState } from "./fixtures.js";

const presetTemplate = createBuiltinTemplate();
const customTemplate = { id: "custom-1", widthM: 8, depthM: 6, plantableAreas: [], exclusionAreas: [] };

describe("数据驱动地形几何", () => {
  test("台地范围内地面抬升到标高，范围外与无台地花园均为平地", () => {
    const terrace = presetTemplate.terraces[0];
    expect(groundYAt(presetTemplate, 0, -1.8)).toBeCloseTo(terrace.elevation);
    expect(groundYAt(presetTemplate, 0, 3.2)).toBe(0);
    expect(groundYAt(presetTemplate, 99, -1.8)).toBe(0);
    expect(groundYAt(customTemplate, 0, -1.8)).toBe(0);
  });

  test("surfaceYAt：床里站在 9cm 板面上（台地上的床 = 标高 + 板厚），床外等于地面，圆形床按半径判定", () => {
    const terrace = presetTemplate.terraces[0];
    // 挡土墙沿种植带（草坪上）：板面 0.09；西侧向阳花床（台地上）：0.82 + 0.09
    expect(surfaceYAt(presetTemplate, 0, 1.15)).toBeCloseTo(BED_SLAB_HEIGHT);
    expect(surfaceYAt(presetTemplate, -3.9, -0.55)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    // 床外：草坪 0、台地标高、绣球所在的台地空地也不抬
    expect(surfaceYAt(presetTemplate, 0, 3.2)).toBe(0);
    expect(surfaceYAt(presetTemplate, 0, -3.0)).toBeCloseTo(terrace.elevation);
    expect(surfaceYAt(presetTemplate, -1.3, -1.15)).toBeCloseTo(terrace.elevation);
    // 圆形床：半径内抬升、半径外不抬；跨台地边缘的床以床中心的地面为准
    const circleTemplate = { ...customTemplate, plantableAreas: [{ id: "round", shape: "circle", x: 1, z: 1, radius: 0.8 }] };
    expect(surfaceYAt(circleTemplate, 1.5, 1.5)).toBeCloseTo(BED_SLAB_HEIGHT);
    expect(surfaceYAt(circleTemplate, 1.8, 1.8)).toBe(0);
    const straddling = { ...presetTemplate, plantableAreas: [{ id: "edge", shape: "rectangle", x: 3, z: 0.1, width: 2, depth: 1 }] };
    expect(surfaceYAt(straddling, 3, 0.5)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(surfaceYAt(straddling, 3, -0.3)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(surfaceYAt(customTemplate, 0, 0)).toBe(0);
  });

  test("上层台地标高不低于挡土墙顶（数据保证不穿模）", () => {
    const terrace = presetTemplate.terraces[0];
    const wall = presetTemplate.structures.find((structure) => structure.kind === "retaining-wall");
    expect(terrace.elevation).toBeGreaterThanOrEqual(wall.height);
  });

  test("结构基座落在所处地形上：台阶起步在下层草坪，栅栏立在台地上", () => {
    const stairs = presetTemplate.structures.find((structure) => structure.kind === "stairs");
    const fence = presetTemplate.structures.find((structure) => structure.kind === "fence");
    const terrace = presetTemplate.terraces[0];
    expect(structureBaseY(presetTemplate, stairs)).toBe(0);
    expect(structureBaseY(presetTemplate, fence)).toBeCloseTo(terrace.elevation);
  });

  test("台阶顶端与台地标高一致，楼梯不再悬空或穿入台地", () => {
    const stairs = presetTemplate.structures.find((structure) => structure.kind === "stairs");
    const terrace = presetTemplate.terraces[0];
    expect(structureBaseY(presetTemplate, stairs) + stairs.height).toBeCloseTo(terrace.elevation);
  });

  test("坐标限制随模板尺寸变化", () => {
    const presetClamp = clampPlantPosition(presetTemplate, 99, 99);
    const presetBounds = templateBounds(presetTemplate);
    expect(presetClamp.x).toBe(presetBounds.maxX);
    const customClamp = clampPlantPosition(customTemplate, 99, -99);
    const bounds = templateBounds(customTemplate);
    expect(customClamp.x).toBe(bounds.maxX);
    expect(customClamp.z).toBe(bounds.minZ);
  });

  test("保留默认设计的手工单株坐标，并把遗留自定义植物迁移为可放置选择", () => {
    const state = withNormalizedState(presetTemplate, createDefaultState());
    const rose = state.plants.find((plant) => plant.plantId === "rose");
    const perennial = state.plants.find((plant) => plant.plantId === "perennial");

    expect(rose.count).toBe(4);
    expect(rose.specimens).toHaveLength(4);
    expect(rose.specimens.every((specimen) => specimen.x < -3)).toBe(true);
    expect(perennial.specimens).toHaveLength(18);
    expect(perennial.specimens.every((specimen) => Math.abs(specimen.x) >= 1)).toBe(true);

    const maple = state.plants.find((plant) => plant.plantId === "custom-maple");
    expect(maple).toBeTruthy();
    expect(maple.specimens).toHaveLength(1);
  });

  test("nextTemplateDropPoint：连续添加同种结构不叠在同一点，且避开既有模板项中心", () => {
    const footprint = { width: 2.4, depth: 1.8 };
    let template = createBuiltinTemplate();
    const points = [];
    for (let index = 0; index < 3; index += 1) {
      const point = nextTemplateDropPoint(template, { x: 0, z: 0 }, footprint);
      points.push(point);
      template = { ...template, structures: [...template.structures, { id: `p${index}`, kind: "platform", ...point, ...footprint }] };
    }
    const spacing = 1.2; // max(2.4 / 2, 1)
    const occupied = [...presetTemplate.structures, ...presetTemplate.terraces, ...presetTemplate.plantableAreas, ...presetTemplate.exclusionAreas];
    for (const point of points) {
      for (const item of occupied) {
        expect(Math.hypot(item.x - point.x, item.z - point.z)).toBeGreaterThanOrEqual(spacing - 1e-6);
      }
    }
    expect(Math.hypot(points[0].x - points[1].x, points[0].z - points[1].z)).toBeGreaterThanOrEqual(spacing - 1e-6);
    expect(Math.hypot(points[1].x - points[2].x, points[1].z - points[2].z)).toBeGreaterThanOrEqual(spacing - 1e-6);
    // 空花园：锚点本身就空着
    expect(nextTemplateDropPoint(customTemplate, { x: 0, z: -1.5 }, { width: 4, depth: 2.5 })).toEqual({ x: 0, z: -1.5 });
  });

  test("模板项坐标可出界 0.2m 并按 0.05 取整；单株足迹有下限", () => {
    const bounds = templateBounds(presetTemplate);
    expect(clampTemplateItemPosition(presetTemplate, 99, -99)).toEqual({ x: bounds.maxX + 0.2, z: bounds.minZ - 0.2 });
    expect(roundTo(1.234)).toBe(1.25);
    expect(roundTo(2.675, 0.01)).toBe(2.68);
    expect(specimenFootprint({ matureSpreadM: 1.2, matureHeightM: 1.5 })).toEqual({ radius: 0.6, height: 1.5 });
    expect(specimenFootprint({ matureSpreadM: 0.2, matureHeightM: 0.1 })).toEqual({ radius: 0.25, height: 0.4 });
    expect(specimenFootprint(undefined)).toEqual({ radius: 0.25, height: 0.5 });
  });
});
