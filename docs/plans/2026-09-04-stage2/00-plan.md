# 阶段 2：平面编辑器 + 精细植物（执行计划）

## Context

阶段 1（分支 `stage1/route-c`，已验收）解决了"拖拽不听手"。用户现在要求两件事：① 开始阶段 2 的编辑器功能；② 植物"太抽象"，探索并落地精细模型。用户已拍板：编辑器四项全做（平面符号与标签；缩放/旋转手柄 + 网格吸附 + 尺寸标注；多边形床位 + 小径/铺装/砾石/草坪/木平台表面；多选/复制/植物刷子/同物种多组），模型观感走**风格化但精细**，资源**零费用（程序化 + CC0）**，先把阶段 1 合回 main 再开阶段 2 分支。

三份规划设计（编辑器功能 / 多边形与表面 / 植物精细化）已完成并互相核对过 node_modules 源码与运行时数据，执行时原文存入 `docs/plans/2026-09-04-stage2/`，本文是裁决与合并。两个关键事实决定了排序：

- 资产调研：CC0/CC-BY 里能按物种身份匹配 46 种目录的免费模型只有约 5 种，风格化包只有泛型树/灌木/花 → **程序化物种配方是基座**，glTF 只做管线与乔木实验，AI 生成贴图（需要 key）本轮只留设计。
- 实测默认设计一帧 **3283 次 draw call**（一株绣球 120 个 mesh）→ 加密度之前必须先把植物改成"按物种组实例化"，否则帧率会被打穿。

## 交付物与验收

| 线 | 项 | 验收 |
|---|---|---|
| 2A 平面编辑器 | 平面符号与标签 | 俯视下每株冠幅圆 + 每组"名称 ×数"标签 + 床/禁植区/台地/结构描边与名称；标签不拦截指针（标签中心仍能抓到植株）；「平面符号」开关可隐藏叶片 |
| | 手柄 | 选中床/禁植区/台地/结构出现 8 个缩放手柄（圆形为半径手柄）+ 结构旋转手柄；拖东边手柄 1m → 宽 +1、西边世界坐标不变；一次手势一条历史（撤销标签「调整X尺寸」/「旋转X」） |
| | 吸附与标注 | 移动/缩放吸 0.1m 网格与其他项边缘（0.15m 内出红色引导线），Alt 临时反转，工具条「吸附」开关；拖动时显示「3.40 m × 1.90 m」 |
| | 多边形与表面 | 建造面板可画多边形种植床/禁植区，可添加小径/铺装/砾石/草坪/木平台（点击逐点绘制、Enter 闭合、Esc 取消；矩形可「转为多边形」；顶点可拖、边中点可插入、Delete 删点）；植株落在小径上触发「通行净空」硬警告，落在草坪/砾石上不报表面冲突；内置模板的中央台阶变成小径表面 |
| 2C 精细植物 | 光照/环境/地面 | 阴影相机覆盖整园、半球光 + Sky 生成 PMREM 环境光（零资产、离线）、程序化草坪/床土/护根贴图、实例化接触阴影贴片；平面模式保持纸面 |
| | 物种配方 | 46 种各有配方（体型模板 × 叶画笔 × 花画笔），每株一眼能认（绣球球形花序、薰衣草灰绿细穗、鸡爪槭分层掌状叶…）；旧 16 个造型器、FoliageCards、256px 画笔**全部删除**，无叠影 |
| | 性能 | 默认设计 draw call ≤ 300（目标 ≤ 150）、三角形 ≤ 400k、纹理显存 ≤ 64 MiB；风摆与法线弯曲的 program 数 < 20 |
| | glTF 管线（可选） | `PlantModel` + manifest + 归一化脚本；能拿到 CC0 资产就接一棵枫树验证，拿不到则空清单 + 文档 |
| 2B 高级编辑 | 同物种多组 | 同一物种可加多组，面板显示「灌木月季 #2」，清单按物种合并 |
| | 多选/复制/对齐 | ⌘/Ctrl 点击加选、平面模式 Shift 拖框选、群移、⌘D 复制、对齐/等距、一次删除一条历史 |
| | 植物刷子 | 按住 B 沿床拖动按株距落株，只落在床内，一笔一条历史 |
| 全局 | 零回归 | `go test`、`npm test`（151 例保留）、`build`、`verify:scene`、`verify:closed-loop`、`probe:drag`、`verify:plan` 全绿；截图自审 |

## 技术裁决（合并三份设计）

