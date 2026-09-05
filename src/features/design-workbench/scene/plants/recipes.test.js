import { describe, expect, test } from "vitest";

import { readCatalogPlants } from "./catalog.testkit.js";
import { PAINTERS, PAINTER_GROUPS, hasPainter } from "./painters/index.js";
import { SILHOUETTES } from "./parts.js";
import {
  BLOOM_LAYOUTS,
  BLOOM_PLACEMENTS,
  COLOR_TARGETS,
  FORM_DEFAULTS,
  PLANT_TYPES,
  RECIPES,
  RECIPE_GROUPS,
  TYPE_DEFAULTS,
  normalizeRecipe,
  recipeFor,
  recipeKeyFor,
  resolvePartStyle
} from "./recipes/index.js";

// 目录物种的唯一来源是 Go 端 internal/catalog/catalog.go（catalog.testkit 直接从源码抽取）：配方表漏掉任何一种都会在这里失败。
const CATALOG = readCatalogPlants();

// 设计表（03-plant-fidelity-design.md 第 3 节）给 13 个没有 form 的物种指定的体型
const DESIGNATED_SILHOUETTES = {
  rose: "shrub-upright",
  evergreen: "shrub-ovoid",
  lilac: "tree-shrub",
  weigela: "shrub-arching",
  spirea: "shrub-mound-low",
  nandina: "shrub-cane",
  osmanthus: "tree-round-dense",
  maple: "tree-layered",
  "crape-myrtle": "tree-vase",
  magnolia: "tree-upright",
  clematis: "obelisk",
  "climbing-rose": "obelisk",
  honeysuckle: "obelisk"
};

const GROUP_OF_TYPE = {
  shrub: "shrubs",
  tree: "trees-climbers-groundcover",
  climber: "trees-climbers-groundcover",
  groundcover: "trees-climbers-groundcover",
  perennial: "perennials",
  grass: "grasses-bulbs",
  bulb: "grasses-bulbs"
};

