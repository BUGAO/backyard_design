// Chinese display labels for the machine enums used across the backend.

export const LIGHT_OPTIONS = [
  ["full-sun", "全日照"],
  ["partial-sun", "半日照"],
  ["partial-shade", "半阴"],
  ["shade", "全阴"]
];

export const WATER_OPTIONS = [
  ["low", "少水耐旱"],
  ["dry-medium", "偏干"],
  ["medium", "中等"],
  ["moist", "湿润"]
];

export const PH_OPTIONS = [
  ["acidic", "酸性"],
  ["slightly-acidic", "微酸性"],
  ["neutral", "中性"],
  ["alkaline", "碱性"]
];

export const MAINTENANCE_OPTIONS = [
  ["low", "低维护"],
  ["medium", "中等维护"],
  ["high", "高维护"]
];

export const PLANT_TYPE_OPTIONS = [
  ["tree", "乔木"],
  ["shrub", "灌木"],
  ["perennial", "宿根"],
  ["grass", "观赏草"],
  ["bulb", "球根"],
  ["climber", "藤本"],
  ["groundcover", "地被"]
];

const lookup = (options) => Object.fromEntries(options);
const lightMap = lookup(LIGHT_OPTIONS);
const waterMap = lookup(WATER_OPTIONS);
const phMap = lookup(PH_OPTIONS);
const maintenanceMap = lookup(MAINTENANCE_OPTIONS);
const typeMap = lookup(PLANT_TYPE_OPTIONS);

export const lightLabel = (value) => lightMap[value] || value;
export const waterLabel = (value) => waterMap[value] || value;
export const phLabel = (value) => phMap[value] || value;
export const maintenanceLabel = (value) => maintenanceMap[value] || value;
export const plantTypeLabel = (value) => typeMap[value] || value;

// 硬景观结构种类（domain.Structure.Kind）
export const STRUCTURE_KIND_LABELS = {
  "retaining-wall": "挡土墙",
  stairs: "台阶",
  fence: "围栏",
  platform: "平台",
  tree: "现有乔木"
};

export const structureKindLabel = (value) => STRUCTURE_KIND_LABELS[value] || value;

export const CATEGORY_LABELS = {
  lightFit: "光照匹配",
  waterFit: "水分匹配",
  soilFit: "土壤匹配",
  seasonalInterest: "季相覆盖",
  maintenance: "维护负担",
  structureLayering: "结构层次"
};

export const VERDICT_LABELS = {
  matches: "符合设计",
  "needs-revision": "需修改",
  "reference-only": "仅供参考"
};

export const TAG_LABELS = {
  layout: "布局",
  scale: "比例",
  "plant-identity": "植物形象",
  season: "季节",
  hardscape: "硬质景观"
};

// 表面材质种类（domain.SurfaceKinds：template.surfaces[].surface；键序与 geometry.SURFACE_KINDS 一致）
export const SURFACE_KIND_LABELS = {
  path: "小径",
  paving: "铺装",
  gravel: "砾石",
  lawn: "草坪",
  deck: "木平台"
};

export const SURFACE_OPTIONS = Object.entries(SURFACE_KIND_LABELS);

export const surfaceKindLabel = (value) => SURFACE_KIND_LABELS[value] || value;

// 多边形绘制中的提示（工具条替换视角提示、状态栏「正在绘制X」都用它）：文案放在标签层，
// usePolygonDraw / SceneToolbar / useDesignEditor 共用，store 层不再反向依赖交互层。
export const DRAW_HINT = "点击添加顶点 · 点首个顶点或 Enter 闭合 · Backspace 退一步 · Esc 取消";
