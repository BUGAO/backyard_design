import { describe, expect, test } from "vitest";

import { clampPlantPosition, groundYAt, structureBaseY, templateBounds, withNormalizedState } from "./geometry.js";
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
});
