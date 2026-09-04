# 阶段 2 编辑器功能设计（平面符号 / 手柄 / 吸附 / 多选 / 刷子 / 分组）

> 规划 agent 产出，2026-09-04。实现时以 `00-plan.md` 的裁决为准。

## 0. 总体裁决与已核实的库事实

| # | 事实（来源） | 对设计的影响 |
|---|---|---|
| 1 | `three-stdlib@2.36.1` `OrbitControls.onMouseDown`（`controls/OrbitControls.js:650-697`）：plan 模式 `LEFT=PAN` 且 `enableRotate=false` 时，**Shift/Ctrl/Meta + 左键直接 `return`**，state 保持 NONE | plan 模式下 Shift+左拖空白是一个**空闲手势**，可无冲突地用于框选（F4）；环绕模式下 Shift+左键 = 平移，框选需要工具条开关 |
| 2 | drei `Html`（`web/Html.js`）：每实例一个 `ReactDOM.createRoot` + 一个 `useFrame`，DOM 挂到 `gl.domElement.parentNode`（r3f 的 `overflow:hidden` 包裹 div）；位置变化 > `eps` 才写 `transform`；默认 `zIndexRange=[16777271,0]`；非 `transform` 模式下 `pointerEvents` prop 不生效 | `.studio-canvas` 只有 `position:absolute; inset:0`、无 z-index，不构成层叠上下文 → 标签必须传 `zIndexRange={[12, 1]}`（面板 z-index ≥ 25）；不拦截指针要靠 CSS `pointer-events:none`（`wrapperClass`） |
| 3 | drei `Text` = troika-three-text 0.52.4：`font` 为空时经 `unicode-font-resolver` **从 jsdelivr CDN** 按码位拉 Noto 子集，离线即失败；本地化要自带 woff 子集并传 `font` + `characters`；SDF 在 12–14px 的中文笔画上发糊 | **标签用 `Html`，不用 `Text`**：标签总数 ≤ 30，DOM 成本可忽略，中文完美 |
| 4 | drei 导出 `calculateScaleFactor(point3, radiusPx, camera, size)`：返回世界点处 `radiusPx` 像素对应的世界长度（正交 = px/zoom；透视按距离） | 手柄用 mesh（参与 r3f raycast），每帧 `useFrame` 用它把手柄组缩放到常量像素；不用 Html 手柄 |
| 5 | drei `Line`（Line2 + `LineMaterial`，`lineWidth` 为像素，`resolution` 自动）无 handler → r3f 不做 raycast | 平面描边 / 吸附引导线 / 框选框内的常量线宽 |
| 6 | three 0.185 Raycaster 与 r3f 事件系统都不过滤 `visible`（阶段 1 已核实） | plan 模式可用 `<group visible={false}>` 包住造型体隐藏叶片，`SpecimenHitProxy` 照常命中 |
| 7 | `history.endBatch` 只在 `presentDoc !== batchBase` 时记一条；`editorStore.commit` 在命令返回原 doc 时不入栈 | 手柄缩放 / 旋转直接在批次内复用 `updateTemplateItem`，**不需要新命令**；只需 `useDesignEditor.dragLabel` 认识 `handle` 目标 |
| 8 | Go `domain.PlantSelection` 没有 `ID`；`rules.effectiveSpecimens` 用 `PlantID+"-cluster"`；`planting.BuildPack` 每个 selection 一行；`prompts` 按 `PlantID` 去重；DB 是 JSON 透传 | F6 后端只需加 `ID string json:"id,omitempty"` 与两处小改，无 DB 迁移 |
| 9 | 现有快捷键：Shift = 整组拖 / 0.5m 微调 / R 反向；`dispatchShortcut` 对 `altKey` 组合一律 `return false`；`OrbitControls` 不看 Alt | **Alt = 临时反转吸附**（F3），Shift 语义不动 |

**依赖图与执行顺序**

```
F1 符号标签 ─┐
F2 手柄 ─────┼─ 并行（各自 worktree）──▶ 集成 ──▶ F4 多选（依赖 F2 的 useDragTool 改动）
F3 吸附标注 ─┘（纯模块独立；接入点由 F2 在 useDragTool 里预留 snapper 接缝）    F5 刷子（依赖 F2；F6 可选）
                                                                          F6 分组（独立，但改 Planting/PlantPanel/commands 面广，放在 F1–F3 合并之后）
```

**文件所有权（F1–F3 并行）**

