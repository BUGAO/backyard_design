# 项目架构（花境设计工作台）

> 本文档描述当前代码库的整体架构，作为后续迭代的基础。最近一次大迭代内容见 [docs/ITERATION-REPORT.md](ITERATION-REPORT.md)（2026-09-05：阶段 2B —— 高级编辑：同物种多组种植、⌘ / Ctrl 加选 + 框选 + 群移 + 复制 + 对齐 / 等距、植物刷；同一份报告的后续两节是 2026-09-05 阶段 2C 精细植物与 2026-09-04 阶段 2A 平面编辑器，2B 一节末尾有阶段 2 总结）；三轮的执行计划与三份设计见 [docs/plans/2026-09-04-stage2/](plans/2026-09-04-stage2/00-plan.md)，2C 的 before / after 截图与预算指标在 [model-fidelity/](plans/2026-09-04-stage2/model-fidelity/metrics.md)。上一轮（2026-09-03 路线 C 阶段 1：地形射线拖拽、撤销/重做、正交平面模式）见 [docs/plans/2026-09-03-stage1/](plans/2026-09-03-stage1/00-plan.md)，动机见 [docs/UX-AUDIT-2026-09-01.md](UX-AUDIT-2026-09-01.md)。
> 最初的产品 spec 见 [docs/superpowers/specs/2026-07-09-fixed-backyard-closed-loop-design.md](superpowers/specs/2026-07-09-fixed-backyard-closed-loop-design.md)。

## 1. 项目定位

面向园艺爱好者的本地优先（local-first）**花境设计工具**：自由 DIY 花园布局与植物搭配，实时获得基于植物习性的规则反馈，通过 AI 生成效果图直观预览设计，并以不可变版本持续迭代。核心闭环：

```
满屏 3D 画布内直接编辑一切（地形台地/硬景观结构/床位/禁植区/植物，无模式交互，可撤销）
→ 实时规则评估（习性/空间约束，冲突株场景内标红） → 保存不可变版本
→ AI 生成效果图（3D 截图 img2img）/ 手动 ChatGPT 流程
→ 评审效果图（结论+差异标签） → 版本对比 → 导出种植清单
```

> 2026-08-13 大迭代：借鉴游戏"自建家园"范式重做交互 —— 画布铺满视口、
> 拖对象即移动/拖空白即转视角、硬景观与台地全部参数化进模板数据、2D 布局编辑器并入俯视角。
>
> 2026-09-03 路线 C 阶段 1：可用性审查确认"功能都在但不好用"的根子是拖拽机制、编辑器基础设施与画布可见区。
> 本轮把交互层从渲染里抽出来重做——指针射线与分段地形解析求交（跨台地高差不再失准）、抓取偏移、
> 命中代理与悬停反馈、从库拖入画布 / 点击吸附、zustand 撤销/重做与快捷键、俯视升级为正交平面模式，
> 并把 `Workbench.jsx` / `GardenScene.jsx` 两个千行文件拆成 store / interaction / scene / panels 等模块。
>
> 2026-09-04 阶段 2A：把正交平面模式做成真正的平面编辑器 —— 冠幅圆 + 名称标签的平面符号（可隐藏叶片）、
> 选中项的 8 个缩放手柄与旋转手柄、0.1m 网格 + 其他项边缘的吸附（红色引导线、Alt 反转、尺寸标注）、
> 逐点绘制的多边形种植床 / 禁植区，以及第三个区域列表 `surfaces`（小径 / 铺装 / 砾石 / 草坪 / 木平台，
> 前后端同一套多边形判定；小径 / 铺装 / 木平台阻挡种植）。内置后院的中央台阶从矩形禁植区变成六边形小径表面。
>
> 2026-09-05 阶段 2C：把植物从 16 个几何造型器换成**物种级程序化模型** —— 46 种目录物种各一条配方（体型模板 × 叶画笔 × 花画笔 × 颜色 × 密度），
> 画笔把叶簇 / 花序画进带 alpha 的 canvas 并烘焙明暗，体型模板展开成确定性的部件实例，每个部件一个原生 `InstancedMesh`
> （默认设计 draw call 2039 → 112）；风摆 + 法线弯曲；太阳光 + 阴影 + Sky 生成的 PMREM 环境光 + 程序化草坪 / 床土 / 台地贴图 +
> 接触阴影贴片；可选 CC0 glTF 资产（观赏蕨）。风格裁决「风格化但精细」：零成本程序化 + CC0，不做后处理，没有保真度开关，
> 旧造型器 / 叶卡 / 旧画笔全部删除。平面模式仍是纸面（无阴影、网格、每株一张足迹卡）。
>
> 2026-09-05 阶段 2B：把编辑器从"单选 + 一物种一组"升级为**高级编辑** —— 同一物种可以有多组（`PlantSelection.id` 组 id，
> 首组沿用 `plantId`、之后「灌木月季 #2」，清单按物种合并）；选择集 = 单选 `selection` + 追加 `extra[]`（⌘ / Ctrl 点击加选、
> 平面视角 Shift 拖框选、任何视角的「框选模式」M、⌘A 全选），群移 / ⌘D 复制 / 6 向对齐 / 等距分布 / 批量删除各一条历史；
> 植物刷（按住 B 或列表行「刷种」沿种植床拖动按株距落株，只落床内，一笔一条历史）。命中代理、拖拽路径与 aria-label 全部冻结不变。

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Go（标准库 `net/http`，无框架），SQLite（`modernc.org/sqlite`，纯 Go 驱动） |
| 前端 | React 19 + Vite 7，three.js 0.185 / @react-three/fiber 9 / drei 10（3D 与正交平面模式），zustand 5（编辑器 store 与交互 store，`zustand/vanilla`），lucide-react 图标，全中文界面；植物 = 程序化配方 + Canvas 画笔贴图 + 原生 `InstancedMesh`，可选 CC0 glTF（drei `useGLTF`，内置 meshopt 解码，运行时无任何网络请求） |
| 图像生成 | Gemini `gemini-3.1-flash-image` / OpenAI `gpt-image-2`（img2img，环境变量 key 启用），mock 占位图兜底 |
| 测试 | Go `testing`；Vitest + Testing Library（jsdom，Canvas 用桩，`src/test/setup.js` 装一份内存 localStorage）；Playwright 脚本（`scripts/*.mjs`：冒烟、平面模式验收、平面编辑 / 多边形验收、阶段 2B 高级编辑验收（多组 / 多选 / 框选 / 复制 / 植物刷）、拖拽落点探测、截图自审、阶段 2C 保真度截图 + gl.info 预算 + 无网络断言、46 种物种画廊；共用辅助在 `scripts/lib/garden-verify.mjs`）；pngjs 拼联络表 |

前端开发时 Vite 把 `/api` 代理到 Go 服务 `127.0.0.1:8791`。

## 3. 目录结构

