import { describe, expect, test } from "vitest";

import { readCatalogPlants } from "../catalog.testkit.js";
import { shrubPainters } from "../painters/shrubs.js";
import { INSTANCE_BUDGET, SILHOUETTES, countInstances, groupParts, specimenDims, specimenParts } from "../parts.js";
import { recipeFor, resolvePartStyle } from "./index.js";
import { shrubRecipes } from "./shrubs.js";

// 目录里 type === "shrub" 的物种（catalog.go 是唯一来源）
const SHRUBS = readCatalogPlants().filter((plant) => plant.type === "shrub");
const BY_ID = Object.fromEntries(SHRUBS.map((plant) => [plant.id, plant]));

// 设计表（03-plant-fidelity-design.md 第 3 节）逐种指定的 体型 / 叶画笔 / 花画笔（null = 无花）
const DESIGN = {
  hydrangea: ["shrub-mound", "broad-serrate", "mophead"],
  viburnum: ["shrub-mound", "broad-serrate", "mophead"],
  rose: ["shrub-upright", "pinnate-glossy", "rose-layered"],
  evergreen: ["shrub-ovoid", "tiny-glossy", null],
  boxwood: ["dome", "tiny-glossy", null],
  camellia: ["dome", "glossy-ovate", "rose-layered"],
  azalea: ["dome", "small-ovate", "funnel-mass"],
  gardenia: ["dome", "glossy-ovate", "rose-layered"],
  lilac: ["tree-shrub", "heart", "panicle"],
  weigela: ["shrub-arching", "ovate", "tubular-cluster"],
  spirea: ["shrub-mound-low", "small-ovate", "corymb-flat"],
  nandina: ["shrub-cane", "pinnate-red", "berry-cluster"]
};
// 观叶（选色染叶）的灌木
const LEAF_COLOURED = ["evergreen", "boxwood", "nandina"];
// STYLE.md 第 4 节：灌木 叶卡 70–130、花 5–18 朵 × 布局卡数、茎 5–8、上限 320
const LAYOUT_CARDS = { cross: 2, cross3: 3, facing: 1, facing2: 2, flat: 1 };
const SEEDS = [1, 77, 4096, 31337];