| 所有者 | 新建 | 修改 |
|---|---|---|
| F1 | `scene/planSymbols.js`、`scene/PlanSymbols.jsx`（替换占位）、`scene/PlanLabel.jsx`、`src/styles/plan-symbols.css`、`scene/planSymbols.test.js` | `scene/Planting.jsx`（加 `foliageVisible` prop，一处 `<group visible>`）；`SceneToolbar.jsx` 不碰（符号开关按钮由集成步加） |
| F2 | `interaction/handleMath.js`、`scene/TransformHandles.jsx`、`interaction/handleMath.test.js`、`src/styles/handles.css` | `interaction/useDragTool.js`（handle 分支 + `modifiers` + `snapper` 接缝 + `onResizeTemplateItem`）、`interaction/useDragTool.test.js` |
| F3 | `interaction/snapping.js`、`scene/SnapGuides.jsx`、`scene/DragDimensions.jsx`、`interaction/snapping.test.js`、`src/styles/snapping.css` | `interaction/interactionStore.js`（加 `snap`、`guides`）、`scene/SceneToolbar.jsx`（吸附开关按钮）、`scene/SceneToolbar.test.jsx`、`panels/ShortcutLegend.jsx`（加 Alt 一行） |
| 集成专属 | — | `scene/GardenWorld.jsx`、`GardenScene.jsx`、`Workbench.jsx`、`src/styles.css`（`@import`）、`store/useDesignEditor.js`（`dragLabel` 3 行）、`README.md`/`ARCHITECTURE.md` |

冲突预期：只有 `styles.css` 的 `@import` 行与 `GardenWorld.jsx`，都由集成步一次接线。

---

## 1. F1 平面符号 + 标签（`scene/PlanSymbols.jsx`）

### 1.1 模块与签名

**`scene/planSymbols.js`（纯函数，jsdom 可测）**

```js
export const CROWN_MIN_RADIUS_M = 0.25;
export const LABEL_MIN_ZOOM = { plant: 40, item: 24 };   // px/m 低于阈值不画对应标签

// 每株一个冠幅圆：半径 = matureSpreadM/2（≥0.25），站在 surfaceYAt 上
export function crownSymbols(state, template, plantsById)
  → [{ id: specimenId, groupId, x, z, y, radius, color, selected: 'group'|'specimen'|null, enabled }]

// 每个植物组一条标签：锚点 = 组内单株几何中心（不是 plantCenter，避免手工挪株后偏离）
export function plantGroupLabels(state, template, plantsById, selection)
  → [{ id: groupId, text: `${commonName} ×${count}`, x, z, y, color, selected }]

// 模板项描边：矩形 → 4 角闭合折线；圆 → 48 段；多边形 → areaPoints；结构按 rotationDeg 旋转（与 Structures.jsx 同一约定：rotation.y = −θ）
export function itemOutlines(template, selection)
  → [{ id, kind: 'area'|'exclusion'|'surface'|'terrace'|'structure', points: [[x,y,z],…], color, dashed, selected }]

// 模板项标签：床位 / 禁植区 / 表面 / 台地锚在西北角内侧（+0.15m,+0.15m）；结构锚在中心
export function itemLabels(template, selection)
  → [{ id, kind, text, x, z, y, anchor: 'nw'|'center', selected }]

export function shouldShowLabel(kind, zoom)  // 按 LABEL_MIN_ZOOM

// 结构的旋转足迹角点（F2/F3/F4 复用：手柄位置、AABB、框选都用它）
export function rotatedRectCorners(x, z, width, depth, rotationDeg) → [[x,z]×4]  // 顺序 nw, ne, se, sw
```

颜色约定：冠幅圆 = 组 `color`，填充 `opacity 0.28` + 环 `opacity 0.9`；床位描边 `#7a5b3a`，禁植区 `#cf6c5a` 虚线，表面按材质色，台地 `#8a7a55`，结构 `#5c5f58`；选中项描边换金色 `#f3c64e`（与 `SelectionFootprint` 同色）。

**`scene/PlanLabel.jsx`**

```jsx
// drei Html 的薄封装：不拦截指针、z-index 压在面板之下、随相机缩放保持像素大小
export function PlanLabel({ x, y, z, text, color, kind, selected, anchor = 'center' })
// 实现要点：<Html position={[x,y,z]} center={anchor==='center'} zIndexRange={[12,1]} wrapperClass="plan-label-wrap" eps={0.5}>
//           <span className={`plan-label plan-label-${kind}${selected?' is-selected':''}`} style={{'--swatch': color}}>{text}</span></Html>
```