```
cmd/server/main.go        # 入口：SQLite（GARDEN_DB_PATH，默认 data/garden.db）+ HTTP（GARDEN_API_ADDR，默认 :8791）
internal/
  domain/    types.go     # 领域类型 + CustomPlant.Profile() + MergedProfiles()（目录+自定义合并）；SpatialArea（矩形 / 圆形 / 多边形，
                          # 三个区域列表共用）、GardenTemplate.Surfaces、SurfaceKinds（材质表：是否阻挡种植 + prompt 名词）；
                          # PlantSelection.ID（阶段 2B 种植组 id，omitempty：旧设计没有时前端按 plantId 迁移）
  catalog/   catalog.go    # 46 种内置植物档案（中文名+拉丁名+完整习性+人民币成本）+ 内置后院模板（含六边形小径表面 stair-path）
  spatial/   spatial.go    # 坐标 → 禁植区 / 表面 / 分区解析（矩形 / 圆形 / 多边形，Go 与前端同一套点在多边形内判定）
                          # + ValidateTemplate（多边形 3..64 点、不自交、面积 ≥ 0.01、表面材质合法；只校验不改写）
  rules/     rules.go      # 属性驱动规则引擎：有序量表邻接兼容 + 空间冲突（禁植区 / 阻挡种植的表面）+ 6 项分类得分；无单株的组兜底 id 按组 id
  prompts/   prompts.go    # 结构化 brief（含 surfaces 与阻挡表面约束）+ 确定性英文图像 prompt（自定义模板用通用地形描述）
  planting/  pack.go       # 种植清单（含自定义植物，成本/间距/备注）；同物种多组按 PlantID 合并成一行（数量相加、单株合池算株距）
  imagegen/  imagegen.go   # Provider 注册表：gemini / openai / mock（img2img，base PNG 可选）
  store/     store.go      # SQLite：designs / design_versions / image_validations / garden_templates
  api/       router.go     # 路由 + handler；启动时播种内置模板；模板按 state.templateId 解析；POST/PUT 模板先经 spatial.ValidateTemplate
src/
  app/apiClient.js        # fetch 封装（含 FormData 上传）
  assets/plants/          # 植物 glTF 资产（阶段 2C 模块 C）：manifest.json（物种 id → 已打包 .glb 的清单，schema 由 modelManifest.js 校验）
    CREDITS.md            #   来源 / 作者 / 许可 / 校验和登记（只收 CC0 / CC-BY，NC / ND 不收）；models/fern.glb（Poly Haven fern_02，CC0，957 KiB）
    models/  incoming/    #   打包进构建的 .glb（单文件 ≤ 3 MB，贴图内嵌）/ 原始源文件（fern_02 的 .gltf + .bin + jpg 是刻意入库的来源凭证，不进 bundle）
  styles.css              # 设计令牌 + 面板样式；顶部 @import 四个阶段 1 分层样式文件
  styles/                 # interaction.css（拖拽态/触摸）editor.css（撤销重做按钮、快捷键说明）
                          # plan-layout.css（平面模式面板布局、停靠选中卡、视角工具条）palette.css（库按钮拖拽把手、拖入高亮）
                          # 阶段 2A：plan-symbols.css（平面标签）handles.css（手柄层）snapping.css（吸附开关、尺寸标注）polygon.css（绘制按钮、顶点行）
                          # 阶段 2B：multiselect.css（框选矩形 .marquee-rect、多选卡、框选开关）brush.css（列表行「刷种」按钮、刷子提示高亮）
  features/design-workbench/
    Workbench.jsx         # 容器：useDesignEditor(api) + 面板开合 / 视角 / 快捷键接线 + JSX 布局（SEAM:* 注释标出接缝；
                          # 阶段 2B 加 SEAM:multi-select（extra / toggleSelect / selectMany / moveItems、⌘D / ⌘A / M）与 SEAM:brush（B 按住 / 松开、刷种行、onBrushStamp））
    GardenScene.jsx       # <section data-view data-dragging data-camera data-scene-signature> + Canvas + 视角工具条 + 从库拖入区 + MarqueeOverlay
    plantGroups.js        # 种植组身份纯函数（阶段 2B）：plantGroupId / nextPlantGroupId（首组 = plantId，之后 `${plantId}-${ts36}`）/ findPlantGroup /
                          # plantGroupOrdinal / plantGroupName（同物种第二组起「灌木月季 #2」，按 state.plants 顺序）/ plantGroupNameById
    VersionReview.jsx     # 效果图生成（provider 选择 + 截图底图）、上传、评审、画廊
    PlantingPack.jsx      # 种植清单（人民币）
    geometry.js           # 模板驱动几何纯函数：边界、groundYAt / surfaceYAt（含床板厚度）、structureBaseY、环形布点、
                          # nextDropPoint / nextTemplateDropPoint（螺旋找空位）、clamp、roundTo、findTemplateItem、状态归一化；
                          # 阶段 2A：多边形（areaPoints / areaContains / polygonProblem / normalizePolygonArea 唯一写入者 / 插删点）、
                          # 表面常量（SURFACE_KINDS / SURFACE_Y）、areaTopY、rotatedRectCorners（旋转结构足迹，符号 / 吸附共用）
    labels.js  fixtures.js  fields.jsx   # 中文标签 / 测试夹具 / 数字与高度步进控件 + ThrottledColorInput（取色器节流）
    foliage.js            # 植物贴图 / 材质缓存与工厂：画笔 → CanvasTexture（默认 256px、大卡 512px），材质按 贴图 × 风摆 × 弯曲 缓存，
                          # TEXTURE_LIMIT 40 淘汰（retain / issue 引用计数，活贴图永不淘汰）、textureBudget() / textureStats()；无 Canvas 2D 时退回纯色
    store/                # 状态层（zustand vanilla，每个 Workbench 实例一份）
      history.js          #   纯函数撤销内核：record / undo / redo、批次 begin / end / cancel、合并键滑动窗口（500ms）、上限 100
      commands.js         #   纯命令 (doc, ctx, …) → doc'：植物 / 模板项的增删改移（植物一律按组 id）、默认落点、选择集校正；没有变化返回原 doc；
                          #   阶段 2A：addSurface / addPolygonArea / updateAreaPoints / moveVertex / insertVertex / removeVertex /
                          #   convertAreaToPolygon（绝对顶点 → 夹紧 → 校验 → normalizePolygonArea 归心）、resetTerrain 连表面一起拷回；
                          #   阶段 2B：reconcileSelectionSet、moveItems / alignItems / distributeItems / duplicateItems / removeItems（多选）、
                          #   appendSpecimen（植物刷）、selectionItemBounds（AABB）、absorbGroupSpecimens（整组吸收其单株）、nextSpecimenId、TEMPLATE_LISTS
      selectionSet.js     #   选择集纯函数（阶段 2B）：normalizeSelectionItem / sameSelectionItem / selectionSetOf / isInSelectionSet / findInSelectionSet /
                          #   selectionItemOfTarget（拖拽目标 → 选择项）/ dragTargetOfItem / dedupeSelectionItems
      editorStore.js      #   createEditorStore：doc{state, templateDraft, layoutDirty} + history + selection（含 vertexIndex）+ extra[]（追加选中）+ editTarget + catalog；
                          #   阶段 2B 动作 toggleSelect / selectMany / selectAll / clearExtra / moveItems / duplicateSelection / alignSelection / distributeSelection / appendSpecimen
      selectors.js        #   派生读取（当前模板、plantsById 合并缓存、canUndo / undoLabel、selectSelectedItems 选择集单槽缓存…）
      useDesignEditor.js  #   门面：服务端生命周期（设计 / 模板 / 版本 / 评估防抖）、attach 模式、拖拽批次回调（群移 / 刷子一笔的标签）、保存布局后清历史；
                          #   阶段 2B：selectMany / duplicateSelection / selectAll / alignSelection / distributeSelection 带状态栏，armBrush / disarmBrush / exitBrush /
                          #   toggleStickyBrush / brushStamp（植物刷跟随选中：换选 / 离开种植模式 / 组消失即收刷），selectRule 按单株 id 找组
      EditorStoreProvider.jsx  # context 提供 store 实例（选中卡直接取 sealHistory / renameArea）
    interaction/          # 交互层：指针 → 世界坐标 → 命令
      dom.js              #   isTypingTarget（无依赖：快捷键与绘制工具的键盘监听共用）
      pointerToGround.js  #   groundHitAlongRay：射线 ∩ {0} ∪ 台地标高平面，台地侧壁 slab 兜底（纯函数，jsdom 可测）
      cameraRay.js        #   clientX/Y → NDC → 当前相机射线 / 地面点（按下、移动、HTML5 drop 同一路径）；阶段 2B 加反向的
                          #   projectToClient / projectPointsToClient（世界点 → 画布像素，框选候选投影；一批只读一次 rect 与相机矩阵）
      dragMath.js         #   拖拽目标中心、基座高度、抓取偏移（植物按组 id）
      useDragTool.js      #   拖拽工具：r3f 按下进入，window 级 move / up / cancel / blur / Esc 接管，rAF 节流，同步禁用 OrbitControls；
                          #   pointer / attach 两种模式；>3px 拖拽或落下后的 click 不算"点空"；阶段 2A 加 handle（缩放 / 旋转）与
                          #   vertex（多边形顶点，插入 + 拖动一条历史）目标、修饰键快照（Alt 反转吸附）、snapper 接缝、绘制守卫；
                          #   阶段 2B：⌘ / Ctrl 按下 → onToggleSelect 不开拖拽；按在选择集里的项 → 群移（session.group，onMoveItems）；
                          #   brush 目标（按下先落一株、沿弧长每 spacingM 调 onBrushStamp、十字光标、不走 snapper）
      useMarqueeTool.js   #   框选工具（阶段 2B）：window 捕获阶段记按下点，拖过 3px 且拖拽工具没接管 → 框选；平面视角 Shift+左键或
                          #   框选模式（任何视角，同步禁用 OrbitControls）；矩形写 interactionStore.marquee，松手投影候选 → onSelectMany
      MarqueeOverlay.jsx  #   订阅 interactionStore.marquee 画 .marquee-rect（DOM 浮层，挂在 section 里，不拦截指针）
      handleMath.js       #   缩放 / 旋转手柄的纯数学：局部坐标系、按下快照、对边固定的补丁、手柄水平面求交、光标
      snapping.js         #   吸附：0.1m 网格 + 其他项的边 / 中心线 + 花园边界（吸边不吸中心、边优先于网格、每轴一条引导线）；
                          #   createSnapper 是 useDragTool 的 snapper 接缝（move / edge / size / angle / end）
      usePolygonDraw.js   #   多边形绘制工具：window 级监听（OrbitControls 保持可用）、≤3px 点击落顶点（吸 0.1 网格）、
                          #   靠近首顶点 / Enter 闭合、Esc 取消、⌫ 退一步；会话写 interactionStore.draw
      interactionStore.js #   zustand vanilla：drag / hover / ghost / planStyle / snap / guides / draw / marquee / marqueeMode / brush（放在 React 之外，原生监听器同步读取）
      cursor.js           #   分层光标 drag > tool > ghost > hover（tool = 绘制 / 框选 / 植物刷的十字），清空时写 ""（交给 CSS）
      storage.testkit.js  #   测试用的内存 localStorage（吸附偏好）
      HitProxy.jsx        #   不可见圆柱命中代理（共享几何按株缩放）+ 悬停白色地环 / 白色足迹
      GhostProxy.jsx      #   从库拖入时跟随指针的幽灵代理体（圆盘 + 圆柱 / 盒子）
      paletteDrag.js      #   HTML5 DnD：库按钮 <span draggable> 的 payload 编解码、画布拖入区（MIME 门控、rAF 节流幽灵落点）
      CameraBridge.jsx  sceneApi.js  frame.js   # 相机桥 get()（正交切换后取到新相机）/ 场景 API（dev 下 window.__garden）/ rAF 小工具
    scene/                # 渲染层（Canvas 内）
      GardenWorld.jsx     #   组合根：CameraBridge + Environment + Terrain（含 PolygonHandles / DrawPreview）+ Structures + Planting
                          #   + TransformHandles + SnapGuides + DragDimensions + GhostProxy + CameraRig + PlanSymbols（plan 模式）；
                          #   阶段 2B：选择集透传（手柄只为单选挂）、useMarqueeTool、植物刷装上时的 BrushCatcher（不可见全园平面，唯一接按下的对象）
      cameras.jsx         #   cameraPresetsFor、planFit（按自由矩形拟合）、CameraRig（正交相机 + 同一个 OrbitControls 两套映射）、cameraSnapshot
      Environment.jsx     #   背景 / 雾 / Sky / 太阳光 + PMREM 环境光；plan 模式换"纸面"环境 + PlanGrid（0.5m 细格 / 5m 主格，草坪与台地顶面各一层）
      Terrain.jsx  Structures.jsx  Planting.jsx  markers.jsx   # 数据驱动地形（矩形 / 圆形 / 多边形床、表面、禁植区）/ 硬景观 / 种植
                          #   （造型体 + 命中代理，foliageVisible 开关）/ 选中足迹、多边形描线（软渲染退化 lineLoop）与冲突标记
      surfaceMaterials.js #   表面（小径 / 铺装 / 砾石 / 草坪 / 木平台）的底色与程序化贴图（按种类缓存）
      PolygonHandles.jsx  DrawPreview.jsx   # 选中多边形的顶点 / 边中点手柄；绘制预览（折线、橡皮筋、闭合虚线、压暗描边 + 半透明填充）
      TransformHandles.jsx  SnapGuides.jsx  DragDimensions.jsx   # 像素大小恒定的缩放 / 旋转手柄；红色吸附引导线；拖动时的尺寸标注
      SceneToolbar.jsx    #   视角工具条（环绕 / 正面 / 平面 / 适应 / 重置）+ 相机操作提示行（attach / 绘制 / 植物刷 / 框选期间换提示）
                          #   +「吸附」「平面符号」「框选模式」开关
      PlanSymbols.jsx  PlanLabel.jsx  planSymbols.js   # 平面符号：冠幅圆（两个 InstancedMesh）、模板项描边（drei Line）、名称标签（drei Html，
                          #   缩放阈值过滤、≤ 30 条预算、相撞往下错行）；纯函数在 planSymbols.js，叶子按值记忆化
      plants/             #   植物造型（阶段 2C：配方 → 部件实例 → 每部件一个 InstancedMesh；不挂任何指针事件）
        PlantBodies.jsx   #     <PlantBodies profile specimens color selectedIndex foliageVisible plan />：一个物种组渲染一次；
                          #     有 glTF 资产时在局部 Suspense 里渲染 PlantModelCluster，配方集群做 fallback；足迹卡只在 plan 模式创建
        recipes/          #     物种配方（体型模板 × 叶画笔 × 花画笔 × 颜色 × 密度）：shrubs / trees-climbers-groundcover / perennials / grasses-bulbs，
                          #     index.js 合并成 RECIPES + FORM_DEFAULTS / TYPE_DEFAULTS（自定义植物按 type:form → type 兜底）与 resolvePartStyle
        parts.js          #     体型模板（SILHOUETTES）把配方变成确定性的实例列表（groupParts）；trunk 线段 → mergeGeometries
        painters/         #     画笔：把叶簇 / 花序画进带 alpha 的 canvas（默认 256px，大卡画笔标 textureSize 512）；common.js 公共工具
        InstancedCards.jsx  #   一个部件一个原生 InstancedMesh（instanceMatrix / instanceColor / aBend），castShadow + 同贴图深度材质，远距 LOD
        wind.js           #     风摆（顶点）+ 法线弯向株心（片元阶段、faceDirection 翻转之后，双面卡正反同向）；WindClock 单写者
        PlantModel.jsx  modelParts.js  modelManifest.js   # 可选 glTF 资产（src/assets/plants/manifest.json，CC0）：归一化 / 变体轮换 / 实例化
        stats.js          #     window.__garden.stats()：{ instances, parts, textures, programs }；foliage.textureBudget() 报活贴图预算
        STYLE.md          #     植物风格指南（画笔约定、色板、密度预算、配方字段、画笔键归属、提交前清单）
      ContactBlobs.jsx  ToneExposure.jsx   # 株底接触阴影（一个 InstancedMesh 的径向渐变贴片，只在环绕视角）/ 按视角设 ACES 曝光（环绕 0.8、平面 1）
      ground.js           #   地面材质（草坪 / 床土 / 护根 / 台地 / 砾石）：程序化 512px 贴图 + bump / roughness，按世界坐标平铺、防平铺二次采样，按种类缓存
    panels/               # PlantPanel（植物库始终列全部物种；已选植物按组分行，首组无后缀、之后「 #2」，⌘ / Ctrl 点击行加选，「用X刷种」按钮）
                          # BuildPanel（结构库，拖拽源）ScorePanel VersionPanel DesignBar HistoryControls ShortcutLegend
    cards/SelectionCard.jsx   # 选中上下文卡（左栏打开时停靠进左栏，收起时浮在左下）；extra 非空时改显示 MultiSelectionCard
    cards/MultiSelectionCard.jsx  # 多选卡「已选中 N 个对象」：对齐 6 键（左 / 水平居中 / 右 / 上 / 垂直居中 / 下，上 = 北）、等距 2 键（≥ 3 项）、复制 / 取消加选 / 删除
    hooks/useEditorShortcuts.js   # window 级快捷键：⌘Z / ⇧⌘Z / ⌃Y、⌘D / ⌘A、M、B（keydown 装刷 / keyup 收刷）、Delete、Esc、方向键、R、?；
                          # 输入控件 / 输入法 / 拖拽中放行（B 的 keyup 除外）
    hooks/useThrottledColor.js    # 取色器提交节流（首次立即、60ms 尾随、卸载冲刷）：拖动色盘不再每个原生事件烘一张新贴图
    layout/useOverlayInsets.js    # ResizeObserver 量出左右面板 / 顶栏 / 模式切换条占掉的像素 → 平面模式按自由矩形拟合
scripts/                  # 本地启动脚本 + Playwright：verify-scene / closed-loop-smoke / verify-plan-mode / drag-accuracy-probe / stage1-shots
                          # 阶段 2A：verify-plan-editing（符号 / 手柄 / 吸附）/ verify-polygon（画小径 → 通行净空）/ stage2a-shots；
                          # 共用辅助在 scripts/lib/garden-verify.mjs（像素采样、拟合断言、探测）
                          # 阶段 2C：model-fidelity-shots（三机位截图 + gl.info 预算 + 无网络断言 + before/after 联络表）/ species-gallery（46 种画廊、
                          # 逐种特写、平面足迹采样、贴图预算）/ stage2c-shots（基础截图自审）/ normalize-plant-model + bake-plant-texture（glTF 离线归一化 / 贴图烘焙）
                          # 阶段 2B：verify-advanced-edit（多组 / ⌘ 加选 + 批量删除 / Shift 框选 / ⌘D 复制 / 植物刷 / 撤销回归；GARDEN_VERIFY_HEIGHT=900 兼作截图自审）
docs/plans/2026-09-03-stage1/   # 阶段 1 执行计划（裁决与契约）与三份设计（交互层 / 状态层 / 平面模式+布局+拆分）
docs/plans/2026-09-04-stage2/   # 阶段 2 执行计划（裁决与契约）与三份设计（编辑器功能 / 多边形与表面 / 植物精细化）；CHECKPOINT.md（暂停 / 复审整改记录）；
                          # model-fidelity/（2C 的 before / after 截图、contact-sheet.png、metrics.md / json，由 npm run shots:fidelity 再生）
```

