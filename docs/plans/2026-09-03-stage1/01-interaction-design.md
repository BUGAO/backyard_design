# 指针交互层设计（审查 A1–A6 / 阶段 1 第 1–4 项）

> 规划 agent 产出，2026-09-03。实现时以 `00-plan.md` 的裁决为准（例如 interactionStore 改用 zustand/vanilla）。

## 0. 先说结论

- **地面求解采用解析法 (b)**：`groundYAt` 本身就是分段常值的地形定义，"指针射线 ∩ 分段地面"可以闭式求出，纯函数、jsdom 可测、对正交相机零改动，而且能排除"正在被拖的台地"避免反馈环。真实网格射线 (a) 需要 layers/userData 过滤、依赖 WebGL 对象、无法单测，且本质上只是把"错误的平面"换成"正确的网格"，收益不如 (b)。
- **拖拽从"网格上的 onPointerMove"改为"按下时 r3f 事件 + 之后 window 级 pointermove/pointerup"**，指针 → 射线统一走 `clientX/Y → NDC → camera` 一条路径（按下、移动、HTML5 drop 三处共用）。
- **命中代理用 `visible={false}` 的圆柱**：已核实 three 0.185 的 `Raycaster.intersect()` 只检查 `layers`，`Mesh.raycast` 只检查 `material === undefined`，r3f 9 的事件系统也不过滤 `visible`——不可见网格照样可点，且不产生 draw call。现有 `opacity 0.001` 的做法可以废弃。
- **从库拖入用 HTML5 DnD + 幽灵代理体；点击按钮走"添加后吸附在指针上"（attach 模式）**，而不是纯幽灵。理由见第 4 节：它复用同一套拖拽工具、天然与撤销合并成一条记录，并且 `Workbench.test.jsx` 与 `closed-loop-smoke.mjs` 里"点击添加后立即出现选中卡/数量输入框"的 4 处断言一个都不用改。

## 1. 已核实的库行为（设计依据，均来自 node_modules 源码）

| 事实 | 出处 | 对设计的影响 |
|---|---|---|
| three `Raycaster.intersect()` 仅 `object.layers.test(raycaster.layers)`；`Mesh.raycast` 仅在 `material === undefined` 时返回 | `three/src/core/Raycaster.js:238-260`, `three/src/objects/Mesh.js:226-232` | `visible=false` 网格可作命中代理 |
| r3f 只对 `internal.interaction`（挂了任意事件 handler 的对象）做 `raycaster.intersectObject(obj, true)` **递归**求交，按距离排序后向祖先冒泡，第一个 `stopPropagation()` 终止 | `@react-three/fiber/dist/events-*.esm.js` `intersect()` / `handleIntersects()` | 植物组上挂 `onPointerDown` = 每次点击递归求交全部花瓣/叶卡；alpha 裁剪叶卡的透明区也算命中——这是审查 2.2 节 19% 误选的根因 |
| `pointermove` 时只对带 Over/Enter/Out/Leave/Move handler 的对象求交（`filterPointerEvents`） | 同上 `handlePointer` | 现在场景无 hover handler 所以 pointermove 不做射线；加 hover 后**只能**挂在代理体上 |
| `event.ray` 是 `state.raycaster.ray` 的引用（每次事件被 `setFromCamera` 覆盖）；`event.point/button/pointerId/clientX/Y` 为拷贝 | `handleIntersects` 里 `ray: raycaster.ray` | 不能保存 `event.ray` 引用；按下时也用 clientX/Y 重算 |
| `Canvas` 把 `...props` 展开到**最外层 div**（`divRef`）；r3f 原生监听器在 `onCreated` 时 `events.connect(divRef.current)`；drei `OrbitControls` 在 effect 中 `controls.connect(events.connected)` 到同一 div | `react-three-fiber.esm.js` Canvas 实现；`drei/core/OrbitControls.js:27,36` | 同元素上 r3f 的 pointerdown 先注册先执行；`<Canvas onDragOver …>` 合法 |
| three-stdlib `OrbitControls.onPointerDown` 首行 `if (scope.enabled === false) return`；pointerdown 不 setPointerCapture；move/up 挂在 `ownerDocument` 且每次检查 `enabled` | `three-stdlib/controls/OrbitControls.js:614-636` | 在 r3f onPointerDown 内**同步**置 `controls.enabled = false` 就能让 OrbitControls 完全不接手这次按下，不依赖 React 重渲染 |
| `Raycaster.setFromCamera` 分 perspective / orthographic 两支，都产出 `ray.origin/direction`；`Ray.intersectBox/intersectPlane` 可用；纯数学，jsdom 可跑 | `three/src/core/Raycaster.js:121-133` | 正交相机不需要改求解器；单测可以构造真实 `PerspectiveCamera` |
| drei `useCursor` 只是 effect 写 `document.body.style.cursor`；`Outlines` 需为每个 mesh 克隆几何并按法线外扩 | `drei/web/useCursor.js`, `drei/core/Outlines.js` | `Outlines` 对 alpha 叶卡会描出整块矩形，不适用；光标自己写分层更可控 |
| HTML5 DnD 在 `dragover` 阶段 `dataTransfer.getData()` 受保护模式限制读不到，只有 `types` 可读 | 规范行为 | 幽灵需要的 spread/height 通过内存 store 传递 |
| zustand 5.0.14 在 node_modules（r3f 依赖） | `node_modules/zustand/package.json` | 裁决：加为直接依赖，interactionStore 用 `zustand/vanilla` |

