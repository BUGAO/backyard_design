// 与后端 catalog.DefaultGardenTemplate 对应的内置模板夹具（人工同步），
// 含数据化的台地与硬景观结构，以及表面列表（surfaces）。
export function createBuiltinTemplate() {
  return {
    id: "south-backyard-v1",
    name: "南向后院（李子树 + 挡土墙）",
    builtin: true,
    widthM: 12.8,
    depthM: 8.6,
    zones: [
      { id: "sunny-side-beds", name: "向阳侧花床", light: "full-sun", water: "medium", ph: "neutral", constraints: [] },
      { id: "plum-shade", name: "李子树半阴区", light: "partial-shade", water: "moist", ph: "slightly-acidic", constraints: [] },
      { id: "retaining-wall-edge", name: "挡土墙沿", light: "full-sun", water: "dry-medium", ph: "neutral", constraints: [] }
    ],
    plantableAreas: [
      { id: "sunny-west-bed", zoneId: "sunny-side-beds", name: "西侧向阳花床", shape: "rectangle", x: -3.9, z: -0.55, width: 3.4, depth: 1.9 },
      { id: "retaining-wall-bed", zoneId: "retaining-wall-edge", name: "挡土墙沿种植带", shape: "rectangle", x: 0, z: 1.15, width: 11.6, depth: 1.1 }
    ],
    exclusionAreas: [
      { id: "plum-root-zone", name: "李子树根系保护区", shape: "circle", x: 0, z: -2, radius: 0.72 }
    ],
    // 中央台阶与平台是小径表面（六边形，旧 1.9×2.3 矩形的子集：南端两角切 0.2m 斜角），
    // points 相对锚点 (x, z)；数字与 catalog.DefaultGardenTemplate 逐字一致。
    surfaces: [
      {
        id: "stair-path",
        name: "中央台阶与平台",
        shape: "polygon",
        surface: "path",
        x: 0,
        z: 0.65,
        points: [[-0.95, -1.15], [0.95, -1.15], [0.95, 0.85], [0.75, 1.15], [-0.75, 1.15], [-0.95, 0.85]]
      }
    ],
    terraces: [
      { id: "upper-terrace", name: "上层种植台地", x: 0, z: -2.08, width: 12.8, depth: 4.45, elevation: 0.82 }
    ],
    structures: [
      { id: "retaining-wall", kind: "retaining-wall", name: "灰色砌块挡土墙", x: 0, z: 0.15, width: 12.8, depth: 0.38, height: 0.78, color: "#8d8f86" },
      { id: "central-stairs", kind: "stairs", name: "中央台阶", x: 0, z: -0.05, width: 1.55, depth: 1.9, height: 0.82, steps: 6, color: "#bdb7a8" },
      { id: "rear-fence", kind: "fence", name: "后侧雪松栅栏", x: 0, z: -3.6, width: 12.8, depth: 0.15, height: 1.65, color: "#a86d3e" },
      { id: "stair-landing", kind: "platform", name: "台阶下石板平台", x: 0, z: 2.0, width: 2.25, depth: 1.8, height: 0.06, color: "#d7c7aa" },
      { id: "plum-tree", kind: "tree", name: "成年李子树", x: 0, z: -2.0, width: 2.9, depth: 2.9, height: 2.9, color: "#728c5a" }
    ]
  };
}

