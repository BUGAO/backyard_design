# 多边形床位与表面材质（小径 / 铺装 / 砾石 / 草坪 / 木平台）设计

> 规划 agent 产出，2026-09-04。实现时以 `00-plan.md` 的裁决为准。

## 0. 关键事实

- `SpatialArea` 的 rect/circle 判定在后端 `internal/spatial/spatial.go` 与前端 `geometry.js insideArea` 各有一份，且都以 `x/z` 为中心；所有移动 / 微调 / 夹紧 / 落点 / 标高（`surfaceYAt` 取 `groundYAt(area.x, area.z)`）都只依赖中心。
- `rules.go:61` 只用 `location.FeatureID` 出硬警告，`exclusionMessage` 对 `stair-path` 特判出 `path_clearance`；`rules_test.TestEvaluateUsesSpatialCoordinatesForPathAndSoilFit` 断言 `(0, 0.8)` 处的月季必须得到 `path_clearance`，`TestDefaultDesignHasExplicitSpecimensAndNoHardWarnings` 要求默认设计零硬警告 —— 内置模板改造必须保住这两条。
- `GardenScene.jsx` 的 `data-scene-signature` 区域段格式是 `${id}:${x}:${z}:${w||r}:${d}`，`Workbench.test` 断言子串 `retaining-wall-bed:0:1.15:11.6`，**只能追加、不能插入**。
- 拖拽层：`useDragTool.dispatch` 按 `target.kind` 分发（plant → `onMovePlant`，其余 → `onMoveTemplateItem(kind,id,roundTo(x),roundTo(z))`）；`dragMath.dragTargetCenter/BaseY` 按 kind 取中心与基座；批次由 `onDragStart/onDragEnd` 收口。`shouldIgnorePointerMissed()` 只看 `interactionStore.drag`。
- plan 模式下 OrbitControls `LEFT = PAN`，空白处按下即平移；lawn `onClick` 走 `isLawnMiss`（delta ≤ 3px 才算点空）。
- `useDesignEditor.addAndAttach` 在没有 `sceneApiRef/bridgeRef`（jsdom）时退化为"只添加"，这是 Workbench 测试能覆盖新按钮的前提。
- `three@0.185` 有 `Shape / ShapeGeometry / ExtrudeGeometry`（`ShapeGeometry` 的 UV 就是顶点的世界坐标，`ExtrudeGeometry` 用 `WorldUVGenerator`）；drei 10 有 `Line`、`Html`；lucide 有 `PenTool`。
- 存储是 JSON 透传，内置模板每次启动 `UpsertBuiltinTemplate` 重播；API 层目前对模板零校验。

## 1. 数据模型

### 1.1 决定：第三个列表 `surfaces`

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 表面放进 `exclusionAreas` 加 `surface` 字段 | 规则 / prompts 零改动 | `lawn`/`gravel` 表面会变成"禁植"硬警告；卡片、标签仍叫"禁植区" |
| **B. 新增 `GardenTemplate.Surfaces []SpatialArea`（采用）** | 语义正确：禁植区 = 看不见的约束，表面 = 看得见的材质；每种材质可声明是否阻挡种植 | Go 三处各加 ~10 行；前端 `findTemplateItem` 等 +1 分支 |

`shape: "polygon"` 同时适用于三个列表。

### 1.2 类型（Go `internal/domain/types.go`）

```go
const (
	ShapeRectangle = "rectangle"
	ShapeCircle    = "circle"
	ShapePolygon   = "polygon"
	MaxPolygonPoints = 64
)

type SpatialArea struct {
	ID, ZoneID, Name, Shape string
	X, Z, Width, Depth, Radius float64
	// Shape == "polygon"：顶点相对 (X, Z) 的偏移（米），≥3 个，绕向不限。
	Points  [][2]float64 `json:"points,omitempty"`
	// 仅 surfaces 列表使用：path | paving | gravel | lawn | deck
	Surface string `json:"surface,omitempty"`
}

type GardenTemplate struct {
	…
	ExclusionAreas []SpatialArea `json:"exclusionAreas"`
	Surfaces       []SpatialArea `json:"surfaces,omitempty"`   // 新增
	…
}

type SurfaceKind struct {
	ID, Label, PromptNoun string
	BlocksPlanting        bool
}
var SurfaceKinds = []SurfaceKind{
	{"path", "小径", "stone garden path", true},
	{"paving", "铺装", "paved patio", true},
	{"gravel", "砾石", "gravel area", false},
	{"lawn", "草坪", "lawn", false},
	{"deck", "木平台", "wooden deck", true},
}
func SurfaceKindByID(id string) (SurfaceKind, bool)
```