describe("灌木组配方：覆盖与设计表", () => {
  test("catalog.go 里正好 12 种灌木，配方表一一对应、没有多余条目", () => {
    expect(SHRUBS).toHaveLength(12);
    expect(Object.keys(shrubRecipes).sort()).toEqual(SHRUBS.map((plant) => plant.id).sort());
    expect(Object.keys(DESIGN).sort()).toEqual(SHRUBS.map((plant) => plant.id).sort());
  });

  test("每种的体型 / 叶画笔 / 花画笔与设计表一致，画笔都在本组注册", () => {
    for (const [id, [silhouette, leafPainter, bloomPainter]] of Object.entries(DESIGN)) {
      const recipe = recipeFor(BY_ID[id]);
      expect(recipe.silhouette, id).toBe(silhouette);
      expect(Object.keys(SILHOUETTES), id).toContain(silhouette);
      expect(recipe.leaf.painter, id).toBe(leafPainter);
      expect(typeof shrubPainters[leafPainter], `${id} 叶画笔应在 painters/shrubs.js`).toBe("function");
      if (bloomPainter) {
        expect(recipe.bloom?.painter, id).toBe(bloomPainter);
        expect(typeof shrubPainters[bloomPainter], `${id} 花画笔应在 painters/shrubs.js`).toBe("function");
      } else {
        expect(recipe.bloom, `${id} 无花`).toBeNull();
      }
    }
  });

  test("没有占位：每条配方字段完整（颜色 / 密度 / 尺寸 / 足迹 / 风 / LOD）且在 STYLE.md 灌木预算内", () => {
    for (const plant of SHRUBS) {
      const raw = shrubRecipes[plant.id];
      const label = `${plant.id}（${plant.commonName}）`;
      expect(raw.leaf.color, label).toMatch(/^#[0-9a-f]{6}$/);
      expect(raw.leaf.cards, `${label} 叶卡数`).toBeGreaterThanOrEqual(70);
      expect(raw.leaf.cards, `${label} 叶卡数`).toBeLessThanOrEqual(130);
      expect(raw.leaf.size, label).toBeGreaterThan(0.1);
      expect(raw.leaf.size, label).toBeLessThan(0.4);
      expect(raw.plan, label).toEqual({ disc: true });
      expect(raw.wind, label).toBeGreaterThan(0);
      expect(raw.wind, label).toBeLessThanOrEqual(0.03);
      expect(raw.lod.farCards, label).toBeGreaterThan(0);
      expect(raw.lod.farCards, label).toBeLessThanOrEqual(1);
      expect(["bloom", "leaf"], label).toContain(raw.colorTarget);
      if (raw.bloom) {
        const [min, max] = raw.bloom.count;
        expect(min, `${label} 花数下限`).toBeGreaterThanOrEqual(3);
        expect(max, `${label} 花数上限`).toBeLessThanOrEqual(18);
        expect(max, label).toBeGreaterThanOrEqual(min);
        expect(raw.bloom.size, label).toBeGreaterThan(0.05);
        expect(raw.bloom.size, label).toBeLessThan(0.3);
        expect(Object.keys(LAYOUT_CARDS), label).toContain(raw.bloom.layout);
        expect(["surface", "tips", "scatter"], label).toContain(raw.bloom.placement);
        if (raw.bloom.color !== "selection") expect(raw.bloom.color, label).toMatch(/^#[0-9a-f]{6}$/);
      }
      if (raw.stem) {
        expect(["twiggy", "canes", "stems", "trunk", "frame"], label).toContain(raw.stem.kind);
        expect(raw.stem.color, label).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  test("组选色：观叶灌木染叶、开花灌木染花；南天竹果串固定红色；足迹卡跟叶色", () => {
    const selection = "#123456";
    for (const plant of SHRUBS) {
      const recipe = recipeFor(plant);
      const leaf = resolvePartStyle(recipe, "leaf", selection);
      const disc = resolvePartStyle(recipe, "disc", selection);
      if (LEAF_COLOURED.includes(plant.id)) {
        expect(recipe.colorTarget, plant.id).toBe("leaf");
        expect(leaf.color, plant.id).toBe(selection);
        expect(disc.color, plant.id).toBe(selection);
      } else {
        expect(recipe.colorTarget, plant.id).toBe("bloom");
        expect(leaf.color, plant.id).toBe(recipe.leaf.color);
        expect(disc.color, plant.id).toBe(recipe.leaf.color);
        expect(resolvePartStyle(recipe, "bloom", selection).color, plant.id).toBe(selection);
      }
      expect(disc.painter).toBe("canopy-top");
    }
    const nandina = recipeFor(BY_ID.nandina);
    expect(nandina.bloom.color).toBe("#c8382e");
    expect(resolvePartStyle(nandina, "bloom", "#00ff00").color).toBe("#c8382e");
    // 栀子选白色：叶仍是深绿
    const gardenia = recipeFor(BY_ID.gardenia);
    expect(resolvePartStyle(gardenia, "leaf", "#f5f2e6").color).toBe("#2e5a35");
    expect(resolvePartStyle(gardenia, "bloom", "#f5f2e6").color).toBe("#f5f2e6");
  });

  test("直立花序 / 果串站在冠层或茎顶上（base 锚），南天竹果串落在 5–7 根茎顶", () => {
    const lilac = recipeFor(BY_ID.lilac);
    expect(lilac.bloom.anchor).toBe("base");
    expect(lilac.bloom.placement).toBe("surface");
    expect(lilac.bloom.minY).toBe(0.3);
    expect(lilac.stem.kind).toBe("trunk");
    const nandina = recipeFor(BY_ID.nandina);
    expect(nandina.bloom.anchor).toBe("base");
    expect(nandina.bloom.placement).toBe("tips");
    expect(nandina.stem).toMatchObject({ kind: "canes", count: [5, 7] });
    // 绣线菊平顶花序朝上只落在冠层顶部
    const spirea = recipeFor(BY_ID.spirea);
    expect(spirea.bloom.layout).toBe("flat");
    expect(spirea.bloom.minY).toBe(0.35);
  });
});

describe("灌木组配方：体型生成", () => {
  test("每株实例数在灌木预算内，叶卡数 = 配方 cards，花卡 ≤ 18 × 布局卡数，茎 ≤ 8，足迹卡 1 张", () => {
    for (const plant of SHRUBS) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      for (const seed of SEEDS) {
        const parts = specimenParts(recipe, dims, seed, { trunkSeed: seed });
        const label = `${plant.id} seed ${seed}`;
        expect(countInstances(parts), label).toBeLessThanOrEqual(INSTANCE_BUDGET.shrub);
        expect(parts.leaf.length, label).toBe(recipe.leaf.cards);
        expect(parts.disc.length, label).toBe(1);
        if (recipe.bloom) {
          expect(parts.bloom.length, label).toBeGreaterThan(0);
          expect(parts.bloom.length, label).toBeLessThanOrEqual(18 * LAYOUT_CARDS[recipe.bloom.layout]);
        } else {
          expect(parts.bloom, label).toEqual([]);
        }
        expect(parts.stem.length, label).toBeLessThanOrEqual(8);
        if (recipe.stem?.kind === "trunk") expect(parts.trunk?.segments.length, label).toBeGreaterThan(0);
        else expect(parts.trunk, label).toBeNull();
        for (const name of ["leaf", "bloom", "stem", "disc"]) {
          for (const item of parts[name]) {
            expect([...item.position, ...item.rotation, ...item.scale, item.shade].every(Number.isFinite), `${label}.${name} NaN`).toBe(true);
            expect(item.position[1], `${label}.${name} 太高`).toBeLessThanOrEqual(dims.height * 1.35 + 0.05);
          }
        }
      }
    }
  });

  test("确定性：同一 seed 两次生成完全一致，不同 seed 叶卡不同", () => {
    for (const plant of SHRUBS) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      const first = specimenParts(recipe, dims, 99, { trunkSeed: 7 });
      expect(specimenParts(recipe, dims, 99, { trunkSeed: 7 }), plant.id).toEqual(first);
      expect(JSON.stringify(specimenParts(recipe, dims, 100, { trunkSeed: 7 }).leaf), plant.id).not.toBe(JSON.stringify(first.leaf));
    }
  });

  test("南天竹：果串只落在茎顶（tips），叶卡挂在茎的上半段", () => {
    const plant = BY_ID.nandina;
    const recipe = recipeFor(plant);
    const dims = specimenDims(plant);
    const parts = specimenParts(recipe, dims, 5);
    expect(parts.stem.length).toBeGreaterThanOrEqual(5);
    expect(parts.stem.length).toBeLessThanOrEqual(7);
    // 每颗果串 cross 布局两张卡，数量 ≤ 茎数 × 2
    expect(parts.bloom.length % 2).toBe(0);
    expect(parts.bloom.length).toBeLessThanOrEqual(parts.stem.length * 2);
    for (const item of parts.bloom) expect(item.position[1]).toBeGreaterThan(dims.height * 0.6);
    for (const item of parts.leaf) expect(item.position[1]).toBeGreaterThan(dims.height * 0.25);
  });

  test("平面足迹：同组三株各留一张水平足迹卡，直径 ≈ 冠幅（平面模式每株可见）", () => {
    for (const id of ["boxwood", "camellia", "lilac"]) {
      const plant = BY_ID[id];
      const recipe = recipeFor(plant);
      const specimens = [0, 1, 2].map((index) => ({ id: `${id}-${index}`, x: index * 2, y: 0.2, z: -1 }));
      const group = groupParts(recipe, plant, specimens);
      const disc = group.parts.find((part) => part.name === "disc");
      expect(disc.instances, id).toHaveLength(3);
      disc.instances.forEach((item, index) => {
        expect(item.rotation[0], id).toBeCloseTo(-Math.PI / 2, 6);
        expect(item.position[0], id).toBeCloseTo(specimens[index].x, 6);
        expect(item.scale[0], id).toBeGreaterThan(plant.matureSpreadM * 0.8);
        expect(item.scale[0], id).toBeLessThan(plant.matureSpreadM * 1.2);
      });
    }
  });
});
