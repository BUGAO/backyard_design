// 灌木组配方（12 种；B1 所有，hydrangea 是 B0 样例）。配方格式见 ./index.js 与 ../STYLE.md。
// silhouette 必须是 ../parts.js 的 SILHOUETTES 键，painter 必须是 ../painters 的 PAINTERS 键（本组键见 ../painters/shrubs.js）。
// 体型 / 画笔按设计表（docs/plans/2026-09-04-stage2/03-plant-fidelity-design.md 第 3 节）：
//   绣球 / 木绣球 shrub-mound + broad-serrate + mophead；月季 shrub-upright + pinnate-glossy + rose-layered；
//   常绿 shrub-ovoid + tiny-glossy；黄杨 dome + tiny-glossy；山茶 / 栀子 dome + glossy-ovate + rose-layered（按物种换构图）；
//   杜鹃 dome + small-ovate + funnel-mass；紫丁香 tree-shrub + heart + panicle；锦带花 shrub-arching + ovate + tubular-cluster；
//   绣线菊 shrub-mound-low + small-ovate + corymb-flat；南天竹 shrub-cane + pinnate-red（选色染叶）+ berry-cluster（固定红）。
// 密度在 STYLE.md 第 4 节的灌木预算内：叶卡 70–130、花 5–18 朵 × 布局卡数、茎 5–8（茎数由体型模板决定）。