测试与脚本依赖的导入路径 `./Workbench.jsx`、`./GardenScene.jsx`、`./geometry.js`、`./fixtures.js` 在拆分前后保持不变。

## 4. 后端架构

### 4.1 包依赖

`domain` 是无依赖类型底座（含 `MergedProfiles` 合并逻辑）；`rules` / `prompts` / `planting` 是纯函数；`imagegen` 只做 HTTP 出站调用；`api.Server` 持有 `store` 与目录植物，模板从库中按需解析（`templateFor(state)`，回退内置模板）。

### 4.2 API 端点

| 方法 & 路径 | 作用 |
|---|---|
| `GET /api/health` | 健康检查 |
| `GET /api/garden-template` | 内置模板（兼容保留） |
| `GET/POST /api/templates`、`GET/PUT/DELETE /api/templates/{id}` | 模板 CRUD；内置模板只读（PUT/DELETE → 400）；POST / PUT 解码后先过 `spatial.ValidateTemplate`，多边形非法（< 3 或 > 64 点、坐标非有限、相邻重复点、自交、面积 < 0.01 m²）或表面材质未知 → 400 中文信息（只校验不改写；已入库的模板与 `DesignState` 请求体不再复验，内置模板不经 API） |
| `GET /api/plants` | 46 种内置植物档案 |
| `GET /api/image-providers` | 图像服务可用性（按环境变量 key） |
| `POST /api/evaluate` | 实时评估任意 DesignState（按其 templateId 解析模板） |
| `GET/POST /api/designs`、`GET/PUT/DELETE /api/designs/{id}` | 设计 CRUD（删除级联版本与验证记录；自定义模板新设计从空白开始） |
| `POST /api/designs/{id}/evaluate`、`GET/POST /api/designs/{id}/versions` | 评估 / 版本（创建时固化 evaluation + prompt） |
| `GET /api/versions/{id}/brief` / `planting-pack`、`GET/PUT .../prompt` | brief / 清单 / prompt 回填 |
| `POST /api/versions/{id}/render` | AI 效果图：provider + 3D 截图底图（dataURL）+ 可选 prompt → 存 PNG → 落库为验证记录 |
| `GET/POST /api/versions/{id}/image-validations` | 验证记录（verdict/tags 白名单校验） |
| `POST /api/uploads`、`GET /uploads/*` | 本地图片上传（multipart，限图片类型）与静态服务 |

### 4.3 数据模型

SQLite 四张表，大字段 JSON 文本存储：`designs`（可变工作稿）、`design_versions`（不可变快照 + evaluation + prompt）、`image_validations`（含 AI 生成记录）、`garden_templates`（内置模板启动时 UPSERT 刷新，自定义模板用户 CRUD）。

**习性枚举**（`domain.PlantProfile` 注释为准）：light `full-sun|partial-sun|partial-shade|shade`；water `low|dry-medium|medium|moist`；ph `acidic|slightly-acidic|neutral|alkaline`；maintenance `low|medium|high`；type `tree|shrub|perennial|grass|bulb|climber|groundcover`；另有 `evergreen bool`。

**造型维度**（2026-07-26 新增）：`form` 描述花/叶轮廓（`spike|daisy|globe|cup|plume|rosette|fan|mound|dome|blade`，空值按 type 兜底），驱动 3D 场景的差异化建模；`displayColor` 是该植物的特征色，作为新加入设计时的默认颜色。

**地形与硬景观**（2026-08-13 新增，`domain.Terrace` / `domain.Structure`）：模板携带 `terraces`（矩形台地：范围 + 标高，范围内地面抬升，后写的覆盖先写的）与 `structures`（参数化硬景观对象：`retaining-wall|stairs|fence|platform|tree`，位置/宽深高/旋转/台阶数/颜色）。内置后院的挡土墙、中央台阶、雪松栅栏、石板平台、成年李子树全部以数据表达（`catalog.DefaultGardenTemplate`），前端无任何硬编码场景。台阶从南（+Z）向北（-Z）爬升 `height` 米；`prompts.describeTerrain` 由同一份数据生成图像 prompt 的地形描述。

**区域与表面**（2026-09-04 阶段 2A，`domain.SpatialArea` / `GardenTemplate.Surfaces` / `domain.SurfaceKinds`）：模板有三个区域列表 —— `plantableAreas`（种植床，各自对应一个 `zone`）、`exclusionAreas`（看不见的禁植约束）、`surfaces`（看得见的地面材质），三者共用 `SpatialArea`：

- `shape` 取 `rectangle`（空值同义）/ `circle` / `polygon`；矩形与圆以 `x/z` 为中心（`width/depth` 或 `radius`）。**多边形的 `points` 是相对锚点 `(x, z)` 的偏移** `[[dx, dz], …]`（3..64 个，任意绕向），移动区域只改锚点；前端每次顶点编辑后经 `geometry.normalizePolygonArea` 把锚点归到质心（坐标按 0.01 取整），它是多边形的唯一写入者，Go 只校验不改写（`spatial.ValidateTemplate`）。
- `surfaces[].surface` 是材质 id，闭合列表 `SurfaceKinds`（前端 `labels.SURFACE_KIND_LABELS` / `geometry.SURFACE_KINDS` 同序维护）：

  | id | 中文 | 阻挡种植 | prompt 名词 |
  |---|---|---|---|
  | `path` | 小径 | 是（沿用 `path_clearance` 文案） | stone garden path |
  | `paving` | 铺装 | 是（`surface_conflict`） | paved patio |
  | `gravel` | 砾石 | 否 | gravel area |
  | `lawn` | 草坪 | 否 | lawn |
  | `deck` | 木平台 | 是（`surface_conflict`；存在木平台时 prompt 去掉 "no deck"） | wooden deck |

- 内置后院的中央台阶 `stair-path` 从矩形禁植区变成锚点 `(0, 0.65)` 的六边形小径表面（南端两角各切 0.2m，是旧矩形的子集，默认设计仍零硬警告）；`fixtures.js` 逐字镜像同一组数字。
- 迁移：数据库零迁移（字段 `omitempty`），内置模板启动时重播；表面出现之前另存的自定义模板仍带 `stair-path` 矩形禁植区 —— 规则层保留它的 `path_clearance` 文案并在禁植区与表面同 id 时只报一次，前端 `resetTerrain` 拷回内置表面时把同 id 的禁植区去掉，`renameArea` 按选中的种类找对象。
- `spatial.ResolvePosition(template, x, z)` 返回 `{ zoneId, featureId, surfaceId }` 三个独立字段（禁植区 → 表面 → 种植床，重叠的表面里阻挡种植的优先于可种植的，与列表顺序无关）；brief 里 `constraints[].kind` 对禁植区是形状名、对阻挡表面是 prompt 名词，消费方不要把它当形状解析。

**种植组**（2026-09-05 阶段 2B，计划裁决 11，`domain.PlantSelection`）：`state.plants[]` 的每一项是一个**种植组**而不是一个物种 —— `id` 是组 id、`plantId` 是物种 id，同一物种可以有多组（各自的位置 / 数量 / 颜色 / 单株）：

- **组 id**：`id` 在 Go 里 `omitempty`，数据库零迁移；前端 `geometry.withNormalizedState` 装载时 `id = plant.id || plant.plantId`。`plantGroups.nextPlantGroupId`：该物种在设计里还没有组时 id = `plantId`（首组与迁移后的旧组同名 —— 单株 id `rose-1`、场景签名前缀、aria-label 与脚本选择器全部不变），已有同物种的组时 `${plantId}-${Date.now().toString(36)}`（同一毫秒撞 id 再加 `-n`）；组内单株 id `${groupId}-${n}`（`commands.nextSpecimenId` = max 序号 + 1）。
- **显示名**：`plantGroupName` 按 `state.plants` 顺序给同物种编号 —— 第一组不带后缀（「灌木月季」），之后「灌木月季 #2」「#3」……第一组删掉后剩余组顺延；面板行、选中卡、平面标签（「灌木月季 #2 ×3」）、撤销标签同一来源。面板 aria-label 随显示名：`选择灌木月季 #2` / `灌木月季 #2数量` / `移除灌木月季 #2` / `用灌木月季 #2刷种`。
- **Go**：`rules.effectiveSpecimens` 没有单株时的兜底 id 取 `${组 id 或 plantId}-cluster`（两组同物种不再共用单株 id，评估逐株全覆盖）；`planting.BuildPack` 按 `PlantID` **合并成一行**（数量相加、成本按总数、单株合池算实际株距、分区取首组、行序按物种首次出现）；`prompts` 不改（brief 仍每组一条）；自定义植物档案在还有别的组引用时 `removePlant` 不删 `customPlants`。

### 4.4 规则引擎（属性驱动）

- 逐株（specimen）经 `spatial.ResolvePosition` 反解落点：禁植区 → 硬警告（引用模板区域名）；落在阻挡种植的表面 → 硬警告（小径 `path_clearance`「X 阻挡了「小径」的通行净空」，铺装 / 木平台 `surface_conflict`「X 落在铺装「…」上，这里不能种植」；草坪 / 砾石不报表面冲突，仍按床外逻辑处理）；无床 → 出床硬警告；有床 → 与床的 light/water/ph 比较。
- 兼容性 = **有序量表上相差 ≤1 档**（`lightScale` 等）；未知值不告警。光照不匹配是硬警告，水分/pH 是软建议。
- 成熟冠幅两两重叠 → 硬警告；常绿（`evergreen`）株数 <4、高维护占比 >1/3、观赏月份覆盖 <8 个月 → 软建议。
- 自定义植物经 `MergedProfiles` 合并后与目录植物同等对待。

## 5. 前端架构（游戏编辑器范式；2026-09-03 阶段 1 重做交互层；2026-09-04 阶段 2A 平面编辑器；2026-09-05 阶段 2B 多组 / 多选 / 植物刷）

### 5.1 布局与面板