CSS（`styles/plan-symbols.css`）：`.plan-label-wrap { pointer-events: none; }`（必须——DOM 元素盖在 canvas 上，否则挡住 pointerdown）；`.plan-label` 白底半透明、11px、`white-space:nowrap`、左侧色块。

**`scene/PlanSymbols.jsx`**

```jsx
export function PlanSymbols({ state, template, plantsById, selection })
// 1. 订阅 useInteraction(s => s.planStyle)  // 'overlay' | 'symbols'（F1 在 interactionStore 加一个键；默认 'overlay'）
// 2. useThree 读 camera.zoom → useFrame 里跨阈值时 setZoomBand（只在跨越 LABEL_MIN_ZOOM 时 setState，不每帧重渲染）
// 3. 渲染：
//    - 冠幅圆：<mesh position=[x,y+0.035,z] rotation=[-π/2,0,0] renderOrder={10}> circleGeometry + meshBasicMaterial({transparent, opacity:.28, depthTest:false, depthWrite:false})
//              + ringGeometry(radius-0.03, radius) 同参数 opacity .9 —— 无 handler，不参与 raycast
//    - 描边：<Line points lineWidth={selected?2:1.25} dashed={kind==='exclusion'} depthTest={false} renderOrder={11}/>
//    - 标签：<PlanLabel …/>，按 shouldShowLabel 过滤
```

冠幅圆与描边 `depthTest:false + renderOrder` 高于造型体 → 画在叶片之上，叶片透出来（"叠在下面"方案）。

### 1.2 叶片是否隐藏：裁决

**默认：叶片保留、符号叠在上面；工具条提供「平面符号」开关**（`interactionStore.planStyle`）。`Planting.jsx` 精确改动：`Planting({ …, foliageVisible = true })` → `PlantCluster` 收 `foliageVisible`，`<group visible={foliageVisible}>` 包住造型体；`GardenWorld` 传 `foliageVisible={view !== 'top' || planStyle !== 'symbols'}`（集成）。「平面符号」按钮（aria-label `平面符号`）由集成步加到 `SceneToolbar` 的 plan 组里。

### 1.3 与其他层的组合

- `GardenWorld` 已在 `view === 'top'` 时挂 `<PlanSymbols state template plantsById selection/>`，零接线。
- 悬停 / 选中：不在符号上做，沿用 `SpecimenHitProxy` 白环与 `SelectionFootprint`；选中态只改符号颜色。
- `paletteDrag`/`GhostProxy`：不改。

### 1.4 边界

- 禁用组（`enabled=false` / `count=0`）不画；`plantsById` 缺档案 → 半径取默认 0.25、标签用 `plantId`。
- 18 株宿根带只有一条组标签（锚在单株几何中心），标签 ≤ 组数 + 模板项数。
- 缩放到 fit×0.5 时 zoom ≈ 37 < 40 → 植物标签自动隐藏，模板项标签保留（24 阈值）。
- 标签重叠不做碰撞处理（记录为已知局限）。
- Html 在窗口 `resize` / 面板开合后由其 `useFrame` 自行重定位。

### 1.5 测试

- vitest `scene/planSymbols.test.js`：默认设计的冠幅圆数量 = 实际株数、半径按档案、`y` = `surfaceYAt`（床里 +0.09）；组标签文案 `绣球 ×3`；`itemOutlines` 对旋转 90° 的 4×0.4 结构给出角点 (±0.2, ±2)；圆形禁植区 48 点；多边形按 areaPoints；`shouldShowLabel` 阈值；选中标记。
- vitest `scene/PlanSymbols.test.jsx`（烟雾）：`vi.mock('@react-three/fiber')`、`vi.mock('@react-three/drei', () => ({ Html: ({children}) => <div>{children}</div>, Line: () => null }))`，断言 `screen.getByText('灌木月季 ×4')` 存在、禁用组不出现。
- Playwright（`scripts/verify-plan-editing.mjs` 步骤 1）：进入 plan 后 `.plan-label:has-text("灌木月季 ×4")` 可见且中心距 `toScreen(月季单株中心)` ≤ 12px；在标签中心 `probeAt` 仍能抓到月季；床位标签 `西侧向阳花床` 可见；点「平面符号」后同一株中心采样色距叶片色 > 30 且 `data-scene-signature` 不变。

---

## 2. F2 缩放 / 旋转手柄

### 2.1 几何约定（与 `Structures.jsx` 一致）