## 2. 模块清单（新目录 `src/features/design-workbench/interaction/`）

```
interaction/
  pointerToGround.js     纯函数，不 import three：地面求解、slab 求交、NDC 换算
  cameraRay.js           依赖 three：camera + NDC → 射线；bridge + clientX/Y → 射线/地面点
  dragMath.js            纯函数：抓取偏移、目标中心、0.05 取整、nextDropPoint
  interactionStore.js    外部 store（drag / hover / ghost），zustand/vanilla + useStore
  cursor.js              分层光标（drag > ghost > hover）
  useDragTool.js         拖拽工具 hook（window 监听、rAF 节流、OrbitControls 同步开关）
  CameraBridge.jsx       Canvas 内部组件，把 r3f 的 get() 交给外部 ref
  HitProxy.jsx           SpecimenHitProxy / useHoverable / HoverRing / HoverFootprint
  GhostProxy.jsx         幽灵代理体（圆盘+圆柱 / 盒子）
  paletteDrag.js         HTML5 DnD payload 编解码、按钮 drag props、useCanvasDropZone
  *.test.js              见第 8 节
```

### 2.1 `pointerToGround.js`

```js
export const GROUND_EPSILON = 1e-6;

// 去重升序的地面标高集合：{0} ∪ terraces.elevation（可排除某台地）
export function groundElevations(template, { excludeTerraceId } = {}) → number[]

// 台地实体盒（与 Terrain 渲染的 boxGeometry 一致）：y ∈ [0, elevation]
export function terraceBox(terrace) → { minX, maxX, minY, maxY, minZ, maxZ }

// slab 法：射线进入 AABB 的参数 t、进入面法线、进入点；不相交返回 null
export function intersectRayBox(origin, direction, box) → { t, normal: [nx, ny, nz], point: [x, y, z] } | null

// 主函数：指针射线与分段地面的最近交点
export function groundHitAlongRay(template, origin, direction, {
  excludeTerraceId,          // 拖台地时传自身 id
  maxDistance                // 默认 4 × max(widthM, depthM)；正交相机 t≈60 必须允许
} = {}) → { x, z, y, t, surface: "top" | "wall", terraceId? } | null

// 屏幕像素 → NDC（rect 来自 gl.domElement.getBoundingClientRect()）
export function clientToNdc(clientX, clientY, rect) → { x, y }
```

`origin/direction` 用 `[x, y, z]` 数组而不是 `THREE.Vector3`，这样文件不依赖 three，测试可以手写射线。

### 2.2 `cameraRay.js`

```js
// 内部持有一个私有 THREE.Raycaster，不污染 r3f 的 state.raycaster
export function rayFromCamera(camera, ndc) → { origin: [3], direction: [3] }
//   调用前 camera.updateMatrixWorld()（防御：切换正交相机后的第一帧）

export function rayFromClient(bridge, clientX, clientY) → ray | null
//   bridge.get() → { camera, gl }；rect 每次实时读取（面板收起会改变画布尺寸）

export function groundHitFromClient(bridge, template, clientX, clientY, options) → hit | null
//   = groundHitAlongRay(template, ...rayFromClient(...), options)；bridge 为 null 时返回 null
```

### 2.3 `dragMath.js`

```js
export function dragTargetCenter(state, template, target, plantsById) → { x, z }
//   plant single → 该株 specimen 坐标（resolveSpecimenPositions）
//   plant cluster → plantCenter(plant)
//   structure/area/exclusion/terrace → item.x/z（findTemplateItem）
export function computeGrabOffset(center, hit) → { dx: center.x - hit.x, dz: center.z - hit.z }
export function applyGrabOffset(hit, offset) → { x: hit.x + offset.dx, z: hit.z + offset.dz }
export function roundTo(value, step = 0.05) → number
export function nextDropPoint(template, state, profile) → { x, z }
//   取代 defaultDropPoint：第一个种植床中心，若已有簇落在同一点则按 spacingM 螺旋外推，直到与现有簇中心距离 ≥ spacingM（解决"叠在一起"）
```