export function createDefaultState() {
  return {
    templateId: "south-backyard-v1",
    plants: [
      { plantId: "hydrangea", zoneId: "plum-shade", x: -0.7, z: -1.65, count: 3, color: "#e8b9c8", enabled: true, specimens: [{ id: "hydrangea-1", x: -1.3, z: -1.15 }, { id: "hydrangea-2", x: -1.5, z: -2.6 }, { id: "hydrangea-3", x: 0.7, z: -1.2 }] },
      { plantId: "rose", zoneId: "sunny-side-beds", x: -4.28, z: -0.7, count: 4, color: "#d96f85", enabled: true, specimens: [{ id: "rose-1", x: -5, z: -1.3 }, { id: "rose-2", x: -3.55, z: -1.3 }, { id: "rose-3", x: -5, z: -0.1 }, { id: "rose-4", x: -3.55, z: -0.1 }] },
      { plantId: "peony", zoneId: "sunny-side-beds", x: 3.2, z: -0.55, count: 6, color: "#f0d7d2", enabled: true, specimens: [{ id: "peony-1", x: 2, z: -1.05 }, { id: "peony-2", x: 3.2, z: -1.05 }, { id: "peony-3", x: 4.4, z: -1.05 }, { id: "peony-4", x: 2, z: -0.05 }, { id: "peony-5", x: 3.2, z: -0.05 }, { id: "peony-6", x: 4.4, z: -0.05 }] },
      { plantId: "evergreen", zoneId: "fence-evergreen", x: -0.17, z: -3.5, count: 8, color: "#31543a", enabled: true, specimens: [{ id: "evergreen-1", x: -5.4, z: -3.5 }, { id: "evergreen-2", x: -4, z: -3.5 }, { id: "evergreen-3", x: -2.5, z: -3.5 }, { id: "evergreen-4", x: 0, z: -3.5 }, { id: "evergreen-5", x: 1.5, z: -3.5 }, { id: "evergreen-6", x: 3, z: -3.5 }, { id: "evergreen-7", x: 4.3, z: -3.5 }, { id: "evergreen-8", x: 5.6, z: -3.5 }] },
      { plantId: "perennial", zoneId: "retaining-wall-edge", x: 0, z: 1.15, count: 18, color: "#8f7bb7", enabled: true, specimens: [{ id: "perennial-1", x: -5.4, z: 1.15 }, { id: "perennial-2", x: -4.85, z: 1.15 }, { id: "perennial-3", x: -4.3, z: 1.15 }, { id: "perennial-4", x: -3.75, z: 1.15 }, { id: "perennial-5", x: -3.2, z: 1.15 }, { id: "perennial-6", x: -2.65, z: 1.15 }, { id: "perennial-7", x: -2.1, z: 1.15 }, { id: "perennial-8", x: -1.55, z: 1.15 }, { id: "perennial-9", x: -1, z: 1.15 }, { id: "perennial-10", x: 1, z: 1.15 }, { id: "perennial-11", x: 1.55, z: 1.15 }, { id: "perennial-12", x: 2.1, z: 1.15 }, { id: "perennial-13", x: 2.65, z: 1.15 }, { id: "perennial-14", x: 3.2, z: 1.15 }, { id: "perennial-15", x: 3.75, z: 1.15 }, { id: "perennial-16", x: 4.3, z: 1.15 }, { id: "perennial-17", x: 4.85, z: 1.15 }, { id: "perennial-18", x: 5.4, z: 1.15 }] },
      { plantId: "grass", zoneId: "lower-lawn-edge", x: -0.05, z: 3.2, count: 10, color: "#8fa35c", enabled: true, specimens: [{ id: "grass-1", x: -5, z: 3.2 }, { id: "grass-2", x: -3.9, z: 3.2 }, { id: "grass-3", x: -2.8, z: 3.2 }, { id: "grass-4", x: -1.7, z: 3.2 }, { id: "grass-5", x: -0.6, z: 3.2 }, { id: "grass-6", x: 0.5, z: 3.2 }, { id: "grass-7", x: 1.6, z: 3.2 }, { id: "grass-8", x: 2.7, z: 3.2 }, { id: "grass-9", x: 3.8, z: 3.2 }, { id: "grass-10", x: 4.9, z: 3.2 }] }
    ],
    customPlants: [
      {
        id: "custom-maple",
        name: "鸡爪槭",
        type: "tree",
        zoneId: "plum-shade",
        count: 1,
        color: "#b34f5c",
        light: "partial-shade",
        water: "medium",
        ph: "slightly-acidic",
        maintenance: "low",
        matureHeightM: 2.2,
        matureSpreadM: 0.9,
        spacingM: 0.9,
        interestMonths: [4, 5, 6, 9, 10, 11]
      }
    ],
    style: {
      mood: "warm, cozy, four-season cottage garden",
      palette: "soft pink, blush, cream, lavender-purple, layered greens, warm cedar, gray stone",
      maintenance: "moderate DIY maintenance",
      imageView: "wide straight-on front view from the lower lawn toward the retaining wall and upper planting terrace",
      hardscapeNote: "keep central stairs open; add tidy gravel and large-stone landing near the stairs"
    }
  };
}