**坐标：相对中心。** 现有全部以 `x/z` 为锚的代码零改动；整体拖动只写两个字段。**不变量**：`x/z` 是锚点；前端每次顶点编辑命令后把锚点归一为面积质心（`normalizePolygonArea`）。

### 1.3 校验（Go，`internal/spatial/spatial.go`，API 层调用）

```go
func ValidateTemplate(t domain.GardenTemplate) error
func ValidateArea(list string, a domain.SpatialArea) error
```
规则：`Shape ∈ {"", rectangle, circle, polygon}`；polygon：`3 ≤ len(Points) ≤ 64`，坐标有限且 |v| ≤ 1000，`PolygonArea ≥ 0.01`，相邻重复点拒绝，`IsSimplePolygon` 为 false 时返回 `errors.New("多边形「名称」的边不能相交")`。**不做重写 / 归一**。

### 1.4 迁移

- 数据库零迁移（字段 `omitempty`）。
- 内置模板启动重播：`stair-path` 从 `ExclusionAreas` 移到 `Surfaces`。
- 用户此前另存的自定义模板副本仍带 `stair-path` 禁植区：`exclusionMessage` 保留 `case "stair-path"` 分支。
- 前端：所有读取处 `template.surfaces || []`；`fixtures.createBuiltinTemplate()` 手工镜像。
- `resetTerrainCommand` 顺带拷 `surfaces`。

## 2. 后端

### 2.1 `internal/spatial/spatial.go`

```go
type SpatialLocation struct {           // domain/types.go
	ZoneID    string `json:"zoneId,omitempty"`
	FeatureID string `json:"featureId,omitempty"`
	SurfaceID string `json:"surfaceId,omitempty"`   // 新增
}

func ResolvePosition(t domain.GardenTemplate, x, z float64) domain.SpatialLocation  // exclusions → surfaces → plantable
func Contains(area domain.SpatialArea, x, z float64) bool
func PointInPolygon(points [][2]float64, px, pz float64) bool       // 射线法 + 边界包含
func PolygonArea(points [][2]float64) float64
func PolygonBounds(points [][2]float64) (minX, minZ, maxX, maxZ float64)
func IsSimplePolygon(points [][2]float64) bool
```

`PointInPolygon`（前端逐字同构）：
```
inside := false
for i, j := 0, n-1; i < n; j, i = i, i+1 {
    if onSegment(p, P[i], P[j]) { return true }
    if (P[i].z > pz) != (P[j].z > pz) {
        x := P[i].x + (pz-P[i].z)*(P[j].x-P[i].x)/(P[j].z-P[i].z)
        if px < x { inside = !inside }
    }
}
onSegment：|cross| ≤ 1e-9·max(1, 边长) 且 p 落在包围盒内（±1e-9）
```

### 2.2 `internal/rules/rules.go`

```go
if location.SurfaceID != "" {
	if area, kind, ok := surfaceFor(template, location.SurfaceID); ok && kind.BlocksPlanting {
		code, text := "surface_conflict", fmt.Sprintf("%s 落在%s「%s」上，这里不能种植。", plant.CommonName, kind.Label, area.Name)
		if kind.ID == "path" { code, text = "path_clearance", fmt.Sprintf("%s 阻挡了「%s」的通行净空。", plant.CommonName, area.Name) }
		result.HardWarnings = append(result.HardWarnings, message(code, "hard", text, selection.PlantID, specimen.ID, area.ID))
	}
}
```
`lawn`/`gravel` 上的植株不报表面冲突，仍按床外逻辑报 `outside_plantable_area`。

