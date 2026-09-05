import { describe, expect, test } from "vitest";

import { readCatalogPlants } from "../catalog.testkit.js";
import { PAINTER_GROUPS, hasPainter } from "../painters/index.js";
import { INSTANCE_BUDGET, SILHOUETTES, countInstances, specimenDims, specimenParts } from "../parts.js";
import { BLOOM_LAYOUTS, BLOOM_PLACEMENTS, RECIPES, normalizeRecipe, recipeFor, resolvePartStyle } from "./index.js";
import { perennialRecipes } from "./perennials.js";

// 目录里 type === "perennial" 的 18 种（唯一来源：internal/catalog/catalog.go）
const PERENNIALS = readCatalogPlants().filter((plant) => plant.type === "perennial");
const BY_ID = Object.fromEntries(PERENNIALS.map((plant) => [plant.id, plant]));

// 设计表（03-plant-fidelity-design.md 第 3 节）：[体型, 叶画笔, 花画笔]；null = 由实现自选 / 无花
const DESIGN = {
  peony: ["clump", "lobed-peony", "peony-bomb"],
  phlox: ["clump", "lanceolate", "panicle-dome"],
  sedum: ["mound", "fleshy-round", "umbel-flat"],
  lavender: ["spike-clump", "linear-grey", "spike-lavender"],
  perennial: ["spike-clump", null, "spike"],
  salvia: ["spike-clump", null, "spike"],
  catmint: ["spike-clump", null, "spike"],
  delphinium: ["spike-clump", "lobed", "spike"],
  iris: ["fan", "sword", "iris-flower"],
  daylily: ["fountain", "strap", "trumpet"],
  hosta: ["rosette", "broad-ribbed", null],
  heuchera: ["rosette", "lobed-round", null],
  fern: ["rosette", "frond", null],
  astilbe: ["clump", "pinnate", "plume"],
  echinacea: ["daisy-stems", "lanceolate", "cone-daisy"],
  rudbeckia: ["daisy-stems", "lanceolate", "cone-daisy"],
  "shasta-daisy": ["daisy-stems", "lanceolate", "cone-daisy"],
  dianthus: ["mound", "linear", "button"]
};
// 观叶物种：组选色染叶
const LEAF_COLOURED = ["hosta", "heuchera", "fern"];
// 允许引用别组的画笔键（STYLE.md 第 6 节：跨组共用的键归首个需要它的组）
const CROSS_GROUP_KEYS = { ovate: "shrubs", "small-ovate": "shrubs" };
const LAYOUT_CARDS = { cross: 2, cross3: 3, facing: 1, facing2: 2, flat: 1 };
// STYLE.md 第 4 节的宿根密度：叶 14–44（扇形剑叶丛例外 ≥ 8）、花 ≤ 24 朵、茎 ≤ 24
const LEAF_RANGE = [14, 44];
const MAX_BLOOMS = 24;
const MAX_STEMS = 24;

