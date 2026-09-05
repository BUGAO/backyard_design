import { describe, expect, test } from "vitest";

import { readCatalogPlants } from "../catalog.testkit.js";
import { PAINTER_GROUPS, hasPainter } from "../painters/index.js";
import { INSTANCE_BUDGET, SILHOUETTES, countInstances, specimenDims, specimenParts } from "../parts.js";
import { RECIPE_GROUPS, recipeFor, recipeKeyFor, resolvePartStyle } from "./index.js";
import { treeClimberGroundcoverRecipes } from "./trees-climbers-groundcover.js";

const CATALOG = readCatalogPlants();
const GROUP_TYPES = ["tree", "climber", "groundcover"];
const MINE = CATALOG.filter((plant) => GROUP_TYPES.includes(plant.type));
const BY_ID = Object.fromEntries(CATALOG.map((plant) => [plant.id, plant]));

// 设计表（03-plant-fidelity-design.md 第 3 节）：体型 / 叶画笔 / 花画笔 / 选色目标 / 花的放置
const DESIGN = {
  osmanthus: { silhouette: "tree-round-dense", leaf: "glossy-ovate", bloom: "axillary-dots", colorTarget: "bloom", placement: "scatter" },
  maple: { silhouette: "tree-layered", leaf: "palmate", bloom: null, colorTarget: "leaf" },
  "crape-myrtle": { silhouette: "tree-vase", leaf: "ovate", bloom: "panicle", colorTarget: "bloom", placement: "surface" },
  magnolia: { silhouette: "tree-upright", leaf: "sparse-ovate", bloom: "cup-large", colorTarget: "bloom", placement: "surface" },
  clematis: { silhouette: "obelisk", leaf: "ovate", bloom: "star-flat", colorTarget: "bloom", placement: "surface" },
  "climbing-rose": { silhouette: "obelisk", leaf: "pinnate-glossy", bloom: "rose-layered", colorTarget: "bloom", placement: "surface" },
  honeysuckle: { silhouette: "obelisk", leaf: "ovate", bloom: "tubular-pair", colorTarget: "bloom", placement: "surface" },
  ajuga: { silhouette: "spike-clump", leaf: "small-ovate", bloom: "spike", colorTarget: "bloom", placement: "tips" },
  thyme: { silhouette: "mat", leaf: "tiny", bloom: "button-mass", colorTarget: "bloom", placement: "surface" }
};

// STYLE.md 第 4 节密度预算（每株）：叶卡范围、花朵数上限、茎 / 干 / 花架
const DENSITY = {
  tree: { leaf: [180, 260], bloom: 24, stem: "trunk" },
  climber: { leaf: [90, 110], bloom: 18, stem: "frame" },
  groundcover: { leaf: [18, 40], bloom: 16 }
};
const LAYOUT_CARDS = { cross: 2, cross3: 3, facing: 1, facing2: 2, flat: 1 };
// 本组拥有的画笔键（STYLE.md 第 6 节）
const OWNED_PAINTERS = ["palmate", "canopy-top", "sparse-ovate", "tiny", "axillary-dots", "cup-large", "star-flat", "tubular-pair", "button-mass"];

