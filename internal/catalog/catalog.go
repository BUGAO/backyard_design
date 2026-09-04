package catalog

import "backyard-design/internal/domain"

func DefaultDesignState() domain.DesignState {
	return domain.DefaultDesignState()
}

func DefaultGardenTemplate() domain.GardenTemplate {
	return domain.GardenTemplate{
		ID:          "south-backyard-v1",
		Name:        "南向后院（李子树 + 挡土墙）",
		Description: "内置示例后院：雪松木栅栏、灰色砌块挡土墙、中央台阶、成年李子树、上层种植台地与下层草坪。",
		WidthM:      12.8,
		DepthM:      8.6,
		Builtin:     true,
		Zones: []domain.GardenZone{
			{ID: "sunny-side-beds", Name: "向阳侧花床", Light: "full-sun", Water: "medium", PH: "neutral", Constraints: []string{"成年冠幅不得侵入台阶通道"}},
			{ID: "plum-shade", Name: "李子树半阴区", Light: "partial-shade", Water: "moist", PH: "slightly-acidic", Constraints: []string{"李子树根区内避免深挖"}},
			{ID: "retaining-wall-edge", Name: "挡土墙沿", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"选低矮植物，保持墙体与台阶视线通透"}},
			{ID: "fence-evergreen", Name: "栅栏常绿背景带", Light: "partial-sun", Water: "medium", PH: "slightly-acidic", Constraints: []string{"保留冬季结构与栅栏检修通道"}},
			{ID: "stair-clearance", Name: "中央台阶与平台净空", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"灌木与乔木不得阻挡动线"}},
			{ID: "lower-lawn-edge", Name: "下层草坪边缘", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"使用耐踩踏的镶边植物与观赏草"}},
		},
		PlantableAreas: []domain.SpatialArea{
			{ID: "sunny-west-bed", ZoneID: "sunny-side-beds", Name: "西侧向阳花床", Shape: "rectangle", X: -3.9, Z: -0.55, Width: 3.4, Depth: 1.9},
			{ID: "sunny-east-bed", ZoneID: "sunny-side-beds", Name: "东侧向阳花床", Shape: "rectangle", X: 3.3, Z: -0.55, Width: 4.6, Depth: 1.9},
			{ID: "plum-shade-bed", ZoneID: "plum-shade", Name: "李子树半阴花床", Shape: "rectangle", X: 0, Z: -2.05, Width: 3.2, Depth: 2.2},
			{ID: "fence-evergreen-bed", ZoneID: "fence-evergreen", Name: "栅栏常绿种植带", Shape: "rectangle", X: 0, Z: -3.5, Width: 12, Depth: 0.7},
			{ID: "retaining-wall-bed", ZoneID: "retaining-wall-edge", Name: "挡土墙沿种植带", Shape: "rectangle", X: 0, Z: 1.15, Width: 11.6, Depth: 1.1},
			{ID: "lower-lawn-edge-bed", ZoneID: "lower-lawn-edge", Name: "草坪镶边带", Shape: "rectangle", X: 0, Z: 3.25, Width: 12, Depth: 1.5},
		},
		ExclusionAreas: []domain.SpatialArea{
			{ID: "plum-root-zone", Name: "李子树根系保护区", Shape: "circle", X: 0, Z: -2, Radius: 0.72},
			{ID: "retaining-wall-setback", Name: "挡土墙种植退线", Shape: "rectangle", X: 0, Z: 0.18, Width: 12, Depth: 0.36},
		},
		// 中央台阶与平台是一块小径表面（六边形：旧 1.9×2.3 矩形禁植区的子集，
		// 南端两角各切 0.2 m 斜角）；植株落在其上报「通行净空」硬警告。
		// 顶点相对锚点 (0, 0.65)，前端 fixtures.js 逐字镜像同一组数字。
		Surfaces: []domain.SpatialArea{
			{ID: "stair-path", Name: "中央台阶与平台", Shape: "polygon", Surface: "path", X: 0, Z: 0.65,
				Points: [][2]float64{{-0.95, -1.15}, {0.95, -1.15}, {0.95, 0.85}, {0.75, 1.15}, {-0.75, 1.15}, {-0.95, 0.85}}},
		},
		// 立体地形与硬景观全部数据化：上层台地 + 挡土墙 + 中央台阶 +
		// 后侧雪松栅栏 + 石板平台 + 成年李子树，尺寸与旧硬编码场景一致。
		Terraces: []domain.Terrace{
			// 从后边界（z≈-4.3）一直延伸到挡土墙中线（z≈0.15），
			// 栅栏、常绿带、李子树全部落在台地上。
			{ID: "upper-terrace", Name: "上层种植台地", X: 0, Z: -2.08, Width: 12.8, Depth: 4.45, Elevation: 0.82},
		},
		Structures: []domain.Structure{
			{ID: "retaining-wall", Kind: "retaining-wall", Name: "灰色砌块挡土墙", X: 0, Z: 0.15, Width: 12.8, Depth: 0.38, Height: 0.78, Color: "#8d8f86"},
			{ID: "central-stairs", Kind: "stairs", Name: "中央台阶", X: 0, Z: -0.05, Width: 1.55, Depth: 1.9, Height: 0.82, Steps: 6, Color: "#bdb7a8"},
			{ID: "rear-fence", Kind: "fence", Name: "后侧雪松栅栏", X: 0, Z: -3.6, Width: 12.8, Depth: 0.15, Height: 1.65, Color: "#a86d3e"},
			{ID: "stair-landing", Kind: "platform", Name: "台阶下石板平台", X: 0, Z: 2.0, Width: 2.25, Depth: 1.8, Height: 0.06, Color: "#d7c7aa"},
			{ID: "plum-tree", Kind: "tree", Name: "成年李子树", X: 0, Z: -2.0, Width: 2.9, Depth: 2.9, Height: 2.9, Color: "#728c5a"},
		},
	}
}

