import { describe, expect, test } from "vitest";

import { INSTANCE_BUDGET, faceRotation, specimenDims } from "./parts.js";
import { normalizeRecipe, recipeFor } from "./recipes/index.js";
import { SHELL_FRACTION, SPREAD_STRETCH, shellSites, skeletonParts, skeletonScale, skeletonSpecimenParts, shuffled, siteBounds } from "./skeletonParts.js";

// 合成骨架：叶位均匀散在一个椭球冠层里（归一化坐标：高 1、冠心 0.68、冠半径 0.45 / 0.3），法线朝外
function syntheticSkeleton(count = 600, { heightM = 4.5, spreadM = 4.2 } = {}) {
  let state = 11;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const sites = [];
  while (sites.length < count) {
    const x = (random() - 0.5) * 0.9;
    const y = 0.68 + (random() - 0.5) * 0.6;
    const z = (random() - 0.5) * 0.9;
    const r = Math.hypot(x / 0.45, (y - 0.68) / 0.3, z / 0.45);
    if (r > 1) continue;
    const normal = [x / 0.45, (y - 0.68) / 0.3, z / 0.45];
    const len = Math.hypot(...normal) || 1;
    sites.push({ position: [x, y, z], normal: normal.map((v) => v / len), size: 0.02 + random() * 0.03 });
  }
  const trunkParts = [
    { name: "trunk", geometry: { id: "trunk-geometry" }, material: { id: "trunk-material" } },
    { name: "branches", geometry: { id: "branch-geometry" }, material: { id: "branch-material" } }
  ];
  return { trunkParts, sites, heightM, spreadM };
}

const specimens = [
  { id: "a", x: 1, y: 0.2, z: -2 },
  { id: "b", x: -3, y: 0, z: 4 },
  { id: "c", x: 5, y: 0.82, z: 1 }
];