- **满屏画布**：3D 场景铺满视口（`.studio-shell`），其余全部是浮动面板 —— 顶栏（设计管理 / 撤销 / 重做 / 快捷键说明 / 保存 / 评分丸 / 状态）、左侧抽屉（种植模式 = 植物库 + 已选植物，建造模式 = 建造面板，可收起）、右侧标签页（评分 / 版本 / 效果图 / 清单，点当前 tab 可收起）、选中上下文卡、右下视角工具条（环绕 / 正面 / 平面 / 适应花园 / 重置）+ 一行相机操作提示。
- **种植 / 建造 编辑目标二分**（画布顶部中央切换）：相机两种模式下都自由；种植模式只有植物可点选拖拽（单株直接拖，Shift+拖或整组选中后拖任一株 = 整组），建造模式只有结构 / 床位 / 禁植区 / 台地可编辑且植物不拦截点击。
- **选中上下文卡**（`SelectionCard`）：`extra` 非空时改显示 **多选卡**（`MultiSelectionCard`，「已选中 N 个对象 · 多选」：可见的「对齐」标签 + 6 个图标键（左 / 水平居中 / 右 / 上 / 垂直居中 / 下，title 带方位、上 = 北）、水平 / 垂直等距（少于 3 项禁用）、复制 / 取消加选 / 删除）。单选时：植物 → 数量 / 颜色 / 单株选择 / 方向微调 / 移除（名字带组后缀）；结构 → 宽深高 / 台阶数 / 旋转；床位 / 禁植区 / 表面共用 `AreaCard` → 名称 + 尺寸（矩形宽深 / 圆半径，可「转为多边形」）或多边形的「顶点 N 个 · 面积」+ 顶点选择行（选中顶点后给顶点 X / Z 输入、「删除顶点」「取消选择顶点」），表面多一个「表面类型」下拉，床位再加光照 / 水分 / pH；台地 → 范围 / 标高；均可删除。左栏打开时**停靠进左栏**（面板之后，最高 32vh，植物列表让位以保证搜索框与植物库可见；建造面板此时隐藏说明段落，三组入口按钮不用滚动就能看到），收起时浮在左下。
- **植物面板**（`PlantPanel`）：植物库始终列出全部 46 种（同物种可以再加一组）；「已选植物」按组分行，`⌘ / Ctrl + 点击`「选择X」行加选（主选中行 `.active`、只在选择集里的行 `.in-set` 描边），每行一个「刷种」按钮（aria-label `用X刷种`，aria-pressed = 粘性刷所在组）。
- **建造面板**（`BuildPanel`）三组入口：结构库（挡土墙 / 台阶 / 围栏 / 平台 / 现有乔木 / 台地，点击 attach 或拖入画布）、种植区域（种植床、**多边形种植床**、矩形 / 圆形 / **多边形禁植区**）、表面（小径 / 铺装 / 砾石 / 草坪 / 木平台）。多边形与表面按钮点击后进入画布逐点绘制；表面把手拖到画布仍放一块默认矩形。「恢复默认后院地形」连内置的中央小径一起拷回。
- **布局草稿与另存**：结构 / 地形 / 区域编辑先落在 `templateDraft`（不落库），顶栏出现「保存布局」；内置模板保存时自动另存为自定义副本并应用到当前设计，自定义模板原地更新。未保存期间顶部有提示（评分仍基于已保存布局）。保存布局后撤销历史清空（旧条目持有旧 templateId，撤回去会再复制一份模板）。

### 5.2 状态层（`store/`）

- **文档 = 历史单元**：`doc = { state, templateDraft, layoutDirty }` 作为一个不可变整体入历史栈；`selection` / `extra` / `editTarget` / `catalog` / `placement` 不入历史。每个 Workbench 实例一份 `zustand/vanilla` store（`EditorStoreProvider` 经 context 提供），动作名与参数与拆分前的 Workbench 函数一致（`updatePlant / movePlant / addPlant(profile, at?) / editTemplate / moveTemplateItem / …`，植物动作的第一个参数一律是**组 id**），新增 `removeSpecimen / renameArea / deleteSelection / nudgeSelection / rotateSelection / undo / redo / beginBatch / endBatch / cancelBatch / loadDocument / replaceDocument`；阶段 2B 再加 `toggleSelect / selectMany / selectAll / clearExtra / moveItems / duplicateSelection / alignSelection / distributeSelection / appendSpecimen`。
- **选择集形状**（阶段 2A）：`selection = { kind: "plant" | "structure" | "terrace" | "area" | "exclusion" | "surface", id, index?, vertexIndex? }`——`surface` 是第三个区域列表 `template.surfaces`（材质 path / paving / gravel / lawn / deck），`vertexIndex` 表示选中了多边形区域的某个顶点（Delete 删点、方向键微调该点）；plant 的 `id` 是组 id。多边形 `points` 是相对锚点的偏移，`geometry.normalizePolygonArea` 是唯一写入者（锚点 = 质心，0.01 取整），Go 只校验不改写。
- **多选 = 单选 + `extra[]`**（阶段 2B，计划裁决 12，`store/selectionSet.js`）：选择集 `selectSelectedItems = selection ? [selection, ...extra] : []`；集合里的项不带 `vertexIndex`（顶点只属于单选），plant 的 `index` 缺省与 `null` 同义（整组）。`select()` 总是清空 `extra`；`toggleSelect(item)` 不在集合里追加、已在集合里移除（主选中被移除时 `extra[0]` 升为主选中）；`selectMany(items)` 整批替换（第一项为主选中，空数组 = 清空）；`selectAll()` 种植模式全部植物组、建造模式全部模板项；`clearExtra()` 只留主选中（Esc 的一步）。**所有「添加X」提交（addPlant / addBed / … / insertVertex / removeVertex / resetTerrain）都把新对象设为唯一选中并清空 `extra`**（复审修复：多选中再添加不能留下旧集合，否则出现多选卡 / 群移）。撤销 / 重做 / 取消批次 / 装载 / 删除后整个集合经 `reconcileSelectionSet` 校正（消失的项剔除、去重、主选中消失时 `extra` 第一项升格）。
- **多选命令**（`commands.js`）：`moveItemsCommand(items 带 startX/startZ, dx, dz)`、`alignItemsCommand(items, left|right|top|bottom|centerX|centerZ)`（以集合总包围盒为基准，`selectionItemBounds`：结构按旋转四角、区域按足迹、植物组 = 各株冠幅圆并集、单株 = 该株冠幅圆）、`distributeItemsCommand(items, x|z)`（按包围盒中心排序，两端不动，中间等间隙；盒子重叠时退回中心等距；少于 3 项不动）、`duplicateItemsCommand(plan, offset 东南 0.5m)`（模板项 JSON 克隆 + id + 名字加「副本」，床位连 zone；单株追加到本组末尾；整组 → 同物种新组）、`removeItemsCommand`（单株先删、再删整组、模板项合成一次编辑并级联 zone）。移动类命令先经 `absorbGroupSpecimens` 归一：整组项已在集合里时同组的单株项被吸收（否则整组移一次、单株再移一次）；单株复制受 `MAX_SPECIMENS_PER_GROUP = 48` 约束。store 层 `deleteSelection` / `nudgeSelection` 在 `extra` 非空时作用于整个集合，一次一条历史（「删除 N 个对象」「复制 N 个对象」「移动 N 个对象」）。
- **植物刷命令** `appendSpecimenCommand(groupId, x, z, { spacingM })`：点不在任何种植床内（`areaContains`）、与本组既有单株距离 < `spacingM × 0.9`、组已满 48 株、找不到组 → 返回原 doc（不入历史）；新株 id `nextSpecimenId`，`count = 株数 + 1`，组中心不动。只查本组与床位，不查其他物种 / 禁植区 —— 规则引擎的间距 / 禁植警告在笔画结束后照常报。
- **阶段 2A 的接缝**：手柄缩放 / 旋转直接在拖拽批次内复用 `updateTemplateItem`（不加新命令，标签「调整X尺寸」/「旋转X」）；多边形工具走 `addSurface / addPolygonArea / updateAreaPoints / moveVertex / insertVertex / removeVertex / convertAreaToPolygon`（插入 + 拖动合成一条历史）；`moveVertex(…, { snap: false })` 供已经拿到最终坐标的调用方（拖拽吸附器、卡片 0.01 输入）跳过命令层的 0.1 网格；`renameArea(id, name, { kind })` 按种类找对象（旧自定义模板里禁植区与表面可能共用 `stair-path`，`resetTerrain` 会把与内置表面同 id 的禁植区去掉）；门面 `useDesignEditor` 保证同一时刻只有一个活的工具——库按钮 attach、拖入画布、种植 / 建造切换都先取消进行中的多边形绘制。
- **命令是纯函数** `(doc, ctx, …args) => doc'`（`commands.js`）；没有变化时返回原 `doc`，store 的 `commit` 因而不入栈、不置脏（无效的移动 / 步进不产生幻影撤销条目）。
- **三种合并成一条历史**（`history.js`）：批次（`beginBatch / endBatch(label) / cancelBatch`，拖拽期间每帧提交都不入栈，松手按批次起点记一条，取消回滚到起点）；合并键（同一字段 500ms 滑动窗口内连续键入只记第一条，输入框失焦 `sealHistory` 封口）；上限 100。
- **快捷键**（`hooks/useEditorShortcuts.js`，window 级）：⌘Z/⌃Z 撤销、⇧⌘Z/⌃Y/⌃⇧Z 重做、⌘D/⌃D 复制所选、⌘A/⌃A 全选（两者总是拦截浏览器默认）、M 切换框选模式、B 按住装上植物刷（keydown 不重复、无修饰键；keyup 收刷，且不受「拖拽进行中」守卫 —— 一笔刷到一半松开 B 也要能收刷）、Delete/⌫ 删除选中（单株 → 删该株并 count−1；整组 → 删组；模板项 → 删项，床位级联 zone；多选 → 整个集合一条历史）、Esc（取消放置 → 关说明 → 退出植物刷 → 取消加选 → 取消选中）、方向键微调 0.1m（Shift 0.5m，↑=北=z−；多选时整个集合）、R/⇧R 结构 ±15°、? 切换说明。焦点在输入控件、输入法合成中、或 `interactionStore.drag` 非空（拖拽进行中，Esc 交给拖拽工具）时全部放行。
- `restoreVersion` 是一条可撤销的整体替换；`openDesign` / `saveLayout` 用 `loadDocument` 整体装载并清空历史。

### 5.3 交互层（`interaction/`）——指针 → 世界坐标 → 命令