### 2.3 `internal/prompts/prompts.go`

- `DesignBrief` 加 `Surfaces []BriefSurface{ID, Name, Kind; WidthM, DepthM, AreaM2}`。
- `describeTerrain` 追加 `"a stone garden path about 1.9 m by 2.3 m"` 类句子（`kind.PromptNoun`）。
- 阻挡种植的表面也进 `Constraints`。
- `Compose` 的负约束动态拼：存在 `deck` 表面时去掉 `"no deck"`。

### 2.4 `internal/catalog/catalog.go`：`stair-path` 变成小径表面

```go
Surfaces: []domain.SpatialArea{
	{ID: "stair-path", Name: "中央台阶与平台", Shape: "polygon", Surface: "path", X: 0, Z: 0.65,
	 Points: [][2]float64{{-0.95, -1.15}, {0.95, -1.15}, {0.95, 0.85}, {0.75, 1.15}, {-0.75, 1.15}, {-0.95, 0.85}}},
},
```
旧矩形的子集：南端两角切 0.2m 斜角，默认设计的 34 株全部仍在其外；`(0, 0.8)` 仍在内。`fixtures.js` 逐字镜像同一组数字，并从 `exclusionAreas` 删除 `stair-path`。

### 2.5 `internal/api/router.go`

POST/PUT 模板解码后 `spatial.ValidateTemplate` → 400 中文 message。

### 2.6 Go 测试

| 文件 | 用例 |
|---|---|
| `spatial_test.go` | 正方形内点 / 边上 / 顶点 true，`(1.0001,0)` false；凹 U 形缺口 false、臂内 true；相对偏移；`IsSimplePolygon` 蝴蝶结 false；`PolygonArea` U 形 = 8；`ResolvePosition` 内置模板 `(0,0.8).SurfaceID == "stair-path"`；`ValidateTemplate` 2 点 / 自交 / 未知 surface 报错 |
| `rules_test.go` | 多边形禁植区 → `spatial_conflict`；`path` 表面 → `path_clearance`；`lawn` 表面 → 无 `surface_conflict`；默认设计仍零硬警告 |
| `prompts_test.go` | prompt 含 `"stone garden path"`；brief.Surfaces 含 stair-path；deck 存在时不含 `"no deck"` |
| `api_test.go` | POST 含 polygon 床 + path 表面 → 201，GET 后 `Points` 逐元素相等；POST 2 点多边形 → 400 |

## 3. 前端几何（`geometry.js`）

```js
export const SURFACE_KINDS = ["path", "paving", "gravel", "lawn", "deck"];
export const SURFACE_Y = 0.03;            // 表面片高于草坪 / 台地顶面（在 0.02 的平面网格之上）
export const EXCLUSION_Y = 0.065;
export const VERTEX_SNAP_M = 0.1;
export const MIN_POLYGON_POINTS = 3, MAX_POLYGON_POINTS = 64;

export function isPolygon(area)
export function areaPoints(area)                          // → abs [[x,z],…]
export function relativePoints(absPoints, x, z)
export function pointInPolygon(points, px, pz)            // 与 Go 逐字同构
export function areaContains(area, x, z)                  // 取代 insideArea
export function polygonArea(points) / polygonCentroid(points) / polygonBounds(points)
export function isSimplePolygon(points) / isSimplePolyline(points, next)
export function areaFootprint(area)                       // { x, z, width, depth }：多边形取包围盒
export function areaTopY(template, areaKind, area)        // area: ground+BED_SLAB_HEIGHT；surface: +SURFACE_Y；exclusion: +EXCLUSION_Y
export function rectPolygonPoints(width, depth) / circlePolygonPoints(radius, segments = 16)
export function normalizePolygonArea(area, absPoints)     // 归心 + rel(roundTo 0.01)，删 width/depth/radius
export function snapPoint(x, z, step = VERTEX_SNAP_M)
export function clampPolygonPoints(template, absPoints)
export function insertPolygonPoint / removePolygonPoint / edgeMidpoints / nearestVertex
export function shapePoints2D(relPoints)                  // [[x, -z],…]：THREE.Shape 的 2D 坐标
export function defaultPolygonPoints(template, spec, at)  // 无画布时的兜底
```
修改：`surfaceYAt` 用 `areaContains`；`findTemplateItem` 加 `kind === "surface"`；`nextTemplateDropPoint` 的 centers 加 `template.surfaces`。