describe("skeletonParts：与 groupParts 同形状的部件", () => {
  test("确定性：同一输入两次结果逐字节相同，换株 id 结果不同", () => {
    const skeleton = syntheticSkeleton();
    const profile = { id: "maple", matureHeightM: 4, matureSpreadM: 4 };
    const a = skeletonParts(recipeFor(profile), profile, specimens, skeleton);
    const b = skeletonParts(recipeFor(profile), profile, specimens, skeleton);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = skeletonParts(recipeFor(profile), profile, [{ ...specimens[0], id: "z" }, ...specimens.slice(1)], skeleton);
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  test("部件：叶 / 花 / 足迹卡 + kind=model 的树干；实例数在预算内；trunk 每株一个实例", () => {
    const skeleton = syntheticSkeleton();
    for (const id of ["osmanthus", "maple", "crape-myrtle", "magnolia"]) {
      const profile = { id, type: "tree", matureHeightM: 4, matureSpreadM: 3.5 };
      const recipe = recipeFor(profile);
      const group = skeletonParts(recipe, profile, specimens, skeleton);
      expect(group.specimens).toBe(3);
      expect(group.dims).toEqual(specimenDims(profile));
      const names = group.parts.map((part) => part.name);
      expect(names).toContain("leaf");
      expect(names).toContain("trunk");
      expect(names).toContain("disc");
      expect(names).not.toContain("stem");
      if (recipe.bloom) expect(names).toContain("bloom");
      const perSpecimen = group.count / 3;
      expect(perSpecimen, `${id}: ${perSpecimen} > ${INSTANCE_BUDGET.tree}`).toBeLessThanOrEqual(INSTANCE_BUDGET.tree);
      const leaf = group.parts.find((part) => part.name === "leaf");
      expect(leaf.kind).toBe("card");
      expect(leaf.instances).toHaveLength(recipe.leaf.cards * 3);
      const trunk = group.parts.find((part) => part.name === "trunk");
      expect(trunk.kind).toBe("model");
      expect(trunk.model.parts).toBe(skeleton.trunkParts);
      expect(trunk.instances).toHaveLength(3);
      trunk.instances.forEach((instance, index) => {
        expect(instance.position).toEqual([specimens[index].x, specimens[index].y, specimens[index].z]);
        expect(instance.specimen).toBe(index);
        expect(instance.rotation[0]).toBe(0);
        expect(instance.rotation[2]).toBe(0);
        // y 缩放 = 株高 × 0.92–1.08 抖动
        expect(instance.scale[1]).toBeGreaterThan(4 * 0.92 - 1e-9);
        expect(instance.scale[1]).toBeLessThan(4 * 1.08 + 1e-9);
        expect(instance.scale[0]).toBeCloseTo(instance.scale[2], 9);
      });
      const disc = group.parts.find((part) => part.name === "disc");
      expect(disc.instances).toHaveLength(3);
      // 骨架路径没有 stem，group.center 与 groupParts 一样是株位均值抬到半高
      expect(group.center[1]).toBeCloseTo((0.2 + 0 + 0.82) / 3 + 2, 9);
    }
  });

  test("叶卡贴在叶位上：每张卡离某个叶位（缩放 + 旋转后）不超过 0.3 × 卡尺寸 + 抖动，法线朝外", () => {
    const skeleton = syntheticSkeleton(500);
    const profile = { id: "magnolia", matureHeightM: 3, matureSpreadM: 2.8 };
    const dims = specimenDims(profile);
    const recipe = recipeFor(profile);
    const local = skeletonSpecimenParts(recipe, dims, skeleton, 123);
    expect(local.leaf).toHaveLength(recipe.leaf.cards);
    const scale = skeletonScale(dims, skeleton);
    const scaled = skeleton.sites.map((site) => [site.position[0] * scale[0], site.position[1] * scale[1], site.position[2] * scale[2]]);
    for (const card of local.leaf) {
      const s = card.scale[0];
      let nearest = Infinity;
      for (const p of scaled) nearest = Math.min(nearest, Math.hypot(card.position[0] - p[0], card.position[1] - p[1], card.position[2] - p[2]));
      expect(nearest).toBeLessThanOrEqual(0.3 * s + 1e-6);
      expect(Math.hypot(...card.bend)).toBeCloseTo(1, 6);
      expect(card.rotation).toEqual(faceRotation(card.bend, card.rotation[2]));
      expect(card.shade).toBeGreaterThan(0.6);
      expect(card.shade).toBeLessThan(1.4);
    }
    // 叶位不够时全用
    const few = skeletonSpecimenParts(recipe, dims, syntheticSkeleton(40), 1);
    expect(few.leaf).toHaveLength(40);
  });

  test("整体缩放：y 按株高，x/z 让冠幅靠拢目录冠幅但限制在 0.75–1.35 倍", () => {
    const skeleton = syntheticSkeleton(10, { heightM: 4, spreadM: 4 });
    expect(skeletonScale({ height: 4, spread: 4 }, skeleton)).toEqual([4, 4, 4]);
    expect(skeletonScale({ height: 4, spread: 5 }, skeleton)).toEqual([5, 4, 5]);
    expect(skeletonScale({ height: 4, spread: 1 }, skeleton)).toEqual([4 * SPREAD_STRETCH[0], 4, 4 * SPREAD_STRETCH[0]]);
    expect(skeletonScale({ height: 4, spread: 9 }, skeleton)).toEqual([4 * SPREAD_STRETCH[1], 4, 4 * SPREAD_STRETCH[1]]);
    expect(skeletonScale({ height: 2, spread: 2 }, skeleton)).toEqual([2, 2, 2]);
  });

  test("花：surface 从外壳叶位取、scatter 从全部叶位取，数量在配方范围内 × 布局卡数，minY 抬高高度带", () => {
    const skeleton = syntheticSkeleton(800);
    const dims = { height: 4, spread: 4 };
    const surface = normalizeRecipe({ silhouette: "tree-upright", leaf: { painter: "ovate", color: "#4f7344", cards: 50, size: 0.2 }, bloom: { painter: "cup-large", color: "selection", count: [20, 20], size: 0.3, placement: "surface", layout: "facing2", minY: 0.3 } });
    const local = skeletonSpecimenParts(surface, dims, skeleton, 5);
    expect(local.bloom).toHaveLength(40);
    const shell = new Set(shellSites(skeleton.sites).map((site) => site.position.join(",")));
    expect(shell.size).toBeLessThanOrEqual(Math.ceil(skeleton.sites.length * SHELL_FRACTION) + 6);
    // 每朵花都在冠心以上（minY 0.3 → y ≥ 冠心 + 0.3 × 半高）
    const bounds = siteBounds(skeleton.sites);
    const centerY = ((bounds.min[1] + bounds.max[1]) / 2) * dims.height;
    for (const card of local.bloom) expect(card.position[1]).toBeGreaterThan(centerY);
    const scatter = normalizeRecipe({ ...surface, bloom: { ...surface.bloom, placement: "scatter", layout: "facing", count: [6, 9] } });
    const scattered = skeletonSpecimenParts(scatter, dims, skeleton, 5).bloom;
    expect(scattered.length).toBeGreaterThanOrEqual(6);
    expect(scattered.length).toBeLessThanOrEqual(9);
    const none = normalizeRecipe({ ...surface, bloom: null });
    expect(skeletonSpecimenParts(none, dims, skeleton, 5).bloom).toEqual([]);
  });

  test("足迹卡：一张躺平的卡，直径 ≈ 缩放后冠幅，高度在冠心，位置在冠层中心", () => {
    const skeleton = syntheticSkeleton(300);
    const dims = { height: 4, spread: 4 };
    const local = skeletonSpecimenParts(recipeFor({ id: "maple" }), dims, skeleton, 9);
    expect(local.disc).toHaveLength(1);
    const [card] = local.disc;
    expect(card.rotation[0]).toBeCloseTo(-Math.PI / 2, 9);
    expect(card.scale[0]).toBeCloseTo(local.canopy.radius * 0.98 * 2, 9);
    expect(card.position[1]).toBeCloseTo(local.canopy.centerY, 9);
    expect(card.position[0]).toBeCloseTo(local.canopy.x, 9);
    expect(local.canopy.radius).toBeGreaterThan(1.5);
    expect(local.canopy.radius).toBeLessThan(2.2);
    const noDisc = normalizeRecipe({ ...recipeFor({ id: "maple" }), plan: { disc: false } });
    expect(skeletonSpecimenParts(noDisc, dims, skeleton, 9).disc).toEqual([]);
  });

  test("空输入：没有株 → 没有部件；没有骨架网格 → 没有 trunk 部件", () => {
    const skeleton = syntheticSkeleton(50);
    const profile = { id: "maple", matureHeightM: 4, matureSpreadM: 4 };
    expect(skeletonParts(recipeFor(profile), profile, [], skeleton).parts).toEqual([]);
    const noTrunk = skeletonParts(recipeFor(profile), profile, specimens, { ...skeleton, trunkParts: [] });
    expect(noTrunk.parts.map((part) => part.name)).not.toContain("trunk");
    const order = shuffled([1, 2, 3, 4, 5], () => 0.5);
    expect(order.sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