export const shrubRecipes = {
  // （集成复审：与木绣球等同组灌木对齐密度，110 → 120 张，枝条不再从叶隙里露出来；
  //   2C 复审 V12：花球 minY -0.1，一部分花球落到冠层侧面，不全挤在顶盖上）
  hydrangea: {
    silhouette: "shrub-mound",
    leaf: { painter: "broad-serrate", color: "#4f7344", cards: 120, size: 0.25 },
    bloom: { painter: "mophead", color: "selection", count: [6, 10], size: 0.2, placement: "surface", layout: "cross3", minY: -0.1 },
    stem: { kind: "twiggy", color: "#6b5a3e" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  // 木绣球：比绣球高大、叶略大、花球更大更稀（白色雪球），叶色偏深
  // （集成复审：spread 1.8 让体型模板把卡放大 1.5 倍，叶 0.26 会长成 0.39 m 的大叶把花球全盖住 → 叶 0.18、花球更多且只落在冠层上半）
  viburnum: {
    silhouette: "shrub-mound",
    leaf: { painter: "broad-serrate", color: "#4a6e3f", cards: 130, size: 0.2 },
    bloom: { painter: "mophead", color: "selection", count: [7, 10], size: 0.22, placement: "surface", layout: "cross3", minY: 0.25 },
    stem: { kind: "twiggy", color: "#6b5a3e" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  // 灌木月季：直立枝条、羽状复叶、重瓣花朝外
  //（2C 复审 V5：90 × 0.2 的叶带太薄、枝条从叶带上方光秃地伸出、0.11 的 facing2 花对从眼高看只剩细条 →
  //  叶 120 × 0.24，枝条上限压到株高 80%（shrub-upright），花 0.15 单张朝外（facing）、minY -0.1 铺满外壳侧面）
  rose: {
    silhouette: "shrub-upright",
    leaf: { painter: "pinnate-glossy", color: "#3f6a3a", cards: 120, size: 0.24 },
    bloom: { painter: "rose-layered", color: "selection", count: [8, 14], size: 0.15, placement: "surface", layout: "facing", minY: -0.1 },
    stem: { kind: "canes", color: "#5d5a3a" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  // 常绿结构灌木：卵球形、密而小的革质叶，无花，选色染叶（默认深绿）
  //（2C 复审 V4：130 × 0.2 的细枝卡散在整个椭球体内，从中间能看穿天空 → 卡 0.3、体型 shrub-ovoid 把卡推到外壳 75% 以外，
  //  tiny-glossy 画笔加不透明的深色内叶团）
  evergreen: {
    silhouette: "shrub-ovoid",
    leaf: { painter: "tiny-glossy", color: "#31543a", cards: 130, size: 0.3 },
    stem: { kind: "twiggy", color: "#4d3f2c" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  // 小叶黄杨：矮圆顶、极密的小叶，无花，选色染叶
  // （集成复审：0.8 m 冠幅让卡缩到 0.67 倍，0.15 的小枝卡只剩 0.1 m、圆顶空心 → 卡 0.26 / 130 张把圆顶填实）
  boxwood: {
    silhouette: "dome",
    leaf: { painter: "tiny-glossy", color: "#3f6b3f", cards: 130, size: 0.26 },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.008,
    lod: { farCards: 0.5 }
  },
  // 山茶：深绿革质叶 + 覆瓦状重瓣花（rose-layered 按物种画成山茶构图）
  // （集成复审：1.5 m 冠幅把卡放大 1.25 倍，叶 0.22 → 0.28 m 的大叶稀疏空心、0.1 的花只剩细条 → 叶 0.15 / 130 张，花 0.14 / 10–16 朵）
  //（2C 复审 V6：facing2 的成对花卡在高圆顶上从眼高看是扁平的椭圆 → 单张朝外（facing）、0.19、minY 0 铺满整个外壳）
  camellia: {
    silhouette: "dome",
    leaf: { painter: "glossy-ovate", color: "#2f5233", cards: 130, size: 0.2 },
    bloom: { painter: "rose-layered", color: "selection", count: [10, 16], size: 0.19, placement: "surface", layout: "facing", minY: 0 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  // 杜鹃：小叶轮生 + 漏斗花挤成花团，花量大
  azalea: {
    silhouette: "dome",
    leaf: { painter: "small-ovate", color: "#476b3d", cards: 90, size: 0.16 },
    bloom: { painter: "funnel-mass", color: "selection", count: [10, 16], size: 0.14, placement: "surface", layout: "facing2" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.5 }
  },
  // 栀子：深绿革质叶 + 白色蜡质重瓣花（rose-layered 按物种画成栀子构图，白花靠深描边分瓣）
  // （集成复审：90 张 0.17 m 卡的圆顶漏空、白花只剩细条 → 120 张，花 0.13 / 8–12 朵）
  //（2C 复审 V6：同山茶，白花改单张朝外 0.18、minY 0）
  gardenia: {
    silhouette: "dome",
    leaf: { painter: "glossy-ovate", color: "#2e5a35", cards: 120, size: 0.24 },
    bloom: { painter: "rose-layered", color: "selection", count: [8, 12], size: 0.18, placement: "surface", layout: "facing", minY: 0 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  // 紫丁香：丛生小乔木状（多主干）、心形叶、圆锥花序从冠层表面直立长出（base 锚 + minY 只落在冠层上部）
  //（集成复审：乔木型体把 2 m 冠幅的卡缩到 0.83 倍，120 张 0.2 m 的心形叶盖不住 2 m 的冠、花序也太小 → 叶 0.34 / 130 张，花序 0.3 / 12–18 支）
  lilac: {
    silhouette: "tree-shrub",
    leaf: { painter: "heart", color: "#4b7040", cards: 130, size: 0.34 },
    bloom: { painter: "panicle", color: "selection", count: [12, 18], size: 0.28, placement: "surface", layout: "cross", anchor: "base", minY: 0.3 },
    stem: { kind: "trunk", color: "#5b4a3a" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.4 }
  },
  // 锦带花：拱形枝条下垂、卵形叶、漏斗花簇沿枝分布
  weigela: {
    silhouette: "shrub-arching",
    leaf: { painter: "ovate", color: "#4d7442", cards: 100, size: 0.22 },
    bloom: { painter: "tubular-cluster", color: "selection", count: [10, 16], size: 0.13, placement: "surface", layout: "facing2" },
    stem: { kind: "canes", color: "#6a5a45" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  // 绣线菊：低矮圆丘、亮绿小叶、平顶伞房花序朝上（flat 布局只落在冠层顶部）
  //（集成复审：0.9 m 冠幅让卡缩到 0.78 倍，90 张 0.125 m 的小叶卡太稀 → 0.2 / 120 张）
  spirea: {
    silhouette: "shrub-mound-low",
    leaf: { painter: "small-ovate", color: "#5a8a48", cards: 120, size: 0.2 },
    bloom: { painter: "corymb-flat", color: "selection", count: [10, 18], size: 0.12, placement: "surface", layout: "flat", minY: 0.35 },
    stem: { kind: "twiggy", color: "#6a5a45" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  // 南天竹：5–7 根直立茎、羽状复叶挂在茎上半段（选色染叶，默认秋红），果串固定红色、站在茎顶（tips + base 锚）
  nandina: {
    silhouette: "shrub-cane",
    leaf: { painter: "pinnate-red", color: "#c25545", cards: 70, size: 0.24 },
    bloom: { painter: "berry-cluster", color: "#c8382e", count: [3, 5], size: 0.14, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "canes", color: "#7a5a3a", count: [5, 7], radius: 0.008 },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  }
};