`labels.js`：`SURFACE_KIND_LABELS`、`SURFACE_OPTIONS`、`surfaceKindLabel()`。

## 4. 渲染

| 项 | 做法 |
|---|---|
| 顺序 | lawn → terraces → **surfaces**（`SurfacePatch`）→ beds → exclusions |
| 多边形床 `BedSlab` | `<group position={[x, y, z]} rotation={[-π/2,0,0]}>` + `<extrudeGeometry args={[shape, { depth: BED_SLAB_HEIGHT, bevelEnabled: false }]} />`；2D 点必须是 `(x, −z)`（`shapePoints2D` 单测锁定）；用 JSX 几何让 r3f 自动 dispose |
| 表面 `SurfacePatch` | `shapeGeometry`（多边形）或 plane/circle；`y = groundYAt(anchor) + SURFACE_Y`；`onPointerDown → beginDrag(e, { kind:"surface", id })`；`useHoverable({ kind:"surface" })`；`receiveShadow` |
| 材质 `scene/surfaceMaterials.js` | 第一步纯色：path `#c9b99a`、paving `#b9b3a6`、gravel `#cfc6b2`、lawn `#9cb86f`、deck `#a87c4f`；第二步程序化 `CanvasTexture`（米制 repeat） |
| 多边形禁植区 | `shapeGeometry`，红色半透明 |
| 描边 | `markers.jsx` 新增 `PolygonOutline({ points, y, color, opacity, lineWidth = 2 })` 用 drei `Line`；软渲染退化 `lineLoop` |
| 顶点手柄 `scene/PolygonHandles.jsx` | 选中多边形且 `interactive` 时：每顶点 `cylinderGeometry(0.12, 0.12, 0.04)`，`onPointerDown → beginDrag(e, { kind:"vertex", areaKind, id, index })`；每条边中点半透明小柱 `onPointerDown → beginDrag(e, { kind:"vertex", areaKind, id, index: i+1, insert: true, at: midpoint })` |
| 台地感知 | 整片跟随锚点处地面标高 |
| 绘制预览 `scene/DrawPreview.jsx` | 订阅 `interactionStore.draw`：折线 + 橡皮筋、闭合虚线、首顶点环、≥3 点时半透明填充 |
| plan 符号 | 表面与多边形床的标签交给 F1 的 PlanSymbols（`itemOutlines/itemLabels` 处理 `surfaces` 与 `areaPoints`） |

## 5. 编辑工具（Workflow 2A 阶段 3，串行）

### 5.1 状态层

```js
export const SURFACE_DEFAULTS = { path:{width:3,depth:0.9}, paving:{width:2.4,depth:1.8}, gravel:{width:2.4,depth:1.8}, lawn:{width:3,depth:2}, deck:{width:3,depth:2.4} };
addSurfaceCommand(doc, ctx, id, surface, at)
addPolygonAreaCommand(doc, ctx, id, spec /* {areaKind, surface?} */, absPoints)   // snap → clamp → 校验 → normalizePolygonArea；area 同时建 zone
updateAreaPointsCommand(doc, ctx, areaKind, id, absPoints)       // 非法返回原 doc
moveVertexCommand(doc, ctx, areaKind, id, index, x, z)           // snapPoint 后同值 → 原 doc
insertVertexCommand(doc, ctx, areaKind, id, index, at?)
removeVertexCommand(doc, ctx, areaKind, id, index)               // 只在 ≥4 点时
convertAreaToPolygonCommand(doc, ctx, areaKind, id)              // rect → 4 角，circle → 16 段
```
`templateItemName("surface", …)`、`removeTemplateItemCommand` / `renameAreaCommand` 加 surface；`reconcileSelection` 对 `vertexIndex` 越界退化；`selectionPosition` 顶点返回绝对坐标。store 动作：`addSurface`、`addPolygonArea`、`updateAreaPoints`、`moveVertex`、`insertVertex`、`removeVertex`、`convertAreaToPolygon`；`select` 接受 `{ kind, id, vertexIndex }`；`deleteSelection` 有 `vertexIndex` 时删点（=3 时拒绝并提示）；`nudgeSelection` 有 `vertexIndex` → `moveVertex`。