- **地形射线取代虚拟平面**：`groundHitAlongRay(template, origin, direction, { excludeTerraceId, grabHeight, maxDistance })` 对 {0} ∪ 台地标高逐平面求交，只接受 `groundYAt(x, z) === 该标高` 的交点，台地竖直侧面用 slab 法兜底返回墙顶边缘点，取最近者。解析法、纯函数、jsdom 可测，正交射线零改动。拖台地时 `excludeTerraceId` 排除自身（杜绝反馈环）；无命中（射线朝天 / 近水平）时拖拽"粘住"上一有效点，不飞到边界。
- **抓取偏移**：按下时记录 `物体中心 − 命中点` 的水平偏移与 `grabHeight`（命中点离基座的高度）；求解时把整个地形抬高 `grabHeight` 再求交，所以抓花头拖动时花头（而不是根部）始终在指针下，跨台地高差也成立。
- **统一射线路径**：按下、移动、HTML5 drop 都走 `clientX/Y → NDC → 当前相机`（`cameraRay.js`，私有 Raycaster）；`CameraBridge.get()` 每次取 r3f 当前默认相机，切到正交相机后自动生效。
- **拖拽工具**（`useDragTool`）：r3f `onPointerDown` 进入，之后 window 级 `pointermove / pointerup / pointercancel / blur / Escape` 接管（指针可离开画布）；每帧最多一次求解与一次 setState（rAF 节流）；按下时**同步**置 `controls.enabled = false`（不依赖 React 重渲染），松手前先落地最后一帧。`onDragStart(target) / onDragEnd(target, { cancelled, mode })` 是与撤销层唯一的接缝。旧的 `DragPlane` / `useDragSession` 已删除。
- **命中代理与悬停**：每株一个 `visible={false}` 的共享圆柱命中体（three 0.185 Raycaster 与 r3f 9 事件系统都不过滤 visible），半径 = 冠幅/2（≥0.25m）、高 = 株高（≥0.4m）；16 个造型器与叶卡不再挂任何指针事件，透明矩形误选的根因随之消失。悬停：植株白色细地环，结构 / 床位 / 台地白色足迹描边，光标 `grab`；r3f 按距离派发 over 并 `stopPropagation`，重叠植株只高亮最近一株；拖拽期间忽略 over、触摸不做 hover。
- **从库入画布**两条路：① 点击库按钮 = **attach 模式**——先在 `nextDropPoint`（从默认落点螺旋找空位，新对象不叠在同一点）添加并选中，再吸附到指针上跟随，画布内点击落下、画布外按下原地落下、Esc 取消并连同刚添加的对象一起回滚；② **HTML5 拖拽**——`draggable` 放在按钮内的 `<span>`（Firefox 对 `<button>` 不触发 dragstart），画布 section 只对 `application/x-garden-palette` MIME 做 `preventDefault`，`GhostProxy` 订阅 `interactionStore.ghost` 显示落点幽灵，drop 时同一条射线路径确定落点。
- **光标约定**：分层 `drag > tool > ghost > hover`（tool = 多边形绘制的十字），全部清空时写空字符串 `""`（不是 `"auto"`），让 CSS（plan 模式的 `grab`）接管。
- **缩放 / 旋转手柄**（阶段 2A，`handleMath.js` + `TransformHandles.jsx`）：建造模式选中矩形 / 圆形项时渲染 —— 矩形 8 个手柄（4 角 + 4 边），圆 1 个半径手柄，可旋转的结构再加一个局部北侧 28px 外的旋转手柄（虚线连到中心；台阶不给）。手柄是 mesh（走 r3f raycast，与命中代理同机制，隐形 12px 命中球），`useFrame` 里用 drei `calculateScaleFactor` 把整组缩放到常量像素；按下经 `beginDrag({ kind: "handle", itemKind, id, handle })` 进入手柄会话：不重新选中，指针与**手柄所在水平面**求交（`rayPlaneY`，不做地形求解，跨台地不会不连续），按下时快照（中心 / 宽深 / 半径 / 角度 + 抓取偏移），每帧从快照重算 → 幂等、对边世界坐标严格不动；补丁经 `onResizeTemplateItem` 复用 `updateTemplateItem`（不加新命令），一次手势一条历史（「调整X尺寸」/「旋转X」）。尺寸自由拖动按 0.01m、旋转按 1°，吸附回调给出的值原样采用。
- **吸附与标注**（阶段 2A，`snapping.js` + `SnapGuides.jsx` + `DragDimensions.jsx`）：`useDragTool` 只认 `createSnapper({ templateRef, stateRef, viewRef })` 返回的接缝对象 `{ move, edge, size, angle, end }`。规则：吸边不吸中心（矩形把西北角吸到网格再回推中心，圆吸中心）；被拖项的 min / max / center 三条线对其他项的 AABB 边 / 中心线与花园边界取 0.15m 内最近者，**边吸附优先于 0.1m 网格**，每轴一条红色引导线写进 `interactionStore.guides`（网格吸附不画线）；非轴对齐的旋转结构只吸尺寸与中心；植株仅平面模式吸中心；多边形顶点按半径 0 的圆吸（自身多边形不入候选）；旋转吸 15°。`session.modifiers` 随指针 / 键盘事件更新，**Alt 临时反转**（按下即以最近指针位置重新求解，不必挪动指针；Shift 语义不动），工具条「吸附」开关持久化到 localStorage `garden.snap`。吸到别的项的边后尺寸 / 坐标带上候选边的精度（平台西边 −1.125 → 宽 4.475），存储值原样提交不再取整；`DragDimensions` 用 drei `Html` 显示「3.40 m × 1.90 m」+ 中心坐标（圆显示 r、旋转显示角度、植株 / 顶点显示 (x, z)），按需显示三 / 四位小数。
- **多边形绘制与顶点编辑**（阶段 2A，`usePolygonDraw.js` + `PolygonHandles.jsx` + `DrawPreview.jsx`）：建造面板的多边形 / 表面按钮经场景 API `beginDraw(spec)` 开一段 window 级监听的会话（`interactionStore.draw = { spec, points, cursor, closable }`）；OrbitControls 保持可用（按住拖仍是平移 / 旋转），松手时移动 ≤ 3px 且在画布内才算点击 → 落一个顶点（地面点吸 0.1m 网格并夹到花园内）；靠近首顶点（正交 12px / zoom，透视 0.3m）时点击即闭合，Enter 闭合、Esc 取消、Backspace / Delete 退一步；拒绝原因（顶点不足 / 超过 64 / 与上一点重合 / 新边相交 / 指针不在地面）经状态栏提示；闭合走 `addPolygonArea`（一条「添加X」历史并选中）。视角切换不结束会话；绘制中 `beginDrag / beginAttach` 一律拒绝、画布点空不清选中、快捷键放行，门面保证同一时刻只有一个活的工具（库按钮 attach、拖入画布、种植 / 建造切换都先取消绘制）。选中的多边形显示顶点 + 边中点手柄：按下经 `beginDrag({ kind: "vertex", areaKind, id, index, insert? })`，地形射线 + 抓取偏移，每帧 `snapper.move → onMoveVertex`（命令传 `snap:false`，吸附器的边优先 / Alt 结果不再被网格覆盖），边中点则先 `onInsertVertex` 再拖（插入 + 拖动合成一条历史）；选中顶点后 Delete 删点（三角形拒绝）、方向键微调。
- **点空守卫**：拖动超过 3px 松手、attach 落下、框选松手或刷子一笔之后紧随的 click 不算"点空"；草坪底座用 click（带 delta 阈值 + 草坪必须是最近命中）而不是 pointerdown 清选中，平面模式平移 / 环绕模式旋转都不会丢选中。
- **加选与群移**（阶段 2B，`useDragTool` 的三个接缝 `onToggleSelect / getSelectedItems / onMoveItems`）：`beginDrag` 时 ⌘ / Ctrl 按下 → `onToggleSelect(selectionItemOfTarget(target))` 加选 / 取消加选并**不开拖拽**（仍 `stopPropagation`；macOS 上 Chromium 把 Ctrl + 左键当右键，脚本用 ⌘）。按下的目标在 `getSelectedItems()` 里（单株按下时整组在集合里也算）且集合 > 1 项 → **群移**：`session.group` 记下各项按下时的中心，不再 `onSelect`（集合保持），每帧 snapper 只作用于被抓的项，其余按同一位移跟随 → `onMoveItems(group, dx, dz)`；`onDragEnd` 多带 `group`，门面据此给批次起「移动 N 个对象」。场景反馈：`Terrain / Structures / Planting / PlanSymbols` 都改传选择集（集合里每个结构 / 区域画金色足迹，每株画光环），`TransformHandles` 与多边形顶点手柄只为单选挂。
- **框选**（阶段 2B，`useMarqueeTool.js` + `MarqueeOverlay.jsx`，计划裁决 12）：window **捕获阶段**记下按下点；触发条件 `marqueeArmed`：平面视角 Shift + 左键（three-stdlib OrbitControls 在 plan 模式对 Shift + 左键直接 return，是空闲手势）或工具条「框选模式」（`interactionStore.marqueeMode`，M 键；任何视角，按下时同步 `controls.enabled = false`）。拖过 3px 时若拖拽工具没开会话（`interactionStore.drag` 仍空）且不在绘制中 → 按在了空处 → 开始框选（对象上的按下由 r3f handler → `useDragTool` 先接管，框选让路）；矩形写 `interactionStore.marquee`（画布像素，画布 rect 每笔只读一次），`MarqueeOverlay` 画 `.marquee-rect`（琥珀色虚线，`pointer-events:none`）。松手时 `collectMarqueeItems` 把候选投影到屏幕（`cameraRay.projectPointsToClient`，一批只读一次 rect 与相机矩阵）：种植模式 —— 组内全部单株都在框内 → 整组项，否则框内单株各成一项；建造模式 —— 模板项中心在框内 → `onSelectMany(items)`（空框 = 清空选中），随后布防点空守卫。Esc 取消（指针通常还按着，立刻收框）。
- **植物刷**（阶段 2B，`interactionStore.brush = { groupId, plantId, spacingM, sticky }`）：装刷两条路 —— 按住 B（`armBrush`，`sticky:false`，keyup 收刷）或面板行「用X刷种」（`toggleStickyBrush`：选中该组 + `sticky:true`，再点 / Esc 退出）；株距取物种档案 `spacingM`（缺省 0.5）。装上时 `GardenWorld` 挂一块不可见的全园 **`BrushCatcher`** 平面（比花园大一圈 6m，唯一带 `onPointerDown` 的对象；`Planting` 此时 `interactive=false`，按在既有株上不会变成拖株），按下经 `beginDrag({ kind: "brush", id: groupId })` 进入刷子会话：不 `onSelect`、光标十字（tool 层）、地形射线求地面点（无抓取偏移、不走 snapper）、按下点先落一株，之后沿笔迹每累计 `spacingM` 弧长落一株（一帧跨过多段时逐段插值，余量累计到下一段）→ `onBrushStamp(groupId, x, z)` → `appendSpecimen`（床外 / 过近 / 已满时命令拒绝）。一笔 = 一条历史：`onDragStart` 记下笔前株数，`onDragEnd` 相减得「刷种X（N 株）」；没落株时状态栏说明原因。刷子**跟随选中**：选中换成别的对象、点空、离开种植模式、组被删除都收刷（粘性与否一样）；建造模式按 B 无意义不提示，种植模式没选植物组时提示先选。

### 5.4 平面模式与相机（`scene/cameras.jsx`、`layout/`）

- **俯视 = 正交平面模式**：`view === "top"` 时挂 `<OrthographicCamera makeDefault up=[0,0,-1]>`（屏幕上方 = 北，相机在 60m 高），卸载时 drei 自动恢复透视相机。**同一个 drei `<OrbitControls>`** 服务两种相机（默认相机一换 drei 就重建 controls），按视角切换 props：plan 模式左键平移、禁止旋转、无阻尼、滚轮朝指针缩放、`maxPolarAngle = π`（否则每帧被拉偏）、缩放范围 [fit×0.5, fit×6]；不用 `MapControls`。
- **按自由矩形拟合**：`useOverlayInsets` 用 ResizeObserver 量出左右面板 / 顶栏 / 模式切换条占掉的像素（侧栏只在明显伸到顶部浮层带以下 24px 时才算遮挡，底部固定 64px 留给工具条；「布局已修改」提示条不参与测量），`planFit()` 把花园（四周 1m 留白）居中拟合到剩下的自由矩形；自由矩形小于 240px 时忽略 insets 整幅拟合。正交相机下 1 世界米 = zoom 像素。
- **进入 plan 的联动**（`Workbench`）：右栏自动收起（离开时恢复）、左栏变窄（`min(300px, 24vw)`）、选中卡停靠进左栏、`<main>` 加 `plan-mode` class 与 `data-view`。`Environment` 在 plan 模式不挂雾与 Sky（正交下会被吞掉 / 露出盒底）、关阴影、铺 `PlanGrid`。
- **CameraRig 的稳定规则**（评审后定型）：拟合值只依赖花园尺寸、画布像素宽高与 insets 数值（不按 r3f `size` 对象引用记忆化，它每次 Canvas 渲染都换新对象）；透视预设 effect 绝不依赖拟合值（面板开合、状态栏变化都不能把用户转过的环绕视角拉回预设），正交拟合只在视角切换、拟合值变化与「适应花园」（`fitToken`）时重新施加；**拖拽期间冻结拟合**（中途面板开合 / resize 只在松手后生效，否则被拖对象会跳）。「重置视角」总是回到环绕视角并重新施加预设。相机快照经 `onCameraChange` 直写 `section[data-camera]`（不走 React state）。
- `PlanSymbols`（只在 plan 模式挂载）：每株一个冠幅圆（两个 InstancedMesh，`depthTest:false`）、模板项描边（drei `Line`，禁植区虚线，现有乔木按冠幅画圆）、名称标签（drei `Html`，`pointer-events:none`，`zIndexRange=[12,1]` 压在面板之下；植物标签 ≥ 40 px/m、模板项标签 ≥ 24 px/m 才显示，总数 ≤ 30，相撞的往下错行；标签文本按组显示名「灌木月季 #2 ×3」）；`selection` 参数可以是单选项也可以是选择集数组（整组项在集合里 → 每株 `group`，否则集合里的单株 `specimen`）；「平面符号」开关隐藏叶片与树冠只留符号。