`findTemplateItem(template, kind, id)` 目前在 `GardenScene.jsx:257` 和 `Workbench.jsx:659`（名为 `findItem`）各写了一份，完全相同——移到 `geometry.js` 导出，两处改 import。

### 2.4 `interactionStore.js`

```js
// 形状
{
  drag: null | {
    target: { kind: "plant", id, index, scope: "single" | "cluster" }
          | { kind: "structure" | "area" | "exclusion" | "terrace", id },
    mode: "pointer" | "attach",        // pointer = 按住拖；attach = 点击库按钮后吸在指针上
    offset: { dx, dz },
    last: { x, z, y } | null,          // 最近一次有效地面点（无命中时"粘住"）
    pointerId: number | null
  },
  hover: null | { kind, id, index },   // 仅供 HoverLabel/上下文提示订阅，代理体自身用局部 state
  ghost: null | {
    payload,                            // 见 paletteDrag
    footprint: { radius, height } | { width, depth, height },
    point: { x, z, y } | null           // 指针不在地面上时 null（幽灵隐藏）
  }
}

export const interactionStore = createStore(...)   // zustand/vanilla
export function useInteraction(selector)           // useStore(interactionStore, selector)
```

放在 React state 之外的原因：window 级原生监听器与 r3f handler 需要**同步**读取"是否正在拖拽/是否 attach 模式"，不能依赖闭包里的旧 state；同时每帧的 `ghost.point` 更新不应触发 `GardenScene` 整棵树重渲染，只有 `<GhostProxy>` 订阅它。

### 2.5 `cursor.js`

```js
export function setCursor(layer /* "drag" | "ghost" | "hover" */, value /* "grab" | "grabbing" | "copy" | "crosshair" */)
export function clearCursor(layer)
// 内部：Map<layer, value>，按 drag > ghost > hover 优先级取最高层写入 document.body.style.cursor，全清时恢复 ""
```

不用 drei `useCursor` 的原因：它是单一布尔 effect，拖拽中经过其他代理体的 over/out 会把 `grabbing` 覆盖成 `grab`/`auto`。

### 2.6 `useDragTool.js`

```js
export function useDragTool({
  bridgeRef,            // CameraBridge 写入的 { get }
  controlsRef,          // OrbitControls ref
  templateRef,          // useRef 同步最新 template（window 监听器内读取）
  stateRef,             // 同上
  plantsById,
  sceneElementRef,      // .scene-panel section，attach 模式判断点击是否在画布内
  onMovePlant,          // (plantId, x, z, { specimenIndex } | { moveSpecimens: true })  签名不变
  onMoveTemplateItem,   // (kind, id, x, z)  签名不变
  onSelect,
  onDragStart,          // (target) → 撤销层开启合并批次
  onDragEnd,            // (target, { cancelled }) → 撤销层关闭批次；cancelled=true 时撤销层回滚
  setDragging           // React state，仅用于 data-dragging 与 OrbitControls enabled prop
}) → {
  beginDrag(event, target),      // r3f onPointerDown 事件
  beginAttach(target),           // 点击库按钮添加后调用，offset = 0
  endDrag(),
  cancelDrag()
}
```

## 3. 地面求解算法与边界情况

### 3.1 `groundHitAlongRay` 步骤

1. `E = groundElevations(template, { excludeTerraceId })`。
2. **平面候选**：对每个 `e ∈ E`：若 `|d.y| < 1e-9` 跳过；`t = (e − o.y) / d.y`；`t < 0` 跳过；`p = o + t·d`；**仅当** `|groundYAt(template', p.x, p.z) − e| < ε` 才是有效候选 `{ t, x, z, y: e, surface: "top" }`（`template'` 为排除了 `excludeTerraceId` 的模板视图，用一个浅拷贝 `terraces.filter` 即可）。
3. **竖直面兜底**：对每个未排除台地，`intersectRayBox(o, d, terraceBox(terrace))`；若进入面法线是 ±x/±z 且 `t ≥ 0`，加入候选 `{ t, x: p.x, z: p.z, y: groundYAt(template', p.x, p.z), surface: "wall", terraceId }`。进入点在足迹边界上，`groundYAt` 的 `<=` 含等号，所以 `y` 就是该台地标高，即"墙顶边缘点"。顶面进入与第 2 步等价，不重复收集。
4. 取 `t` 最小的候选；`t > maxDistance` 或无候选 → `null`。