结构渲染 `rotation.y = −θ`（θ = `rotationDeg`），局部 (lx, lz) → 世界 `P = c + lx·u + lz·v`，其中 `u = (cos θ, sin θ)`，`v = (−sin θ, cos θ)`。反向：`d = H − c; lx = d·u; lz = d·v`。床位 / 禁植区 / 台地 θ = 0。

手柄局部坐标（hw = width/2，hd = depth/2）：`e (hw,0) w (−hw,0) s (0,hd) n (0,−hd) ne (hw,−hd) nw (−hw,−hd) se (hw,hd) sw (−hw,hd)`；`rotate (0, −hd − ROTATE_OFFSET_PX·mPerPx)`（永远在局部北侧 28px 外）；圆形 `radius (r, 0)`。

**缩放（对边固定，按下时快照 c0/w0/d0，每帧从快照算 → 幂等）**

```
q = pointerLocal + grabOffset            // grabOffset = 手柄锚点局部坐标 − 按下时指针局部坐标
含 +X (e/ne/se):  w' = max(minW, hw0 + q.x);  sx = +(w' − w0)/2
含 −X (w/nw/sw):  w' = max(minW, hw0 − q.x);  sx = −(w' − w0)/2
含 +Z (s/se/sw):  d' = max(minD, hd0 + q.z);  sz = +(d' − d0)/2
含 −Z (n/ne/nw):  d' = max(minD, hd0 − q.z);  sz = −(d' − d0)/2
c' = c0 + sx·u + sz·v                     // 固定边的世界坐标恒等于 c0 − hw0·u
```

圆：`r' = max(minR, |H − c0| + ro)`，`ro = r0 − |H0 − c0|`。

旋转：手柄方向 = 局部 −Z 的世界方向 = −v = (sin θ, −cos θ)，令其指向指针 → `φ = atan2(dx, −dz)`；`θ' = norm360(θ0 + (φ − φ0))`；吸附开启时 `snapAngle(θ', 15)`；台阶不给旋转手柄。

最小尺寸（与卡片一致）：structure `width≥0.2, depth≥0.1`；terrace `≥0.5`；bed/exclusion `≥0.2`，`radius≥0.2`。取整：尺寸 `roundTo(·, 0.05)`，中心 `roundTo(·, 0.01)`。缩放期间不做 `clampTemplateItemPosition`。

指针 → 局部坐标：**不用地形求解**，与手柄所在水平面求交 `rayPlaneY(origin, direction, y)`；按下时直接用 r3f 的 `event.point`。

### 2.2 模块与签名

**`interaction/handleMath.js`（纯函数）**

```js
export const HANDLE_KINDS = ['n','ne','e','se','s','sw','w','nw','rotate','radius'];
export const HANDLE_PX = { edge: 6, corner: 7, rotate: 7, hit: 12, rotateOffset: 28 };
export const MIN_SIZES = { structure: {width:.2, depth:.1}, terrace:{width:.5, depth:.5}, area:{width:.2, depth:.2, radius:.2}, exclusion:{width:.2, depth:.2, radius:.2}, surface:{width:.2, depth:.2, radius:.2} };

export function itemFrame(item)                       // → { cx, cz, theta, u, v, hw, hd, r, circle }
export function toLocal(frame, x, z) / toWorld(frame, lx, lz)
export function handleAnchors(item, kind, mPerPx)     // → [{ handle, lx, lz, x, z, cursor }]
export function handleTopY(template, kind, item)      // terrace: elevation+.03；area: groundY+BED_SLAB_HEIGHT+.02；exclusion: groundY+.08；surface: +.05；structure: baseY+height+.03
export function rayPlaneY(origin, direction, y)        // → {x,z} | null
export function beginHandleDrag({ item, kind, handle, hit })   // → handleState
export function resizeFromPointer(handleState, hit, { snapEdge, snapSize, snapAngle } = {})  // → patch
export function resizeCursorFor(handle, rotationDeg)  // 'ew-resize'|'ns-resize'|'nesw-resize'|'nwse-resize'|'grab'
```

**`scene/TransformHandles.jsx`**

```jsx
export function TransformHandles({ template, selection, interactive, beginDrag })
// selection.kind ∈ {area, exclusion, surface, terrace, structure} 且 interactive（建造模式）且非多边形时渲染
// 每帧 useFrame: sf = calculateScaleFactor(centerWorld, 1, camera, size) → 手柄组 scale.setScalar(sf)
// 每个手柄 = 可见小 mesh（meshBasicMaterial depthTest:false, renderOrder 20，白底金边）
//           + visible={false} 的 12px 命中圆（onPointerDown → beginDrag(event, { kind:'handle', itemKind, id, handle }) 并 stopPropagation；
//             onPointerOver/Out → setCursor('hover', resizeCursorFor(...)) / clearCursor）
// 旋转手柄与中心之间画一条 Line（1px，虚线）
```

