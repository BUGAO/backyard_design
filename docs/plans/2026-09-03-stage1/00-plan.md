# 路线 C 阶段 1：让拖拽听手（执行计划）

## Context

2026-09-01 的可用性审查（docs/UX-AUDIT-2026-09-01.md）确认：功能都在，但拖拽机制把指针投到"按下时高度固定的虚拟平面"上，跨越 0.82m 台地高差就失准（Playwright 实测 C / T1 两个用例物体飞到边界）；此外没有撤销、悬停反馈、从库拖入、快捷键，画布可见区只有 45%，俯视不是正交平面图。用户拍板走**路线 C（混合）**：保留 three.js，俯视升级为正交平面编辑模式，环绕模式修好地形射线拖拽，并用多 agent workflow 执行。

用户已确认的三个决定：先把 08-14 未提交改动提交成干净基线；workflow 每阶段自动提交；阶段 1 范围就是审查报告的 6 项，不加。

三份详细设计（交互层 / 状态层 / 平面模式+布局+拆分）已由规划 agent 完成并相互核对过 node_modules 源码，执行时会原文存入 `docs/plans/2026-09-03-stage1/` 供实现 agent 阅读。本文是它们的裁决与合并。

## 阶段 1 交付物（验收标准）

| # | 项 | 验收 |
|---|---|---|
| 1 | 地形射线取代虚拟平面 | `node scripts/drag-accuracy-probe.mjs` 的 C 与 T1 用例 `underCursorAfter.dragging === "true"` |
| 2 | 抓取偏移 | 新增用例 E：抓绣球花头顶部平移 150px，松手后同点仍是绣球 |
| 3 | 悬停高亮 + 光标 + 命中代理 | 植株悬停出现白色地环、光标 `grab`；重叠植株只高亮最近一株；15 个造型组件不再挂指针事件 |
| 4 | 从库拖入画布 + 点击后吸附指针 | 拖"+ 灌木月季"到画布落在指针处；点击按钮后对象跟随指针、点击落下、Esc 取消；新植物不再叠在同一点 |
| 5 | 撤销/重做 + 快捷键 | ⌘Z/⇧⌘Z、顶栏撤销/重做按钮、Delete/Esc/方向键/R；一次拖拽只产生一条历史 |
| 6 | 俯视 = 正交平面 | 俯视下左键拖空白是平移不是旋转，滚轮缩放，网格可见，"适应花园"让整园落在未被面板遮挡的区域；右栏自动收起、选中卡停靠进左栏 |
| 全局 | 零回归 | `go test ./...`、`npm test`（现有 25 例全保留）、`npm run build`、`verify:scene`、`verify:closed-loop` 全绿；截图自审无叠影 |

## 技术裁决（三份设计的合并点）

1. **状态层用 zustand vanilla store**（`zustand@5.0.14` 已在 node_modules，是 r3f 的依赖，加为直接依赖零成本）。交互层的小 store 同样用 `zustand/vanilla`，不再自写 useSyncExternalStore。
2. **地面求解用解析法**：`groundHitAlongRay(template, origin, direction, {excludeTerraceId, maxDistance})` 对 {0} ∪ 台地标高 逐平面求交，仅接受 `groundYAt(x,z) === 该标高` 的交点，竖直侧面用 slab 法兜底返回墙顶边缘点，取最近者；无命中时拖拽"粘住"上一有效点。纯函数、jsdom 可测、正交射线零改动。拖台地时排除自身，杜绝反馈环。
3. **拖拽改为 window 级监听 + rAF 节流**，指针→射线统一走 `clientX/Y → NDC → camera`（按下、移动、HTML5 drop 同一路径）；按下时**同步**置 `controls.enabled = false`（three-stdlib OrbitControls 首行检查 enabled，不依赖 React 重渲染）。删除 `DragPlane`。
4. **命中代理用 `visible={false}` 圆柱**（已核实 three 0.185 Raycaster 与 r3f 9 事件系统都不过滤 visible）；共享一份 CylinderGeometry，按株缩放。
5. **点击库按钮走 attach 模式**（先在 `nextDropPoint` 添加并选中，再吸附到指针上跟随，点击落下）：现有 4 处"点击添加后立即出现选中卡"的测试与 smoke 断言一个不改；HTML5 拖入用幽灵代理体（圆盘+圆柱/盒子），`draggable` 放在按钮内的 `<span>` 上绕开 Firefox 对 `<button>` 不触发 dragstart 的老问题。
6. **正交平面模式复用同一个 drei `<OrbitControls>`**（默认相机换成 `<OrthographicCamera makeDefault up=[0,0,-1]>` 时 drei 会自动重建 controls），不用 `MapControls`（其 `screenSpacePanning=false` 与 `up=-Z` 组合会变成竖直平移）；plan 模式 `maxPolarAngle = Math.PI`（否则每帧被拉偏 1.8°）、不挂 fog 与 Sky（正交下整屏会被雾吞掉）、drei `<Grid>` 直接躺在 XZ。
7. **"按自由矩形拟合"**：`useOverlayInsets` 用 ResizeObserver 量出左右面板/顶栏占掉的像素，`planFit()` 把花园居中拟合到未遮挡区域；进入 plan 自动收右栏、左栏变窄、选中卡停靠进左栏；`重置视角` 改为总是重新应用预设（小行为变化，接受）。
8. **撤销与拖拽的接缝**：交互层只暴露 `onDragStart(target)` / `onDragEnd(target, {cancelled})`；store 提供 `beginBatch()` / `endBatch(label)` / `cancelBatch()`（回滚到批次起点）。attach 模式下 Workbench 先 `beginBatch()` 再添加再吸附，落下时 `endBatch("添加并放置X")`，一条历史。
9. **快捷键与拖拽的接缝**：`useEditorShortcuts` 在 `interactionStore.drag` 非空时不处理任何键（Esc 交给拖拽工具）；焦点在 input/textarea/select/contenteditable 或 `isComposing` 时全部放行。
10. **Delete 语义**：单株选中 → 删该株并 count−1（保留其余单株坐标）；整组 → 删组；模板项 → 删项（含床位的 zone 级联）。`saveLayout` 后清空历史（保存前条目持有旧 templateId，撤回去会再复制一份模板）。

