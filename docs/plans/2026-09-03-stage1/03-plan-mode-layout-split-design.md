# 正交平面模式 + 面板布局 + 文件拆分 设计

> 规划 agent 产出，2026-09-03。已核对 node_modules 中 drei（OrthographicCamera / OrbitControls / MapControls / Grid / Sky）、three-stdlib OrbitControls、r3f 事件与相机管理的源码。实现时以 `00-plan.md` 的裁决为准。

## 0. 总体结论与推荐顺序

1. **先做 C（拆文件，零行为变化）并单独提交**，然后功能 agent 并行；A/B 是平面模式 agent 的工作。
2. A 的核心是：`view === "top"` 时挂一个 drei `<OrthographicCamera makeDefault>`，**复用同一个 drei `<OrbitControls>`**（按 view 切 props），不用 `MapControls`（原因见 A1.5）；`CameraPreset` 改为同时处理透视预设和正交"适应"的 `CameraRig`。
3. B 的核心是"**按自由矩形拟合**"：Workbench 量出左右面板/顶栏/工具条占掉的像素 `insets`，传给正交相机做 `planFit`，让花园居中落在没被遮挡的区域；配合 plan 模式自动收右栏、左栏变窄、选中卡停靠进左栏。
4. 拆分后 `Workbench.jsx` / `GardenScene.jsx` / `scene/GardenWorld.jsx` / `src/styles.css` 是**集成专属文件**，各 agent 只改自己目录 + 各自一个 CSS 文件。

## A. 正交平面模式（plan mode）

### A1 已在 node_modules 里核实的事实