### 3.2 边界情况

| 场景 | 行为 |
|---|---|
| 指针在草坪 | 只有 y=0 有效 |
| 指针在台地顶面 | y=0.82 平面交点在足迹内 → 有效；y=0 平面交点在台地正下方（`groundYAt`=0.82≠0）→ 否决。**这就是 A1 的修复：不再固定平面** |
| 指针在台地边缘外、射线先穿 0.82 平面（足迹外）再落到草坪 | 0.82 无效、0 有效 → 草坪，正确 |
| 指针在台地竖直侧面 / 挡土墙面上 | 两平面都无效 → 侧面兜底 → 返回墙顶边缘点。指针继续下滑到草坪时 (x,z) 连续（只是 y 从 0.82 变 0），不会跳心 |
| 台地重叠（`groundYAt` 后者优先） | 平面候选以 `groundYAt` 为准，和植物渲染 y 一致 |
| 正交俯视相机 | `d = (0,−1,0)`：平面候选按高度排序，高台地先命中；侧面永远不进入；结果与现在的透视俯视一致但精确 |
| 相机贴地、射线近水平 | `t` 巨大 → `maxDistance` 过滤 → `null` → 拖拽工具**粘住上一有效点**，不再飞到 clamp 边界 |
| 射线朝天 | 全部 `t < 0` → `null` |
| 拖台地 | `excludeTerraceId` = 自身 → 在"没有这块台地"的地形上求解，等价于旧的固定 y=0 但保留其他台地；杜绝"台地跟到指针下 → 指针又在台地上 → 交点跳到 0.82 平面"的抖动环 |
| 拖结构 | 结构不是地形，不排除；`structureBaseY` 随落点自动跟随 |
| 挡土墙顶/平台顶 | 结构不参与地面模型：指针在墙顶时求得墙下草坪点（墙深 0.38m，误差可接受）。若后续要"平台顶也算地面"，只需把 `platform` 的顶面也当作平面候选，接口不变 |

### 3.3 抓取偏移为什么能"松手后仍在指针下"

按下时 `hit0 = ground(ray0)`，`offset = center0 − hit0`。若抓的是高度 `h` 处的花头，`hit0` 在花头正后方 `(h/d.y)·d.xz` 处，`offset` 恰好抵消这段。移动到任意地面点 `hit1`（包括不同标高）后 `center1 = hit1 + offset`，花头 `center1 + h·ŷ` 仍在当前射线上。透视相机下 `d` 随像素微变，误差是二阶小量；正交相机下精确成立。因此探测脚本的 `probeAt(tx, ty)` 会再次命中同一株，C/T1 满足验收。

## 4. 四条交互流程

### 4.1 拖拽已有对象（pointer 模式）

1. `SpecimenHitProxy`（或结构/床位/台地网格）的 r3f `onPointerDown(event)`：
   - `event.button !== 0` 直接返回（右键留给 OrbitControls 平移）。
   - `event.stopPropagation()`：终止对更远命中（地面基座的"取消选中"）的冒泡。
   - **同步** `controlsRef.current.enabled = false`。
   - `ray = rayFromClient(bridgeRef.current, event.clientX, event.clientY)`（`event.ray` 只作 bridge 缺失时的兜底，并且必须拷贝）。
   - `hit0 = groundHitAlongRay(template, ray, { excludeTerraceId })`；为 `null` 时退化用 `event.point` 的 xz。
   - `center = dragTargetCenter(...)`，`offset = computeGrabOffset(center, hit0)`。
   - `onSelect(sel)`；`interactionStore.setState({ drag })`；`setDragging(target)`；`setCursor("drag", "grabbing")`；`onDragStart(target)`。
   - 注册 `window` 监听：`pointermove`（passive）、`pointerup`、`pointercancel`、`blur`、`keydown(Escape)`。
2. `pointermove`：校验 `pointerId`；只记录 `clientX/Y` 并 `requestAnimationFrame(flush)`——每帧最多一次求解与一次 `setState`。
3. `flush`：`hit = groundHitFromClient(...)`；`null` → 保持 `drag.last`（粘住）；否则 `next = applyGrabOffset(hit, offset)`，写 `drag.last`，分发：
   - plant → `onMovePlant(id, next.x, next.z, scope === "cluster" ? { moveSpecimens: true } : { specimenIndex: index })`（`movePlant` 内的 `clampPlantPosition` 与 0.01 取整保持不变）。
   - 其他 → `onMoveTemplateItem(kind, id, roundTo(next.x), roundTo(next.z))`（0.05 取整保持；`moveTemplateItem` 内的 ±0.2m 边界 clamp 不变）。