1. **表面是第三个列表 `template.surfaces`**（不塞进禁植区）：`{id, name, shape, x, z, width/depth/radius | points, surface: path|paving|gravel|lawn|deck}`；`SurfaceKinds` 在 Go 里声明 `BlocksPlanting`（path/paving/deck 阻挡，lawn/gravel 不阻挡）；规则新增 `surface_conflict`，`path` 沿用 `path_clearance` 文案；多边形 `points` 是**相对锚点 (x,z) 的偏移**，锚点 = 质心（前端每次顶点编辑后归心），Go 只校验不改写（≥3 点、≤64、非自交、面积 ≥ 0.01）。内置模板 `stair-path` 改为六边形小径（旧矩形的子集，默认设计仍零硬警告）。
2. **多边形渲染**：床 `ExtrudeGeometry`，表面 `ShapeGeometry`，2D 点用 `(x, −z)`（单测锁定）；描边用 drei `Line`，软渲染下退化 `lineLoop`；材质先纯色后程序化贴图。
3. **标签用 drei `Html`**（troika `Text` 离线要自带 CJK 字体子集且小字发糊）；`zIndexRange={[12,1]}`、`pointer-events:none`；总数 ≤ 30。冠幅圆/描边 `depthTest:false + renderOrder`，叶片默认保留、「平面符号」开关隐藏（`Planting foliageVisible`）。
4. **手柄用 mesh**（走 r3f raycast，与命中代理同机制），每帧 `calculateScaleFactor` 保持像素大小；指针与**手柄所在水平面**求交（不用地形求解，避免跨台地不连续）；缩放按下时快照、对边固定、幂等；旋转手柄在局部北侧 28px 外；台阶无旋转手柄。全部复用 `updateTemplateItem`，不加新命令。
5. **吸附**：吸边不吸中心；边吸附优先于网格；旋转结构只吸尺寸与中心；植株仅平面模式吸中心；**Alt 反转**（Shift 语义不动：整组拖/0.5m）；`useDragTool` 只认一个 `snapper` 接缝对象（`move/edge/size/angle/end`）。
6. **多边形绘制**：`usePolygonDraw`（window 级监听，OrbitControls 保持可用，click 判定 ≤3px），拒绝原因经状态栏提示；顶点目标 `{kind:'vertex', areaKind, id, index, insert?}` 走 `useDragTool`，插入 + 拖动合成一条历史；`shouldIgnorePointerMissed` 在绘制中为真。
7. **`useDragTool` 目标种类总表**：`plant | structure | area | exclusion | terrace | surface`（已有/2A-G）、`handle`（2A-F2）、`vertex`（2A-C）、`group`、`brush`（2B）。`interactionStore` 键总表：`drag/hover/ghost`（已有）、`planStyle`（F1）、`snap/guides`（F3）、`draw`（C）、`marquee/brush`（2B）。
8. **光照**：`shadows={{type: PCFShadowMap}}`（消除 r185 弃用警告）、阴影相机 ±0.7×max(w,d)、`normalBias 0.03`、半球光 + 弱环境光、`<Environment frames={1} resolution={256}><Sky/>+地面盘</Environment>` 生成 PMREM（零资产、无网络）；**不做后处理**（`@react-three/postprocessing` 与 fiber 9.6.1 peer 不符，且 SSAO 对薄叶卡出黑边），接触阴影用一个 `InstancedMesh` 的径向渐变贴片。
9. **植物架构**：`recipe → parts → 每个 part 一个原生 InstancedMesh（按物种组）`，`instanceColor` 做明暗抖动，深度材质同步（阴影 alpha 裁剪），法线弯向株心（体积感）、花瓣卡 3 段弯曲、`onBeforeCompile` 风摆 + `customProgramCacheKey`；512px 画笔（叶 16 种、花 21 种）带烘焙明暗；13 个无 `form` 的物种按设计表指定形态；`ExistingTree` 走同一配方；**删除** `forms.jsx`、`FoliageCards.jsx`、`GardenPlant.jsx`、旧 painter。平面模式每株保留一张水平足迹卡。
10. **glTF**：drei `useGLTF` 默认 meshopt 解码（不拷 Draco）；每个 part 一个 `InstancedMesh`；局部 `Suspense` 以配方为 fallback；`@gltf-transform/core+functions` 做归一化（three 的 Exporter 在 Node 不可用）；CC-BY 资产要致谢文件，NC 排除。
11. **同物种多组**：`PlantSelection.id`（组 id，迁移 `id = plantId`），Go `PlantSelection.ID omitempty`，`planting.BuildPack` 按 `PlantID` 合并行；显示名首组无后缀（现有 aria-label 全部保留），第二组「灌木月季 #2」。
12. **多选**：保留单选 `selection` + `extra[]`；⌘/Ctrl 点击加选；平面模式 Shift 左拖是 OrbitControls 的空闲手势（已核实 three-stdlib 直接 return）→ 框选；环绕模式用工具条「框选模式」(M)。
13. **AI 生成贴图（D）本轮不做**（无 key），设计文档保留：Go 端 `/api/imagegen` 透传 provider，脚本色键去背，贴图覆盖表。