describe("宿根组配方：覆盖与设计表", () => {
  test("catalog.go 里 18 个宿根物种与 recipes/perennials.js 的键一一对应，没有多余或遗漏", () => {
    expect(PERENNIALS).toHaveLength(18);
    expect(Object.keys(perennialRecipes).sort()).toEqual(PERENNIALS.map((plant) => plant.id).sort());
    expect(Object.keys(DESIGN).sort()).toEqual(Object.keys(perennialRecipes).sort());
    for (const id of Object.keys(perennialRecipes)) expect(RECIPES[id], id).toBe(perennialRecipes[id]);
  });

  test("每种按设计表指定体型与画笔，画笔都存在", () => {
    for (const [id, [silhouette, leafPainter, bloomPainter]] of Object.entries(DESIGN)) {
      const recipe = recipeFor(BY_ID[id]);
      expect(recipe, id).toBe(normalizeRecipe(perennialRecipes[id]));
      expect(recipe.silhouette, `${id} 体型`).toBe(silhouette);
      expect(Object.keys(SILHOUETTES), id).toContain(silhouette);
      if (leafPainter) expect(recipe.leaf.painter, `${id} 叶画笔`).toBe(leafPainter);
      expect(hasPainter(recipe.leaf.painter), `${id} 叶画笔 ${recipe.leaf.painter} 不存在`).toBe(true);
      if (bloomPainter) {
        expect(recipe.bloom?.painter, `${id} 花画笔`).toBe(bloomPainter);
        expect(hasPainter(bloomPainter), `${id} 花画笔 ${bloomPainter} 不存在`).toBe(true);
      } else {
        expect(recipe.bloom, `${id} 不应有花`).toBeNull();
      }
    }
  });

  test("引用的画笔归宿根组所有，或是明确允许的跨组键", () => {
    const owned = new Set(Object.keys(PAINTER_GROUPS.perennials));
    for (const [id, recipe] of Object.entries(perennialRecipes)) {
      for (const key of [recipe.leaf.painter, recipe.bloom?.painter].filter(Boolean)) {
        if (owned.has(key)) continue;
        const group = CROSS_GROUP_KEYS[key];
        expect(group, `${id} 引用了不属于宿根组也未列入允许清单的画笔 ${key}`).toBeTruthy();
        expect(PAINTER_GROUPS[group]?.[key], `${key} 应在 ${group} 组`).toBeTruthy();
      }
    }
  });

  test("字段完整：颜色是六位 hex、足迹卡开启、风摆与 LOD 合法、tips 布局有茎", () => {
    for (const [id, raw] of Object.entries(perennialRecipes)) {
      const recipe = normalizeRecipe(raw);
      expect(recipe.leaf.color, id).toMatch(/^#[0-9a-f]{6}$/);
      expect(recipe.leaf.cards, id).toBeGreaterThan(0);
      expect(recipe.leaf.size, id).toBeGreaterThan(0);
      expect(["center", "base"], id).toContain(recipe.leaf.anchor);
      expect(raw.plan?.disc, `${id} plan.disc`).toBe(true);
      expect(recipe.plan.disc, id).toBe(true);
      expect(recipe.wind, id).toBeGreaterThan(0);
      expect(recipe.wind, id).toBeLessThanOrEqual(0.05);
      expect(recipe.lod.farCards, id).toBeGreaterThan(0);
      expect(recipe.lod.farCards, id).toBeLessThanOrEqual(1);
      if (recipe.stem) expect(recipe.stem.color, id).toMatch(/^#[0-9a-f]{6}$/);
      if (recipe.bloom) {
        expect(BLOOM_PLACEMENTS, id).toContain(recipe.bloom.placement);
        expect(BLOOM_LAYOUTS, id).toContain(recipe.bloom.layout);
        expect(recipe.bloom.size, id).toBeGreaterThan(0);
        expect(recipe.bloom.count[0], id).toBeGreaterThanOrEqual(1);
        expect(recipe.bloom.count[1], id).toBeGreaterThanOrEqual(recipe.bloom.count[0]);
        if (recipe.bloom.placement === "tips") {
          expect(recipe.stem?.kind, `${id} tips 需要 stems`).toBe("stems");
          expect(recipe.stem.count, `${id} 茎数应与花数一致`).toEqual(recipe.bloom.count);
        }
      }
    }
  });

  test("组选色只染 colorTarget：观叶三种染叶（无花），其余染花；足迹卡跟叶色", () => {
    for (const [id, raw] of Object.entries(perennialRecipes)) {
      const recipe = normalizeRecipe(raw);
      const selection = "#7fa8d6";
      if (LEAF_COLOURED.includes(id)) {
        expect(raw.colorTarget, id).toBe("leaf");
        expect(recipe.bloom, id).toBeNull();
        expect(resolvePartStyle(recipe, "leaf", selection).color, id).toBe(selection);
        expect(resolvePartStyle(recipe, "disc", selection).color, id).toBe(selection);
        expect(resolvePartStyle(recipe, "bloom", selection), id).toBeNull();
      } else {
        expect(raw.colorTarget, id).toBe("bloom");
        expect(recipe.bloom.color, id).toBe("selection");
        expect(resolvePartStyle(recipe, "bloom", selection).color, id).toBe(selection);
        expect(resolvePartStyle(recipe, "leaf", selection).color, id).toBe(recipe.leaf.color);
        expect(resolvePartStyle(recipe, "disc", selection).color, id).toBe(recipe.leaf.color);
      }
      expect(resolvePartStyle(recipe, "disc", selection).painter).toBe("canopy-top");
    }
  });
});

describe("宿根组配方：密度预算与部件生成", () => {
  test("密度在 STYLE.md 预算内：叶 14–44（扇形 ≥ 8）、花 ≤ 24 朵、茎 ≤ 24", () => {
    for (const [id, raw] of Object.entries(perennialRecipes)) {
      const recipe = normalizeRecipe(raw);
      const minLeaf = recipe.silhouette === "fan" ? 8 : LEAF_RANGE[0];
      expect(recipe.leaf.cards, `${id} 叶卡数`).toBeGreaterThanOrEqual(minLeaf);
      expect(recipe.leaf.cards, `${id} 叶卡数`).toBeLessThanOrEqual(LEAF_RANGE[1]);
      if (recipe.bloom) expect(recipe.bloom.count[1], `${id} 花数`).toBeLessThanOrEqual(MAX_BLOOMS);
      if (recipe.stem?.count) expect(Math.max(...recipe.stem.count), `${id} 茎数`).toBeLessThanOrEqual(MAX_STEMS);
    }
  });

  test("每株实例数 ≤ 宿根预算，叶卡数精确，有花物种花卡数是布局卡数的整数倍，足迹卡恰好一张", () => {
    for (const plant of PERENNIALS) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      const cards = LAYOUT_CARDS[recipe.bloom?.layout];
      for (const seed of [1, 77, 4096, 65537]) {
        const parts = specimenParts(recipe, dims, seed);
        const count = countInstances(parts);
        expect(count, `${plant.id} seed ${seed}: ${count} > ${INSTANCE_BUDGET.perennial}`).toBeLessThanOrEqual(INSTANCE_BUDGET.perennial);
        expect(parts.leaf.length, plant.id).toBe(recipe.leaf.cards);
        expect(parts.disc, plant.id).toHaveLength(1);
        expect(parts.trunk, plant.id).toBeNull();
        if (recipe.bloom) {
          expect(parts.bloom.length % cards, `${plant.id} 花卡数不是布局卡数的整数倍`).toBe(0);
          const blooms = parts.bloom.length / cards;
          expect(blooms, plant.id).toBeGreaterThanOrEqual(recipe.bloom.count[0]);
          expect(blooms, plant.id).toBeLessThanOrEqual(recipe.bloom.count[1]);
          // tips：花只落在茎顶（茎数与花数各自抽样，花 ≤ 茎）
          if (recipe.bloom.placement === "tips") expect(parts.stem.length, `${plant.id} 花多于茎`).toBeGreaterThanOrEqual(blooms);
        } else {
          expect(parts.bloom, plant.id).toEqual([]);
          expect(parts.stem, plant.id).toEqual([]);
        }
      }
    }
  });

  test("花卡顶部不会高出成株高度太多（花穗卡从茎顶向上，卡顶 ≤ 1.45 × 成株高）", () => {
    for (const plant of PERENNIALS) {
      const recipe = recipeFor(plant);
      if (!recipe.bloom) continue;
      const dims = specimenDims(plant);
      for (const seed of [5, 500]) {
        const parts = specimenParts(recipe, dims, seed);
        for (const item of parts.bloom) {
          const top = item.position[1] + (recipe.bloom.anchor === "base" ? item.scale[1] : item.scale[1] * 0.5);
          expect(top, `${plant.id} 花卡顶部 ${top.toFixed(2)} m`).toBeLessThanOrEqual(dims.height * 1.45);
        }
      }
    }
  });

  test("确定性：同一 seed 两次生成一致，不同 seed 不同；custom-<id> 复用目录配方", () => {
    for (const plant of PERENNIALS) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      expect(specimenParts(recipe, dims, 42), plant.id).toEqual(specimenParts(recipe, dims, 42));
      expect(JSON.stringify(specimenParts(recipe, dims, 43).leaf), plant.id).not.toBe(JSON.stringify(specimenParts(recipe, dims, 42).leaf));
      expect(recipeFor({ id: `custom-${plant.id}`, type: "perennial" }), plant.id).toBe(recipe);
    }
  });

  test("宿根类型的自定义植物按 form 兜底到宿根组画笔", () => {
    for (const form of ["spike", "daisy", "globe", "cup", "plume", "rosette", "fan", "mound"]) {
      const recipe = recipeFor({ id: "custom-p", type: "perennial", form });
      expect(hasPainter(recipe.leaf.painter), form).toBe(true);
      if (recipe.bloom) expect(hasPainter(recipe.bloom.painter), form).toBe(true);
      expect(countInstances(specimenParts(recipe, { height: 0.7, spread: 0.5 }, 9))).toBeLessThanOrEqual(INSTANCE_BUDGET.perennial);
    }
  });
});