4. `pointerup/pointercancel/blur`：先同步执行一次未完成的 `flush`（保证 3 步快拖的最后一步落地），移除监听，`controls.enabled = true`，`drag = null`，`setDragging(null)`，`clearCursor("drag")`，`onDragEnd(target, { cancelled: false })`。
5. `Escape`：同上但 `cancelled: true`——本层不回滚位置，由撤销层 `cancelBatch()` 恢复批次起点。

拖拽期间 r3f 仍会对代理体做 hover 求交，`HitProxy` 的 over/out 处理器首行 `if (interactionStore.getState().drag) return`。

### 4.2 悬停反馈与命中代理

```jsx
// PlantCluster 内，每株一个；仅 interactive 时挂 handler（建造模式不拦截点击）
<SpecimenHitProxy
  x={specimen.x} z={specimen.z} y={groundYAt(...)}
  radius={Math.max((profile?.matureSpreadM || 0.5) / 2, 0.25)}
  height={Math.max(profile?.matureHeightM || 0.5, 0.4)}
  selected={...}
  onPointerDown={interactive ? handler : undefined}
/>
```

- 几何：模块级共享一个 `CylinderGeometry(1, 1, 1, 10)`，每个代理 `scale=[r, h, r]`、`position=[x, y + h/2, z]`、`visible={false}`——零分配、零 draw call。
- hover 状态用代理组件**局部 `useState`**：`onPointerOver → setHovered(true) + event.stopPropagation() + setCursor("hover","grab")`，`onPointerOut → 反之`。只有这一个小组件重渲染，`PlantCluster` 的 `memo` 不受影响。r3f 的 over 事件按距离顺序派发，`stopPropagation` 后更远的代理不会 hover，重叠植株只高亮最近的一株。
- 高亮渲染：`HoverRing`——地面上 `ringGeometry(r, r + 0.05)`、白色 0.6 透明度、`depthWrite=false`，与金色选中环区分；不碰任何 foliage.js 缓存材质。
- 结构/床位/台地：`useHoverable()` 返回 `{ hovered, bind: { onPointerOver, onPointerOut } }`，高亮用 `SelectionFootprint` 加 `color` prop（白色）；结构的 `meshStandardMaterial` 是 JSX 内联的独立实例，也可以直接 `emissive={hovered ? "#f3c64e" : "#000000"} emissiveIntensity={0.25}`。
- **删除 `GardenPlant` 及 15 个造型组件的 `onPointerDown` prop**：叶卡/花瓣网格从 r3f 的 interaction 列表消失，透明矩形误选的根因随之消失，每次按下的递归求交从上千个网格降到约 50 个圆柱。
- 触摸：`pointerType === "touch"` 时不做 hover。

### 4.3 从库拖到画布（HTML5 DnD）+ 幽灵

```js
// paletteDrag.js
export const PALETTE_MIME = "application/x-garden-palette";
// payload: { kind:"plant", plantId } | { kind:"structure", structureKind } | { kind:"terrace" } | { kind:"bed" } | { kind:"exclusion", shape }
export function encodePalettePayload(payload) → string
export function decodePalettePayload(dataTransfer) → payload | null
export function paletteDragProps(payload, footprint) → { draggable: true, onDragStart, onDragEnd }
export function useCanvasDropZone({ bridgeRef, templateRef, onDrop }) → { onDragEnter, onDragOver, onDragLeave, onDrop }
```

流程：

1. 库按钮内的 `<span>`（Firefox 对 `<button draggable>` 不触发 dragstart）`onDragStart`：`dataTransfer.setData(PALETTE_MIME, json)`、`effectAllowed = "copy"`、`ghost = { payload, footprint, point: null }`、可选 `setDragImage(1×1 透明图)` 让画面里只剩幽灵。
2. `.scene-panel` section 上的 `onDragOver`：`types.includes(PALETTE_MIME)` 才 `preventDefault()`（否则外部文件拖入照常）；`dropEffect = "copy"`；rAF 节流地 `ghost.point = groundHitFromClient(...)`。
3. `onDragLeave`：`relatedTarget` 不在 section 内才把 `ghost.point = null`（避免子元素进出闪烁）。
4. `onDrop`：`preventDefault()`；`payload = decodePalettePayload`；`hit = groundHitFromClient(...) ?? nextDropPoint(...)`（`bridge` 缺失即测试桩场景也能落点）；调用 `onDrop(payload, hit.x, hit.z)`；清空 ghost。按钮 `onDragEnd` 也清空 ghost（拖到画布外取消）。
5. `<GhostProxy>`（Canvas 内）订阅 `ghost`：植物 → `circleGeometry(radius)` 圆盘 + 圆柱(radius×0.6, height)；结构/台地 → `boxGeometry(width, height, depth)`；床位 → 扁盒；禁植区 → 圆盘/矩形。材质是组件自建的 `meshBasicMaterial transparent opacity=0.35 depthWrite=false color="#f3c64e"`，不触碰 `getCardMaterial` 等缓存；无事件 handler 所以不参与求交。`point === null` 时不渲染。