## 执行方式：三个 Workflow 串行，同一分支 `stage2/route-c`

启动前主会话完成：① `git checkout main && git merge --ff-only stage1/route-c`；② 新建 `stage2/route-c`；③ 写入 `docs/plans/2026-09-04-stage2/`（00-plan + 三份设计）并把今天的 `dist/verify/shots` 拷成 `model-fidelity/before/` 一并提交；④ 停掉本会话的预览服务。每个 workflow 结束后我核对结果再启动下一个（不需要你介入）。

### Workflow 2A：平面编辑器（约 14–18 个 agent）

| 阶段 | agent | 产出 |
|---|---|---|
| 1 并行（worktree） | **P** Go 后端：types/spatial/rules/prompts/catalog/api 校验 + 测试 | `surfaces` 列表、polygon 判定、`surface_conflict`、brief 描述、内置小径 |
| | **G** 多边形几何与渲染：geometry.js（polygon helpers、`areaContains`、`areaTopY`…）、labels/fixtures、Terrain.jsx（ExtrudeGeometry/ShapeGeometry/表面材质）、markers `PolygonOutline`、PolygonHandles.jsx、DrawPreview.jsx、surfaceMaterials.js、签名追加 | 渲染 + 纯函数测试 |
| | **F1** 平面符号：planSymbols.js、PlanSymbols.jsx、PlanLabel.jsx、Planting `foliageVisible`、`planStyle` 键、样式 | 符号/标签/开关 |
| | **F2** 手柄：handleMath.js、TransformHandles.jsx、useDragTool `handle` 分支 + `modifiers` + `snapper` 接缝 + `onResizeTemplateItem` | 手柄 + 纯函数测试 |
| | **F3** 吸附标注：snapping.js（`createSnapper`）、SnapGuides.jsx、DragDimensions.jsx、interactionStore `snap/guides`、SceneToolbar「吸附」、ShortcutLegend Alt | 吸附 + 引导线 + 标注 |
| 2 集成 | 1 个 | merge 5 分支，接线 GardenWorld/GardenScene/Workbench（snapper、handles、符号开关按钮、`onResizeTemplateItem`、`surface` kind 透传），`npm test` 绿，commit |
| 3 工具 | **C** 多边形编辑工具（串行，改共享文件）：commands/editorStore/useDesignEditor（`addSurface/addPolygonArea/updateAreaPoints/moveVertex/insertVertex/removeVertex/convertAreaToPolygon`）、useDragTool `vertex`/绘制守卫、usePolygonDraw、cursor `tool` 层、paletteDrag `surface`、BuildPanel、SelectionCard、SceneToolbar 绘制提示、快捷键守卫 | 绘制 + 顶点编辑 + 测试，commit |
| 4 验证 | 1 个（失败最多 2 轮修复） | 全部脚本 + 新 `verify:plan-edit`（符号/手柄/吸附）+ `verify:polygon`（画小径 → 通行净空警告）+ 截图自审，commit |
| 5–7 评审/修复/文档 | 3 评审 + 1 核实 + 1 修复 + 1 文档 | 同阶段 1 |

### Workflow 2C：精细植物（约 15–19 个 agent）

| 阶段 | agent | 产出 |
|---|---|---|
| 1 并行（worktree） | **A** 光照/环境/地面：Environment.jsx、ground.js、ContactBlobs.jsx、Terrain 材质行、Canvas `shadows` props | 裁决 8 |
| | **B0** 植物基础设施 + 3 个样例配方（绣球/薰衣草/鸡爪槭）：recipes.js（配方格式 + 46 条骨架 + 解析规则）、painters/ 框架与画笔约定（风格指南：笔触、明暗烘焙、调色）、parts.js、InstancedCards.jsx、wind.js、PlantBodies.jsx、Planting.jsx 接入、`window.__garden.stats()`；删除旧造型器 | 裁决 9 |
| | **C** glTF 管线（可选）：PlantModel.jsx、modelManifest.js、manifest.json、CREDITS.md、normalize 脚本、vite assetsInclude；尝试获取 Quaternius CC0 枫树 | 裁决 10 |
| 2 集成 | 1 个 | merge，`fidelity` 无开关（旧代码已删），`npm test`/build 绿，截图 3 物种，commit |
| 3 并行（worktree） | **B1** 灌木 12 种 / **B2** 乔木 4 + 藤本 3 + 地被 2 / **B3** 宿根 18 / **B4** 观赏草 3 + 球根 4 的画笔与配方（对照 B0 的风格指南与设计表） | 46 种全覆盖 |
| 4 集成 + 风格统一 | 1 个 | merge 4 分支、对照三机位截图统一色调与密度、性能预算（draw call / 三角形 / 纹理），commit |
| 5 验证 | 1 个（最多 2 轮修复） | `scripts/model-fidelity-shots.mjs`（eye/close/plan 三机位、`gl.info` 指标、无网络请求断言、before/after 对比图进 docs）、全部回归脚本 |
| 6–8 评审/修复/文档 | 3 评审（正确性 / 观感对照物种表 / 性能与回归）+ 核实 + 修复 + 文档 | |