### 5.5 坐标语义集中在 `geometry.js`

所有函数以 template 为第一参数；`groundYAt(template, x, z)` 由 terraces 数据计算（无模板特例）；`surfaceYAt` 在其上加种植床板厚度（0.09m，床板以床心地面为准），植株基座、命中代理、悬停 / 选中环、幽灵都站在板面上；`structureBaseY` 决定结构基座（台阶以南缘落地）；`nextDropPoint / nextTemplateDropPoint` 螺旋找空位；模板项可越界 0.2m（墙与栅栏贴边界）；`withNormalizedState` 在加载 / 恢复版本时归一化坐标并迁移遗留自定义植物。

### 5.6 渲染（阶段 2C：物种级程序化植物 + 太阳 / 天空光照 + 程序化地面）

3D 植物渲染以 `plantsById`（目录 + 自定义档案合并，selector 单槽缓存）驱动。阶段 2C 起植物走 **`recipe → parts → 每个部件一个 InstancedMesh（按物种组）`**，旧的 `GardenPlant` / 16 个造型器（`forms.jsx`）/ `FoliageCards` / 256px 旧画笔已全部删除（换模型必删旧模型，场景里没有叠影）。风格裁决：风格化但精细、零成本程序化 + CC0 资产、不做后处理、没有保真度开关。

**5.6.1 植物：配方 → 部件 → 实例化网格**

- **配方**（`scene/plants/recipes/`，四个物种组文件 `shrubs / trees-climbers-groundcover / perennials / grasses-bulbs` 合并成 `RECIPES`）：46 个目录物种各一条 `{ silhouette, leaf, bloom?, stem?, colorTarget, plan, wind, lod }` —— 体型模板键、叶画笔（键 / 颜色 / 每株卡数 / 卡边长 / 锚点）、花画笔（键 / 颜色 `"selection"` 或固定色 / 数量区间 / 尺寸 / `placement: surface|tips|scatter` / `layout: cross|cross3|facing|facing2|flat` / `minY`）、茎（`twiggy|canes|stems|trunk|frame`）。`recipeFor(profile)`：`RECIPES[id]` → 去掉 `custom-` 前缀 → `FORM_DEFAULTS[type:form]` → `TYPE_DEFAULTS[type]`（自定义植物永远有配方）。组选色只染 `colorTarget`（开花植物染花、观叶植物染叶），其余部件用配方里写死的色板（`STYLE.md` §3）。
- **部件实例**（`parts.js` `groupParts(recipe, profile, specimens)`，纯函数）：`SILHOUETTES`（25 个体型模板：`shrub-mound / shrub-upright / shrub-ovoid / shrub-arching / shrub-cane / dome / mound / mat / tree-shrub / tree-round(-dense) / tree-layered / tree-vase / tree-upright / obelisk / clump / daisy-stems / spike-clump / fan / fountain(-tall/-low) / rosette / bulb-stem`）把配方展开成每株的 leaf / bloom / stem / trunk / disc 实例 `{ position, rotation, scale, shade, bend }`，按 物种 id × 株 id 播种（确定性：同一设计每次一样）；卡按目录尺寸缓和缩放（灌木 RX/0.6、乔木 RX/1.2、丛生 高/0.6…）；树干由分枝线段经 `mergeGeometries` 合并成一份几何（`trunkGeometryFor` 32 条 LRU）；各株实例轮流排布，远距 LOD 截断 `count` 时每株都还在；每株实例总数受 `INSTANCE_BUDGET`（乔木 460 / 灌木 320 / 藤本 300 / 宿根 200 / 观赏草 160 / 球根 90 / 地被 160）约束。
- **渲染**（`PlantBodies.jsx` → `InstancedCards.jsx`）：一个物种组渲染一次（`RecipeCluster`），每个部件一个原生 `THREE.InstancedMesh`（`instanceMatrix` / `instanceColor` 明暗抖动 / 实例属性 `aBend`），叶 / 花 / 足迹卡用 alpha 裁剪（0.4）的画笔贴图，花卡用三段弯曲几何，茎 / 干用纯色；`castShadow` + 同贴图同风摆的 `customDepthMaterial`（阴影随叶片摆动、alpha 裁剪）；`frustumCulled=false`；**不挂任何指针事件**（r3f 只对带 handler 的对象求交），命中仍是 `SpecimenHitProxy`。足迹卡（`disc`，`canopy-top` 画笔，叶色）只在正交平面模式创建 —— 环绕视角下它是穿过冠层的一条深色带，非平面模式连贴图也不烘焙。场地既有乔木（`Structures.ExistingTree`）走同一套 `tree-round` 配方（尺寸由结构数据决定）。
- **画笔**（`scene/plants/painters/`，按组分文件 + `common.js` 公共工具，风格指南 `scene/plants/STYLE.md`）：签名 `painter(ctx, size, { color, species, seed, random })`，只碰 `ctx`、随机数全部来自 `createRandom(seed)`（确定性，painters.test 用记录型 ctx 锁定）；一张卡画"一簇"（叶簇 3–9 片 / 花团 20–70 朵 / 草叶 15–30 根），画完 `bakeShade`（纵向）或 `bakeRadial`（径向）烘焙明暗 —— 这是"精细感"的主要来源，实时光照只给整体明暗。54 个画笔键跨组唯一（recipes.test 校验存在且无重复），`painter.bySpecies = true` 按物种分别缓存（同一 `cone-daisy` 换花心色）；贴图边长默认 256px，只有 ≤ 20 个大卡 / 细构图画笔标 `textureSize = 512`。
- **贴图 / 材质缓存**（`foliage.js`）：贴图按 画笔 × 颜色 [× 物种] 缓存为 `CanvasTexture`，材质按 贴图 × 风摆 × 弯曲 缓存（`MeshStandardMaterial` 双面 + `MeshDepthMaterial`），同物种无论多少株只有一份 GPU 资源；`TEXTURE_LIMIT = 40`，超出时在插入新键**之前**淘汰最早创建且没有活引用的贴图 —— `InstancedCards` 渲染期 `issueMaterial`、layout effect 里 `retainMaterial` + `settleIssuedMaterials`、卸载 `releaseMaterial`（归零立即淘汰），活着或刚装进网格的材质永不淘汰，`textureBudget()` 如实上报活贴图数 / 字节。没有 Canvas 2D（jsdom）时退回纯色材质，模块加载不碰 `document`。取色器 `<input type="color">` 拖动经 `hooks/useThrottledColor.js`（首次立即、之后 60ms 尾随、卸载冲刷）节流提交，`Planting` 的株位 memo 只依赖 plantId / x / z / count / specimens，换色不重算部件。
- **风摆与法线弯曲**（`wind.js`）：`applyWind(material)` 用 `onBeforeCompile` 往标准材质与深度材质注入 —— 顶点沿卡的局部 x / z 按 `uv.y` 摆动（幅度 uniform `uWindAmp`，相位由实例世界位置决定，同株同相邻株错相，实例缩放已除掉）；法线朝 `aBend`（株心朝外方向）混合 `uBend`，让一团叶卡有球体明暗。**弯曲在片元阶段做**：卡材质双面，three 的 `normal_fragment_begin` 会把背面法线乘 `faceDirection` 翻转，顶点阶段弯过的法线会被翻成朝株心只剩环境光（复审 V1：同一棵树一半叶卡发黑），所以顶点阶段只传视空间弯向 `vBend`，片元在翻转之后再 `mix`。`customProgramCacheKey` 固定常量：不同幅度只是 uniform，全部叶卡共用一个 program。`WindClock` 每个 `PlantBodies` 挂一份，但只有模块级 writer 那份写共享 `uTime`，其余空转不分配。
- **选中与平面模式**：`selectedIndex` 把选中株的 `instanceColor` 乘 `SELECTED_SHADE` 提亮（配方集群与 glTF 集群一致）；`plan=true` 不投阴影、创建足迹卡；`foliageVisible=false`（「平面符号」开关）—— `Planting` 把整个 `PlantBodies` 包在 `visible={false}` 的 group 里（种植株整株隐藏只剩符号），`ExistingTree` 直接渲染 `PlantBodies` 所以只隐藏树冠与足迹、树干留着。

**5.6.2 光照与环境**（`Environment.jsx`、`ToneExposure.jsx`、`ContactBlobs.jsx`，计划裁决 8）

- 环绕 / 正面视角：暖白**太阳**方向光（`SUN` 1.9，`#fff1dc`，方向 `[2, 4, 2]` × 18m）+ 2048 阴影贴图，阴影相机 `±0.7 × max(宽, 深)` 覆盖整园（three 默认 ±5m 会裁掉两侧花床），`bias −0.0004 / normalBias 0.03 / radius 3` 压叶卡的阴影痤疮；Canvas `shadows={{ type: PCFShadowMap }}`（`SEAM:renderer`，不用 VSM：薄叶卡漏光）；**半球光**（天青 / 草绿 0.5）+ 弱环境光 0.15 补阴面；**环境光照**用 drei `<Environment frames={1} resolution={256}>` 把子树（同参数的 `Sky` + 一张深绿地面盘）渲进 256 立方贴图，three 自动做 PMREM —— 零资产、无网络（drei 的 preset 会从 CDN 拉 HDR）；子树是无 props 的 memo 组件只渲一次。**不做后处理**（`@react-three/postprocessing` 与 fiber 9.6.1 peer 不符，且 SSAO 对薄叶卡出黑边）。
- `ToneExposure`：按视角设 `toneMappingExposure`（ACES）—— 环绕 `ORBIT_EXPOSURE = 0.8`（曝光 1.0 下草坪被压成粉白），平面 `PLAN_EXPOSURE = 1`（纸底 / 网格 / 足迹对比由 verify-plan-mode 像素断言把关）。雾从 0.55 × maxDistance 起。
- `ContactBlobs`：每株脚下一张径向渐变暗色圆片（64px `DataTexture`，半径 = 冠幅 × 0.45，y 抬 0.012m，透明度 0.35），全部株塞进一个 `InstancedMesh`（一次 draw call），位置与 `Planting` 同源（`resolveSpecimenPositions` + `surfaceYAt`，落在表面上的株抬到表面顶）；只在环绕视角挂载。
- 平面模式保持"纸面"：不挂雾与 Sky（正交下会被吞掉 / 露出盒底）、关阴影、环境光 0.9 + 无阴影平行光 1.6、铺 `PlanGrid`。

**5.6.3 地面材质**（`ground.js`，`Terrain.jsx` 只换材质行）

`getGroundMaterial(kind)`（`lawn / soil / mulch / terrace / gravel`）：程序化 512px `CanvasTexture`（草坪短笔触 + 噪声、床土斑点 + 树皮片、台地偏干草绿）+ 由明度派生的 `bumpMap` / `roughnessMap`，按种类模块级缓存（同种地面无论多少块只有一份 GPU 资源）。贴图坐标不用几何体自带 UV：顶点着色器按**世界坐标**投影（法线朝上取 xz），三种几何体（草坪 Box、床板 Extrude、台地 Plane）同一套按米平铺，拖台地 / 缩放床位时贴图不滑不拉伸；片元二次采样（UV 旋转 37°、缩放 0.53）按 0.5 混合防平铺；`customProgramCacheKey` 固定字符串，所有地面材质共享一个 program。底色沿用旧平涂色（`GROUND_COLORS`：草坪 `#91aa68` / 床土 `#8a6f4d` / 台地 `#a3b578`），验证脚本的像素采样不受影响；无 Canvas 2D 时退回纯色。

**5.6.4 glTF 资产管线（可选，计划裁决 10）**