### 2.3 `useDragTool.js` 的精确改动（F2 所有）

1. 新目标 `{ kind: 'handle', itemKind, id, handle }`：不调用 `onSelect`；`item = findTemplateItem(template, itemKind, id)`；`hit0 = event.point`（缺省 `rayFromClient` + `rayPlaneY(handleTopY)`）；`session.handleState = beginHandleDrag(...)`；`setCursor('drag', resizeCursorFor(...))`。
2. `flush()`：handle 会话走 `rayPlaneY(session.handleState.y)`；无交点 → 粘住。
3. `dispatch(next)` 新分支：
   ```js
   if (target.kind === 'handle') {
     const snapper = opts().snapper;
     const patch = resizeFromPointer(session.handleState, next, snapper ? {
       snapEdge: (axis, value) => snapper.edge(target, axis, value, session.modifiers),
       snapSize: (value) => snapper.size(value, session.modifiers),
       snapAngle: (deg) => snapper.angle(deg, session.modifiers)
     } : undefined);
     opts().onResizeTemplateItem?.(target.itemKind, target.id, patch);
     return;
   }
   const point = opts().snapper?.move?.(target, next, session.modifiers) ?? next;   // 移动分支
   ```
4. `session.modifiers = { alt, shift, meta }`：从事件读；另挂 `window keydown/keyup`（Alt）监听：修饰键变化时用 `session.lastClient` 重新 `schedule`。
5. `finish()`：`opts().snapper?.end?.()`；`useDesignEditor.batchLabel`（集成步）：`handle` → `target.handle === 'rotate' ? 旋转${name} : 调整${name}尺寸`。
6. 新 option：`onResizeTemplateItem(kind, id, patch)`（Workbench 接 `updateTemplateItem`）、`snapper`。

`interactionStore.drag` 形状加 `handle?: string`。

### 2.4 集成接线

- `GardenWorld`：`<TransformHandles template selection interactive={editTarget==='build'} beginDrag={dragTool.beginDrag}/>`；`useDragTool` 传 `onResizeTemplateItem`、`snapper`。
- `GardenScene`/`Workbench`：透传 `onResizeTemplateItem={updateTemplateItem}`。

### 2.5 边界

- 手柄在项顶面之上，`stopPropagation` 阻断项自身的 `onPointerDown`。
- 缩到最小尺寸后继续拖：尺寸夹住、中心停住；命令无变化返回原 doc。
- 视角切换中途：`GardenScene` 的 `useEffect([view])` 已 `endDrag`。
- 触摸：`pointerType==='touch'` 时命中圆放大到 18px（可选）。

### 2.6 测试

- `interaction/handleMath.test.js`：`toLocal/toWorld` 往返（θ=0/90/37°）；`e` 拖 +1m → width +1、固定西边世界坐标不变（1e-9）；`nw` 角同时缩两轴；θ=37° 的结构拖 `n` 后固定南边不变；最小尺寸夹住时中心不动；抓取偏移；圆半径；旋转 `φ` 与偏移、`snapAngle` 注入；`rayPlaneY` 朝天返回 null；`resizeCursorFor('e', 90) === 'ns-resize'`。
- `interaction/useDragTool.test.js` 追加：handle 会话不调 `onSelect`、`onDragStart` 一次、每帧 `onResizeTemplateItem`、松手 `onDragEnd`；Alt 触发重解；`snapper.end` 在 finish 调用；无 `snapper` 时行为逐字一致。
- `store/useDesignEditor.test.jsx` 追加：撤销标签 `调整西侧向阳花床尺寸` / `旋转平台`。
- Playwright（`verify-plan-editing.mjs` 步骤 2）：plan + 建造模式选中西侧花床 → 移到东边手柄断言光标 `ew-resize` → 向东 75px（zoom≈75 → 1m）30 步 → 卡片 `宽（米）` = 4.4、`中心 X` = −3.4；撤销一次回到 3.4。旋转：选 `台阶下石板平台`，沿四分之一圆弧拖到东侧 → `旋转（度）` = 90；按住 Alt 重复 → 非 15 倍数。

---