## 目标模块结构（`src/features/design-workbench/`）

```
Workbench.jsx                 容器：useDesignEditor(api) + 面板开合状态 + JSX 布局        ← 集成专属
GardenScene.jsx               <section data-view data-dragging> + Canvas + SceneToolbar   ← 集成专属
scene/GardenWorld.jsx         组合根：Environment/Terrain/Structures/Planting/CameraRig/GhostProxy/PlanSymbols ← 集成专属
scene/cameras.jsx             cameraPresetsFor, planFit, CameraRig(含 CameraPreset)       ← C
scene/Environment.jsx         背景/雾/Sky/灯光/PlanGrid                                    ← C
scene/PlanSymbols.jsx         阶段 2 占位（返回 null）                                     ← C
scene/SceneToolbar.jsx        视角按钮 + 适应花园 + 相机操作提示行                          ← C
scene/Terrain.jsx  Structures.jsx  Planting.jsx  markers.jsx                              ← B
scene/plants/GardenPlant.jsx  FoliageCards.jsx  forms.jsx（16 个造型器，去掉 onPointerDown）← B（仅删 prop）
interaction/pointerToGround.js  cameraRay.js  dragMath.js  interactionStore.js  cursor.js
interaction/useDragTool.js  CameraBridge.jsx  HitProxy.jsx  GhostProxy.jsx  paletteDrag.js ← B（paletteDrag/GhostProxy/drop zone 由 D）
store/history.js  commands.js  selectors.js  editorStore.js  EditorStoreProvider.jsx
store/useDesignEditor.js      对 Workbench 暴露稳定的动作对象（名字与现有函数一致）       ← A
hooks/useEditorShortcuts.js   键盘                                                          ← A
layout/useOverlayInsets.js    浮层占位测量                                                  ← C
panels/PlantPanel.jsx  BuildPanel.jsx（拖入源）                                            ← D
panels/ScorePanel.jsx  VersionPanel.jsx  DesignBar.jsx   cards/SelectionCard.jsx   fields.jsx ← 拆分步产生，冻结
geometry.js                   新增导出 findTemplateItem（归并两处重复）、nextDropPoint      ← 共享
src/styles.css 顶部 @import styles/{interaction,editor,plan-layout,palette}.css            ← 每个 agent 各占一个
```

测试与脚本的导入路径（`./Workbench.jsx`、`./GardenScene.jsx`、`./geometry.js`、`./fixtures.js`）保持不变。

## 执行方式：一个 Workflow，8 个阶段

启动前在主会话完成：① 提交 08-14 改动 → ② 提交审查文档/探测脚本/launch.json → ③ 写入三份设计文档到 `docs/plans/2026-09-03-stage1/` 并提交 → ④ 新建分支 `stage1/route-c`（遵循"默认分支先开分支"）→ ⑤ 停掉本会话的预览服务器，避免端口冲突。