`Workbench` 侧新增 `placeFromPalette(payload, x, z)` 分发到 `addPlant(profile, at) / addStructure(kind, at) / addTerrace(at) / addBed(at) / addExclusion(shape, at)`。

### 4.4 点击库按钮：attach 模式

点击 `+ 山茶` → `addPlant(profile, nextDropPoint(...))`（立即添加并选中，行为对测试透明）→ 若 `bridgeRef.current` 存在则 `dragTool.beginAttach({ kind: "plant", id, scope: "cluster" })`：与 4.1 相同的监听与求解，`offset = 0`，只在 `sceneElementRef.current.contains(e.target)` 时移动；结束条件：画布内 pointerdown+up 位移 ≤ 3px → 放下；画布外任意 pointerdown → 原地放下；`Escape` → `onDragEnd(cancelled: true)` 并由 Workbench 删除刚添加的对象。`GardenScene.onPointerMissed` 需在 `drag?.mode === "attach"` 时忽略，否则那次点击会取消选中。撤销层：Workbench 先 `beginBatch()`、添加、吸附，落下时 `endBatch("添加并放置X")`，添加+定位合并成一条历史。

## 5. 正交俯视与 OrbitControls 的配合

- 求解器只吃 `origin/direction`，正交分支给出的是平行射线；**唯一要求**是 `CameraBridge` 暴露 `get()` 而不是缓存 `camera` 对象，因为切换到 `<OrthographicCamera makeDefault>` 后 `state.camera` 是新对象；`rayFromCamera` 内先 `camera.updateMatrixWorld()`。
- 正交下重叠植株的"最近"= 圆柱顶最高者；若需"选中者优先"，r3f 提供 `events.filter(hits, state)`，把当前选中对象的命中提前即可，不改本层接口。
- `enabled={!dragging}` prop 保留，与手动 `.enabled = false` 双写不冲突；松手时手动置 true 保证即使 React 提交延迟相机也立刻可用。
- 拖拽期间阻尼暂停，若按下前相机正在惯性旋转，松手后会续走一小段，可接受的小瑕疵。

## 6. 现有文件的精确改动点

### `GardenScene.jsx` / `scene/GardenWorld.jsx`

| 位置 | 改动 |
|---|---|
| `GardenScene` | 新增 `bridgeRef`、`sceneRef`；section 上展开 `useCanvasDropZone(...)` 的四个 handler（测试桩模式下同样生效）；新 props `onPlaceFromPalette`, `onDragStart`, `onDragEnd`, `onCancelPlacement`, `sceneApiRef`；`onPointerMissed` 在 attach 模式下忽略 |
| `GardenWorld` | 删除 `beginDrag/endDrag` 与 `useEffect(pointerup)`；`const dragTool = useDragTool({...})`；把 `dragTool.beginDrag` 传给 `Terrain/Structures/Planting`；加 `<CameraBridge bridgeRef={bridgeRef} />` 与 `<GhostProxy plantsById={plantsById} />` |
| `DragPlane` | **整体删除** |
| `findTemplateItem` | 移到 `geometry.js`，此处改 import |
| `Terrain` | 台地/床位/禁植区网格：`onPointerDown` 改调新 `beginDrag`，并展开 `useHoverable().bind`；基座网格逻辑不变 |
| `Structures`/`StructureBody` | 同上；各结构组件保留 `onPointerDown` 透传（它们的 group 是合理的命中体） |
| `PlantCluster` | 每株增加 `<SpecimenHitProxy>`；`GardenPlant` 不再接收 `onPointerDown`；Shift 判断改为 `scope = shiftKey || (selected && selectedSpecimenIndex == null) ? "cluster" : "single"`（在上下文卡选了"整组"后直接拖任一株即整组移动） |
| `GardenPlant` 与 15 个造型组件 | 删除 `onPointerDown` prop 与 `<group onPointerDown>` 包装 |