## 3. F3 网格吸附 + 尺寸标注

### 3.1 规则

- 网格 0.1m。**吸附对象是边而不是中心**：移动矩形项时把西北角吸到 0.1 网格再回推中心；圆吸中心；旋转结构只吸尺寸与中心；植株仅 plan 模式吸中心到 0.1。
- 边吸附：候选 = 其他模板项的 AABB `minX/maxX/cx` 与 `minZ/maxZ/cz` + 花园边界；被拖项的三条线分别对候选取最小 |Δ| ≤ 0.15m；边吸附优先于网格；每轴最多一条引导线。
- 修饰键：工具条「吸附」开关（默认开，`localStorage`）；按住 Alt 临时反转。
- 缩放：运动边吸到网格或其他项的边；旋转吸 15°。

### 3.2 模块与签名

**`interaction/snapping.js`**

```js
export const SNAP_GRID_M = 0.1, SNAP_MAJOR_M = 0.5, SNAP_EDGE_TOL_M = 0.15, SNAP_ANGLE_DEG = 15;
export function itemAabb(kind, item)                        // 旋转结构用 rotatedRectCorners；多边形用 polygonBounds
export function collectSnapTargets(template, { excludeId })  // 含花园边界
export function snapEdgeValue(value, candidates, tol)
export function snapMoveRect({ halfSize, center, targets, grid, edges }) → { x, z, guides }
export function snapMoveCircle / snapPoint(point, step)
export function snapAngle(deg, step = 15)
export function effectiveSnap(prefs, modifiers)              // prefs.enabled XOR modifiers.alt → { grid, edges }
export function createSnapper({ templateRef, stateRef, viewRef, getPrefs })
  → { move(target, center, modifiers), edge(target, axis, value, modifiers), size(value, modifiers), angle(deg, modifiers), end() }
```

`interactionStore.js` 新增键：`snap: { enabled: true }`（初始化读 `localStorage('garden.snap')`）、`guides: []`。

**`scene/SnapGuides.jsx`**：订阅 `guides` → 每条 `<Line … color="#e2554a" lineWidth={1} dashed depthTest={false}/>`；`y = plan ? 1.5 : groundYAt(…)+0.05`。

**`scene/DragDimensions.jsx`**：订阅 `drag`；目标是模板项 / 手柄时 `<Html … wrapperClass="drag-dimension-wrap"><div className="drag-dimension">3.40 m × 1.90 m<small>(−3.90, −0.55)</small></div></Html>`；圆 `r 0.72 m`；旋转 `90°`；植株 `(x, z)`。`formatDims(kind, item)` 导出并单测。

**`scene/SceneToolbar.jsx`**：末尾加 `<button aria-label="吸附" aria-pressed={snap.enabled} title="网格 / 边缘吸附（按住 Alt 临时反转）">`，直接读写 `interactionStore`。`VIEW_HINTS` 文案不动。

**`panels/ShortcutLegend.jsx`**：加一行 `["Alt（拖动中）", "临时反转吸附"]`。

### 3.3 与 F2 的接缝

`useDragTool` 只调用 `snapper.move/edge/size/angle/end`；F3 不改 `useDragTool.js`。集成：`GardenWorld` 里 `const snapper = useMemo(() => createSnapper({ templateRef, stateRef, viewRef }), [])`，挂 `<SnapGuides template view/>`、`<DragDimensions template/>`。

### 3.4 边界

- 引导线只在拖拽中；`guides` 浅比较避免每帧 setState。
- 候选排除自身与同组被拖项；大项与花园边界重合时不"自吸"。
- 植株 cluster 拖动吸簇中心。
- 关吸附时移动仍走现有 `roundTo(0.05)`。
- 卡片数字输入不吸附。

### 3.5 测试

- `interaction/snapping.test.js`：西北角 (−5.63, −1.52) → (−5.6, −1.5) 回推中心；候选边 0.12m 内优先于网格并给出 `matchedId`；0.16m 外不吸；花园边界作候选；旋转 37° 结构只吸尺寸；`effectiveSnap` Alt 反转；`snapAngle(97)=90`；`formatDims`。
- `scene/SceneToolbar.test.jsx` 追加：「吸附」按钮 `aria-pressed` 切换。
- Playwright（步骤 3）：建造模式拖平台向东 0.37m → `中心 X` 偏移是 0.1 的倍数；靠近西侧花床东边 0.1m 内时 `window.__garden.interactionStore.getState().guides.length > 0` 且 `.drag-dimension` 文案匹配 `/^\d\.\d\d m × \d\.\d\d m/`；按住 Alt → 落点不在 0.1 网格上。