- 清单 `src/assets/plants/manifest.json`（version 1）按物种 id 登记已打包的 `.glb`：`file / source / author / license（只收 CC0 / CC-BY / MIT）/ heightM / spreadM / pivot / yaw / fit: height|spread / variants / tint / alphaTest / castShadow / triangles`；`modelManifest.js` 用 `import.meta.glob("…/models/*.glb", { query: "?url" })` 在构建期确定 URL（运行时没有任何 CDN / 网络请求），校验条目 schema 与文件存在性，非法条目视为"没有模型"退回配方；单测拒绝孤儿文件与缺文件的条目。
- `PlantModel.jsx`：`hasPlantModel(id)` / `preloadPlantModels(ids)` / `<PlantModelCluster profile specimens color selectedIndex plan />` —— drei `useGLTF`（内置 meshopt 解码、不装 Draco），`modelParts.js` 按包围盒归一化（底面中心到原点、按 `fit` 缩成株高或冠幅 × 抖动）、按 `variants` 轮换节点、每个 (变体 × mesh part) 一个 `InstancedMesh`，`raycast` 置空、材质按组克隆染色。**只能放在局部 `<Suspense fallback={<RecipeCluster/>}>` 里**（`PlantBodies` 负责），模型加载完成后只剩模型，不叠影。
- 离线脚本：`scripts/normalize-plant-model.mjs`（`@gltf-transform` 完整路径：dedup → prune → flatten → weld → 归一化 → simplify → meshopt；依赖缺席时 `--pack` 无依赖地把 .gltf + .bin + 贴图合成单个 .glb，`--base-color` 换底色、`--strip-maps` 去法线 / ARM 贴图）与 `scripts/bake-plant-texture.mjs`（漫反射 × AO + 独立 alpha → RGBA PNG，pngjs）。来源与许可登记在 `src/assets/plants/CREDITS.md`（目前只有 Poly Haven **fern_02**，CC0，`models/fern.glb` 957 KiB、4 个变体、`fit: "spread"`；`incoming/fern_02/` 的源文件是刻意入库的来源凭证，不进 bundle）。删掉清单条目即回退程序化配方，不用改代码。

**5.6.5 统计与预算**

`scene/plants/stats.js` 登记活着的实例化部件；dev 下 `window.__garden.stats()`（`sceneApi.js`，`SEAM:plant-stats`）返回 `{ instances, parts, textures: { count, bytes }, programs }`，`window.__garden.textureBudget()` 返回活贴图数 / 字节。预算（默认设计、环绕视角）：draw call ≤ 300（目标 ≤ 150，实测 112）、三角形 ≤ 400k（41k）、植物贴图 ≤ 64 MiB（8.3 MiB；46 种同场 43.7 MiB）、program < 20（17）。程序数只核环绕视角：`gl.info.programs` 是渲染器累计缓存，进平面模式后同一批材质再各编译一份无雾 / 无阴影变体（外加平面符号的 Line 材质，约 +10），plan 行只记录。

规则冲突株（`hardWarnings.relatedSpecimenIds`）头顶渲染红色菱形标记。`PlantCluster` 为 `React.memo`（`key` = 组 id），拖拽时只有被移动的植物组重渲染；多选时每组只收到一个字符串 `selectionKey`（`"g"` = 整组在集合里、数字 = 该株在集合里，主选中在前，不在集合里为 `null`），选择变化只重渲染涉及的组；幽灵 / 悬停只重渲染订阅了交互 store 的小组件。实时评估：state 变化 180ms 防抖调 `POST /api/evaluate`。

地形（`Terrain.jsx`）按 草坪 → 台地 → 表面 → 床 → 禁植区 的顺序绘制，三种区域都支持矩形 / 圆形 / 多边形：轮廓统一变成 `THREE.Shape`（2D 点用 `(x, −z)`，group 绕 X 轴转 −90°），床是 `ExtrudeGeometry` 实心板（厚 0.09m），表面与禁植区是贴地的 `ShapeGeometry`；草坪顶 / 床板 / 台地面用 `ground.js` 的程序化材质（`receiveShadow`），表面材质（`surfaceMaterials.js`）第一层纯色、第二层程序化可平铺的 CanvasTexture（按米制 UV 重复，按种类缓存，program 数不随表面数量增长）。多边形描边与吸附引导线用 drei `Line`（像素线宽），软渲染（SwiftShader 等）下退化成原生 `lineLoop`。

### 5.7 视觉体系

`styles.css` 顶部为设计令牌（色板 / 圆角 / 阴影 / 焦点环），浮动面板统一半透明白 + 大圆角 + 中阴影；每个功能层各占一个样式文件，由 `styles.css` 顶部 `@import`：阶段 1 的 `styles/interaction.css`、`editor.css`、`plan-layout.css`、`palette.css`，阶段 2A 的 `plan-symbols.css`（平面标签丸）、`handles.css`（拖手柄时面板上保持拖拽光标）、`snapping.css`（吸附开关、尺寸标注）、`polygon.css`（绘制按钮、顶点行），阶段 2B 的 `multiselect.css`（`.marquee-rect` 框选矩形、多选卡的对齐 / 等距行、框选中禁止选中文字）、`brush.css`（列表行「刷种」按钮与 `.is-brushing` 提示高亮）。植物列表行的名字 `white-space: nowrap`、数量控件不收缩（长名字「灌木月季 #2」不再把「数量」挤成两行）。

## 6. 测试与验证

| 层 | 命令 | 说明 |
|---|---|---|
| Go 单测 | `go test ./...` | 各包 + 模板 CRUD / 渲染 / 上传 / 删除端点（`GOTOOLCHAIN=local`） |
| 前端测试 | `npm test` | 59 个文件 / 600 用例：撤销内核与命令（history / commands / editorStore 含多边形与多选 / useDesignEditor）、交互层纯函数与工具（pointerToGround / dragMath / handleMath / snapping / useDragTool 含群移与刷子笔迹 / useMarqueeTool / usePolygonDraw / paletteDrag / cursor / interactionStore）、场景组件（Terrain / PlanSymbols / TransformHandles / SnapGuides / DragDimensions / SceneToolbar）、相机与拟合（cameras / CameraRig）、浮层插入量与平面布局（useOverlayInsets / planLayout）、快捷键（含 ⌘D / ⌘A / M / B 按住松开 / Esc 顺序）、Workbench 交互与撤销场景（两组月季、⌘ 点击行加选 + 删除 + 撤销、⌘D 复制平台、刷种）、PlantPanel（多组行、in-set、刷种按钮）、几何（含多边形）、VersionReview、PlantingPack；阶段 2C：植物（recipes 46 个 id 可解析 + 画笔键存在且跨组唯一 / parts 确定性 + 实例预算 + 卡包络高度与半径 / painters 记录型 ctx 确定性 + 每组画笔测试 / wind 片元阶段弯曲补丁 / foliage 缓存淘汰与 retain / InstancedCards / PlantBodies 树干 LRU / PlantModel 清单与归一化 / stats / useThrottledColor）、光照与地面（Environment / ToneExposure / ContactBlobs / ground）、脚本单测（normalize-plant-model / bake-plant-texture / local-test-scripts）。测试模式下 Canvas 是桩（`.scene-test-canvas`），WebGL 行为靠 Playwright |
| 构建 | `npm run build` | vite 默认清空 `dist/`；若把验证产物放在 `dist/verify`，请用 `npm run build -- --no-emptyOutDir` |
| 浏览器冒烟 | `npm run verify:scene`、`npm run verify:closed-loop` | 需先起 API + Vite；闭环含 mock 效果图生成、无模式植物编辑与布局另存 |
| 平面模式验收 | `npm run verify:plan` | 正交相机、整园落在自由矩形内（矩形内不是纸底色 / 外是纸底色、常绿灌木有足迹）、左键拖空白是平移且选中不丢、滚轮缩放夹在 [fit×0.5, fit×6]、「适应花园」回到 fit、切回环绕后旋转恢复且切页签 / 收起左栏不改相机 |
| 拖拽落点探测 | `npm run probe:drag` | `scripts/drag-accuracy-probe.mjs`：C / T1（跨台地高差）松手后指针下必须是同一对象，E（抓花头顶部平移 150px）+ 撤销回到初始签名，F / G（环绕 / 平面模式拖台地 30 步）落点单调、G 的 zoom 全程不变；`PROBE_OUT` 指定截图目录，不满足则非零退出 |
| 平面编辑验收 | `npm run verify:plan-edit` | `scripts/verify-plan-editing.mjs`：平面标签可见且不拦截指针、「平面符号」开关；东边手柄 Alt 拖 1m → 宽 4.4 / 西边不动 / 一条历史，吸附开启时吸到平台西边 −1.125 → 宽 4.475 + 引导线；旋转 90° / Alt 自由角；移动吸网格 / 吸边引导线 / 尺寸标注 / Alt 不吸 |
| 多边形验收 | `npm run verify:polygon` | `scripts/verify-polygon.mjs`：画小径（四点吸 0.1 网格 + 标签 + 选中卡「顶点 4 个」）、拖顶点 + ⌃Z 逐字复原、保存布局后山茶落在小径上触发「通行净空」硬警告（写 scratch DB） |
| 高级编辑验收（2B） | `npm run verify:advanced-edit` | `scripts/verify-advanced-edit.mjs`（只改内存状态，不调用保存接口）：(0) 框选模式 M / 点击切换 + 提示行；(a) 两次「添加灌木月季」→「灌木月季 / #2 / #3」三行、签名三段 rose 组、第二组单株 id `rose-<组id>-n`、撤销一次剩两组、`选择 / 移除 / 用X刷种` 带 ` #2`、平面标签「灌木月季 #2 ×3」；(b) 点「选择灌木月季 #2」+ ⌘ 点「选择绣球」→「已选中 2 个对象」（6 对齐 + 2 等距禁用 + 复制 / 取消加选 / 删除）→「删除所选」两行消失、撤销标签「删除 2 个对象」、一次撤销都回来；(c) 平面视角 Shift 拖芍药包围盒 + 0.5m → 拖拽中 `.marquee-rect` 与指针矩形 ≤ 4px、松手「已选中芍药」、签名不变；(d) 建造模式「添加平台」→ ⌘D → 两个 `platform-`、副本偏移恰 (0.5, 0.5) 且被选中、撤销标签「复制 1 个对象」；(e) 选中灌木月季按住 B 沿西侧向阳花床 (−5.4, −1.0) → (−2.4, −1.0) 拖 30 步 → +3 株全在床内、间距 ≥ 0.9m、撤销标签「刷种灌木月季（3 株）」、一次撤销全消、松开 B 收刷；(f) 撤销到空 → 签名与初始逐字一致、「适应花园」后重跑 verify-plan-mode 的拟合 / 采样 / 常绿足迹断言。`GARDEN_VERIFY_HEIGHT=900` + `GARDEN_VERIFY_OUT` 兼作 1440×900 截图自审（常绿计数只记录） |
| 保真度验收（2C） | `npm run shots:fidelity` | `scripts/model-fidelity-shots.mjs`：默认设计 orbit / eye / plan + 经 API 建「保真度样例」（绣球 ×3 半阴床、薰衣草 ×6 挡土墙沿、鸡爪槭 ×1 西侧向阳床）的 eye / 逐物种特写 / plan，每机位读 `gl.info` 与 `window.__garden.stats()` 对照预算（≤ 300 calls、≤ 400k 三角形、≤ 64 MiB 贴图、< 20 程序，程序数只核环绕），`page.on("request")` 断言无 127.0.0.1 以外的请求；输出 `docs/plans/2026-09-04-stage2/model-fidelity/{after/*.png, contact-sheet.png, metrics.md/json}`（before 是阶段 1 截图）；样例设计结束时删除（`FIDELITY_KEEP=1` 保留） |
| 物种画廊（2C） | `npm run shots:species` | `scripts/species-gallery.mjs`：经 API 建 36×30m 画廊模板 + 46 种各一株（目录 displayColor），逐种特写（株心前 2.2m、高 1.3m，按株高拉远）叠「id · 中文名」标签、全景、平面视角逐株采样足迹（株心 vs 同床土面），`textureBudget()` 核活贴图预算，pngjs 拼 6 列联络表 → `dist/verify/species/`（`SHOTS_OUT`）；画廊设计结束时删除（`SPECIES_GALLERY_KEEP=1` 保留）；人工复审：不看标签能认出物种、无叠影 |
| 截图自审 | `npm run verify:shots`、`npm run verify:shots-2a`、`npm run verify:shots-2c` | `scripts/stage1-shots.mjs` / `scripts/stage2a-shots.mjs`：环绕 / 平面 / 悬停 / attach / 幽灵 / 撤销重做 / 快捷键说明 / 停靠与浮动选中卡；阶段 2A 的符号与标签、手柄、吸附标注、绘制、表面卡、建造面板、工具条开关，阶段 2C（`scripts/stage2c-shots.mjs`）的环绕 / 正面 / 平面 / 平面符号 + 绣球 / 薰衣草 / 鸡爪槭 / 既有李子树特写 + metrics.json，输出到 `SHOTS_OUT`，人工查看（无叠影、入口 3 秒可见） |