### `Workbench.jsx` / `store`

| 位置 | 改动 |
|---|---|
| `addPlant(profile, at?)` | `at` 缺省用 `nextDropPoint`；`clampPlantPosition` 后作簇中心；然后 attach（通过 `sceneApiRef.current.beginAttach`） |
| `addCustomPlant(custom, at?)` | 同样改用 `nextDropPoint` |
| `addBed/addExclusion/addTerrace/addStructure(…, at?)` | 坐标经 `roundTo(0.05)` |
| 新增 `placeFromPalette(payload, x, z)` | 分发；`plant` 需要 `plantsById[plantId]` |
| 新增 `cancelPlacement(target)` | attach 模式 Esc 时删除刚添加对象（`removePlant` / `removeTemplateItem`） |
| `BuildPanel` 按钮 | 内部 `<span>` 展开 `paletteDragProps({ kind: "structure", structureKind })` 等；`aria-label` 不变 |
| `PlantPanel` 植物库按钮 | 内部 `<span>` 展开 `paletteDragProps({ kind: "plant", plantId }, { radius, height })`；`aria-label="添加X"` 不变 |

### `styles/interaction.css`

`.plant-palette button [draggable], .layout-add-grid button [draggable] { cursor: grab; }`；`.scene-panel.is-drop-target { outline: 2px dashed var(--primary); outline-offset: -2px; }`（`onDragEnter/Leave` 切 class）。

## 7. 与其他并行工作的接缝

- **撤销层**：只依赖 `onDragStart(target)` / `onDragEnd(target, { cancelled })` 两个回调和 `movePlant/moveTemplateItem` 现有签名。
- **正交俯视**：只需保证 `CameraBridge` 的 `get()` 在相机切换后指向新相机；`useDragTool` 与求解器无需感知视图模式。
- **面板/布局**：drop zone 挂在 `.scene-panel` 上，面板收起改变画布尺寸时 `rect` 每次事件实时读取，不需要通知。

## 8. 测试

### 8.1 vitest（jsdom，无 WebGL）

`interaction/pointerToGround.test.js`

1. 垂直射线落草坪：`origin [3,10,3]`, `dir [0,-1,0]` → `{x:3, z:3, y:0, surface:"top"}`。
2. 垂直射线落台地：`origin [0,10,-1.8]` → `y = 0.82`。
3. **斜视跨台地边缘（复现 A1/T1/C）**：用 `createBuiltinTemplate()` 与 `cameraPresetsFor` 的 orbit 预设构造真实 `THREE.PerspectiveCamera(45, 1440/900)`，`lookAt` 后 `updateMatrixWorld()`；取台地上世界点 `P=(0.5,0.82,-1.0)` 经 `camera.project` 得 NDC，`rayFromCamera` → `groundHitAlongRay` 回到 `P`（误差 < 1e-3）；对草坪点 `(2,0,3)` 同样往返。
4. y=0 交点落在台地正下方被否决且触发侧面兜底：构造从南上方向北的射线使 0.82 平面交点在足迹外、0 平面交点在足迹内 → `surface:"wall"`, `z ≈ 0.145`, `y = 0.82`。
5. 侧面兜底连续性：同一相机沿屏幕竖直扫一列 NDC，相邻结果 `(x,z)` 位移 < 0.1m。
6. `excludeTerraceId`：台地内点 → `y=0`。
7. `THREE.OrthographicCamera` 俯视：台地内 0.82、外 0，永不返回 `wall`。
8. 射线朝天 / 平行 / 超 `maxDistance` → `null`。
9. 台地重叠：返回 `groundYAt` 的值。
10. `clientToNdc`：`rect {left:100, top:50, width:800, height:600}`：(100,50)→(−1,1)、(500,350)→(0,0)、(900,650)→(1,−1)。
11. `intersectRayBox`：从 −x 侧射入返回法线 `[-1,0,0]`；从上方射入返回 `[0,1,0]`；擦边不交返回 `null`。

`interaction/dragMath.test.js`

1. `computeGrabOffset` / `applyGrabOffset` 往返。
2. **抓花头不跳心**：相机同上，株高 1.2 的绣球在 `(−0.7, 0.82, −1.65)`，用穿过花头的射线求 `hit0` 与 `offset`；将指针 NDC 平移后求 `hit1`，验证 `center1 + [0,1.2,0]` 投影回 NDC 与新指针 NDC 误差 < 2e-3；再把目标落到草坪（跨标高）重复验证。
3. `dragTargetCenter` 对 single / cluster / structure / terrace 四种目标。
4. `roundTo(1.234, 0.05) === 1.25`。
5. `nextDropPoint` 连续三次添加同一床位的簇不重叠。