### 5.2 交互层

`interactionStore`：`draw: null | { spec, points, cursor, closable }`。`cursor.js` 优先级 `["drag", "tool", "ghost", "hover"]`。

`useDragTool.js`（增量）：options 加 `onMoveVertex`、`onInsertVertex`；`dispatch` 的 `vertex` 分支；`beginDrag` 开头绘制中返回 false；顶点目标 `onSelect({ kind: areaKind, id, vertexIndex })`；`insert:true` 时批次已开后调 `onInsertVertex`；`shouldIgnorePointerMissed()` 加 `draw !== null`。`dragMath`：vertex 的中心与基座（`areaTopY`）。

`interaction/usePolygonDraw.js`：
```js
export function usePolygonDraw({ bridgeRef, templateRef, sceneElementRef, onCommit, onCancel, onReject })
  → { beginDraw(spec), addVertex(x, z), undoVertex(), finishDraw(), cancelDraw(), isDrawing() }
```
OrbitControls 保持 enabled；`pointerup` 且 `movedPx ≤ 3` 且在画布内 → 加点或闭合；`pointermove` rAF 更新 `cursor/closable`（首顶点半径：正交 `12px / zoom`，透视 0.3m）；`keydown`（capture）Enter/Escape/Backspace；拒绝经 `onReject`。`sceneApi.js` 合入 `beginDraw/cancelDraw/finishDraw/isDrawing`。

### 5.3 门面

`drawPolygonArea(spec)`（有相机桥 → beginDraw；否则直接 `addPolygonArea(spec, defaultPolygonPoints(...))`）、`commitPolygon`、`cancelPolygon`、`rejectPolygon`、`addSurface(surface, at)`、`placeFromPalette: case "surface"`、`targetName(vertex)`。

### 5.4 面板与卡片

`BuildPanel`：`[＋种植床] [多边形种植床] [＋矩形禁植区] [＋圆形禁植区] [多边形禁植区]`；表面 `[小径] [铺装] [砾石] [草坪] [木平台]`（aria-label `添加小径` 等；内含 `PaletteHandle payload={{ kind:"surface", surface }}`）。`paletteDrag.js`：`PAYLOAD_KINDS` 加 `"surface"`。

`SelectionCard`：`surface` → `AreaCard isSurface`（`<select aria-label="表面类型">`）；rect/circle 有「转为多边形」；polygon 显示 `顶点 N 个 · 面积 X.X m²` + 顶点行（X/Z、删除顶点、取消选择顶点）。

`SceneToolbar`：`DRAW_HINT = "点击添加顶点 · 点首个顶点或 Enter 闭合 · Backspace 退一步 · Esc 取消"`。`useEditorShortcuts` 守卫加 `isDrawing()`。

## 6. 与地形求解器的关系

`pointerToGround.js` 零改动；顶点手柄 `dragTargetBaseY = areaTopY`；绘制期间 pointer-missed 被吞；从库拖入表面走盒子幽灵；视角切换保留绘制会话。

## 7. 测试