| 阶段 | agent | 隔离 | 产出 / 提交 |
|---|---|---|---|
| 1 拆分 | 1 个 | 主树 | 零行为变化的文件拆分 + 预声明接缝（`add*(…, at?)` 可选落点参数、GardenWorld 透传 `view/insets`、四个空 CSS）；拆分前后跑 probe/verify-scene 比对（截图采样差异 ≤0.5%，probe 落点逐字相同）。commit `refactor: split scene/panels/store modules` |
| 2 功能并行 | A 状态层、B 交互层、C 平面模式+布局 | 各自 git worktree（`.worktrees/` 已在 .gitignore），node_modules 用符号链接，只跑 vitest，不跑 Playwright | 各自分支 `stage1/<name>`，单测齐、`npm test`/`npm run build` 绿，返回结构化摘要（分支、改动文件、接缝、遗留） |
| 3 集成 | 1 个 | 主树 | 依次 merge A/B/C，接线 GardenWorld/GardenScene/Workbench（拖拽批次、快捷键守卫、相机桥、data-view/data-camera），`npm test` 绿。commit `feat: terrain-aware drag, undo/redo, orthographic plan mode` |
| 4 拖入画布 | D | 主树（依赖 A+B） | paletteDrag/GhostProxy/drop zone/attach 模式/`nextDropPoint`，单测。commit `feat: drag plants and structures from the palette onto the canvas` |
| 5 验证 | 1 个 | 主树 | 起 Go（scratch DB）+ Vite，跑 go test / npm test / build / verify:scene / verify:closed-loop / drag probe（加 E、F 用例）/ 新 verify-plan-mode；截图自审（无叠影、入口 3 秒可见）；小修直接改。commit `test: stage-1 acceptance probes` |
| 6 评审 | 3 个只读评审员并行（正确性、UX 对照审查清单、回归/边界） | 主树只读 | 结构化 findings（文件、行、复现） |
| 7 修复 | 1 个 | 主树 | 只修被两位以上评审确认的问题，重跑验证。commit `fix: review findings` |
| 8 文档 | 1 个 | 主树 | ARCHITECTURE.md 目录结构、ITERATION-REPORT.md 顶部新报告、README 快捷键与操作提示。commit `docs: stage-1 iteration report` |

共约 12 个 agent，符合"中等规模"指引。workflow 结束后主会话核对结果、写记忆、在对话里交报告；是否把 `stage1/route-c` 合回 main 由你决定。

## 关键接口契约（写进各 agent 的提示里）

- `store` 动作签名与现有 Workbench 函数同名同参：`updatePlant/movePlant/removePlant/addPlant(profile, at?)/addCustomPlant(custom, at?)/editTemplate/moveTemplateItem/updateTemplateItem/removeTemplateItem/updateZone/addBed(at?)/addExclusion(shape, at?)/addTerrace(at?)/addStructure(kind, at?)/resetTerrain`；新增 `removeSpecimen/renameArea/deleteSelection/nudgeSelection/rotateSelection/undo/redo/beginBatch/endBatch/cancelBatch/loadDocument/replaceDocument/select/setEditTarget`。
- `useDragTool({bridgeRef, controlsRef, templateRef, stateRef, plantsById, sceneElementRef, onMovePlant, onMoveTemplateItem, onSelect, onDragStart, onDragEnd, setDragging}) → {beginDrag, beginAttach, endDrag, cancelDrag}`；`onMovePlant/onMoveTemplateItem` 签名不变。
- `CameraBridge` 暴露 `get() → {camera, gl}`（不缓存 camera 对象，正交切换后取到新相机）。
- `CameraRig({view, template, presets, dragging, insets, fitToken, onCameraChange})`；`GardenScene` 受控 props `view/onViewChange`，无 prop 时退回内部 state；section 上 `data-view`，`data-camera` 直写 DOM。
- 光标约定：离开对象时置空字符串 `""`（不是 `"auto"`），让 CSS 的 plan 模式 `grab` 接管。
- aria-label 冻结清单：环绕视角/正面视角/俯视视角/重置视角/种植模式/建造模式/添加X/选择X/整组向东移动/保存布局/保存版本 等 smoke 与测试用到的全部保留。

## 验证命令

```bash
export PATH=/opt/homebrew/bin:$PATH
go test ./... && npm test && npm run build
GOTOOLCHAIN=local GARDEN_DB_PATH=<scratch>/garden-verify.db go run ./cmd/server &   # :8791
npm run dev &                                                                       # 127.0.0.1:5173
npm run verify:scene && npm run verify:closed-loop
node scripts/drag-accuracy-probe.mjs        # C、T1、E 必须 underCursorAfter.dragging === "true"
node scripts/verify-plan-mode.mjs           # 新增：正交、平移不旋转、整园落在自由区、适应花园回到 fit
```

## 风险与对策

- **worktree 合并冲突**：A/B/C 按文件所有权隔离，集成专属文件由拆分步预声明接缝，冲突预计只在 package.json（zustand）和 styles.css `@import`，集成 agent 手工解决。
- **Firefox HTML5 拖拽**：`draggable` 放 `<span>`，且点击 attach 路径兜底。
- **plan 模式期间 resize**：切回透视时手动修 `camera.aspect`。
- **OrbitControls 阻尼惯性**：拖拽期间 update 暂停，松手可能续走一小段，可接受。
- **性能**：每帧最多一次求解与一次 setState（rAF 节流）；命中代理无 draw call；去掉造型器指针事件后按下时求交对象从上千降到约 50。
- **范围纪律**：平面符号/标签、缩放手柄、多边形床位、自动保存均为阶段 2，本轮只留槽位（`PlanSymbols`、`placement` slice、`useAutosave` 设计）。