| # | 事实 | 出处 | 对设计的影响 |
|---|---|---|---|
| 1 | drei `OrthographicCamera` 渲染 `<orthographicCamera left=-w/2 right=w/2 top=h/2 bottom=-h/2 {...props}>`（w/h 取 `useThree().size` 像素）；`makeDefault` 在 `useLayoutEffect` 中 `set({ camera: ref })`，**卸载时恢复旧相机**；每次 render 都调 `updateProjectionMatrix()`；`zoom` 是普通 three 属性直传 | `drei/core/OrthographicCamera.js` | 正交相机的"1 世界单位 = zoom 像素"。切回环绕时只要卸载它，原 PerspectiveCamera 实例自动恢复为默认相机 |
| 2 | r3f `Canvas camera={{...}}` **只在创建时生效** | r3f `events-*.esm.js` ~15650 | 现有 `camera={{ position }}` 挂载后就是死的；真正定位的是 `CameraPreset` effect。保留它只做初始位姿 |
| 3 | r3f 在 `size` 变化时对**当前默认相机**调 `updateCamera`：正交相机重设 left/right/top/bottom、透视相机重设 aspect；`zoom` 不会被动 | 同上 | 窗口 resize 时正交 frustum 自动跟随，只需重算 `zoom`/`target`。**但**在 plan 模式期间 resize 后，被替换掉的透视相机 aspect 不会更新 → 切回时必须手动 `camera.aspect = w/h; updateProjectionMatrix()` |
| 4 | drei `OrbitControls`：`controls = useMemo(() => new OrbitControls(explCamera), [explCamera])`，`explCamera = camera ?? useThree(state.camera)` → **默认相机一换，自动 new 一个绑定新相机的 controls，旧的 dispose**；`makeDefault` 写入 `state.controls`；`useFrame(() => { if (controls.enabled) controls.update() }, -1)` | `drei/core/OrbitControls.js` | 一个 `<OrbitControls>` 元素即可服务两种相机；但 `ref.current` 在换相机那一帧会短暂指向旧实例，预设 effect 要用 `useThree(s => s.controls)` 并检查 `controls.object === camera` |
| 5 | drei `MapControls` = three-stdlib `class MapControls extends OrbitControls`，仅构造时设 `screenSpacePanning=false; LEFT=PAN; RIGHT=ROTATE; touches.ONE=PAN; touches.TWO=DOLLY_ROTATE` | `three-stdlib/controls/OrbitControls.js` 868–877 | `screenSpacePanning=false` 时 `panUp = up × cameraX`：用 `up=(0,0,-1)` 后会变成 **(0,-1,0) 竖直平移**，是错的。结论：用 `OrbitControls` + 显式 props |
| 6 | three-stdlib 正交支持：pan 用 `(right-left)/zoom/clientWidth`；滚轮改 `object.zoom` 并按 `minZoom/maxZoom` 夹；`zoomToCursor` 对正交有专门分支 | 同上 | 平移/缩放开箱即用；`zoomToCursor` 可开 |
| 7 | 极角夹紧 `spherical.phi = clamp(minPolarAngle, maxPolarAngle)` 是在"`object.up` 旋到 Y"的内部坐标系里算的 | 同上 215 | 用 `up=(0,0,-1)` 且相机正上方时内部 phi = π/2，**现有 `maxPolarAngle = 0.49π` 会每帧把相机拉偏 1.8°**。plan 模式必须把它设为 `Math.PI` |
| 8 | `enabled === false` 时 `onPointerDown/onPointerMove` 直接 return | 同上 614–631 | 拖拽期间禁用 controls 的机制在两种相机下一致 |
| 9 | r3f 事件：`event.ray = raycaster.ray`，`raycaster.setFromCamera(pointer, state.camera)`；正交相机的射线方向恒为 (0,-1,0)，原点在近平面（y≈59.9） | 同上 | 地面求交器对正交射线天然成立；求交器不要把射线长度上限设成 50m 之类的小值 |
| 10 | drei `Grid`：shader 里 `localPosition = position.xzy`，**平面无需旋转即躺在 XZ**；mesh 无事件 handler → r3f 不对它 raycast；`frustumCulled=false` | `drei/core/Grid.js` | 直接 `<Grid position={[0,0.02,0]} args={[w,d]} .../>`，不用 `rotation` |
| 11 | drei `Sky` 是 scale=1000 的盒子 primitive | `drei/core/Sky.js` | 正交俯视时花园外会露出盒子底面，plan 模式隐藏 |
| 12 | 现有 `<fog near≈11 far≈31>`；正交相机在 y=60 时所有片元深度≈60 → **整屏被雾吞成背景色** | `GardenScene.jsx:170` | plan 模式必须不挂 fog |

### A2 组件与 API

`scene/cameras.jsx`（拆分步先只搬 `cameraPresetsFor` + `CameraPreset`，功能步扩展为下面这样）：

