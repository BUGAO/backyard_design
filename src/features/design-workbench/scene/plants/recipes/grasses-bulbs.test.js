import { describe, expect, test } from "vitest";

import { readCatalogPlants } from "../catalog.testkit.js";
import { grassBulbPainters } from "../painters/grasses-bulbs.js";
import { PAINTERS, hasPainter } from "../painters/index.js";
import { INSTANCE_BUDGET, SILHOUETTES, countInstances, specimenDims, specimenParts } from "../parts.js";
import { grassBulbRecipes } from "./grasses-bulbs.js";
import { RECIPES, recipeFor, resolvePartStyle } from "./index.js";

const CATALOG = readCatalogPlants();
const GROUP = CATALOG.filter((plant) => plant.type === "grass" || plant.type === "bulb");
const BY_ID = Object.fromEntries(GROUP.map((plant) => [plant.id, plant]));

// 设计表（03-plant-fidelity-design.md 第 3 节）：体型 / 叶画笔 / 花画笔 / 组选色染哪部分
const DESIGN = {
  grass: { silhouette: "fountain", leaf: "blade", bloom: "bottlebrush-plume", colorTarget: "leaf" },
  miscanthus: { silhouette: "fountain-tall", leaf: "blade", bloom: "silver-plume", colorTarget: "leaf" },
  carex: { silhouette: "fountain-low", leaf: "fine-blade", bloom: null, colorTarget: "leaf" },
  tulip: { silhouette: "bulb-stem", leaf: "sword", bloom: "cup-tulip", colorTarget: "bloom" },
  narcissus: { silhouette: "bulb-stem", leaf: "linear", bloom: "narcissus-corona", colorTarget: "bloom" },
  allium: { silhouette: "bulb-stem", leaf: "strap", bloom: "allium-sphere", colorTarget: "bloom" },
  lily: { silhouette: "bulb-stem", leaf: "lanceolate", bloom: "trumpet-recurved", colorTarget: "bloom" }
};

// STYLE.md 第 4 节密度预算（每株）
const DENSITY = {
  grass: { leaf: [24, 36], bloom: [5, 10], stem: [5, 10] },
  bulb: { leaf: [5, 9], bloom: [1, 4], stem: [1, 3] }
};
const LAYOUT_CARDS = { cross: 2, cross3: 3, facing: 1, facing2: 2, flat: 1 };