---

## 4. F4 多选 / 复制 / 对齐（Workflow 2B；依赖 F2）

### 4.1 选择模型：保留单选 + `extra`

```js
selection: null | { kind, id, index? }        // 主选中
extra: []                                     // 追加选中项
selectSelectedItems = (s) => s.selection ? [s.selection, ...s.extra] : []
```

新动作：`toggleSelect(item)`、`selectMany(items)`、`selectAll()`、`clearExtra()`；`select(x)` 额外清空 `extra`。`reconcileSelection` 扩为 `reconcileSelectionSet({ selection, extra }, doc, saved)`。

### 4.2 命令

```js
moveItemsCommand(doc, ctx, items /* [{kind,id,index?,startX,startZ}] */, dx, dz)
duplicateItemsCommand(doc, ctx, plan /* [{item, newId}] */, offset = {dx:.5, dz:.5})   // 床位连 zone、名字加「副本」；单株 → 同组 count+1；整组 → 需 F6
alignItemsCommand(doc, ctx, items, mode /* left|right|top|bottom|centerX|centerZ */)
distributeItemsCommand(doc, ctx, items, axis)
removeItemsCommand(doc, ctx, items)
```

store：`moveItems`、`duplicateSelection()`、`alignSelection(mode)`、`distributeSelection(axis)`、`deleteSelection()` 改为对集合、`nudgeSelection` 改为 `moveItems`。

### 4.3 交互

- 加选：⌘/Ctrl + 点击 → `toggleSelect`（`useDragTool.beginDrag` 里 `metaKey||ctrlKey` → `onToggleSelect(item)` 并不开拖拽）。
- 框选：plan 模式 Shift+左拖空白；环绕模式用工具条「框选模式」(M)。`interaction/useMarqueeTool.js` + `interaction/MarqueeOverlay.jsx`（`interactionStore.marquee`）；候选用 `projectToClient(bridge, point)`（`cameraRay.js` 新增）。
- 群移：`beginDrag` 时目标在集合内 → `session.group`；`dispatch` → `onMoveItems(session.group, dx, dz)`。
- 快捷键：`⌘D` 复制、`⌘A` 全选、`M` 框选模式；Esc 先清 `extra`。
- 卡片：`cards/MultiSelectionCard.jsx`（aria-label `已选中 N 个对象`）：对齐 6 键 + 等距 2 键 + 复制 + 删除。
- 场景反馈：`isInSelectionSet(set, kind, id, index)`；`Terrain/Structures/Planting` 改传集合。

### 4.4 测试

- `editorStore.test.js`：`toggleSelect`、`selectMany` + `deleteSelection` 一条历史、`moveItems`、`duplicateSelection`、`align/distribute`、`reconcileSelectionSet`。
- `useEditorShortcuts.test.jsx`：⌘D / ⌘A / M / Esc 顺序。
- `Workbench.test.jsx`：Ctrl+点击面板选两组 → `已选中 2 个对象` → 删除 → ⌘Z 恢复；添加平台后 ⌘D → 两个 `platform-`。
- `useMarqueeTool.test.js`：正交相机矩形入选集合。
- Playwright：Shift 框选 → `已选中 N 个对象`；`.marquee-rect` 可见。

---

## 5. F5 植物刷（Workflow 2B；依赖 F2）

- 触发：种植模式选中植物组后按住 B 拖过种植床；或面板行内「刷」按钮（aria-label `用${name}刷种`）进入粘性模式。`interactionStore.brush = null | { groupId, plantId, spacingM, sticky }`。
- 每隔 `spacingM`（弧长累计）落一株；只在床内（`areaContains`）；与本组既有单株距离 < `spacingM×0.9` 不落；组内上限 48。
- 命中面：刷子激活时挂一块 `visible={false}` 的全园 `BrushCatcher` 平面（`onPointerDown → beginDrag(event, { kind:'brush', id: groupId })`）。
- 一笔一条历史：`endBatch(`刷种${name}（${n} 株）`)`。
- `useDragTool` `brush` 分支：`dispatch` 按弧长调 `onBrushStamp(groupId, x, z)`；光标 `crosshair`。
- `commands.appendSpecimenCommand(doc, ctx, groupId, x, z)`（id 取 max 序号+1）；`useEditorShortcuts` 加 `keyup`（B）。
- `PlantPanel.jsx` 行内「刷」按钮；`SceneToolbar` 刷子提示。
- 测试：床外不落、过近不落、48 上限、id 不撞、一条历史；沿直线 3m 拖 spacing 1 → 3–4 次 stamp；Playwright：选月季组 B+拖 3m → `rose-` 单株 +2～3 且在床内，撤销一次全部消失。