```jsx
import * as THREE from "three";
import { OrbitControls, OrthographicCamera } from "@react-three/drei";
import { useThree } from "@react-three/fiber";

export const PLAN_CAMERA_HEIGHT = 60;
export const NO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };

export function cameraPresetsFor(template) { /* 原样 */ }

// 1 世界米 = zoom 像素（r3f 正交 frustum 就是像素尺寸）
export function planFit({ template, size, insets = NO_INSETS, marginM = 1 }) {
  const { widthM, depthM } = templateSize(template);
  let ins = insets;
  let freeW = size.width - ins.left - ins.right;
  let freeH = size.height - ins.top - ins.bottom;
  if (freeW < 240 || freeH < 240) { ins = NO_INSETS; freeW = size.width; freeH = size.height; } // 移动端兜底
  const zoom = Math.min(freeW / (widthM + 2 * marginM), freeH / (depthM + 2 * marginM));
  const dx = (ins.left - ins.right) / 2;  // 自由区中心相对画布中心（px，右为正）
  const dy = (ins.top - ins.bottom) / 2;  // 下为正 == 世界 +Z（因为 up=-Z）
  return { zoom: Math.round(zoom * 100) / 100, target: [-dx / zoom, 0, -dy / zoom] };
}

const ORBIT_MOUSE = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const PLAN_MOUSE  = { LEFT: THREE.MOUSE.PAN,    MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const ORBIT_TOUCH = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const PLAN_TOUCH  = { ONE: THREE.TOUCH.PAN,    TWO: THREE.TOUCH.DOLLY_PAN };

export function CameraRig({ view, template, presets, dragging, insets, fitToken, onCameraChange, controlsRef }) {
  const plan = view === "top";
  const size = useThree((s) => s.size);
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  const fit = useMemo(() => planFit({ template, size, insets }), [template, size, insets]);
  const preset = presets[view] || presets.orbit;
  return (
    <>
      {plan ? (
        <OrthographicCamera makeDefault up={[0, 0, -1]} near={0.1} far={200}
          position={[fit.target[0], PLAN_CAMERA_HEIGHT, fit.target[2]]} zoom={fit.zoom} />
      ) : null}
      <CameraPreset plan={plan} preset={preset} fit={fit} fitToken={fitToken} size={size} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={!dragging}
        enableDamping={!plan}
        enableRotate={!plan}
        screenSpacePanning
        mouseButtons={plan ? PLAN_MOUSE : ORBIT_MOUSE}
        touches={plan ? PLAN_TOUCH : ORBIT_TOUCH}
        minDistance={3} maxDistance={maxDistance}
        minZoom={fit.zoom * 0.5} maxZoom={fit.zoom * 6}
        zoomToCursor={plan}
        maxPolarAngle={plan ? Math.PI : Math.PI * 0.49}
        onEnd={onCameraChange}
      />
    </>
  );
}

// 取代原 CameraPreset：按当前默认相机类型施加预设 / 拟合
function CameraPreset({ plan, preset, fit, fitToken, size }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  useEffect(() => {
    let target;
    if (plan) {
      if (!camera.isOrthographicCamera) return;       // makeDefault 尚未换相机，等下一次
      camera.up.set(0, 0, -1);
      camera.position.set(fit.target[0], PLAN_CAMERA_HEIGHT, fit.target[2]);
      camera.zoom = fit.zoom;
      camera.updateProjectionMatrix();
      target = fit.target;
    } else {
      if (!camera.isPerspectiveCamera) return;
      camera.up.set(0, 1, 0);
      camera.aspect = size.width / size.height;      // 修正 plan 期间 resize 造成的陈旧 aspect（A1.3）
      camera.updateProjectionMatrix();
      camera.position.set(...preset.position);
      target = preset.target;
    }
    camera.lookAt(...target);
    if (controls && controls.object === camera) {    // 避免碰到即将被 dispose 的旧 controls（A1.4）
      controls.target.set(...target);
      controls.update();
    }
  }, [camera, controls, plan, preset, fit, fitToken, size]);
  return null;
}
```

要点：
- `up=[0,0,-1]` 让屏幕上方 = 北（-Z）；`screenSpacePanning` 用相机局部 X/Y = 世界 X / -Z，平移正确。
- `fit` 依赖 `[template, size, insets]`：窗口/面板变化自动重拟合；用户滚轮/拖动的结果保留到下一次变化。`fitToken` 是 GardenScene 里的计数器，"适应花园"按钮、进入 plan、以及（裁决）"重置视角"都 +1。
- 平面截图：`captureRef.current = () => gl.domElement.toDataURL()` 不变，`preserveDrawingBuffer` 对两种相机同样有效。plan 模式下截图是平面图，阶段 2 可在生成前切到 front。

### A3 拟合数字（1440×1000）

`insets` = 左 388（360+14+14）、右 428（400+14+14）、顶 110、底 64：`freeW=624, freeH=826` → `zoom = min(624/14.8, 826/10.6) = 42.2 px/m`，花园 540×363px。左栏收成图标栏（≈76）：`zoom = 63` → 809×544px。两栏都收：`zoom = 77.9`（受高度限制）→ 997×670px。

### A4 环境、网格、符号槽