| 层 | 用例 |
|---|---|
| 几何 `geometry.polygon.test.js` | `pointInPolygon` 与 Go 相同夹具；`polygonCentroid/Bounds/Area`；`rect/circlePolygonPoints`；插入/删除点；`snapPoint(1.26,-0.04) → [1.3, 0]`；蝴蝶结 false；`normalizePolygonArea` 归心；`clampPolygonPoints`；`shapePoints2D([[1,2]]) → [[1,-2]]`；`areaContains` 多边形床抬 `surfaceYAt`；`findTemplateItem("surface")` |
| 状态 | `addPolygonArea` 一条历史 + zone；`updateAreaPoints` 非法返回原 doc；`moveVertex` 吸附/归心/同位不入历史；插入+拖 一条；`removeVertex` 3 点拒绝；`convertAreaToPolygon`；`deleteSelection` 带 `vertexIndex` |
| 拖拽 `useDragTool.test.js` | vertex 目标派发 `onMoveVertex`；`insert:true` 顺序；绘制中 `beginDrag` 返回 false |
| 绘制 `usePolygonDraw.test.js` | 加点、>3px 不加点、Backspace、Enter <3 点拒绝、靠近首点闭合、自交拒绝、Esc、输入框内 Enter 放行 |
| 签名 `GardenScene.test.jsx` | 含 `stair-path:0:0.65:0:0:polygon:path:-0.95/-1.15;…`；旧前缀不变 |
| 工作台 `Workbench.test.jsx` | 建造模式 `添加小径`（兜底默认多边形）→ `已选中小径 1`、`表面类型` = path；改为 paving；`添加种植床` → `转为多边形` → `顶点 4 个`；拖入 `{kind:"surface",surface:"deck"}` |
| Playwright `scripts/verify-polygon.mjs` | 俯视 → 建造 → `添加小径` → 草坪空白四点点击 → Enter → 签名含 4 个吸附点、标签「小径 1」；拖顶点 100px → 首点变化，⌘Z 复原；种植模式 attach 山茶落在小径内 → 评分里出现「通行净空」（需 Go 服务） |

## 8. 模块所有权（对应 00-plan 的 P / G / C）

| 角色 | 文件 |
|---|---|
| P 后端 Go | `internal/domain/types.go`、`spatial/spatial.go`、`rules/rules.go`、`prompts/prompts.go`、`catalog/catalog.go`、`api/router.go` + 各 `_test.go` |
| G 几何 + 渲染 | `geometry.js`、`labels.js`、`fixtures.js`、`scene/Terrain.jsx`、`scene/markers.jsx`、`scene/PolygonHandles.jsx`、`scene/DrawPreview.jsx`、`scene/surfaceMaterials.js`、`GardenScene.jsx` 签名段（SEAM）、`geometry.polygon.test.js` |
| C 编辑工具（串行） | `store/commands.js`、`store/editorStore.js`、`store/useDesignEditor.js`、`interaction/{useDragTool,dragMath,interactionStore,cursor,usePolygonDraw,sceneApi,paletteDrag}.js`、`panels/BuildPanel.jsx`、`scene/SceneToolbar.jsx`、`cards/SelectionCard.jsx`、`hooks/useEditorShortcuts.js`、`src/styles/polygon.css`、测试 |
| 集成 | `Workbench.jsx`、`GardenScene.jsx`、`scene/GardenWorld.jsx`、`src/styles.css`、`scripts/verify-polygon.mjs`、文档 |

## 9. 风险与对策

1. 签名只追加 `:${shape||"rectangle"}:${surface||""}:${points}`（点用 `x/z;x/z`，不含 `,|§`）。
2. 内置 `stair-path` 多边形严格是旧矩形子集，`TestDefaultDesignHasExplicitSpecimensAndNoHardWarnings` 守门。
3. ExtrudeGeometry 朝向由 `shapePoints2D` 单测 + Playwright 像素采样锁定。
4. drei `Line` 软渲染预留 `<lineLoop>` 退路。
5. 点击 vs 平移歧义沿用 3px 阈值；输入框内 Enter/Backspace 放行。
6. 所有拒绝经 `onReject → setStatus`。
7. `normalizePolygonArea` 是唯一写入口；Go 只校验。
8. `Html` 标签 `pointerEvents:"none"`。
9. 绘制 = 1 条历史，顶点拖 = 1 条，插入+拖 = 1 条。
10. 旧自定义模板含 `stair-path` 禁植区：`exclusionMessage` 保留特判。