// DefaultPlants is the built-in curated plant library. Costs are RMB per
// plant at typical nursery container sizes. Habit enums are documented on
// domain.PlantProfile.
func DefaultPlants() []domain.PlantProfile {
	return []domain.PlantProfile{
		// —— 灌木 ——
		{ID: "hydrangea", CommonName: "绣球", Label: "Hydrangea macrophylla / paniculata", Type: "shrub", Form: "globe", DisplayColor: "#7fa8d6", Light: "partial-shade", Water: "moist", PH: "slightly-acidic", InterestMonths: []int{6, 7, 8, 9, 10, 11}, Maintenance: "medium", MatureHeightM: 1.4, MatureSpreadM: 1.3, SpacingM: 1.25, CostLow: 45, CostHigh: 90, Notes: "适合树荫下的斑驳光照，需稳定水分并覆盖护根物。"},
		{ID: "rose", CommonName: "灌木月季", Label: "Rosa hybrids (shrub)", Type: "shrub", DisplayColor: "#d96f85", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6, 7, 8, 9, 10}, Maintenance: "high", MatureHeightM: 1.1, MatureSpreadM: 1.1, SpacingM: 1.0, CostLow: 25, CostHigh: 60, Notes: "需全日照与良好通风，建议滴灌，定期修剪防病。"},
		{ID: "evergreen", CommonName: "常绿结构灌木", Label: "Buxus / Ilex / Rhododendron", Type: "shrub", DisplayColor: "#31543a", Light: "partial-sun", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{1, 2, 3, 4, 5, 10, 11, 12}, Maintenance: "low", Evergreen: true, MatureHeightM: 1.6, MatureSpreadM: 1.2, SpacingM: 1.2, CostLow: 40, CostHigh: 100, Notes: "构成冬季骨架与安静背景。"},
		{ID: "boxwood", CommonName: "小叶黄杨", Label: "Buxus sinica", Type: "shrub", Form: "dome", DisplayColor: "#3f6b3f", Light: "partial-sun", Water: "medium", PH: "neutral", InterestMonths: []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}, Maintenance: "low", Evergreen: true, MatureHeightM: 0.8, MatureSpreadM: 0.8, SpacingM: 0.6, CostLow: 15, CostHigh: 35, Notes: "耐修剪，适合矮篱与花境镶边骨架。"},
		{ID: "camellia", CommonName: "山茶", Label: "Camellia japonica", Type: "shrub", Form: "dome", DisplayColor: "#c2455a", Light: "partial-shade", Water: "medium", PH: "acidic", InterestMonths: []int{1, 2, 3, 4, 11, 12}, Maintenance: "medium", Evergreen: true, MatureHeightM: 2.0, MatureSpreadM: 1.5, SpacingM: 1.5, CostLow: 60, CostHigh: 150, Notes: "冬春开花，需酸性土与半阴环境，忌西晒。"},
		{ID: "azalea", CommonName: "杜鹃", Label: "Rhododendron simsii", Type: "shrub", Form: "dome", DisplayColor: "#e0527c", Light: "partial-shade", Water: "moist", PH: "acidic", InterestMonths: []int{3, 4, 5}, Maintenance: "medium", Evergreen: true, MatureHeightM: 1.0, MatureSpreadM: 1.0, SpacingM: 0.8, CostLow: 25, CostHigh: 60, Notes: "浅根性，需酸性疏松土与稳定湿度。"},
		{ID: "gardenia", CommonName: "栀子", Label: "Gardenia jasminoides", Type: "shrub", Form: "dome", DisplayColor: "#f5f2e6", Light: "partial-sun", Water: "moist", PH: "acidic", InterestMonths: []int{5, 6, 7}, Maintenance: "medium", Evergreen: true, MatureHeightM: 1.2, MatureSpreadM: 1.0, SpacingM: 0.9, CostLow: 20, CostHigh: 50, Notes: "花香浓郁，碱性土易黄化，注意补铁。"},
		{ID: "lilac", CommonName: "紫丁香", Label: "Syringa oblata", Type: "shrub", DisplayColor: "#a48ac2", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5}, Maintenance: "low", MatureHeightM: 2.5, MatureSpreadM: 2.0, SpacingM: 1.8, CostLow: 60, CostHigh: 150, Notes: "春季芳香，耐寒耐旱，花后轻剪。"},
		{ID: "weigela", CommonName: "锦带花", Label: "Weigela florida", Type: "shrub", DisplayColor: "#d97a9b", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5, 6}, Maintenance: "low", MatureHeightM: 1.5, MatureSpreadM: 1.5, SpacingM: 1.2, CostLow: 30, CostHigh: 70, Notes: "皮实好养，花量大，适合花境中景。"},
		{ID: "spirea", CommonName: "绣线菊", Label: "Spiraea japonica", Type: "shrub", DisplayColor: "#e08aa8", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6, 7}, Maintenance: "low", MatureHeightM: 0.9, MatureSpreadM: 0.9, SpacingM: 0.7, CostLow: 20, CostHigh: 45, Notes: "紧凑耐寒，适合花境前中景成片种植。"},
		{ID: "viburnum", CommonName: "木绣球", Label: "Viburnum macrocephalum", Type: "shrub", Form: "globe", DisplayColor: "#eef2e4", Light: "partial-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5}, Maintenance: "low", MatureHeightM: 2.0, MatureSpreadM: 1.8, SpacingM: 1.5, CostLow: 50, CostHigh: 120, Notes: "春季白色大花球，耐半阴。"},
		{ID: "nandina", CommonName: "南天竹", Label: "Nandina domestica", Type: "shrub", DisplayColor: "#c25545", Light: "partial-sun", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{1, 2, 10, 11, 12}, Maintenance: "low", Evergreen: true, MatureHeightM: 1.2, MatureSpreadM: 0.8, SpacingM: 0.7, CostLow: 20, CostHigh: 45, Notes: "秋冬红叶红果，为冬季提供色彩。"},
		// —— 乔木 ——
		{ID: "osmanthus", CommonName: "桂花", Label: "Osmanthus fragrans", Type: "tree", DisplayColor: "#e8c26a", Light: "full-sun", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{9, 10}, Maintenance: "low", Evergreen: true, MatureHeightM: 3.5, MatureSpreadM: 2.5, SpacingM: 2.5, CostLow: 150, CostHigh: 400, Notes: "秋季浓香，常绿小乔木，注意预留冠幅空间。"},
		{ID: "maple", CommonName: "鸡爪槭", Label: "Acer palmatum", Type: "tree", DisplayColor: "#b34f5c", Light: "partial-shade", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{4, 5, 9, 10, 11}, Maintenance: "low", MatureHeightM: 3.0, MatureSpreadM: 2.5, SpacingM: 2.5, CostLow: 200, CostHigh: 600, Notes: "秋色出众，忌暴晒与大风，适合半阴角落做焦点。"},
		{ID: "crape-myrtle", CommonName: "紫薇", Label: "Lagerstroemia indica", Type: "tree", DisplayColor: "#d271a8", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{7, 8, 9}, Maintenance: "low", MatureHeightM: 3.5, MatureSpreadM: 2.5, SpacingM: 2.5, CostLow: 120, CostHigh: 350, Notes: "盛夏长花期，耐热耐旱，树皮观赏性强。"},
		{ID: "magnolia", CommonName: "玉兰", Label: "Yulania denudata", Type: "tree", DisplayColor: "#f0e3ef", Light: "full-sun", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{3, 4}, Maintenance: "low", MatureHeightM: 5.0, MatureSpreadM: 3.5, SpacingM: 3.5, CostLow: 200, CostHigh: 500, Notes: "早春先花后叶，成年体量大，小花园慎用。"},
		// —— 宿根 ——
		{ID: "peony", CommonName: "芍药", Label: "Paeonia lactiflora", Type: "perennial", Form: "globe", DisplayColor: "#f0d7d2", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5, 6}, Maintenance: "medium", MatureHeightM: 0.9, MatureSpreadM: 0.85, SpacingM: 0.9, CostLow: 20, CostHigh: 45, Notes: "浅栽于向阳排水良好处，忌深植。"},
		{ID: "perennial", CommonName: "蓝紫宿根组合", Label: "Nepeta / Salvia / Lavandula mix", Type: "perennial", Form: "spike", DisplayColor: "#8f7bb7", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{5, 6, 7, 8, 9, 10}, Maintenance: "low", MatureHeightM: 0.6, MatureSpreadM: 0.5, SpacingM: 0.45, CostLow: 8, CostHigh: 18, Notes: "柔化墙沿与路缘，招蜂引蝶。"},
		{ID: "iris", CommonName: "鸢尾", Label: "Iris germanica / tectorum", Type: "perennial", Form: "fan", DisplayColor: "#7a68b5", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5}, Maintenance: "low", MatureHeightM: 0.7, MatureSpreadM: 0.4, SpacingM: 0.35, CostLow: 6, CostHigh: 15, Notes: "剑形叶提供线条感，花后叶片仍具结构。"},
		{ID: "daylily", CommonName: "萱草", Label: "Hemerocallis hybrids", Type: "perennial", Form: "cup", DisplayColor: "#e8a13c", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{6, 7, 8}, Maintenance: "low", MatureHeightM: 0.6, MatureSpreadM: 0.5, SpacingM: 0.4, CostLow: 6, CostHigh: 15, Notes: "极皮实，成片效果好。"},
		{ID: "hosta", CommonName: "玉簪", Label: "Hosta hybrids", Type: "perennial", Form: "rosette", DisplayColor: "#6f9c61", Light: "partial-shade", Water: "moist", PH: "neutral", InterestMonths: []int{6, 7, 8}, Maintenance: "low", MatureHeightM: 0.5, MatureSpreadM: 0.7, SpacingM: 0.6, CostLow: 10, CostHigh: 30, Notes: "阴生花境的观叶主力，防蛞蝓。"},
		{ID: "astilbe", CommonName: "落新妇", Label: "Astilbe chinensis", Type: "perennial", Form: "plume", DisplayColor: "#d97a9b", Light: "partial-shade", Water: "moist", PH: "slightly-acidic", InterestMonths: []int{6, 7}, Maintenance: "low", MatureHeightM: 0.6, MatureSpreadM: 0.45, SpacingM: 0.4, CostLow: 10, CostHigh: 25, Notes: "羽状花序，与玉簪、蕨类是经典阴生组合。"},
		{ID: "heuchera", CommonName: "矾根", Label: "Heuchera hybrids", Type: "perennial", Form: "rosette", DisplayColor: "#8a4a6b", Light: "partial-shade", Water: "medium", PH: "neutral", InterestMonths: []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}, Maintenance: "low", Evergreen: true, MatureHeightM: 0.35, MatureSpreadM: 0.35, SpacingM: 0.3, CostLow: 8, CostHigh: 20, Notes: "彩叶常绿，冬季仍保持色彩，适合前景。"},
		{ID: "fern", CommonName: "观赏蕨", Label: "Matteuccia / Dryopteris", Type: "perennial", Form: "rosette", DisplayColor: "#4a7340", Light: "shade", Water: "moist", PH: "slightly-acidic", InterestMonths: []int{4, 5, 6, 7, 8, 9, 10}, Maintenance: "low", MatureHeightM: 0.6, MatureSpreadM: 0.6, SpacingM: 0.5, CostLow: 10, CostHigh: 25, Notes: "深阴湿润处的质感植物。"},
		{ID: "lavender", CommonName: "薰衣草", Label: "Lavandula angustifolia", Type: "perennial", Form: "spike", DisplayColor: "#9a7fd1", Light: "full-sun", Water: "low", PH: "alkaline", InterestMonths: []int{5, 6, 7}, Maintenance: "medium", Evergreen: true, MatureHeightM: 0.5, MatureSpreadM: 0.5, SpacingM: 0.4, CostLow: 8, CostHigh: 20, Notes: "需极佳排水与全日照，忌闷湿，南方雨季注意。"},
		{ID: "salvia", CommonName: "林荫鼠尾草", Label: "Salvia nemorosa", Type: "perennial", Form: "spike", DisplayColor: "#5d55a8", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{5, 6, 7, 8, 9}, Maintenance: "low", MatureHeightM: 0.5, MatureSpreadM: 0.4, SpacingM: 0.35, CostLow: 8, CostHigh: 18, Notes: "蓝紫色穗状花，花后重剪可复花。"},
		{ID: "catmint", CommonName: "猫薄荷", Label: "Nepeta faassenii", Type: "perennial", Form: "spike", DisplayColor: "#8f9fd6", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{5, 6, 7, 8, 9}, Maintenance: "low", MatureHeightM: 0.45, MatureSpreadM: 0.5, SpacingM: 0.4, CostLow: 6, CostHigh: 15, Notes: "长花期镶边植物，耐旱皮实。"},
		{ID: "echinacea", CommonName: "松果菊", Label: "Echinacea purpurea", Type: "perennial", Form: "daisy", DisplayColor: "#c65d8a", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{6, 7, 8, 9}, Maintenance: "low", MatureHeightM: 0.8, MatureSpreadM: 0.45, SpacingM: 0.4, CostLow: 8, CostHigh: 18, Notes: "夏秋花境主力，花后果球冬季仍具观赏性。"},
		{ID: "rudbeckia", CommonName: "金光菊", Label: "Rudbeckia fulgida", Type: "perennial", Form: "daisy", DisplayColor: "#e8b23c", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{7, 8, 9}, Maintenance: "low", MatureHeightM: 0.7, MatureSpreadM: 0.45, SpacingM: 0.4, CostLow: 6, CostHigh: 15, Notes: "金黄色花海，与观赏草搭配自然风。"},
		{ID: "shasta-daisy", CommonName: "大滨菊", Label: "Leucanthemum superbum", Type: "perennial", Form: "daisy", DisplayColor: "#f5f3e8", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6, 7}, Maintenance: "low", MatureHeightM: 0.7, MatureSpreadM: 0.5, SpacingM: 0.4, CostLow: 6, CostHigh: 15, Notes: "清爽白花，衔接各色花境。"},
		{ID: "phlox", CommonName: "天蓝绣球", Label: "Phlox paniculata", Type: "perennial", Form: "globe", DisplayColor: "#d96f9b", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{6, 7, 8}, Maintenance: "medium", MatureHeightM: 0.7, MatureSpreadM: 0.5, SpacingM: 0.45, CostLow: 8, CostHigh: 20, Notes: "夏季花量大，注意通风防白粉病。"},
		{ID: "delphinium", CommonName: "大花飞燕草", Label: "Delphinium elatum", Type: "perennial", Form: "spike", DisplayColor: "#4a6fc2", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6}, Maintenance: "high", MatureHeightM: 1.2, MatureSpreadM: 0.4, SpacingM: 0.4, CostLow: 10, CostHigh: 25, Notes: "蓝色竖线条，需立支柱防倒伏，怕热。"},
		{ID: "sedum", CommonName: "八宝景天", Label: "Hylotelephium spectabile", Type: "perennial", Form: "globe", DisplayColor: "#d98a9b", Light: "full-sun", Water: "low", PH: "neutral", InterestMonths: []int{8, 9, 10}, Maintenance: "low", MatureHeightM: 0.45, MatureSpreadM: 0.4, SpacingM: 0.35, CostLow: 5, CostHigh: 12, Notes: "极耐旱，秋季粉色花序，冬季枯序仍具结构。"},
		{ID: "dianthus", CommonName: "石竹", Label: "Dianthus chinensis", Type: "perennial", Form: "mound", DisplayColor: "#d95d7a", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{4, 5, 6, 9, 10}, Maintenance: "low", MatureHeightM: 0.3, MatureSpreadM: 0.3, SpacingM: 0.25, CostLow: 4, CostHigh: 10, Notes: "低矮镶边，春秋两季开花。"},
		// —— 观赏草 ——
		{ID: "grass", CommonName: "观赏草组合", Label: "Pennisetum / Deschampsia / Sesleria", Type: "grass", Form: "blade", DisplayColor: "#c5a36b", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{7, 8, 9, 10, 11, 12, 1, 2}, Maintenance: "low", MatureHeightM: 0.75, MatureSpreadM: 0.65, SpacingM: 0.65, CostLow: 10, CostHigh: 25, Notes: "秋冬动感与逆光质感，早春平茬一次。"},
		{ID: "miscanthus", CommonName: "细叶芒", Label: "Miscanthus sinensis", Type: "grass", Form: "blade", DisplayColor: "#cdb28a", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{8, 9, 10, 11, 12, 1, 2}, Maintenance: "low", MatureHeightM: 1.6, MatureSpreadM: 0.9, SpacingM: 0.9, CostLow: 15, CostHigh: 35, Notes: "高大背景草，秋季银色花序。"},
		{ID: "carex", CommonName: "苔草", Label: "Carex oshimensis", Type: "grass", Form: "blade", DisplayColor: "#c9b458", Light: "partial-shade", Water: "medium", PH: "neutral", InterestMonths: []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}, Maintenance: "low", Evergreen: true, MatureHeightM: 0.4, MatureSpreadM: 0.4, SpacingM: 0.35, CostLow: 8, CostHigh: 18, Notes: "常绿耐阴草，金边品种可点亮阴角。"},
		// —— 球根 ——
		{ID: "tulip", CommonName: "郁金香", Label: "Tulipa hybrids", Type: "bulb", Form: "cup", DisplayColor: "#e0483c", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{3, 4}, Maintenance: "medium", MatureHeightM: 0.4, MatureSpreadM: 0.15, SpacingM: 0.12, CostLow: 3, CostHigh: 6, Notes: "秋植球根，南方多作一年生消耗性种植。"},
		{ID: "narcissus", CommonName: "洋水仙", Label: "Narcissus hybrids", Type: "bulb", Form: "cup", DisplayColor: "#f2d23c", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{2, 3, 4}, Maintenance: "low", MatureHeightM: 0.35, MatureSpreadM: 0.15, SpacingM: 0.12, CostLow: 3, CostHigh: 6, Notes: "可自然化多年复花，花后留叶养球。"},
		{ID: "allium", CommonName: "大花葱", Label: "Allium giganteum", Type: "bulb", Form: "globe", DisplayColor: "#9a5fc2", Light: "full-sun", Water: "dry-medium", PH: "neutral", InterestMonths: []int{5, 6}, Maintenance: "low", MatureHeightM: 0.9, MatureSpreadM: 0.25, SpacingM: 0.2, CostLow: 8, CostHigh: 15, Notes: "紫色球形花序，从宿根丛中穿插而出。"},
		{ID: "lily", CommonName: "百合", Label: "Lilium hybrids", Type: "bulb", Form: "cup", DisplayColor: "#f2a8c2", Light: "full-sun", Water: "medium", PH: "slightly-acidic", InterestMonths: []int{6, 7}, Maintenance: "medium", MatureHeightM: 1.0, MatureSpreadM: 0.3, SpacingM: 0.25, CostLow: 5, CostHigh: 12, Notes: "喜头晒脚凉，基部宜有低矮植物遮护。"},
		// —— 藤本 ——
		{ID: "clematis", CommonName: "铁线莲", Label: "Clematis hybrids", Type: "climber", DisplayColor: "#8a5fc2", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6, 7, 8}, Maintenance: "medium", MatureHeightM: 2.5, MatureSpreadM: 1.0, SpacingM: 1.0, CostLow: 25, CostHigh: 60, Notes: "藤本皇后，需攀附支架，根部喜阴凉。"},
		{ID: "climbing-rose", CommonName: "藤本月季", Label: "Rosa hybrids (climbing)", Type: "climber", DisplayColor: "#d96f85", Light: "full-sun", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5, 6, 9, 10}, Maintenance: "high", MatureHeightM: 3.0, MatureSpreadM: 1.5, SpacingM: 1.5, CostLow: 30, CostHigh: 80, Notes: "覆盖栅栏与墙面，需牵引绑扎与冬剪。"},
		{ID: "honeysuckle", CommonName: "金银花", Label: "Lonicera japonica", Type: "climber", DisplayColor: "#f2e2a8", Light: "partial-sun", Water: "medium", PH: "neutral", InterestMonths: []int{5, 6, 7}, Maintenance: "low", MatureHeightM: 3.0, MatureSpreadM: 1.5, SpacingM: 1.5, CostLow: 15, CostHigh: 40, Notes: "芳香皮实，长势旺需控制范围。"},
		// —— 地被 ——
		{ID: "ajuga", CommonName: "筋骨草", Label: "Ajuga reptans", Type: "groundcover", Form: "spike", DisplayColor: "#5d6fc2", Light: "partial-shade", Water: "medium", PH: "neutral", InterestMonths: []int{4, 5}, Maintenance: "low", Evergreen: true, MatureHeightM: 0.15, MatureSpreadM: 0.4, SpacingM: 0.3, CostLow: 4, CostHigh: 10, Notes: "耐阴地被，春季蓝紫色花穗。"},
		{ID: "thyme", CommonName: "铺地百里香", Label: "Thymus serpyllum", Type: "groundcover", Form: "mound", DisplayColor: "#c2a8d6", Light: "full-sun", Water: "low", PH: "neutral", InterestMonths: []int{6, 7}, Maintenance: "low", MatureHeightM: 0.1, MatureSpreadM: 0.4, SpacingM: 0.3, CostLow: 4, CostHigh: 10, Notes: "耐旱耐踩踏，填充石缝与路缘。"},
	}
}