`scene/Environment.jsx`（拆分步从 GardenWorld 搬出 color/fog/Sky/lights，功能步加 `view`）：

```jsx
export function Environment({ template, view }) {
  const plan = view === "top";
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  return (
    <>
      <color attach="background" args={[plan ? "#eef1ea" : "#e8eef0"]} />
      {plan ? null : <fog attach="fog" args={["#e8eef0", maxDistance * 0.55, maxDistance * 1.5]} />}
      {plan ? null : <Sky sunPosition={[2, 4, 2]} turbidity={4} rayleigh={1.3} mieCoefficient={0.02} />}
      <ambientLight intensity={plan ? 0.9 : 0.72} />
      <directionalLight castShadow={!plan} position={[4.5, 8, 5]} intensity={plan ? 1.6 : 2.4} shadow-mapSize={[2048, 2048]} />
      {plan ? <PlanGrid template={template} /> : null}
    </>
  );
}

function PlanGrid({ template }) {
  const { widthM, depthM } = templateSize(template);
  const gridProps = { cellSize: 0.5, sectionSize: 5, cellColor: "#a9b39c", sectionColor: "#6f7f63",
    cellThickness: 0.6, sectionThickness: 1.2, fadeDistance: 200, fadeStrength: 0, infiniteGrid: false };
  return (
    <>
      <Grid position={[0, 0.02, 0]} args={[widthM + 2, depthM + 2]} {...gridProps} />
      {(template?.terraces || []).map((t) => (   // 台地顶面也铺一层，否则上层台地把网格盖住
        <Grid key={t.id} position={[t.x, t.elevation + 0.012, t.z]} args={[t.width - 0.1, t.depth - 0.1]} {...gridProps} />
      ))}
    </>
  );
}
```

`scene/PlanSymbols.jsx`：`export function PlanSymbols() { return null; }`，`GardenWorld` 中 `{view === "top" ? <PlanSymbols state template plantsById selection /> : null}`。阶段 2 在这里画冠幅圆 + drei `Html` 标签。

### A5 工具条与可观测属性

`scene/SceneToolbar.jsx`（拆分步从 GardenScene 提出四个按钮；功能步扩展）：

```jsx
export function SceneToolbar({ view, onView, onFit, onReset }) {
  return (
    <>
      <p className="scene-view-hint">
        {view === "top" ? "左键拖动平移 · 滚轮缩放 · 拖对象即移动" : "左键拖空白转视角 · 右键 / 双指拖动平移 · 滚轮缩放"}
      </p>
      <div className="scene-view-toolbar" aria-label="3D 视角控制">
        <button aria-label="环绕视角" .../>  <button aria-label="正面视角" .../>
        <button aria-label="俯视视角" ...>平面</button>          {/* 显示文案可改，aria-label 必须保留 */}
        {view === "top" ? <button aria-label="适应花园" onClick={onFit}><Maximize2 size={15}/> 适应</button> : null}
        <button aria-label="重置视角" onClick={onReset}><RotateCcw size={15}/></button>
      </div>
    </>
  );
}
```

`verify-scene.mjs` 只数 `[aria-label="3D 视角控制"] button` ≥ 4，提示行放在工具条 div 外面即可。

`GardenScene` 的 `<section>` 增加：`data-view={view}`，以及通过 ref 直接写 DOM 的 `data-camera`（在 `onCameraChange`/拟合后 `sectionRef.current.dataset.camera = JSON.stringify({ kind: "orthographic"|"perspective", zoom, target })`，不走 React state）。这两个属性是 Playwright 断言的抓手。

`view` 状态提升：GardenScene 接受 `view` / `onViewChange`（受控），无 prop 时退回内部 state。Workbench 持有 `view` 用于布局 class。test 模式下工具条仍渲染，所以 vitest 能测切换。

### A6 与拖拽重写的互操作

