// 乔木 4 + 藤本 3 + 地被 2 配方（B2 所有，B0 已完成 maple 样例）。格式见 ./index.js 与 ../STYLE.md。
//
// 密度对照 STYLE.md 第 4 节：乔木叶 180–260 / 花 ≤ 24 朵；藤本叶 90–110 / 花 8–18 朵 / 花架 4；地被叶 18–40 / 花 5–16 朵。
// 画笔：本组自有 palmate / sparse-ovate / tiny / axillary-dots / cup-large / star-flat / tubular-pair / button-mass；
// 紫薇（ovate / panicle）、藤本月季（pinnate-glossy / rose-layered）、筋骨草（small-ovate / spike）直接引用灌木组与宿根组的键。
// 树皮色取 STYLE.md 色表：槭 #4a3b33、紫薇 #a58a6d、玉兰 #6d6258；花架木色 #8a6f4d。
// 阶段 3：四种乔木都带 skeleton（STYLE.md 第 8 节）——树干 / 分枝用 CC0 扫描件骨架，叶 / 花卡落在扫描件的叶位上；
// silhouette 仍保留，骨架加载期间与骨架缺失时退回程序化体型。

export const treeClimberGroundcoverRecipes = {
  // —— 乔木 ——
  // 桂花：常绿密冠小乔木，革质深绿叶；金黄小花成团藏在叶腋（scatter 散在冠内），选色染花
  //（集成复审：散在 250 张叶卡的密冠深处完全看不见 → tree-round-dense 体型把 scatter 推到冠层外壳（scatterBias 0.82），花数 / 卡略增）
  osmanthus: {
    silhouette: "tree-round-dense",
    skeleton: "tree-upright",
    leaf: { painter: "glossy-ovate", color: "#2f5a35", cards: 250, size: 0.28 },
    bloom: { painter: "axillary-dots", color: "selection", count: [20, 24], size: 0.32, placement: "scatter", layout: "facing" },
    stem: { kind: "trunk", color: "#5a4636" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.015,
    lod: { farCards: 0.4 }
  },
  // 鸡爪槭：分层树冠、掌状叶，观叶——选色染叶（B0 样例）
  maple: {
    silhouette: "tree-layered",
    skeleton: "tree-spreading",
    leaf: { painter: "palmate", color: "#b34f5c", cards: 240, size: 0.34 },
    stem: { kind: "trunk", color: "#4a3b33" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.028,
    lod: { farCards: 0.4 }
  },
  // 紫薇：花瓶形树冠、光滑浅褐树皮；圆锥花序顶生在冠层上层的外壳上，底锚站在冠面上
  //（集成复审：3.5 m 的树上 0.23 m 的花序几乎看不见 → 0.3 / 14–20 支、anchor base；
  //  2C 复审 V7：minY 0.35 让花序全挤在冠顶 16% 的高度带、特写里只在画框上沿露一点粉 → minY -0.2 落到上层冠的侧面）
  "crape-myrtle": {
    silhouette: "tree-vase",
    skeleton: "tree-upright",
    leaf: { painter: "ovate", color: "#4f7a45", cards: 240, size: 0.3 },
    bloom: { painter: "panicle", color: "selection", count: [18, 24], size: 0.34, placement: "surface", layout: "cross", anchor: "base", minY: -0.2 },
    stem: { kind: "trunk", color: "#a58a6d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.022,
    lod: { farCards: 0.4 }
  },
  // 玉兰：直立树冠，先花后叶——大而疏的叶卡（亮绿新叶）+ 满冠的杯形大花（浅色选色时画笔用相对暗色勾边）
  //（集成复审：3.5 m 冠幅把卡放大 1.46 倍，0.3 的叶卡长成 0.44 m 把 0.26 m 的花全遮住 → 叶 0.22，花 0.24 / 20–24 朵铺满整个冠面）
  magnolia: {
    silhouette: "tree-upright",
    skeleton: "tree-upright",
    leaf: { painter: "sparse-ovate", color: "#6b9455", cards: 180, size: 0.22 },
    // 验收复审：5 m 树上 0.28 m 的白杯在天空前几乎看不见 → 0.36（数量按 STYLE.md 乔木上限 24 不变）
    bloom: { painter: "cup-large", color: "selection", count: [20, 24], size: 0.36, placement: "surface", layout: "facing2", minY: -0.3 },
    stem: { kind: "trunk", color: "#6d6258" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.018,
    lod: { farCards: 0.4 }
  },
  // —— 藤本（方尖碑花架）——
  // 铁线莲：大而平展的星形花朝外
  clematis: {
    silhouette: "obelisk",
    leaf: { painter: "ovate", color: "#4a7040", cards: 96, size: 0.18 },
    bloom: { painter: "star-flat", color: "selection", count: [10, 16], size: 0.14, placement: "surface", layout: "facing" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  // 藤本月季：羽状光泽叶 + 重瓣花（单张朝外；2C 复审 V9：0.11 的成对卡在 2 m 花架上只剩几道粉色细条 → 0.16 朝外）
  "climbing-rose": {
    silhouette: "obelisk",
    leaf: { painter: "pinnate-glossy", color: "#3f6a3a", cards: 110, size: 0.2 },
    bloom: { painter: "rose-layered", color: "selection", count: [10, 18], size: 0.16, placement: "surface", layout: "facing" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.5 }
  },
  // 金银花：成对的管状花（画笔内一半提白），叶色略灰
  honeysuckle: {
    silhouette: "obelisk",
    leaf: { painter: "ovate", color: "#537a47", cards: 104, size: 0.17 },
    bloom: { painter: "tubular-pair", color: "selection", count: [10, 16], size: 0.13, placement: "surface", layout: "facing" },
    stem: { kind: "frame", color: "#8a6f4d" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.5 }
  },
  // —— 地被 ——
  // 筋骨草：贴地的深色叶丛（base 锚从基盘长出）+ 直立的蓝紫花穗
  ajuga: {
    silhouette: "spike-clump",
    leaf: { painter: "small-ovate", color: "#3f4a3a", cards: 26, size: 0.12, anchor: "base" },
    bloom: { painter: "spike", color: "selection", count: [5, 8], size: 0.12, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#4f6a3f", count: [5, 8], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.012,
    lod: { farCards: 0.5 }
  },
  // 铺地百里香：匍匐的小叶垫（俯视枝叶卡）+ 平铺在垫面上的粉紫小花团
  thyme: {
    silhouette: "mat",
    leaf: { painter: "tiny", color: "#5f7a4a", cards: 40, size: 0.1 },
    bloom: { painter: "button-mass", color: "selection", count: [10, 16], size: 0.08, placement: "surface", layout: "flat" },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.006,
    lod: { farCards: 0.5 }
  }
};
