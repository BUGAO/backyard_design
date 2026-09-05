import * as THREE from "three";
import { describe, expect, test } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../../fixtures.js";
import { resolveSpecimenPositions, surfaceYAt } from "../../geometry.js";
import { readCatalogPlants } from "./catalog.testkit.js";
import { createRandom } from "./painters/common.js";
import {
  INSTANCE_BUDGET,
  PART_NAMES,
  SILHOUETTES,
  SILHOUETTE_NAMES,
  bloomCluster,
  buildTrunkGeometry,
  canopyCards,
  countInstances,
  faceRotation,
  groupParts,
  planDisc,
  rangeInt,
  specimenDims,
  specimenParts,
  stems,
  trunk
} from "./parts.js";
import { FORM_DEFAULTS, TYPE_DEFAULTS, recipeFor } from "./recipes/index.js";

const CATALOG = readCatalogPlants();
const BY_ID = Object.fromEntries(CATALOG.map((plant) => [plant.id, plant]));
// 自定义植物按 type 的典型尺寸（米）
const TYPICAL_DIMS = {
  tree: { matureHeightM: 3.2, matureSpreadM: 2.6 },
  shrub: { matureHeightM: 1.4, matureSpreadM: 1.3 },
  climber: { matureHeightM: 2.4, matureSpreadM: 0.9 },
  perennial: { matureHeightM: 0.7, matureSpreadM: 0.5 },
  grass: { matureHeightM: 1.0, matureSpreadM: 0.6 },
  bulb: { matureHeightM: 0.5, matureSpreadM: 0.3 },
  groundcover: { matureHeightM: 0.15, matureSpreadM: 0.4 }
};
// 每张卡 2 个三角形；树干按 7 棱柱每段 28 个三角形上界
const CARD_TRIANGLES = 2;

function finiteInstance(item) {
  return [...item.position, ...item.rotation, ...item.scale, item.shade, ...(item.bend || [0, 1, 0])].every(Number.isFinite);
}

// 卡四角在世界坐标里的最高点 / 最远水平距离（YXZ 欧拉角与 fillInstances 一致）
const cardEuler = new THREE.Euler();
const cardQuaternion = new THREE.Quaternion();
const cardCorner = new THREE.Vector3();
function cardExtent(item, anchor) {
  cardEuler.set(item.rotation[0], item.rotation[1], item.rotation[2], "YXZ");
  cardQuaternion.setFromEuler(cardEuler);
  const ys = anchor === "base" ? [0, 1] : [-0.5, 0.5];
  let top = -Infinity;
  let radius = 0;
  for (const cx of [-0.5, 0.5]) {
    for (const cy of ys) {
      cardCorner.set(cx * item.scale[0], cy * item.scale[1], 0).applyQuaternion(cardQuaternion);
      top = Math.max(top, item.position[1] + cardCorner.y);
      radius = Math.max(radius, Math.hypot(item.position[0] + cardCorner.x, item.position[2] + cardCorner.z));
    }
  }
  return { top, radius };
}

function partTriangles(part, trunkTriangles = 0) {
  if (part.kind === "trunk") return part.instances.length * trunkTriangles;
  if (part.kind === "stem") return part.instances.length * 10;
  return part.instances.length * CARD_TRIANGLES;
}