`interaction/interactionStore.test.js`：`setState` 合并、`subscribe` 通知。

`interaction/paletteDrag.test.js`：编解码往返；非法 JSON / 缺 `types` → `null`；`onDragOver` 无 MIME 时不 `preventDefault`。

`Workbench.test.jsx` 追加：

- "从植物库拖到画布落点"：`fireEvent.drop(scene, { dataTransfer: { types: [PALETTE_MIME], getData: () => json } })` → 出现 `灌木月季数量`，且 `data-scene-signature` 含 `rose:` 与 `nextDropPoint` 坐标（无 bridge 的兜底路径）。
- "从结构库拖入平台" 同上 → `已选中平台`。
- 现有用例不改。

### 8.2 Playwright

- `scripts/drag-accuracy-probe.mjs`：**验收**——C 与 T1 的 `underCursorAfter.dragging === "true"`；追加 E（抓绣球花头顶部像素平移 150px，松手后同点 `probeAt` 仍是绣球，验证 A2）与 F（建造模式拖台地 30 步，落点序列单调无回跳，验证 A6）。
- 新 `scripts/palette-drop-probe.mjs`：`page.getByRole("button", { name: "添加灌木月季" }).dragTo(page.locator(".scene-panel canvas"), { targetPosition: { x, y } })` 后签名含 `rose:`；hover：`page.mouse.move` 到植株 → `document.body.style.cursor === "grab"`，移开 → `""`。dev 模式在 `GardenScene` 挂一个 `window.__garden = { groundHitFromClient }` 调试钩子。
- `scripts/closed-loop-smoke.mjs`：attach 方案下无需改动。

## 9. 风险与坑

1. **Firefox 的 `<button draggable>`**：Firefox 长期不对 `<button>` 触发 dragstart（Bugzilla 568313）。保留 `<button aria-label>` 不动，把 `draggable` 与 `onDragStart` 放到按钮内的 `<span>` 上；Firefox 仍有点击→attach 路径兜底。
2. **`event.ray` 共享引用**：必须拷贝；设计上按下时也走 `rayFromClient`，与 move/drop 完全同路。
3. **r3f `stopPropagation` 在指针被 capture 时受限**：本设计不调用 `setPointerCapture`，用 window 监听，无此问题。
4. **每次 move 触发 `Workbench` setState**：`PlantCluster` 已 memo，但 `SelectionCard`/`RulePanel` 会重渲染；rAF 节流保证每帧一次；评估 API 的 180ms 防抖在拖拽中自然推迟。
5. **拖出画布**：window 监听让对象在面板上方仍跟随（桌面软件惯例）；pointerup 在任何位置结束；`blur` 兜底防止 Alt-Tab 后卡在拖拽态。
6. **`onPointerMissed` 与 attach 冲突**：见 4.4，需按 store 状态忽略。
7. **`useDragTool` 只在 `GardenWorld`（Canvas 内）调用**：测试桩模式不渲染 `GardenWorld`，hook 不执行；drop zone 在 section 上，桩模式可测。
8. **HTML5 DnD 与 r3f 指针事件互斥**：浏览器在原生拖拽期间不派发 pointer 事件，所以 dragover 期间不会有 hover 干扰；但 `pointercancel` 会在 dragstart 时触发一次，`useDragTool` 收到无匹配 `pointerId` 的 cancel 应忽略。
9. **Playwright HTML5 拖拽**：Chromium 原生支持；脚本用 `dragTo` 即可。
10. **共享圆柱几何的 boundingSphere**：`Mesh.raycast` 用几何 boundingSphere 乘 `matrixWorld`，非均匀 `scale=[r,h,r]` 下仍正确（three 会取最大缩放）。

## 10. 工作量估算

| 项 | 内容 | 估算 |
|---|---|---|
| 1 | `pointerToGround.js` + `cameraRay.js` + `CameraBridge` + 11 个单测 | 0.5–1 天 |
| 2 | `interactionStore` + `useDragTool` + `dragMath` + `GardenWorld` 重构、删 `DragPlane`、OrbitControls 同步开关、探测脚本 C/T1 通过 | 1 天 |
| 3 | `HitProxy`（代理/hover/光标）+ 去掉 15 个造型组件的 `onPointerDown` + 结构 hover | 0.5 天 |
| 4 | `paletteDrag` + drop zone + `GhostProxy` + `…At` 系列与 `placeFromPalette` + attach 模式 + 新单测与 Playwright 脚本 | 1–1.5 天 |
