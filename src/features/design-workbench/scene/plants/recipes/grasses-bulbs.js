// 观赏草 3 + 球根 4 配方（B4 所有）。格式见 ./index.js 与 ../STYLE.md；体型 / 画笔按设计表（03 第 3 节）：
//   观赏草组合 grass    fountain      / blade      / bottlebrush-plume（染叶；穗固定米粉色）
//   细叶芒 miscanthus   fountain-tall / blade      / silver-plume（染叶；穗固定银白）
//   苔草 carex          fountain-low  / fine-blade / 无花（染叶）
//   郁金香 tulip        bulb-stem     / sword      / cup-tulip
//   洋水仙 narcissus    bulb-stem     / linear     / narcissus-corona
//   大花葱 allium       bulb-stem     / strap      / allium-sphere
//   百合 lily           bulb-stem     / lanceolate / trumpet-recurved
// 球根的叶画笔归宿根组（STYLE.md 第 6 节），这里直接引用。观赏草的组选色染叶（草的主体是叶），穗色固定，
// 这样选深红得到紫叶狼尾草、选绿得到夏季观赏草，穗始终是米粉 / 银白。
// 密度按 STYLE.md 第 4 节：观赏草 叶 24–36 / 穗 5–10 / 秆 5–10（上限 160）；球根 叶 5–9 / 花 1–4 / 茎 1–3（上限 90）。
// 花与茎的数量区间写成一致，让每根花茎顶上都有花。
// 卡边长以目录成株尺寸为准：bulb-stem 体型按 高度 ÷ 0.4 放大（上限 1.5 倍；2C 复审 V10：×2 让大花葱 / 百合的叶伸到
// 冠幅 2.3–2.9 倍之外），所以它们的 size 按放大后的实物尺寸倒推，叶卡 0.16 左右。

const CULM = "#a89a6a"; // 草秆（STYLE.md 色表）
const BULB_STEM = "#6f9a62";

export const grassBulbRecipes = {
  // 观赏草组合（狼尾草 / 发草 / 蓝禾）：0.75 m 喷泉状叶丛，秆顶瓶刷穗略高于叶
  grass: {
    silhouette: "fountain",
    leaf: { painter: "blade", color: "#8fa35c", cards: 32, size: 0.42, anchor: "base" },
    bloom: { painter: "bottlebrush-plume", color: "#d8bea3", count: [6, 9], size: 0.22, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: CULM, count: [6, 9], radius: 0.004, height: [0.78, 0.95] },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.045,
    lod: { farCards: 0.5 }
  },
  // 细叶芒：1.6 m 高大背景草，叶丛近 1 m，银穗高出叶丛
  miscanthus: {
    silhouette: "fountain-tall",
    leaf: { painter: "blade", color: "#9aab63", cards: 36, size: 0.9, anchor: "base" },
    bloom: { painter: "silver-plume", color: "#e6dccb", count: [7, 10], size: 0.3, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#b8a879", count: [7, 10], radius: 0.005, height: [0.75, 0.9] },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.05,
    lod: { farCards: 0.5 }
  },
  // 金边苔草：0.4 m 常绿低矮叶丛，无花无秆（2C 复审：0.34 的叶卡拱到冠幅两倍之外 → 0.26）
  carex: {
    silhouette: "fountain-low",
    leaf: { painter: "fine-blade", color: "#c9b458", cards: 30, size: 0.26, anchor: "base" },
    colorTarget: "leaf",
    plan: { disc: true },
    wind: 0.03,
    lod: { farCards: 0.6 }
  },
  // 郁金香：几片宽剑叶托着 2–3 根花梗，梗顶一只杯
  tulip: {
    silhouette: "bulb-stem",
    leaf: { painter: "sword", color: "#6f9a62", cards: 5, size: 0.17, anchor: "base" },
    bloom: { painter: "cup-tulip", color: "selection", count: [2, 3], size: 0.11, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: BULB_STEM, count: [2, 3], radius: 0.005 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  },
  // 洋水仙：线形叶丛，2–3 朵花朝外上方（facing 卡）
  narcissus: {
    silhouette: "bulb-stem",
    leaf: { painter: "linear", color: "#6f9a62", cards: 7, size: 0.18, anchor: "base" },
    bloom: { painter: "narcissus-corona", color: "selection", count: [2, 3], size: 0.09, placement: "tips", layout: "facing" },
    stem: { kind: "stems", color: BULB_STEM, count: [2, 3], radius: 0.004 },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  },
  // 大花葱：带状基生叶（×1.5 后约 0.25 m），1–2 根粗梗顶着 0.14 m 的紫球
  allium: {
    silhouette: "bulb-stem",
    leaf: { painter: "strap", color: "#6f9a62", cards: 5, size: 0.16, anchor: "base" },
    bloom: { painter: "allium-sphere", color: "selection", count: [1, 2], size: 0.1, placement: "tips", layout: "cross", anchor: "base" },
    stem: { kind: "stems", color: "#7fa06a", count: [1, 2], radius: 0.006, height: [0.75, 0.85] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.025,
    lod: { farCards: 0.7 }
  },
  // 百合：披针叶丛（×1.5 后约 0.25 m），2–3 根花茎，茎顶一簇反卷喇叭花（facing2 两张卡）
  lily: {
    silhouette: "bulb-stem",
    leaf: { painter: "lanceolate", color: "#4f7a45", cards: 9, size: 0.16, anchor: "base" },
    bloom: { painter: "trumpet-recurved", color: "selection", count: [2, 3], size: 0.13, placement: "tips", layout: "facing2" },
    stem: { kind: "stems", color: "#5f7a45", count: [2, 3], radius: 0.006, height: [0.72, 0.88] },
    colorTarget: "bloom",
    plan: { disc: true },
    wind: 0.02,
    lod: { farCards: 0.7 }
  }
};