describe("乔木 / 藤本 / 地被组配方（B2）", () => {
  test("组文件正好覆盖目录里的 4 乔木 + 3 藤本 + 2 地被，没有多余条目", () => {
    expect(MINE.map((plant) => plant.type).filter((type) => type === "tree")).toHaveLength(4);
    expect(MINE.map((plant) => plant.type).filter((type) => type === "climber")).toHaveLength(3);
    expect(MINE.map((plant) => plant.type).filter((type) => type === "groundcover")).toHaveLength(2);
    expect(Object.keys(treeClimberGroundcoverRecipes).sort()).toEqual(MINE.map((plant) => plant.id).sort());
    expect(RECIPE_GROUPS["trees-climbers-groundcover"]).toBe(treeClimberGroundcoverRecipes);
  });

  test("每个物种按 id 命中本组配方，体型 / 画笔 / 选色目标 / 花的放置与设计表一致", () => {
    for (const plant of MINE) {
      const design = DESIGN[plant.id];
      expect(design, `${plant.id} 不在设计表里`).toBeTruthy();
      expect(recipeKeyFor(plant), plant.id).toBe(plant.id);
      const recipe = recipeFor(plant);
      expect(recipe.silhouette, `${plant.id} 体型`).toBe(design.silhouette);
      expect(Object.keys(SILHOUETTES)).toContain(recipe.silhouette);
      expect(recipe.leaf.painter, `${plant.id} 叶画笔`).toBe(design.leaf);
      expect(hasPainter(recipe.leaf.painter), `${plant.id} 叶画笔 ${recipe.leaf.painter} 不存在`).toBe(true);
      expect(recipe.colorTarget, `${plant.id} 选色目标`).toBe(design.colorTarget);
      if (design.bloom) {
        expect(recipe.bloom?.painter, `${plant.id} 花画笔`).toBe(design.bloom);
        expect(hasPainter(recipe.bloom.painter), `${plant.id} 花画笔 ${recipe.bloom.painter} 不存在`).toBe(true);
        expect(recipe.bloom.placement, `${plant.id} 花的放置`).toBe(design.placement);
        expect(recipe.bloom.color, `${plant.id} 花随选色`).toBe("selection");
      } else {
        expect(recipe.bloom).toBeNull();
      }
      expect(recipe.plan.disc, `${plant.id} 平面足迹`).toBe(true);
      expect(recipe.wind, `${plant.id} 风摆`).toBeGreaterThan(0);
      expect(recipe.leaf.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  test("密度在 STYLE.md 预算内：叶卡范围、花朵数、树干 / 花架 / 茎", () => {
    for (const plant of MINE) {
      const recipe = recipeFor(plant);
      const budget = DENSITY[plant.type];
      expect(recipe.leaf.cards, `${plant.id} 叶卡数 ${recipe.leaf.cards}`).toBeGreaterThanOrEqual(budget.leaf[0]);
      expect(recipe.leaf.cards, `${plant.id} 叶卡数 ${recipe.leaf.cards}`).toBeLessThanOrEqual(budget.leaf[1]);
      if (recipe.bloom) {
        expect(recipe.bloom.count[1], `${plant.id} 花朵数`).toBeLessThanOrEqual(budget.bloom);
        expect(recipe.bloom.count[0]).toBeGreaterThan(0);
        expect(LAYOUT_CARDS[recipe.bloom.layout], `${plant.id} 花布局`).toBeGreaterThan(0);
        expect(recipe.bloom.size).toBeGreaterThan(0);
      }
      if (budget.stem) expect(recipe.stem?.kind, `${plant.id} 应有 ${budget.stem}`).toBe(budget.stem);
      if (recipe.bloom?.placement === "tips") {
        expect(recipe.stem.kind).toBe("stems");
        expect(recipe.stem.count[1], `${plant.id} 茎数`).toBeLessThanOrEqual(8);
      }
    }
    // 地被两种：筋骨草有花茎、百里香贴地无茎
    expect(recipeFor(BY_ID.ajuga).stem.kind).toBe("stems");
    expect(recipeFor(BY_ID.thyme).stem).toBeNull();
  });

  test("每株实例数不超过所属 type 的预算，叶卡数正好等于配方，花 / 干 / 足迹齐全，字段有限且确定", () => {
    for (const plant of MINE) {
      const recipe = recipeFor(plant);
      const dims = specimenDims(plant);
      for (const seed of [1, 77, 4096, 90210]) {
        const parts = specimenParts(recipe, dims, seed, { trunkSeed: seed });
        const count = countInstances(parts);
        expect(count, `${plant.id} seed ${seed}: ${count} > ${INSTANCE_BUDGET[plant.type]}`).toBeLessThanOrEqual(INSTANCE_BUDGET[plant.type]);
        expect(parts.leaf, `${plant.id} 叶卡数`).toHaveLength(recipe.leaf.cards);
        expect(parts.disc, `${plant.id} 足迹卡`).toHaveLength(1);
        if (recipe.bloom) {
          const cards = LAYOUT_CARDS[recipe.bloom.layout];
          expect(parts.bloom.length, `${plant.id} 花卡`).toBeGreaterThanOrEqual(recipe.bloom.count[0] * cards * (recipe.bloom.placement === "tips" ? 0 : 1));
          expect(parts.bloom.length, `${plant.id} 花卡`).toBeLessThanOrEqual(recipe.bloom.count[1] * cards);
          expect(parts.bloom.length % cards, `${plant.id} 花卡数应是布局卡数的整数倍`).toBe(0);
          expect(parts.bloom.length).toBeGreaterThan(0);
        } else {
          expect(parts.bloom).toEqual([]);
        }
        if (plant.type === "tree") {
          expect(parts.trunk, `${plant.id} 树干`).toBeTruthy();
          expect(parts.trunk.segments.length).toBeGreaterThan(4);
          expect(parts.stem).toEqual([]);
        }
        if (plant.type === "climber") {
          expect(parts.trunk).toBeNull();
          expect(parts.stem, `${plant.id} 花架 4 根`).toHaveLength(4);
        }
        for (const name of ["leaf", "bloom", "stem", "disc"]) {
          for (const item of parts[name]) {
            expect([...item.position, ...item.rotation, ...item.scale, item.shade].every(Number.isFinite), `${plant.id}.${name} NaN`).toBe(true);
            expect(item.position[1], `${plant.id}.${name} 高出成株`).toBeLessThanOrEqual(dims.height * 1.35 + 0.05);
            expect(item.position[1], `${plant.id}.${name} 低于地面`).toBeGreaterThanOrEqual(-recipe.leaf.size);
          }
        }
        expect(specimenParts(recipe, dims, seed, { trunkSeed: seed }), `${plant.id} 确定性`).toEqual(parts);
      }
    }
  });

  test("选色只染目标部件：开花物种染花不染叶、鸡爪槭染叶；足迹卡跟叶色；树皮 / 花架 / 茎用配方颜色", () => {
    const pick = "#12ab34";
    for (const plant of MINE) {
      const recipe = recipeFor(plant);
      const leaf = resolvePartStyle(recipe, "leaf", pick);
      const disc = resolvePartStyle(recipe, "disc", pick);
      if (recipe.colorTarget === "bloom") {
        expect(resolvePartStyle(recipe, "bloom", pick).color, plant.id).toBe(pick);
        expect(leaf.color, plant.id).toBe(recipe.leaf.color);
        expect(disc.color, plant.id).toBe(recipe.leaf.color);
      } else {
        expect(leaf.color, plant.id).toBe(pick);
        expect(disc.color, plant.id).toBe(pick);
      }
      expect(disc.painter).toBe("canopy-top");
      expect(leaf.painter).toBe(recipe.leaf.painter);
    }
    expect(resolvePartStyle(recipeFor(BY_ID.magnolia), "trunk", pick).color).toBe("#6d6258");
    expect(resolvePartStyle(recipeFor(BY_ID["crape-myrtle"]), "trunk", pick).color).toBe("#a58a6d");
    expect(resolvePartStyle(recipeFor(BY_ID.maple), "trunk", pick).color).toBe("#4a3b33");
    for (const id of ["clematis", "climbing-rose", "honeysuckle"]) {
      expect(resolvePartStyle(recipeFor(BY_ID[id]), "stem", pick), id).toMatchObject({ color: "#8a6f4d", roughness: 0.85 });
    }
    expect(resolvePartStyle(recipeFor(BY_ID.ajuga), "stem", pick).color).toBe("#4f6a3f");
  });

  test("本组拥有的 9 个画笔键都已注册，且除足迹画笔外每个都被本组配方引用", () => {
    const group = PAINTER_GROUPS["trees-climbers-groundcover"];
    expect(Object.keys(group).sort()).toEqual([...OWNED_PAINTERS].sort());
    const referenced = new Set();
    for (const recipe of Object.values(treeClimberGroundcoverRecipes)) {
      referenced.add(recipe.leaf.painter);
      if (recipe.bloom) referenced.add(recipe.bloom.painter);
    }
    for (const key of OWNED_PAINTERS) {
      if (key === "canopy-top") continue;
      expect(referenced.has(key), `画笔 ${key} 没有被本组配方使用`).toBe(true);
    }
    // 跨组引用的键都存在（灌木组 / 宿根组所有）
    for (const key of ["glossy-ovate", "ovate", "panicle", "pinnate-glossy", "rose-layered", "small-ovate", "spike"]) {
      expect(hasPainter(key), key).toBe(true);
      expect(group[key], `${key} 不该在本组重复定义`).toBeUndefined();
    }
  });

  test("自定义乔木 / 藤本 / 地被走 type:form / type 兜底，同样用到本组画笔", () => {
    expect(recipeFor({ id: "custom-tree-1", type: "tree", form: "layered" }).leaf.painter).toBe("palmate");
    expect(recipeFor({ id: "custom-climber-1", type: "climber" }).bloom.painter).toBe("star-flat");
    expect(recipeFor({ id: "custom-groundcover-1", type: "groundcover", form: "mound" }).leaf.painter).toBe("tiny");
    expect(recipeFor({ id: "custom-groundcover-1", type: "groundcover", form: "mound" }).bloom.painter).toBe("button-mass");
    expect(recipeFor({ id: "custom-magnolia", type: "tree" })).toBe(recipeFor(BY_ID.magnolia));
  });
});