describe("观赏草 / 球根组配方：覆盖与设计表", () => {
  test("正好覆盖目录里的 3 种观赏草 + 4 种球根，没有多余条目", () => {
    expect(GROUP.map((plant) => plant.id).sort()).toEqual(Object.keys(DESIGN).sort());
    expect(Object.keys(grassBulbRecipes).sort()).toEqual(Object.keys(DESIGN).sort());
    for (const id of Object.keys(DESIGN)) expect(RECIPES[id], id).toBe(grassBulbRecipes[id]);
  });

  test("每种按设计表指定体型、叶画笔、花画笔与 colorTarget", () => {
    for (const [id, design] of Object.entries(DESIGN)) {
      const recipe = recipeFor(BY_ID[id]);
      expect(recipe.silhouette, id).toBe(design.silhouette);
      expect(Object.keys(SILHOUETTES), id).toContain(recipe.silhouette);
      expect(recipe.leaf.painter, id).toBe(design.leaf);
      expect(recipe.bloom?.painter ?? null, id).toBe(design.bloom);
      expect(recipe.colorTarget, id).toBe(design.colorTarget);
      expect(recipe.plan.disc, id).toBe(true);
      expect(recipe.wind, id).toBeGreaterThan(0);
      expect(recipe.lod.farCards, id).toBeGreaterThan(0);
      expect(recipe.lod.farCards, id).toBeLessThanOrEqual(1);
      expect(recipe.leaf.color, id).toMatch(/^#[0-9a-f]{6}$/);
      // 叶从基盘长出：全组叶卡都是 base 锚
      expect(recipe.leaf.anchor, id).toBe("base");
    }
  });

  test("配方引用的画笔都存在；本组只拥有 8 个键，球根叶画笔从宿根组直接引用而不复制", () => {
    for (const [id, design] of Object.entries(DESIGN)) {
      expect(hasPainter(design.leaf), `${id} 叶画笔 ${design.leaf}`).toBe(true);
      if (design.bloom) expect(hasPainter(design.bloom), `${id} 花画笔 ${design.bloom}`).toBe(true);
    }
    for (const key of ["sword", "strap", "linear", "lanceolate"]) {
      expect(grassBulbPainters[key], `${key} 不该复制进本组`).toBeUndefined();
      expect(typeof PAINTERS[key], key).toBe("function");
    }
    for (const key of ["blade", "fine-blade", "bottlebrush-plume", "silver-plume", "cup-tulip", "narcissus-corona", "allium-sphere", "trumpet-recurved"]) {
      expect(typeof grassBulbPainters[key], key).toBe("function");
    }
  });

  test("花在茎顶：有花的物种都用 stems + tips，花与茎数量区间一致（每根花茎顶上都有花）", () => {
    for (const [id, design] of Object.entries(DESIGN)) {
      const recipe = recipeFor(BY_ID[id]);
      if (!design.bloom) {
        expect(recipe.bloom, id).toBeNull();
        expect(recipe.stem, id).toBeNull();
        continue;
      }
      expect(recipe.bloom.placement, id).toBe("tips");
      expect(recipe.stem.kind, id).toBe("stems");
      expect(recipe.stem.count, id).toEqual(recipe.bloom.count);
      expect(LAYOUT_CARDS[recipe.bloom.layout], `${id} layout ${recipe.bloom.layout}`).toBeGreaterThan(0);
    }
    // 观赏草的穗色固定（不随组选色），球根的花随组选色
    expect(recipeFor(BY_ID.grass).bloom.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(recipeFor(BY_ID.miscanthus).bloom.color).toMatch(/^#[0-9a-f]{6}$/);
    for (const id of ["tulip", "narcissus", "allium", "lily"]) expect(recipeFor(BY_ID[id]).bloom.color, id).toBe("selection");
  });

  test("密度在 STYLE.md 预算内：叶卡 / 穗 / 茎数量区间", () => {
    for (const plant of GROUP) {
      const recipe = recipeFor(plant);
      const band = DENSITY[plant.type];
      expect(recipe.leaf.cards, `${plant.id} 叶卡`).toBeGreaterThanOrEqual(band.leaf[0]);
      expect(recipe.leaf.cards, `${plant.id} 叶卡`).toBeLessThanOrEqual(band.leaf[1]);
      if (recipe.bloom) {
        expect(recipe.bloom.count[0], `${plant.id} 花`).toBeGreaterThanOrEqual(band.bloom[0]);
        expect(recipe.bloom.count[1], `${plant.id} 花`).toBeLessThanOrEqual(band.bloom[1]);
        expect(recipe.stem.count[1], `${plant.id} 茎`).toBeLessThanOrEqual(band.stem[1]);
        expect(recipe.stem.count[0], `${plant.id} 茎`).toBeGreaterThanOrEqual(band.stem[0]);
      }
    }
  });
});

describe("观赏草 / 球根组配方：生成的部件", () => {
  test("每株实例数不超过所属 type 预算；叶卡数正好等于配方；每株一张足迹卡；有花物种每株都有花", () => {
    for (const plant of GROUP) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      for (const seed of [1, 77, 4096]) {
        const parts = specimenParts(recipe, dims, seed);
        const count = countInstances(parts);
        expect(count, `${plant.id} seed ${seed}: ${count} > ${INSTANCE_BUDGET[plant.type]}`).toBeLessThanOrEqual(INSTANCE_BUDGET[plant.type]);
        expect(parts.leaf, plant.id).toHaveLength(recipe.leaf.cards);
        expect(parts.disc, plant.id).toHaveLength(1);
        expect(parts.trunk, plant.id).toBeNull();
        if (recipe.bloom) {
          expect(parts.bloom.length, plant.id).toBeGreaterThan(0);
          // 花卡数 = 花朵数 × 布局卡数，花朵数不超过茎数
          const cards = LAYOUT_CARDS[recipe.bloom.layout];
          expect(parts.bloom.length % cards, plant.id).toBe(0);
          expect(parts.bloom.length / cards, plant.id).toBeLessThanOrEqual(parts.stem.length);
          expect(parts.bloom.length / cards, plant.id).toBeLessThanOrEqual(recipe.bloom.count[1]);
        } else {
          expect(parts.bloom, plant.id).toEqual([]);
          expect(parts.stem, plant.id).toEqual([]);
        }
      }
    }
  });

  test("确定性：同一 seed 两次生成一致，不同 seed 不同", () => {
    for (const plant of GROUP) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      expect(specimenParts(recipe, dims, 9)).toEqual(specimenParts(recipe, dims, 9));
      expect(JSON.stringify(specimenParts(recipe, dims, 10).leaf)).not.toBe(JSON.stringify(specimenParts(recipe, dims, 9).leaf));
    }
  });

  test("高度合理：花 / 穗卡不高出成株高度一成以上，叶卡从地面长出", () => {
    for (const plant of GROUP) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      for (const seed of [1, 77]) {
        const parts = specimenParts(recipe, dims, seed);
        for (const item of parts.bloom) expect(item.position[1], `${plant.id} 花太高`).toBeLessThanOrEqual(dims.height * 1.1 + 0.02);
        for (const item of parts.leaf) {
          expect(item.position[1], `${plant.id} 叶不在地面`).toBeLessThan(0.05);
          expect(item.position[1], `${plant.id} 叶不在地面`).toBeGreaterThanOrEqual(0);
        }
        // 足迹卡直径 ≈ 冠幅
        expect(parts.disc[0].scale[0], plant.id).toBeGreaterThan(dims.spread * 0.8);
        expect(parts.disc[0].scale[0], plant.id).toBeLessThanOrEqual(dims.spread);
      }
    }
  });

  test("组选色：观赏草染叶与足迹、穗保持固定色；球根染花、叶与足迹保持配方色", () => {
    const grass = recipeFor(BY_ID.grass);
    expect(resolvePartStyle(grass, "leaf", "#7a3b4a").color).toBe("#7a3b4a");
    expect(resolvePartStyle(grass, "disc", "#7a3b4a").color).toBe("#7a3b4a");
    expect(resolvePartStyle(grass, "bloom", "#7a3b4a").color).toBe(grass.bloom.color);
    expect(resolvePartStyle(grass, "stem", "#7a3b4a").color).toBe(grass.stem.color);

    const carex = recipeFor(BY_ID.carex);
    expect(resolvePartStyle(carex, "leaf", "#c9b458").color).toBe("#c9b458");
    expect(resolvePartStyle(carex, "bloom", "#c9b458")).toBeNull();

    for (const id of ["tulip", "narcissus", "allium", "lily"]) {
      const recipe = recipeFor(BY_ID[id]);
      expect(resolvePartStyle(recipe, "bloom", "#e0483c").color, id).toBe("#e0483c");
      expect(resolvePartStyle(recipe, "leaf", "#e0483c").color, id).toBe(recipe.leaf.color);
      expect(resolvePartStyle(recipe, "disc", "#e0483c").color, id).toBe(recipe.leaf.color);
    }
  });
});