Playwright 的抓手：`section.scene-panel` 上的 `data-scene-signature`（植物 / 结构 / 区域坐标签名；区域段末尾追加 `:shape:surface:points`，`surfaces` 作为第四段）、`data-view`、`data-dragging`、`data-camera`（相机快照 JSON），`.status-pill` 文案（带 `title`），`.scene-view-hint` 提示行，`.plan-label` / `.drag-dimension` / `.marquee-rect`，`[aria-label^="已选中"]` 选中卡，`document.body.style.cursor`，dev 模式下的 `window.__garden`（`groundHitFromClient` / `beginAttach` / `beginDraw` / `interactionStore`，含 `guides` / `draw` / `marquee` / `marqueeMode` / `brush`；阶段 2C 加 `stats()` / `textureBudget()`）。签名的植物段同物种多组时 `plantId` 重复，按组解析要用数组而不是按 `plantId` 建键（`verify-advanced-edit` 的 `parsePlantGroups`）。跑浏览器脚本时用独立数据库（`GARDEN_DB_PATH=<scratch>/garden-verify.db`），closed-loop 会写库。

一键启动：`./scripts/local-test-macos.sh` / Windows PowerShell 脚本。图像服务：启动后端前设置 `GEMINI_API_KEY` 或 `OPENAI_API_KEY`。

## 7. 关键设计约定（迭代时保持）

1. **版本不可变**（唯一例外 prompt 回填）；对比、brief、清单基于版本快照。
2. **坐标即事实**：新规则一律从 specimen 坐标反解位置，`zoneId` 只是历史偏好字段。
3. **纯函数领域层**：rules / prompts / planting 不碰 IO；新规则附带 related IDs，前端聚焦自动生效。
4. **规则数据驱动**：任何植物 / 模板相关判断走档案属性与模板几何，不得写死具体植物 ID 或分区 ID。
5. **内置模板只读**：代码是内置模板的唯一事实源（启动 UPSERT）；用户改动一律走"另存为自定义模板"。
6. **前后端枚举同步**：习性枚举、verdict/tags 白名单在 `domain`/`api` 与 `labels.js` 双侧维护。
7. **一次交互一条历史**：拖拽 / attach 放置走批次，连续键入走合并键，命令没有变化必须返回原 `doc`；新的编辑动作一律进 `commands.js` 而不是直接 `setState`。
8. **场景内只有代理体接指针事件**：植株命中走 `SpecimenHitProxy`，结构走定位 group，地形走 Terrain 的 mesh，植物刷装上时走不可见的 `BrushCatcher` 平面（此时 `Planting` 不交互）；造型器 / 叶卡 / 网格 / 幽灵不挂 handler。指针 → 世界坐标只走 `cameraRay.js` 一条路径（世界 → 像素的反向投影也在同一文件）。
9. **相机不被 UI 状态牵动**：拟合与预设按数值记忆化，拖拽期间冻结；任何会改变 insets 的新浮层要么进 `useOverlayInsets` 的测量列表，要么像脏提示条一样落在留白里。
10. **aria-label 与 data-* 抓手冻结**：环绕视角 / 正面视角 / 俯视视角 / 重置视角 / 适应花园 / 种植模式 / 建造模式 / 添加X / 选择X / 整组向东移动 / 保存布局 / 保存版本 / 撤销 / 重做 / 快捷键 等被测试与脚本使用的标签，阶段 2A 加入 吸附 / 平面符号 / 添加多边形种植床 / 添加多边形禁植区 / 添加小径（铺装 / 砾石 / 草坪 / 木平台）/ 转为多边形 / 表面类型 / 选择顶点 N / 删除顶点 / 取消选择顶点 / 顶点 X / 顶点 Z，阶段 2B 加入 框选模式 / 用X刷种 / 已选中 N 个对象 / 左对齐 / 水平居中 / 右对齐 / 上对齐 / 垂直居中 / 下对齐 / 水平等距 / 垂直等距 / 复制所选 / 取消加选 / 删除所选，以及 `data-scene-signature / data-view / data-dragging / data-camera`，改文案不改标签；「3D 视角控制」组内的按钮数被测试冻结，新开关一律放在组外的 dock 上。**同物种多组的后缀规则**：第一组保留今天的标签（`选择灌木月季` / `灌木月季数量` / `移除灌木月季`），第二组起在物种名后加 ` #2`（`选择灌木月季 #2`），既有测试与脚本的选择器不动。
11. **光标清空写 `""`**，让 CSS 接管；样式按功能层分文件。
12. **换新机制必删旧机制**：拆分后不留死代码（`DragPlane`、`useDragSession`、重复的 `findItem` 已删）；`SEAM:*` 注释标出容器组件里的接缝，新功能优先在接缝处接线而不是改容器内部。
13. **区域几何只有一套语义**：三个区域列表共用 `SpatialArea`；多边形 `points` 永远是相对锚点的偏移，归心只在前端 `normalizePolygonArea` 做，Go 只校验；点在多边形内的判定前后端同一算法（相同夹具单测）；场景签名的区域段只在末尾追加、`surfaces` 作为新段追加。
14. **同一时刻只有一个活的工具**：拖拽会话（`interactionStore.drag`）、attach、多边形绘制（`interactionStore.draw`）、框选（`interactionStore.marquee`）互斥 —— 绘制中 `beginDrag / beginAttach` 返回 false，库按钮 / 拖入 / 模式切换先取消绘制；框选在拖拽工具已接管本次按下（`drag` 非空）或绘制中让路；植物刷装上后 `Planting` 不交互、只有 `BrushCatcher` 接按下；吸附只经 `snapper` 接缝进入 `useDragTool`，命令层不再重复吸附（顶点拖拽传 `snap:false`，刷子不走 snapper）。
15. **植物只有一条渲染路径**（阶段 2C）：`recipe → parts → InstancedMesh`，新物种 / 自定义植物只加配方与画笔（`recipes/<组>.js` + `painters/<组>.js`，画笔键跨组唯一、签名固定、只用传入的 `random`），不加造型器；画笔与体型模板是纯函数（同 seed 同结果，parts.test / painters.test 锁定）；每株实例数受 `INSTANCE_BUDGET`、贴图受 `TEXTURE_LIMIT` / 64 MiB、program 受 `customProgramCacheKey`（风摆 / 地面各一个固定键）约束；换模型必删旧模型并截图复审（`shots:fidelity` / `shots:species`）；平面模式每株保留足迹卡（`plan.disc`）。
16. **零资产、离线**：光照 / 环境 / 地面 / 植物贴图全部程序化生成，glTF 只收 CC0 / CC-BY 且随构建打包（`manifest.json` + `CREDITS.md` 登记，drei 内置 meshopt、不用 Draco / CDN HDR / 网络字体）；`shots:fidelity` 的 `page.on("request")` 断言把这条当验收项。
17. **植物一律按组 id 寻址**（阶段 2B）：`state.plants[]` 的每项是种植组，`id` 是组 id、`plantId` 是物种 id；命令 / 选择 / 场景 key / 单株 id 前缀 / 撤销标签全部走 `plantGroupId(plant)`（未迁移的裸状态退回 `plantId`），不得再用 `plant.plantId === …` 找组；首组 id = `plantId`（迁移与选择器不变），新组 `nextPlantGroupId`；显示名只经 `plantGroupName`；Go 端 `ID omitempty`，清单按物种合并、规则按组 id 兜底单株 id。
18. **选择集的两条不变量**（阶段 2B）：① `extra` 里没有主选中、没有重复、没有顶点项，任何改变文档的动作之后都经 `reconcileSelectionSet`；② 「添加X」类提交总是把新对象设为唯一选中并清空 `extra`。多选动作先经 `absorbGroupSpecimens` 归一（整组吸收其单株），一次动作一条「… N 个对象」历史。

## 8. 已知局限

真实图像 API 未实测（无 key）；效果图为氛围级而非逐株精确；自定义地形仅平地矩形台地；模板删除会让旧设计静默回退内置模板；渲染同步阻塞；`fixtures.js` 与后端默认状态双份维护；ID 时间戳（同一毫秒内连续添加结构会撞 id）；上传目录无清理；植物数据为策展估值。

阶段 1 遗留（详见迭代报告「遗留」一节）：抓取点悬空在台地边缘外的植株拖拽会有几像素漂移；布局与设计仍是两套保存、无自动保存；plan 模式截图仍是平面视角（同一物种只能有一组的限制已在阶段 2B 解除）。阶段 2A 已知局限（详见迭代报告）：标签去重叠按拟合缩放的固定米制尺寸估算，深度缩放后可能多错几行；多边形顶点按 0.01 存储，吸到 −1.125 这类候选边时落在 −1.12 / −1.13；表面从库拖入 / 无画布时只放默认矩形，多边形只能画；模板校验只在 POST / PUT 模板时进行；三份轮廓构造器（`geometry.areaPoints` / `Terrain.areaOutline` / `planSymbols.areaOutlinePoints`）与两套取整 helper 尚未归并。

阶段 2C 已知局限（详见迭代报告「遗留」）：AI 生成贴图（设计文档 03 §5 模块 D）没有 key 未做；glTF 只有观赏蕨一件（Quaternius CC0 枫树无直链未获取，`@gltf-transform` 未安装所以 fern.glb 只是无损重打包、未 meshopt 压缩，980 KB 按需加载），扫描件比画笔植物更"照片"；草坪在环绕视角偏淡（改 `ground.js` 底色会牵动验证脚本的像素采样，留待下一轮连同曝光一起调，旋钮都是导出常量）；大花葱球体因十字布局自遮挡偏暗、紫薇花序集中在冠顶、玉兰白花逆光发灰、桂花金色小花偏隐蔽；物种画廊平面足迹 44/46（松果菊、郁金香的小足迹在画廊缩放下低于 45 像素差阈值，默认设计的常绿足迹检查 5/7 照常通过）；`gl.info.programs` 累计到平面模式后 26–28（环绕 17）；花贴图按选色缓存，颜色很多的设计会让 40 张 LRU 周转；`LOD_FAR_M = 22m` 只对全景远角生效；既有乔木的造型体在带 handler 的结构 group 之下仍会被 r3f 射线求交（种植株不会）；地面贴图在平面模式也显示（材质共享，纸面 / 网格 / 足迹像素断言仍过）；台地侧面仍是平涂 `#d2c09c`；`probe:drag` 场景 E 在冷页面第一次拖拽偶发滞后（重跑即过）。

阶段 2B 已知局限（详见迭代报告「遗留」）：新组 id 用 `Date.now().toString(36)`（同一毫秒撞 id 时加 `-n`），整组复制走 `duplicateItemsCommand` 的 `newId`（缺省 `nextPlantGroupId`）；brief / prompt 仍每组一条（只有清单按物种合并）；Go `DefaultDesignState` 与 `fixtures.js` 不带 `id`，靠迁移 / `omitempty`；框选的 `publish()` 每次 pointermove 都写一次 store（rect 每笔只读一次、候选投影已批处理，rAF 合并未做 —— 框选测试同步驱动 pointermove）；刷子只对本组单株与床位做拒绝（其他物种 / 禁植区由规则层事后报）；刷子的地面点来自地形射线，环绕 / 正面视角按在天空上时首株不落、射线回到地面后继续；一笔刷到一半松开 B 收刷但当前笔画继续到松手；等距分布按包围盒等间隙（盒子重叠退回中心等距，坐标 0.01 取整所以间隙相等到 ±0.01）；`removeTemplateItem` 在 `extra` 为空时保持旧行为（清空选中）；批量删床位只级联与床同 id 且不再被引用的 zone；对齐 / 等距 / 复制按钮只在多选卡里，单选没有入口。