function expectValidRecipe(recipe, label) {
  expect(recipe, label).toBeTruthy();
  expect(Object.keys(SILHOUETTES), `${label}: silhouette ${recipe.silhouette}`).toContain(recipe.silhouette);
  expect(hasPainter(recipe.leaf.painter), `${label}: leaf painter ${recipe.leaf.painter}`).toBe(true);
  expect(recipe.leaf.cards, `${label}: leaf.cards`).toBeGreaterThan(0);
  expect(recipe.leaf.size, `${label}: leaf.size`).toBeGreaterThan(0);
  expect(recipe.leaf.color, `${label}: leaf.color`).toMatch(/^#[0-9a-f]{6}$/i);
  expect(COLOR_TARGETS, `${label}: colorTarget`).toContain(recipe.colorTarget);
  expect(recipe.plan.disc, `${label}: plan.disc`).toBe(true);
  expect(recipe.wind, `${label}: wind`).toBeGreaterThanOrEqual(0);
  expect(recipe.lod.farCards, `${label}: lod.farCards`).toBeGreaterThan(0);
  expect(recipe.lod.farCards, `${label}: lod.farCards`).toBeLessThanOrEqual(1);
  if (recipe.bloom) {
    expect(hasPainter(recipe.bloom.painter), `${label}: bloom painter ${recipe.bloom.painter}`).toBe(true);
    expect(BLOOM_PLACEMENTS, `${label}: bloom.placement`).toContain(recipe.bloom.placement);
    expect(BLOOM_LAYOUTS, `${label}: bloom.layout`).toContain(recipe.bloom.layout);
    expect(recipe.bloom.count[0], `${label}: bloom.count`).toBeGreaterThanOrEqual(0);
    expect(recipe.bloom.count[1], `${label}: bloom.count`).toBeGreaterThanOrEqual(recipe.bloom.count[0]);
    if (recipe.bloom.color !== "selection") expect(recipe.bloom.color, `${label}: bloom.color`).toMatch(/^#[0-9a-f]{6}$/i);
    if (recipe.bloom.placement === "tips") expect(recipe.stem?.kind, `${label}: tips 布局需要 stems / canes`).toMatch(/^(stems|canes)$/);
  } else {
    expect(recipe.colorTarget, `${label}: 无花物种的选色必须染叶`).toBe("leaf");
  }
}

describe("植物配方注册表", () => {
  test("catalog.go 里正好 46 个目录物种", () => {
    expect(CATALOG).toHaveLength(46);
    expect(new Set(CATALOG.map((plant) => plant.id)).size).toBe(46);
  });

  test("46 个目录 id 各自在 RECIPES 里有条目，且落在正确的物种组文件里", () => {
    for (const plant of CATALOG) {
      expect(RECIPES[plant.id], `${plant.id}（${plant.commonName}）缺少配方`).toBeTruthy();
      expect(recipeKeyFor(plant), plant.id).toBe(plant.id);
      const group = RECIPE_GROUPS[GROUP_OF_TYPE[plant.type]];
      expect(group?.[plant.id], `${plant.id} 应放在 recipes/${GROUP_OF_TYPE[plant.type]}.js`).toBeTruthy();
    }
    expect(Object.keys(RECIPES).sort()).toEqual(CATALOG.map((plant) => plant.id).sort());
  });

  test("每个目录物种都能解析成合法配方（体型 / 画笔 / 颜色 / 布局）", () => {
    for (const plant of CATALOG) expectValidRecipe(recipeFor(plant), `${plant.id}（${plant.commonName}）`);
  });

  test("没有 form 的 13 种按设计表指定体型", () => {
    const formless = CATALOG.filter((plant) => !plant.form).map((plant) => plant.id);
    expect(formless.sort()).toEqual(Object.keys(DESIGNATED_SILHOUETTES).sort());
    for (const [id, silhouette] of Object.entries(DESIGNATED_SILHOUETTES)) expect(recipeFor({ id }).silhouette, id).toBe(silhouette);
  });

  test("三个样例物种：绣球 / 薰衣草 / 鸡爪槭", () => {
    const hydrangea = recipeFor({ id: "hydrangea" });
    expect(hydrangea.silhouette).toBe("shrub-mound");
    expect(hydrangea.leaf.painter).toBe("broad-serrate");
    expect(hydrangea.bloom.painter).toBe("mophead");
    expect(hydrangea.bloom.placement).toBe("surface");
    expect(hydrangea.colorTarget).toBe("bloom");

    const lavender = recipeFor({ id: "lavender" });
    expect(lavender.silhouette).toBe("spike-clump");
    expect(lavender.leaf.painter).toBe("linear-grey");
    expect(lavender.bloom.painter).toBe("spike-lavender");
    expect(lavender.bloom.placement).toBe("tips");
    expect(lavender.stem.kind).toBe("stems");
    expect(lavender.colorTarget).toBe("bloom");

    const maple = recipeFor({ id: "maple" });
    expect(maple.silhouette).toBe("tree-layered");
    expect(maple.leaf.painter).toBe("palmate");
    expect(maple.bloom).toBeNull();
    expect(maple.stem.kind).toBe("trunk");
    expect(maple.colorTarget).toBe("leaf");
  });

  test("画笔键在四个组之间唯一，配方引用的每个画笔都存在", () => {
    const perGroup = Object.values(PAINTER_GROUPS).map((group) => Object.keys(group));
    const all = perGroup.flat();
    expect(new Set(all).size, "跨组重复的画笔键").toBe(all.length);
    expect(Object.keys(PAINTERS).sort()).toEqual([...all].sort());
    for (const painter of Object.values(PAINTERS)) expect(typeof painter).toBe("function");
    const referenced = new Set(["canopy-top"]);
    for (const recipe of [...Object.values(RECIPES), ...Object.values(FORM_DEFAULTS), ...Object.values(TYPE_DEFAULTS)]) {
      referenced.add(recipe.leaf.painter);
      if (recipe.bloom) referenced.add(recipe.bloom.painter);
    }
    for (const key of referenced) expect(hasPainter(key), `画笔 ${key} 不存在`).toBe(true);
    const unused = Object.keys(PAINTERS).filter((key) => !referenced.has(key));
    expect(unused, "注册了却没有任何配方使用的画笔").toEqual([]);
  });

  test("每种 type 的自定义植物都能解析：type:form 优先，其次 type，未知 type 退回宿根", () => {
    for (const type of PLANT_TYPES) {
      expectValidRecipe(recipeFor({ id: `custom-${type}-1`, type }), `custom ${type}`);
      expect(recipeKeyFor({ id: "custom-x", type })).toBe(type);
    }
    for (const key of Object.keys(FORM_DEFAULTS)) {
      const [type, form] = key.split(":");
      expectValidRecipe(recipeFor({ id: "custom-y", type, form }), key);
      expect(recipeKeyFor({ id: "custom-y", type, form })).toBe(key);
    }
    expect(recipeKeyFor({ id: "custom-z", type: "shrub", form: "no-such-form" })).toBe("shrub");
    expect(recipeKeyFor({ id: "custom-z", type: "alien" })).toBeNull();
    expect(recipeFor({ id: "custom-z", type: "alien" })).toBe(normalizeRecipe(TYPE_DEFAULTS.perennial));
    expect(recipeFor(null)).toBe(normalizeRecipe(TYPE_DEFAULTS.perennial));
  });

  test("custom-<目录id> 直接复用目录配方；场地既有乔木走 tree:round", () => {
    expect(recipeKeyFor({ id: "custom-maple", type: "tree" })).toBe("maple");
    expect(recipeFor({ id: "custom-maple", type: "tree" })).toBe(recipeFor({ id: "maple" }));
    expect(recipeFor({ id: "existing-tree", type: "tree", form: "round" }).silhouette).toBe("tree-round");
  });

  test("normalizeRecipe 补齐缺省字段、冻结结果、同一对象只规范化一次", () => {
    const raw = { silhouette: "dome", leaf: { painter: "ovate", color: "#4f7344", cards: 10, size: 0.2 }, bloom: { painter: "button", count: [2, 3], size: 0.1 } };
    const normalized = normalizeRecipe(raw);
    expect(normalizeRecipe(raw)).toBe(normalized);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(normalized.leaf.anchor).toBe("center");
    expect(normalized.bloom).toMatchObject({ placement: "surface", layout: "cross", anchor: "center", color: "selection" });
    expect(normalized.colorTarget).toBe("bloom");
    expect(normalized.plan.disc).toBe(true);
    expect(normalized.wind).toBeGreaterThan(0);
    expect(normalized.lod.farCards).toBeGreaterThan(0);
    expect(normalizeRecipe(null)).toBeNull();
  });

  test("组选色只染 colorTarget 指向的部件：开花物种染花、观叶物种染叶；足迹卡跟叶色", () => {
    const hydrangea = recipeFor({ id: "hydrangea" });
    expect(resolvePartStyle(hydrangea, "bloom", "#7fa8d6").color).toBe("#7fa8d6");
    expect(resolvePartStyle(hydrangea, "leaf", "#7fa8d6").color).toBe(hydrangea.leaf.color);
    expect(resolvePartStyle(hydrangea, "disc", "#7fa8d6")).toMatchObject({ painter: "canopy-top", color: hydrangea.leaf.color, wind: 0 });
    expect(resolvePartStyle(hydrangea, "stem", "#7fa8d6").color).toBe(hydrangea.stem.color);

    const maple = recipeFor({ id: "maple" });
    expect(resolvePartStyle(maple, "leaf", "#b34f5c").color).toBe("#b34f5c");
    expect(resolvePartStyle(maple, "disc", "#b34f5c").color).toBe("#b34f5c");
    expect(resolvePartStyle(maple, "bloom", "#b34f5c")).toBeNull();
    expect(resolvePartStyle(maple, "trunk", "#b34f5c").color).toBe(maple.stem.color);

    // 南天竹：果串固定红色，不随选色
    const nandina = recipeFor({ id: "nandina" });
    expect(resolvePartStyle(nandina, "bloom", "#00ff00").color).toBe(nandina.bloom.color);
    expect(resolvePartStyle(nandina, "leaf", "#00ff00").color).toBe("#00ff00");
  });
});