---

## 6. F6 按物种分组种植（Workflow 2B，第一步）

### 6.1 数据模型与迁移

```js
{ id: 'rose-m1x2k', plantId: 'rose', zoneId, x, z, count, color, enabled, specimens:[{ id:`${groupId}-${n}`, x, z }] }
```

- 迁移：`geometry.withNormalizedState` 里 `id: plant.id || plant.plantId`；新组 id `${profile.id}-${Date.now().toString(36)}`；新组的 specimen id `${groupId}-${n}`。
- Go：`domain.PlantSelection` 加 `ID string json:"id,omitempty"`；`rules.effectiveSpecimens` 兜底 id 用 `firstNonEmpty(selection.ID, selection.PlantID)+"-cluster"`；`planting.BuildPack` 按 `PlantID` 合并行；`prompts` 不改。

### 6.2 前端改动清单

| 文件 | 改动 |
|---|---|
| `store/commands.js` | 所有 `plant.plantId === plantId` 查找 → `plant.id === groupId`；`addPlantCommand/addCustomPlantCommand` 生成 `id`；`removePlantCommand` 只在没有其他组引用时删 `customPlants` |
| `store/editorStore.js` | `plantName(groupId)` 同物种多组时后缀 ` #2`；`addPlant` 选中新组；`removePlant(groupId)` |
| `store/useDesignEditor.js` | `placeFromPalette` 删除「已在设计中」拒绝分支；`selectRule` 按 `relatedSpecimenIds[0]` 找组 |
| `store/selectors.js` | `selectGroupsByPlantId(s)` |
| `interaction/dragMath.js` | `dragTargetCenter` 按 `plant.id` |
| `scene/Planting.jsx` | `key={plantSelection.id}`、hit proxy id、`isSelected(selection,'plant',plantSelection.id)` |
| `scene/PlanSymbols.jsx`/`planSymbols.js` | 标签按组 id；文本 `绣球 #2 ×3` |
| `panels/PlantPanel.jsx` | `available` 不再过滤已加入物种；行 `key={id}`；首组名字无后缀（现有 aria-label 保留），第二组 `选择灌木月季 #2` |
| `cards/SelectionCard.jsx` | 按 `selection.id` 找组 |
| `GardenScene.jsx` 签名 | 前缀 `${plant.plantId}:…` 不变，单株段用 specimen id |
| `geometry.js` | `withNormalizedState` 迁移 |

### 6.3 测试

- 既有用例不改。新增：`添加灌木月季` 两次 → `灌木月季数量` 与 `灌木月季 #2数量`；改第二组不影响第一组；`移除灌木月季 #2` 后第一组仍在；保存时两条 `plantId:'rose'`、`id` 不同。`useDesignEditor.test.jsx`「已在设计中的植物被拒绝」改为「同物种再拖入生成第二组」。Go：`rules_test`/`pack_test` 各加一例。

---

## 7. 验证脚本

**`scripts/verify-plan-editing.mjs`（`npm run verify:plan-edit`）**，复用 `verify-plan-mode.mjs` 的 `toScreen/samplePatch/readCamera` 与 `drag-accuracy-probe` 的 `probeAt/field/head`：

| 步 | 功能 | 断言（1440×1000） |
|---|---|---|
| 1 | F1 | 标签可见且位置正确；标签中心可抓到植株；「平面符号」开关后签名不变、株心像素色变化 |
| 2 | F2 | 东边手柄光标 `ew-resize`、拖 75px → 宽 4.4 / 中心 −3.4、撤销标签、旋转 90°、Alt 自由角 |
| 3 | F3 | 网格落点、`guides.length>0`、`.drag-dimension` 文案、Alt 关吸附 |
| 4（2B） | F4 | Shift 框选 → `已选中 N 个对象`；⌘D |
| 5（2B） | F5 | B + 拖 3m → 月季 +2～3 株且在床内 |
| 6 | 回归 | 再执行一次 `verify-plan-mode.mjs` 的 fit 与采样 |

`drag-accuracy-probe.mjs` 不动（G 用例撤销后台地被选中 → 手柄出现，探测候选点离台地边 ≥ 0.6m，不会碰到手柄；写进 F2 的验收备注）。