describe("parts.js：体型模板 → 部件实例（纯函数）", () => {
  test("同一 seed 两次生成完全一致，不同 seed 不同", () => {
    for (const id of ["hydrangea", "lavender", "maple"]) {
      const profile = BY_ID[id];
      const recipe = recipeFor(profile);
      const dims = specimenDims(profile);
      const first = specimenParts(recipe, dims, 1234, { trunkSeed: 99 });
      const second = specimenParts(recipe, dims, 1234, { trunkSeed: 99 });
      expect(second, id).toEqual(first);
      const other = specimenParts(recipe, dims, 4321, { trunkSeed: 99 });
      expect(JSON.stringify(other.leaf), id).not.toBe(JSON.stringify(first.leaf));
    }
  });

  test("groupParts 确定性：同一组同一位置两次结果一致；位置变了叶卡跟着走", () => {
    const profile = BY_ID.hydrangea;
    const recipe = recipeFor(profile);
    const specimens = [
      { id: "h-1", x: -1.3, y: 0.09, z: -1.15 },
      { id: "h-2", x: -1.5, y: 0.09, z: -2.6 }
    ];
    const a = groupParts(recipe, profile, specimens);
    const b = groupParts(recipe, profile, specimens.map((s) => ({ ...s })));
    expect(b).toEqual(a);
    const moved = groupParts(recipe, profile, [specimens[0], { ...specimens[1], x: 2 }]);
    const leafA = a.parts.find((part) => part.name === "leaf");
    const leafMoved = moved.parts.find((part) => part.name === "leaf");
    expect(leafMoved.instances.length).toBe(leafA.instances.length);
    const unchanged = leafA.instances.filter((item, index) => item.specimen === 0 && item.position[0] === leafMoved.instances[index].position[0]);
    expect(unchanged.length).toBe(leafA.instances.filter((item) => item.specimen === 0).length);
    const shifted = leafA.instances.filter((item, index) => item.specimen === 1 && Math.abs(leafMoved.instances[index].position[0] - item.position[0] - 3.5) < 1e-9);
    expect(shifted.length).toBe(leafA.instances.filter((item) => item.specimen === 1).length);
  });

  test("46 个目录物种：每株实例数不超过所属 type 的预算，字段全部有限", () => {
    for (const plant of CATALOG) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      for (const seed of [1, 77, 4096]) {
        const parts = specimenParts(recipe, dims, seed, { trunkSeed: seed });
        const count = countInstances(parts);
        expect(count, `${plant.id} seed ${seed}: ${count} > ${INSTANCE_BUDGET[plant.type]}`).toBeLessThanOrEqual(INSTANCE_BUDGET[plant.type]);
        expect(count, plant.id).toBeGreaterThan(0);
        expect(parts.leaf.length, `${plant.id} 叶卡数`).toBe(recipe.leaf.cards);
        for (const name of ["leaf", "bloom", "stem", "disc"]) {
          for (const item of parts[name]) {
            expect(finiteInstance(item), `${plant.id}.${name} 出现 NaN`).toBe(true);
            expect(item.scale[0], `${plant.id}.${name} 尺寸`).toBeGreaterThan(0);
            expect(item.scale[1], `${plant.id}.${name} 尺寸`).toBeGreaterThan(0);
            expect(item.position[1], `${plant.id}.${name} 高出成株高度太多`).toBeLessThanOrEqual(dims.height * 1.35 + 0.05);
          }
        }
        if (recipe.stem?.kind === "trunk") {
          expect(parts.trunk, `${plant.id} 应有树干`).toBeTruthy();
          expect(parts.trunk.segments.length).toBeGreaterThan(0);
        } else {
          expect(parts.trunk).toBeNull();
        }
        if (recipe.bloom) expect(parts.bloom.length, `${plant.id} 应有花`).toBeGreaterThan(0);
        else expect(parts.bloom).toEqual([]);
      }
    }
  });

  test("46 个目录物种：卡的包围高度 ≥ 0.6 × 成株高度（莲座 / 藤本 / 球根不再矮一截），水平半径 ≤ 2.2 × 半冠幅", () => {
    for (const plant of CATALOG) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      let top = 0;
      let radius = 0;
      for (const seed of [1, 77, 4096]) {
        const parts = specimenParts(recipe, dims, seed, { trunkSeed: seed });
        for (const item of parts.leaf) {
          const extent = cardExtent(item, recipe.leaf.anchor);
          top = Math.max(top, extent.top);
          radius = Math.max(radius, extent.radius);
        }
        for (const item of parts.bloom) {
          const extent = cardExtent(item, recipe.bloom?.anchor);
          top = Math.max(top, extent.top);
          radius = Math.max(radius, extent.radius);
        }
      }
      expect(top, `${plant.id} 卡顶 ${top.toFixed(2)} m / 株高 ${dims.height}`).toBeGreaterThanOrEqual(dims.height * 0.6);
      expect(radius, `${plant.id} 卡半径 ${radius.toFixed(2)} m / 半冠幅 ${dims.spread / 2}`).toBeLessThanOrEqual((dims.spread / 2) * 2.2);
    }
    // 2C 复审 V3 / V10 / V11 的具体物种
    const measure = (id) => {
      const plant = BY_ID[id];
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      let top = 0;
      let radius = 0;
      for (const item of specimenParts(recipe, dims, 7).leaf) {
        const extent = cardExtent(item, recipe.leaf.anchor);
        top = Math.max(top, extent.top);
        radius = Math.max(radius, extent.radius);
      }
      return { top: top / dims.height, radius: radius / (dims.spread / 2) };
    };
    expect(measure("hosta").top).toBeGreaterThan(0.8);
    expect(measure("heuchera").top).toBeGreaterThan(0.6);
    for (const id of ["allium", "lily", "tulip", "narcissus"]) expect(measure(id).radius, id).toBeLessThan(2);
    for (const id of ["clematis", "climbing-rose", "honeysuckle"]) expect(measure(id).top, id).toBeGreaterThan(0.8);
  });

  test("自定义植物的 type:form / type 兜底配方也在预算内", () => {
    const entries = [...Object.entries(FORM_DEFAULTS), ...Object.entries(TYPE_DEFAULTS)];
    for (const [key, recipe] of entries) {
      const type = key.split(":")[0];
      const dims = specimenDims(TYPICAL_DIMS[type]);
      for (const seed of [3, 300]) {
        const count = countInstances(specimenParts(recipe, dims, seed));
        expect(count, `${key}: ${count} > ${INSTANCE_BUDGET[type]}`).toBeLessThanOrEqual(INSTANCE_BUDGET[type]);
      }
    }
  });

  test("每个体型模板都能对通用配方生成部件与足迹", () => {
    const recipe = { silhouette: "dome", leaf: { painter: "ovate", color: "#4f7344", cards: 20, size: 0.2 }, bloom: { painter: "button", count: [3, 5], size: 0.1, placement: "surface" }, stem: { kind: "stems", count: [3, 5] } };
    for (const name of SILHOUETTE_NAMES) {
      const parts = specimenParts({ ...recipe, silhouette: name }, { height: 1, spread: 0.8 }, 11);
      expect(parts.leaf.length, name).toBe(20);
      expect(parts.disc.length, `${name} 足迹卡`).toBe(1);
      expect(PART_NAMES.every((part) => part in parts), name).toBe(true);
    }
    expect(Object.keys(SILHOUETTES)).toEqual(SILHOUETTE_NAMES);
  });

  test("平面足迹：每株正好一张水平卡，位于株心、直径 ≈ 冠幅", () => {
    const profile = BY_ID.evergreen;
    const recipe = recipeFor(profile);
    const specimens = [
      { id: "e-1", x: -5.4, y: 0.91, z: -3.5 },
      { id: "e-2", x: -4, y: 0.91, z: -3.5 },
      { id: "e-3", x: -2.5, y: 0.91, z: -3.5 }
    ];
    const group = groupParts(recipe, profile, specimens);
    const disc = group.parts.find((part) => part.name === "disc");
    expect(disc.kind).toBe("card");
    expect(disc.instances).toHaveLength(3);
    disc.instances.forEach((item, index) => {
      expect(item.specimen).toBe(index);
      expect(item.position[0]).toBeCloseTo(specimens[index].x, 6);
      expect(item.position[2]).toBeCloseTo(specimens[index].z, 6);
      expect(item.position[1]).toBeGreaterThan(specimens[index].y);
      expect(item.rotation[0]).toBeCloseTo(-Math.PI / 2, 6);
      expect(item.scale[0]).toBeGreaterThan(profile.matureSpreadM * 0.8);
      expect(item.scale[0]).toBeLessThan(profile.matureSpreadM * 1.2);
    });
    const single = planDisc({ random: createRandom(1), radius: 0.6, y: 0.5 });
    expect(single).toHaveLength(1);
    expect(single[0].scale).toEqual([1.2, 1.2, 1]);
  });

  test("世界变换：实例落在株位周围、不低于所站表面；树干实例正好在株位；同组共用一份树干几何", () => {
    const profile = BY_ID.maple;
    const recipe = recipeFor(profile);
    const specimens = [
      { id: "m-1", x: 3, y: 0.8, z: -2 },
      { id: "m-2", x: -2, y: 0, z: 1.5 }
    ];
    const group = groupParts(recipe, profile, specimens);
    expect(group.specimens).toBe(2);
    expect(group.count).toBe(group.parts.reduce((sum, part) => sum + part.instances.length, 0));
    const reach = profile.matureSpreadM * 0.75;
    for (const part of group.parts) {
      for (const item of part.instances) {
        const specimen = specimens[item.specimen];
        expect(Math.abs(item.position[0] - specimen.x), `${part.name} x`).toBeLessThanOrEqual(reach);
        expect(Math.abs(item.position[2] - specimen.z), `${part.name} z`).toBeLessThanOrEqual(reach);
        expect(item.position[1], `${part.name} y`).toBeGreaterThanOrEqual(specimen.y - recipe.leaf.size);
      }
    }
    const trunkPart = group.parts.find((part) => part.name === "trunk");
    expect(trunkPart.kind).toBe("trunk");
    expect(trunkPart.instances).toHaveLength(2);
    expect(trunkPart.instances[0].position).toEqual([3, 0.8, -2]);
    expect(trunkPart.instances[1].position).toEqual([-2, 0, 1.5]);
    expect(trunkPart.key).toBe(groupParts(recipe, profile, specimens.slice(0, 1)).parts.find((part) => part.name === "trunk").key);
    // 组心：株位平均 + 半高
    expect(group.center[0]).toBeCloseTo(0.5, 6);
    expect(group.center[2]).toBeCloseTo(-0.25, 6);
    expect(group.center[1]).toBeCloseTo(0.4 + profile.matureHeightM / 2, 6);
  });

  test("实例按株轮流排布：截断 count 做 LOD 时每株都还留一部分", () => {
    const profile = BY_ID.lavender;
    const recipe = recipeFor(profile);
    const specimens = [0, 1, 2, 3].map((index) => ({ id: `l-${index}`, x: index, y: 0, z: 0 }));
    const group = groupParts(recipe, profile, specimens);
    const leaf = group.parts.find((part) => part.name === "leaf");
    expect(leaf.instances.slice(0, 4).map((item) => item.specimen)).toEqual([0, 1, 2, 3]);
    const half = leaf.instances.slice(0, Math.round(leaf.instances.length / 2));
    expect(new Set(half.map((item) => item.specimen)).size).toBe(4);
  });

  test("树干几何：分枝合并成一份几何，三角形数有限，包围球已算好", () => {
    const random = createRandom(5);
    const description = trunk({ random, height: 1.3, radius: 0.08, branches: 5, subBranches: 2 });
    expect(description.segments.length).toBe(1 + 5 + 5 * 2);
    expect(description.tips.length).toBe(15);
    const geometry = buildTrunkGeometry(description.segments);
    expect(geometry.attributes.position.count).toBeGreaterThan(0);
    const triangles = geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
    expect(triangles).toBeGreaterThan(100);
    expect(triangles).toBeLessThan(1200);
    expect(geometry.boundingSphere).not.toBeNull();
    expect(geometry.boundingSphere.radius).toBeGreaterThan(0.5);
    geometry.dispose();
    const empty = buildTrunkGeometry([]);
    expect(empty.attributes.position?.count ?? 0).toBe(0);
  });

  test("默认设计（内置模板）的植物总实例数与三角形数远低于预算", () => {
    const template = createBuiltinTemplate();
    const state = createDefaultState();
    let instances = 0;
    let triangles = 0;
    let parts = 0;
    for (const selection of state.plants) {
      const profile = BY_ID[selection.plantId];
      expect(profile, selection.plantId).toBeTruthy();
      const recipe = recipeFor(profile);
      const specimens = resolveSpecimenPositions(template, selection, profile.spacingM).map((specimen) => ({ ...specimen, y: surfaceYAt(template, specimen.x, specimen.z) }));
      const group = groupParts(recipe, profile, specimens);
      instances += group.count;
      parts += group.parts.length;
      let trunkTriangles = 0;
      const trunkPart = group.parts.find((part) => part.name === "trunk");
      if (trunkPart) {
        const geometry = buildTrunkGeometry(trunkPart.segments);
        trunkTriangles = geometry.index.count / 3;
        geometry.dispose();
      }
      for (const part of group.parts) triangles += partTriangles(part, trunkTriangles);
    }
    expect(instances).toBeGreaterThan(1000);
    expect(instances).toBeLessThan(20000);
    expect(triangles).toBeLessThan(100000);
    // 每个部件一个 draw call（×2 含阴影），远低于 300
    expect(parts * 2).toBeLessThan(60);
  });

  test("小工具：faceRotation / rangeInt / stems / bloomCluster 布局卡数", () => {
    expect(faceRotation([0, 0, 1]).map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 0, 0]);
    expect(faceRotation([1, 0, 0])[1]).toBeCloseTo(Math.PI / 2, 6);
    expect(faceRotation([0, 1, 0])[0]).toBeCloseTo(-Math.PI / 2, 6);
    const random = createRandom(9);
    for (let index = 0; index < 50; index += 1) {
      const value = rangeInt(random, [3, 6]);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(6);
    }
    expect(rangeInt(random, 4)).toBe(4);
    const clump = stems({ random: createRandom(2), count: 6, baseRadius: 0.2, height: [0.5, 0.7], radius: 0.005 });
    expect(clump.instances).toHaveLength(6);
    expect(clump.tips).toHaveLength(6);
    for (const tip of clump.tips) {
      expect(tip.position[1]).toBeGreaterThan(0.4);
      expect(tip.position[1]).toBeLessThanOrEqual(0.7 + 1e-9);
    }
    for (const [layout, cards] of [["cross", 2], ["cross3", 3], ["facing", 1], ["facing2", 2], ["flat", 1]]) {
      const blooms = bloomCluster({ random: createRandom(3), count: 4, size: 0.1, placement: "tips", layout, tips: clump.tips });
      expect(blooms.length, layout).toBe(4 * cards);
      const surface = bloomCluster({ random: createRandom(3), count: 5, size: 0.1, placement: "surface", layout, rx: 0.5, ry: 0.5, cy: 0.5 });
      expect(surface.length, layout).toBe(5 * cards);
      for (const item of surface) expect(item.position[1], `${layout} 花在冠层上半`).toBeGreaterThan(0.5 - 0.1);
    }
    const canopy = canopyCards({ random: createRandom(4), count: 30, size: 0.2, rx: 0.5, ry: 0.4, cy: 0.5, upper: true });
    expect(canopy).toHaveLength(30);
    for (const item of canopy) expect(item.position[1]).toBeGreaterThanOrEqual(0.5);
  });
});