### Workflow 2B：高级编辑（约 10–13 个 agent）

| 阶段 | agent | 产出 |
|---|---|---|
| 1 串行 | **F6** 同物种多组（前端 + Go） → **F4** 多选/复制/对齐（`extra`、`toggleSelect/selectMany`、`moveItems/duplicate/align/distribute`、useMarqueeTool + MarqueeOverlay、MultiSelectionCard、⌘D/⌘A/M） → **F5** 植物刷子（`brush` 目标、`appendSpecimen`、B 键、面板「刷」按钮） | 三者共享 commands/Planting/PlantPanel，串行避免冲突 |
| 2 验证 | 1 个（最多 2 轮修复） | 新 `verify:advanced-edit` + 全部回归 |
| 3–5 评审/修复/文档 | 3 + 1 + 1 + 1 | |

## 关键契约（写进各 agent 提示）

- 集成专属文件：`Workbench.jsx`、`GardenScene.jsx`、`scene/GardenWorld.jsx`、`src/styles.css`；功能 agent 只做标记为 SEAM 的最小追加并在报告里列出。
- 数据契约（P 与 G/F1 并行编码）：`template.surfaces[]` 与 polygon `points` 相对锚点；签名每段末尾追加 `:${shape||"rectangle"}:${surface||""}:${points}`（点用 `x/z;x/z`），`surfaces` 作为新段追加。
- `useDragTool` 接缝：`snapper`（F3 提供）、`onResizeTemplateItem(kind,id,patch)`（F2）、`onMoveVertex/onInsertVertex`（C）、`onMoveItems/onBrushStamp/onToggleSelect/getSelectedItems`（2B）。
- 植物接缝：`<PlantBodies profile specimens color selectedIndex/>`（B0 定义，B1–B4 只加画笔与配方）；`hasPlantModel/preloadPlantModels/<PlantModelCluster/>`（C）；`getGroundMaterial(kind, opts)`（A）；`windUniforms`（B0）。
- 命中代理与拖拽路径不动；模型不挂指针事件；aria-label 冻结清单沿用阶段 1 并加入新按钮（吸附、平面符号、框选模式、添加小径/铺装/砾石/草坪/木平台、添加多边形种植床、添加多边形禁植区、转为多边形、表面类型）。
- 提交规则同阶段 1（每阶段提交、Co-Authored-By 尾行、不 push）。

## 验证命令

```bash
export PATH=/opt/homebrew/bin:$PATH
GOTOOLCHAIN=local go test ./... && npm test && npm run build
# 服务（scratch DB）
GARDEN_DB_PATH=dist/verify/garden-verify.db go run ./cmd/server &  npm run dev &
npm run verify:scene && npm run probe:drag && npm run verify:plan && npm run verify:closed-loop
npm run verify:plan-edit      # 2A 新增：标签/手柄/吸附
npm run verify:polygon        # 2A 新增：画小径 → 通行净空
node scripts/model-fidelity-shots.mjs   # 2C：三机位截图 + gl.info 指标 + 无网络断言
npm run verify:advanced-edit  # 2B：多组/框选/复制/刷子
```

## 风险与对策

- **三个 workflow 总量约 40–50 个 agent**，远超"中等规模"指引；按用户明确的全量范围执行，串行三段之间我会核对结果，任何一段验证连续两轮失败即停止并汇报。
- **共享文件冲突**：并行阶段只放文件所有权不重叠的任务；改共享文件的任务（多边形工具、F4/F5/F6）串行。
- **性能**：先实例化再加密度；预算写进验证脚本，超标即评审 finding。
- **风格一致性**：B0 先定风格指南与 3 个样例，B1–B4 对照，集成步统一色调；观感评审员对照物种表逐一看特写。
- **资产获取**：C 若下载失败不阻塞（返回空清单），乔木走程序化。
- **测试模式**：jsdom 无 Canvas 2D，画笔只在渲染路径调用；纯函数（几何、配方解析、清单完整性、手柄数学、吸附）全部单测。
- **阶段 2 未含**：AI 生成贴图（无 key）、布局与设计合并为单文档 + 自动保存、后处理（peer 依赖），记入遗留。