- 时序：指针按在植物上 → 同一次原生 `pointerdown` 里 r3f handler 先执行（同步置 `controls.enabled=false`）→ OrbitControls 的 `onPointerDown` 首行检查 enabled 直接 return。plan 模式 LEFT=PAN 也一样，**不会平移一下再拖**。
- `event.ray` 在正交下方向为 (0,-1,0)，原点 y≈59.9；地面求交器要允许 t≈60。
- 视图切换中途拖拽：防御性地在 GardenScene 加 `useEffect(() => setDragging(null), [view])`。
- 光标：CSS `.scene-panel[data-view="top"] canvas { cursor: grab }`；悬停光标用内联覆盖，约定"离开对象时置空字符串"而不是 `"auto"`，CSS 才能接管。
- Grid 无 handler，不参与 raycast。
- 空白处平移结束后 `onPointerMissed → onSelect(null)` 会清选中——与今天 orbit 空白旋转一致；建议交互层加 `delta` 阈值（拖动超过 3px 不算 miss）。

## B. 面板布局：让花园完整可见

### B1 三件套

**1) 自由矩形拟合（核心）** — 新文件 `layout/useOverlayInsets.js`：

```js
// 量出浮层在画布四边占掉的像素；只在数值变化时 setState
export function useOverlayInsets(shellRef, { leftRef, rightRef, topbarRef, modeRef, hintRef }, deps) {
  const [insets, setInsets] = useState(NO_INSETS);
  useLayoutEffect(() => {
    const measure = () => {
      const shell = shellRef.current?.getBoundingClientRect(); if (!shell?.width) return;
      const r = (ref) => ref.current?.getBoundingClientRect();
      const left  = r(leftRef)  ? Math.round(r(leftRef).right - shell.left + 14) : 0;
      const right = r(rightRef) ? Math.round(shell.right - r(rightRef).left + 14) : 0;
      const top   = Math.round(Math.max(r(topbarRef)?.bottom ?? 0, r(modeRef)?.bottom ?? 0, r(hintRef)?.bottom ?? 0) - shell.top + 8);
      const bottom = 64; // 视角工具条 + 提示行
      setInsets((cur) => (cur.left === left && cur.right === right && cur.top === top && cur.bottom === bottom) ? cur : { left, right, top, bottom });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) [shellRef, leftRef, rightRef, topbarRef].forEach((ref) => ref.current && ro.observe(ref.current));
    window.addEventListener("resize", measure);
    return () => { ro?.disconnect(); window.removeEventListener("resize", measure); };
  }, deps); // [leftOpen, rightOpen, editTarget, layoutDirty, view]
  return insets;
}
```

jsdom 下 rect 全 0 → insets 全 0 → `planFit` 走整幅画布，测试安全。

**2) plan 模式面板策略**（Workbench 新状态）：
- 进入 plan：记住 `planRestoreRef.current = { rightOpen }`，`setRightOpen(false)`；左栏保持打开但变窄；用户随时可重新展开。离开 plan：恢复 `rightOpen`。
- `<main className={`studio-shell${view === "top" ? " plan-mode" : ""}`} data-view={view}>`。

**3) 选中卡停靠**：`leftOpen` 时把 `<SelectionCard>` 渲染在 `aside.studio-left` 内部（面板之后）；左栏收起时仍浮在左下（现状）。组件本身不动，只是 Workbench JSX 里换父节点。

### B2 CSS（`src/styles/plan-layout.css`，平面模式 agent 独占）

```css
/* plan 模式：左栏变窄、右栏变窄 */
.studio-shell.plan-mode .studio-left  { width: min(300px, 24vw); }
.studio-shell.plan-mode .studio-right { width: min(360px, 30vw); }

/* 选中卡停靠进左栏：面板可收缩滚动，卡固定在底部 */
.studio-left > .panel { flex: 1 1 auto; min-height: 0; }
.studio-left > .selection-card {
  position: static; flex: 0 0 auto; width: 100%; max-width: none;
  max-height: 40%; margin-top: 8px;
}

/* 相机操作提示：工具条上方一行，不可点 */
.scene-view-hint {
  position: absolute; right: 14px; bottom: 58px; margin: 0; z-index: 25;
  background: rgba(255, 254, 251, 0.78); border-radius: 999px; padding: 2px 10px;
  color: var(--muted); font-size: 12px; pointer-events: none;
}

/* plan 模式光标 */
.scene-panel[data-view="top"] canvas { cursor: grab; }
.scene-panel[data-view="top"][data-dragging="false"] canvas:active { cursor: grabbing; }

@media (max-width: 980px) {
  .scene-view-hint { display: none; }
  .studio-left > .selection-card { position: fixed; left: 14px; right: 14px; bottom: 64px; max-height: 40vh; }
  .studio-shell.plan-mode .studio-left, .studio-shell.plan-mode .studio-right { width: min(340px, 88vw); }
}
```

## C. 文件拆分（零行为变化）

### C1 模块映射（全部在 `src/features/design-workbench/`）

| 新文件 | 从哪搬什么 | 归属 |
|---|---|---|
| `Workbench.jsx` | 只剩：`useDesignEditor(api)` 调用 + UI 状态（leftOpen/rightTab/rightOpen/captureRef）+ JSX 布局 | **集成专属** |
| `store/useDesignEditor.js` | Workbench 68–485 行全部 state、effects（load / evaluate 防抖）、全部变更与生命周期函数，以及 `customPlantProfile/cloneTemplate/STRUCTURE_DEFAULTS/defaultColorFor`；返回一个对象 | 状态层 agent |
| `panels/PlantPanel.jsx` | `PlantEditor` + `CustomPlantForm` | 拖入源 agent |
| `panels/BuildPanel.jsx` | `BuildPanel` | 拖入源 agent |
| `panels/ScorePanel.jsx` | `RulePanel` | 冻结 |
| `panels/VersionPanel.jsx` | `VersionPanel` + `VersionComparison` | 冻结 |
| `panels/DesignBar.jsx` | `DesignBar` | 冻结 |
| `cards/SelectionCard.jsx` | `SelectionCard` + `PlantCard/StructureCard/TerraceCard/AreaCard` | 状态层 agent（快捷键文案）；平面模式 agent 不改此文件 |
| `fields.jsx` | `NumberField` + `HeightField` | 共享，冻结 |
| `GardenScene.jsx` | 只剩 `<section>` + signature + `<Canvas>` + `<GardenWorld>` + `<SceneToolbar>` | **集成专属** |
| `scene/GardenWorld.jsx` | 组合根：`useDragSession` + `<Environment>` + `<Terrain>` + `<Structures>` + `<Planting>` + `{dragging && <DragPlane>}` + `<CameraRig>` + `{view==="top" && <PlanSymbols/>}` | **集成专属** |
| `scene/cameras.jsx` | `cameraPresetsFor` + `CameraPreset`（拆分步保持原样，功能步改成 `CameraRig`） | 平面模式 agent |
| `scene/Environment.jsx` | color / fog / Sky / 两盏灯 | 平面模式 agent |
| `scene/PlanSymbols.jsx` | 新建，返回 null | 平面模式 agent |
| `scene/SceneToolbar.jsx` | 四个视角按钮 | 平面模式 agent |
| `scene/Terrain.jsx` | `Terrain` | 交互层 agent |
| `scene/Structures.jsx` | `Structures/StructureBody/RetainingWall/Stairs/Fence/Platform/ExistingTree` | 交互层 agent |
| `scene/Planting.jsx` | `Planting` + `PlantCluster` | 交互层 agent |
| `scene/markers.jsx` | `isSelected` + `SelectionFootprint` + `ConflictMarker` | 交互层 agent |
| `scene/plants/GardenPlant.jsx` | `GardenPlant` 分派器 + `FOLIAGE` + `jitter` | 冻结（交互层只删 onPointerDown prop） |
| `scene/plants/FoliageCards.jsx` | `FoliageCards` | 冻结 |
| `scene/plants/forms.jsx` | 16 个造型器 + `RoseBloom/FloretBall/bloomRing/ROSE_RINGS/FLORET_DIRECTIONS` | 冻结（同上） |
| `interaction/useDragSession.js` | GardenWorld 151–165 行的 `beginDrag/endDrag` + window pointerup effect | 交互层 agent（之后被 useDragTool 取代） |
| `interaction/DragPlane.jsx` | `DragPlane` | 交互层 agent（之后删除） |
| `geometry.js` | 新增导出 `findTemplateItem(template, kind, id)`（Workbench 的 `findItem` 与 GardenScene 的 `findTemplateItem` 是同一个函数，合并为一处） | 共享 |
| `src/styles/{interaction,editor,plan-layout,palette}.css` | 新建空文件，在 `src/styles.css` 顶部 `@import`（`@import` 必须在文件头，所以在拆分步一次加好） | 每个 agent 各一个 |
| `src/styles.css` | 基础样式，不动 | **集成专属** |

保持不变的导入路径：`./Workbench.jsx`、`./GardenScene.jsx`、`./geometry.js`、`./fixtures.js`、`./labels.js`、`./foliage.js`、`./PlantingPack.jsx`、`./VersionReview.jsx` 全部留在原目录，`src/app/App.jsx` 与四个 `*.test.jsx` 无需改动。子目录文件用 `../geometry.js` 等相对路径。

### C2 并行冲突分析与预留接缝

- 交互层 ↔ 平面模式：交互层改 `interaction/*` 与 `scene/Terrain|Structures|Planting|markers`；平面模式改 `scene/cameras|Environment|PlanSymbols|SceneToolbar` + `layout/*` + `plan-layout.css`。零重叠。两者都需要 `GardenWorld` 的 props，因此拆分步就在 `GardenWorld` 上**预声明** `view` 与 `insets` 透传（未用的 prop 不改行为），其余由集成步一次性接线。
- 状态层 ↔ 拖入源：拖入源需要 `addPlant(profile, at?)`、`addStructure(kind, at?)` 支持落点；状态层会重写 store 内部。拆分步就把 `at` 可选参数加进签名（默认走 `defaultDropPoint`/`(0,0)`，行为不变），状态层保持这个动作 API 不变，拖入源只消费。
- 拖入源的画布 drop 目标需要 `<section onDragOver onDrop>`：交付 `interaction/useCanvasDropZone`（依赖交互层的 `pointerToGround`），集成步在 `GardenScene.jsx` 加两行。
- 各 agent 新增测试放在自己目录（`scene/cameras.test.js`、`store/editorStore.test.js`、`panels/PlantPanel.test.jsx`…），不动 `Workbench.test.jsx`（集成步统一追加）。

### C3 拆分步的验证（必须"前后一致"）

```bash
export PATH=/opt/homebrew/bin:$PATH
cd /Users/skyerstorm/personal_projects/backyard_design
npm test            # 25 例
npm run build

# Playwright 三件需要两个服务；用独立 DB 避免 closed-loop 写入污染截图基线
GOTOOLCHAIN=local GARDEN_DB_PATH=<scratch>/garden-verify.db go run ./cmd/server &   # :8791
npm run dev &       # http://127.0.0.1:5173（vite --host 127.0.0.1）

# 拆分前基线
GARDEN_VERIFY_OUT=<scratch>/before-scene npm run verify:scene
PROBE_OUT=<scratch>/before-probe node scripts/drag-accuracy-probe.mjs > <scratch>/before-probe.log
npm run verify:closed-loop
# 拆分后同样跑一遍到 after-*；比较：
#   - probe 的 stdout JSON（moved / underCursorAfter）必须逐字相同
#   - 截图按 verify-scene 的 8px 采样法比对，差异采样点 ≤ 0.5%（WebGL 有轻微非确定性，不能要求字节相同）
```

注意 `closed-loop-smoke` 会保存版本与另存模板，改变 DB 状态；先跑 probe 再跑 smoke，或每次换新 DB。

### C4 边界情况清单

- 视图切换中途拖拽：`useEffect(() => setDragging(null), [view])`。
- 窗口 resize：r3f 自动更新正交 frustum，`fit` 重算 → 重拟合；plan 期间 resize 后切回透视要修 aspect（A2 已含）。
- 移动端 `@media ≤980px`：面板 88vw 宽、44vh 高 → 自由矩形 < 240px 时忽略 insets 整幅拟合；`touches.ONE = PAN` 单指平移，双指缩放；提示行隐藏；停靠卡改 `position: fixed` 浮在工具条上方。
- test 模式（jsdom）：无 Canvas，`CameraRig` 不挂载；工具条、`data-view`、`plan-mode` class 照常；`useOverlayInsets` 全 0 且需守卫 `ResizeObserver` 不存在。
- `preserveDrawingBuffer` 截图在 plan 下得到平面图（记录在案，阶段 2 处理）。
- plan 下 `Sky`/`fog` 不挂载；`far=200 > 60`；阴影关闭以免平面图变"噪声"。
- `重置视角`：裁决为总是重新应用预设（fitToken +1）。
- `keyEvents` 保持 false，方向键留给状态层。

### C5 测试用例

vitest（放 `Workbench.test.jsx` 集成步或 `scene/SceneToolbar.test.jsx`）：
1. 点击「俯视视角」→ `section[aria-label="交互式 3D 花园场景"]` 有 `data-view="top"`、`main.studio-shell` 含 `plan-mode`、出现「适应花园」按钮与"左键拖动平移"提示；点击「环绕视角」全部还原。
2. 右栏在 score 打开 → 进 plan 后 `queryByText(/规则评分/)` 消失 → 出 plan 恢复。
3. 选中月季 → `getByLabelText(/已选中灌木月季/).closest("aside.studio-left")` 非空；收起左栏 → 为 null（浮动）。
4. `scene/cameras.test.js`：`planFit({template: 12.8×8.6, size: 1440×1000, insets: {388,428,110,64}})` → `zoom≈42.16`、`target≈[0.47, 0, -0.55]`；自由区 < 240 时忽略 insets；`cameraPresetsFor` 快照不变。

Playwright（新增 `scripts/verify-plan-mode.mjs`，纳入 `npm run verify:plan`）：
1. 进 plan 后读 `data-camera`（kind=orthographic, zoom, target），用 `zoom`/`target` 与画布尺寸算出花园投影矩形，断言完全落在左栏右缘与右栏左缘之间；在矩形内四个角采样为草坪绿（≈#91aa68），矩形外 12px 为纸底色（≈#eef1ea）。
2. 在空白草坪左键拖 200px：`data-view` 仍为 top、kind 仍为 orthographic、`target.x` 变化 ≈ −200/zoom（±10%）、`data-scene-signature` 不变（没有对象被移动）、之前采样的草坪角像素右移 200px。
3. 滚轮 → zoom 变化且在 `[fit×0.5, fit×6]` 内；点「适应花园」→ 回到 fit 值。
4. 切「环绕视角」→ kind=perspective；空白左拖后 target 不变而 position 变（旋转恢复）。

### C6 工作量估算

| 部分 | 估算 |
|---|---|
| C 拆分（机械搬运 + `@import` 空文件 + 预声明接缝） | 0.5 天 + 0.25 天基线/对比验证 |
| A 平面模式（cameras/Environment/PlanGrid/SceneToolbar/data-camera + 单测） | 1–1.5 天 |
| B 布局（`useOverlayInsets` + Workbench 接线 + CSS + 单测） | 0.75 天 |
| Playwright `verify-plan-mode.mjs` | 0.25–0.5 天 |
