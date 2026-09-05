# 项目架构（花境设计工作台）

> 本文档描述当前代码库的整体架构，作为后续迭代的基础。最近一次大迭代内容见 [docs/ITERATION-REPORT.md](ITERATION-REPORT.md)（2026-09-03：路线 C 阶段 1 —— 地形射线拖拽、撤销/重做、正交平面模式）；它的执行计划与三份设计见 [docs/plans/2026-09-03-stage1/](plans/2026-09-03-stage1/00-plan.md)，动机见 [docs/UX-AUDIT-2026-09-01.md](UX-AUDIT-2026-09-01.md)。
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

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Go（标准库 `net/http`，无框架），SQLite（`modernc.org/sqlite`，纯 Go 驱动） |
| 前端 | React 19 + Vite 7，three.js 0.185 / @react-three/fiber 9 / drei 10（3D 与正交平面模式），zustand 5（编辑器 store 与交互 store，`zustand/vanilla`），lucide-react 图标，全中文界面 |
| 图像生成 | Gemini `gemini-3.1-flash-image` / OpenAI `gpt-image-2`（img2img，环境变量 key 启用），mock 占位图兜底 |
| 测试 | Go `testing`；Vitest + Testing Library（jsdom，Canvas 用桩）；Playwright 脚本（`scripts/*.mjs`：冒烟、平面模式验收、拖拽落点探测、截图自审） |

前端开发时 Vite 把 `/api` 代理到 Go 服务 `127.0.0.1:8791`。

## 3. 目录结构

```
cmd/server/main.go        # 入口：SQLite（GARDEN_DB_PATH，默认 data/garden.db）+ HTTP（GARDEN_API_ADDR，默认 :8791）
internal/
  domain/    types.go     # 领域类型 + CustomPlant.Profile() + MergedProfiles()（目录+自定义合并）
  catalog/   catalog.go    # 46 种内置植物档案（中文名+拉丁名+完整习性+人民币成本）+ 内置后院模板
  spatial/   spatial.go    # 坐标 → 禁植区 / 表面 / 分区解析（矩形 / 圆形 / 多边形，Go 与前端同一套点在多边形内判定）+ 模板校验
  rules/     rules.go      # 属性驱动规则引擎：有序量表邻接兼容 + 空间冲突 + 6 项分类得分
  prompts/   prompts.go    # 结构化 brief + 确定性英文图像 prompt（自定义模板用通用地形描述）
  planting/  pack.go       # 种植清单（含自定义植物，成本/间距/备注）
  imagegen/  imagegen.go   # Provider 注册表：gemini / openai / mock（img2img，base PNG 可选）
  store/     store.go      # SQLite：designs / design_versions / image_validations / garden_templates
  api/       router.go     # 路由 + handler；启动时播种内置模板；模板按 state.templateId 解析
src/
  app/apiClient.js        # fetch 封装（含 FormData 上传）
  styles.css              # 设计令牌 + 面板样式；顶部 @import 四个阶段 1 分层样式文件
  styles/                 # interaction.css（拖拽态/触摸）editor.css（撤销重做按钮、快捷键说明）
                          # plan-layout.css（平面模式面板布局、停靠选中卡、视角工具条）palette.css（库按钮拖拽把手、拖入高亮）
                          # 阶段 2A：plan-symbols.css（平面标签）handles.css（手柄层）snapping.css（吸附开关、尺寸标注）polygon.css（绘制按钮、顶点行）
  features/design-workbench/
    Workbench.jsx         # 容器：useDesignEditor(api) + 面板开合 / 视角 / 快捷键接线 + JSX 布局（SEAM:* 注释标出阶段 1 的接缝）
    GardenScene.jsx       # <section data-view data-dragging data-camera data-scene-signature> + Canvas + 视角工具条 + 从库拖入区
    VersionReview.jsx     # 效果图生成（provider 选择 + 截图底图）、上传、评审、画廊
    PlantingPack.jsx      # 种植清单（人民币）
    geometry.js           # 模板驱动几何纯函数：边界、groundYAt / surfaceYAt（含床板厚度）、structureBaseY、环形布点、
                          # nextDropPoint / nextTemplateDropPoint（螺旋找空位）、clamp、roundTo、findTemplateItem、状态归一化；
                          # 阶段 2A：多边形（areaPoints / areaContains / polygonProblem / normalizePolygonArea 唯一写入者 / 插删点）、
                          # 表面常量（SURFACE_KINDS / SURFACE_Y）、areaTopY、rotatedRectCorners（旋转结构足迹，符号 / 吸附共用）
    labels.js  fixtures.js  foliage.js  fields.jsx   # 中文标签 / 测试夹具 / 程序化植被贴图与材质缓存 / 数字与高度步进控件
    store/                # 状态层（zustand vanilla，每个 Workbench 实例一份）
      history.js          #   纯函数撤销内核：record / undo / redo、批次 begin / end / cancel、合并键滑动窗口（500ms）、上限 100
      commands.js         #   纯命令 (doc, ctx, …) → doc'：植物 / 模板项的增删改移、默认落点、选择集校正；没有变化返回原 doc
      editorStore.js      #   createEditorStore：doc{state, templateDraft, layoutDirty} + history + selection + editTarget + catalog
      selectors.js        #   派生读取（当前模板、plantsById 合并缓存、canUndo / undoLabel…）
      useDesignEditor.js  #   门面：服务端生命周期（设计 / 模板 / 版本 / 评估防抖）、attach 模式、拖拽批次回调、保存布局后清历史
      EditorStoreProvider.jsx  # context 提供 store 实例（选中卡直接取 sealHistory / renameArea）
    interaction/          # 交互层：指针 → 世界坐标 → 命令
      dom.js              #   isTypingTarget（无依赖：快捷键与绘制工具的键盘监听共用）
      pointerToGround.js  #   groundHitAlongRay：射线 ∩ {0} ∪ 台地标高平面，台地侧壁 slab 兜底（纯函数，jsdom 可测）
      cameraRay.js        #   clientX/Y → NDC → 当前相机射线 / 地面点（按下、移动、HTML5 drop 同一路径）
      dragMath.js         #   拖拽目标中心、基座高度、抓取偏移
      useDragTool.js      #   拖拽工具：r3f 按下进入，window 级 move / up / cancel / blur / Esc 接管，rAF 节流，同步禁用 OrbitControls；
                          #   pointer / attach 两种模式；>3px 拖拽或落下后的 click 不算"点空"；阶段 2A 加 handle（缩放 / 旋转）与
                          #   vertex（多边形顶点，插入 + 拖动一条历史）目标、修饰键快照（Alt 反转吸附）、snapper 接缝、绘制守卫
      handleMath.js       #   缩放 / 旋转手柄的纯数学：局部坐标系、按下快照、对边固定的补丁、手柄水平面求交、光标
      snapping.js         #   吸附：0.1m 网格 + 其他项的边 / 中心线 + 花园边界（吸边不吸中心、边优先于网格、每轴一条引导线）；
                          #   createSnapper 是 useDragTool 的 snapper 接缝（move / edge / size / angle / end）
      usePolygonDraw.js   #   多边形绘制工具：window 级监听（OrbitControls 保持可用）、≤3px 点击落顶点（吸 0.1 网格）、
                          #   靠近首顶点 / Enter 闭合、Esc 取消、⌫ 退一步；会话写 interactionStore.draw
      interactionStore.js #   zustand vanilla：drag / hover / ghost / planStyle / snap / guides / draw（放在 React 之外，原生监听器同步读取）
      cursor.js           #   分层光标 drag > tool > ghost > hover（tool = 绘制中的十字），清空时写 ""（交给 CSS）
      storage.testkit.js  #   测试用的内存 localStorage（吸附偏好）
      HitProxy.jsx        #   不可见圆柱命中代理（共享几何按株缩放）+ 悬停白色地环 / 白色足迹
      GhostProxy.jsx      #   从库拖入时跟随指针的幽灵代理体（圆盘 + 圆柱 / 盒子）
      paletteDrag.js      #   HTML5 DnD：库按钮 <span draggable> 的 payload 编解码、画布拖入区（MIME 门控、rAF 节流幽灵落点）
      CameraBridge.jsx  sceneApi.js  frame.js   # 相机桥 get()（正交切换后取到新相机）/ 场景 API（dev 下 window.__garden）/ rAF 小工具
    scene/                # 渲染层（Canvas 内）
      GardenWorld.jsx     #   组合根：CameraBridge + Environment + Terrain（含 PolygonHandles / DrawPreview）+ Structures + Planting
                          #   + TransformHandles + SnapGuides + DragDimensions + GhostProxy + CameraRig + PlanSymbols（plan 模式）
      cameras.jsx         #   cameraPresetsFor、planFit（按自由矩形拟合）、CameraRig（正交相机 + 同一个 OrbitControls 两套映射）、cameraSnapshot
      Environment.jsx     #   背景 / 雾 / Sky / 灯光；plan 模式换"纸面"环境 + PlanGrid（0.5m 细格 / 5m 主格，草坪与台地顶面各一层）
      Terrain.jsx  Structures.jsx  Planting.jsx  markers.jsx   # 数据驱动地形（矩形 / 圆形 / 多边形床、表面、禁植区）/ 硬景观 / 种植
                          #   （造型体 + 命中代理，foliageVisible 开关）/ 选中足迹、多边形描线（软渲染退化 lineLoop）与冲突标记
      surfaceMaterials.js #   表面（小径 / 铺装 / 砾石 / 草坪 / 木平台）的底色与程序化贴图（按种类缓存）
      PolygonHandles.jsx  DrawPreview.jsx   # 选中多边形的顶点 / 边中点手柄；绘制预览（折线、橡皮筋、闭合虚线、压暗描边 + 半透明填充）
      TransformHandles.jsx  SnapGuides.jsx  DragDimensions.jsx   # 像素大小恒定的缩放 / 旋转手柄；红色吸附引导线；拖动时的尺寸标注
      SceneToolbar.jsx    #   视角工具条（环绕 / 正面 / 平面 / 适应 / 重置）+ 相机操作提示行（attach / 绘制期间换提示）+「吸附」「平面符号」开关
      PlanSymbols.jsx  PlanLabel.jsx  planSymbols.js   # 平面符号：冠幅圆（两个 InstancedMesh）、模板项描边（drei Line）、名称标签（drei Html，
                          #   缩放阈值过滤、≤ 30 条预算、相撞往下错行）；纯函数在 planSymbols.js，叶子按值记忆化
      plants/GardenPlant.jsx  forms.jsx  FoliageCards.jsx   # form 分派器 + 16 个造型器（不挂任何指针事件）+ 交叉叶卡
    panels/               # PlantPanel（植物库，拖拽源）BuildPanel（结构库，拖拽源）ScorePanel VersionPanel DesignBar HistoryControls ShortcutLegend
    cards/SelectionCard.jsx   # 选中上下文卡（左栏打开时停靠进左栏，收起时浮在左下）
    hooks/useEditorShortcuts.js   # window 级快捷键：⌘Z / ⇧⌘Z / ⌃Y、Delete、Esc、方向键、R、?；输入控件 / 输入法 / 拖拽中放行
    layout/useOverlayInsets.js    # ResizeObserver 量出左右面板 / 顶栏 / 模式切换条占掉的像素 → 平面模式按自由矩形拟合
scripts/                  # 本地启动脚本 + Playwright：verify-scene / closed-loop-smoke / verify-plan-mode / drag-accuracy-probe / stage1-shots
                          # 阶段 2A：verify-plan-editing（符号 / 手柄 / 吸附）/ verify-polygon（画小径 → 通行净空）/ stage2a-shots；
                          # 共用辅助在 scripts/lib/garden-verify.mjs（像素采样、拟合断言、探测）
docs/plans/2026-09-03-stage1/   # 阶段 1 执行计划（裁决与契约）与三份设计（交互层 / 状态层 / 平面模式+布局+拆分）
docs/plans/2026-09-04-stage2/   # 阶段 2 执行计划（裁决与契约）与三份设计（编辑器功能 / 多边形与表面 / 植物精细化）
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
| `GET/POST /api/templates`、`GET/PUT/DELETE /api/templates/{id}` | 模板 CRUD；内置模板只读（PUT/DELETE → 400） |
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

### 4.4 规则引擎（属性驱动）

- 逐株（specimen）经 `spatial.ResolvePosition` 反解落点：禁植区 → 硬警告（引用模板区域名）；无床 → 出床硬警告；有床 → 与床的 light/water/ph 比较。
- 兼容性 = **有序量表上相差 ≤1 档**（`lightScale` 等）；未知值不告警。光照不匹配是硬警告，水分/pH 是软建议。
- 成熟冠幅两两重叠 → 硬警告；常绿（`evergreen`）株数 <4、高维护占比 >1/3、观赏月份覆盖 <8 个月 → 软建议。
- 自定义植物经 `MergedProfiles` 合并后与目录植物同等对待。

## 5. 前端架构（游戏编辑器范式；2026-09-03 阶段 1 重做交互层）

### 5.1 布局与面板

- **满屏画布**：3D 场景铺满视口（`.studio-shell`），其余全部是浮动面板 —— 顶栏（设计管理 / 撤销 / 重做 / 快捷键说明 / 保存 / 评分丸 / 状态）、左侧抽屉（种植模式 = 植物库 + 已选植物，建造模式 = 建造面板，可收起）、右侧标签页（评分 / 版本 / 效果图 / 清单，点当前 tab 可收起）、选中上下文卡、右下视角工具条（环绕 / 正面 / 平面 / 适应花园 / 重置）+ 一行相机操作提示。
- **种植 / 建造 编辑目标二分**（画布顶部中央切换）：相机两种模式下都自由；种植模式只有植物可点选拖拽（单株直接拖，Shift+拖或整组选中后拖任一株 = 整组），建造模式只有结构 / 床位 / 禁植区 / 台地可编辑且植物不拦截点击。
- **选中上下文卡**（`SelectionCard`）：植物 → 数量 / 颜色 / 单株选择 / 方向微调 / 移除；结构 → 宽深高 / 台阶数 / 旋转；床位 → 尺寸 + 光照 / 水分 / pH；台地 → 范围 / 标高；均可删除。左栏打开时**停靠进左栏**（面板之后，最高 32vh，植物列表让位以保证搜索框与植物库可见），收起时浮在左下。
- **布局草稿与另存**：结构 / 地形 / 区域编辑先落在 `templateDraft`（不落库），顶栏出现「保存布局」；内置模板保存时自动另存为自定义副本并应用到当前设计，自定义模板原地更新。未保存期间顶部有提示（评分仍基于已保存布局）。保存布局后撤销历史清空（旧条目持有旧 templateId，撤回去会再复制一份模板）。

### 5.2 状态层（`store/`）

- **文档 = 历史单元**：`doc = { state, templateDraft, layoutDirty }` 作为一个不可变整体入历史栈；`selection` / `editTarget` / `catalog` / `placement` 不入历史。每个 Workbench 实例一份 `zustand/vanilla` store（`EditorStoreProvider` 经 context 提供），动作名与参数与拆分前的 Workbench 函数一致（`updatePlant / movePlant / addPlant(profile, at?) / editTemplate / moveTemplateItem / …`），新增 `removeSpecimen / renameArea / deleteSelection / nudgeSelection / rotateSelection / undo / redo / beginBatch / endBatch / cancelBatch / loadDocument / replaceDocument`。
- **选择集形状**（阶段 2A）：`selection = { kind: "plant" | "structure" | "terrace" | "area" | "exclusion" | "surface", id, index?, vertexIndex? }`——`surface` 是第三个区域列表 `template.surfaces`（材质 path / paving / gravel / lawn / deck），`vertexIndex` 表示选中了多边形区域的某个顶点（Delete 删点、方向键微调该点）。多边形 `points` 是相对锚点的偏移，`geometry.normalizePolygonArea` 是唯一写入者（锚点 = 质心，0.01 取整），Go 只校验不改写。
- **阶段 2A 的接缝**：手柄缩放 / 旋转直接在拖拽批次内复用 `updateTemplateItem`（不加新命令，标签「调整X尺寸」/「旋转X」）；多边形工具走 `addSurface / addPolygonArea / updateAreaPoints / moveVertex / insertVertex / removeVertex / convertAreaToPolygon`（插入 + 拖动合成一条历史）；`moveVertex(…, { snap: false })` 供已经拿到最终坐标的调用方（拖拽吸附器、卡片 0.01 输入）跳过命令层的 0.1 网格；`renameArea(id, name, { kind })` 按种类找对象（旧自定义模板里禁植区与表面可能共用 `stair-path`，`resetTerrain` 会把与内置表面同 id 的禁植区去掉）；门面 `useDesignEditor` 保证同一时刻只有一个活的工具——库按钮 attach、拖入画布、种植 / 建造切换都先取消进行中的多边形绘制。
- **命令是纯函数** `(doc, ctx, …args) => doc'`（`commands.js`）；没有变化时返回原 `doc`，store 的 `commit` 因而不入栈、不置脏（无效的移动 / 步进不产生幻影撤销条目）。
- **三种合并成一条历史**（`history.js`）：批次（`beginBatch / endBatch(label) / cancelBatch`，拖拽期间每帧提交都不入栈，松手按批次起点记一条，取消回滚到起点）；合并键（同一字段 500ms 滑动窗口内连续键入只记第一条，输入框失焦 `sealHistory` 封口）；上限 100。
- **快捷键**（`hooks/useEditorShortcuts.js`，window 级）：⌘Z/⌃Z 撤销、⇧⌘Z/⌃Y/⌃⇧Z 重做、Delete/⌫ 删除选中（单株 → 删该株并 count−1；整组 → 删组；模板项 → 删项，床位级联 zone）、Esc（取消放置 → 关说明 → 取消选中）、方向键微调 0.1m（Shift 0.5m，↑=北=z−）、R/⇧R 结构 ±15°、? 切换说明。焦点在输入控件、输入法合成中、或 `interactionStore.drag` 非空（拖拽进行中，Esc 交给拖拽工具）时全部放行。
- `restoreVersion` 是一条可撤销的整体替换；`openDesign` / `saveLayout` 用 `loadDocument` 整体装载并清空历史。

### 5.3 交互层（`interaction/`）——指针 → 世界坐标 → 命令

- **地形射线取代虚拟平面**：`groundHitAlongRay(template, origin, direction, { excludeTerraceId, grabHeight, maxDistance })` 对 {0} ∪ 台地标高逐平面求交，只接受 `groundYAt(x, z) === 该标高` 的交点，台地竖直侧面用 slab 法兜底返回墙顶边缘点，取最近者。解析法、纯函数、jsdom 可测，正交射线零改动。拖台地时 `excludeTerraceId` 排除自身（杜绝反馈环）；无命中（射线朝天 / 近水平）时拖拽"粘住"上一有效点，不飞到边界。
- **抓取偏移**：按下时记录 `物体中心 − 命中点` 的水平偏移与 `grabHeight`（命中点离基座的高度）；求解时把整个地形抬高 `grabHeight` 再求交，所以抓花头拖动时花头（而不是根部）始终在指针下，跨台地高差也成立。
- **统一射线路径**：按下、移动、HTML5 drop 都走 `clientX/Y → NDC → 当前相机`（`cameraRay.js`，私有 Raycaster）；`CameraBridge.get()` 每次取 r3f 当前默认相机，切到正交相机后自动生效。
- **拖拽工具**（`useDragTool`）：r3f `onPointerDown` 进入，之后 window 级 `pointermove / pointerup / pointercancel / blur / Escape` 接管（指针可离开画布）；每帧最多一次求解与一次 setState（rAF 节流）；按下时**同步**置 `controls.enabled = false`（不依赖 React 重渲染），松手前先落地最后一帧。`onDragStart(target) / onDragEnd(target, { cancelled, mode })` 是与撤销层唯一的接缝。旧的 `DragPlane` / `useDragSession` 已删除。
- **命中代理与悬停**：每株一个 `visible={false}` 的共享圆柱命中体（three 0.185 Raycaster 与 r3f 9 事件系统都不过滤 visible），半径 = 冠幅/2（≥0.25m）、高 = 株高（≥0.4m）；16 个造型器与叶卡不再挂任何指针事件，透明矩形误选的根因随之消失。悬停：植株白色细地环，结构 / 床位 / 台地白色足迹描边，光标 `grab`；r3f 按距离派发 over 并 `stopPropagation`，重叠植株只高亮最近一株；拖拽期间忽略 over、触摸不做 hover。
- **从库入画布**两条路：① 点击库按钮 = **attach 模式**——先在 `nextDropPoint`（从默认落点螺旋找空位，新对象不叠在同一点）添加并选中，再吸附到指针上跟随，画布内点击落下、画布外按下原地落下、Esc 取消并连同刚添加的对象一起回滚；② **HTML5 拖拽**——`draggable` 放在按钮内的 `<span>`（Firefox 对 `<button>` 不触发 dragstart），画布 section 只对 `application/x-garden-palette` MIME 做 `preventDefault`，`GhostProxy` 订阅 `interactionStore.ghost` 显示落点幽灵，drop 时同一条射线路径确定落点。
- **光标约定**：分层 `drag > tool > ghost > hover`（tool = 多边形绘制的十字），全部清空时写空字符串 `""`（不是 `"auto"`），让 CSS（plan 模式的 `grab`）接管。
- **手柄 / 吸附 / 绘制**（阶段 2A）：手柄是 mesh（走 r3f raycast，`calculateScaleFactor` 每帧钉像素大小），指针与手柄所在水平面求交而不是地形求解，按下快照、对边固定、幂等；吸附经 `createSnapper` 接缝——吸边不吸中心、边吸附（0.15m 内，红色引导线，每轴一条）优先于 0.1m 网格、旋转结构只吸尺寸与中心、植株仅平面模式吸中心、Alt 临时反转（工具条「吸附」开关持久化到 localStorage）；吸到别的项的边后尺寸 / 坐标带上候选边的精度（平台西边 −1.125 → 宽 4.475），存储值不再取整，尺寸标注按需显示三 / 四位小数；多边形绘制是 window 级监听的会话（`interactionStore.draw`），绘制中 `beginDrag / beginAttach` 拒绝、画布点空不清选中、快捷键放行。
- **点空守卫**：拖动超过 3px 松手或 attach 落下后紧随的 click 不算"点空"；草坪底座用 click（带 delta 阈值 + 草坪必须是最近命中）而不是 pointerdown 清选中，平面模式平移 / 环绕模式旋转都不会丢选中。

### 5.4 平面模式与相机（`scene/cameras.jsx`、`layout/`）

- **俯视 = 正交平面模式**：`view === "top"` 时挂 `<OrthographicCamera makeDefault up=[0,0,-1]>`（屏幕上方 = 北，相机在 60m 高），卸载时 drei 自动恢复透视相机。**同一个 drei `<OrbitControls>`** 服务两种相机（默认相机一换 drei 就重建 controls），按视角切换 props：plan 模式左键平移、禁止旋转、无阻尼、滚轮朝指针缩放、`maxPolarAngle = π`（否则每帧被拉偏）、缩放范围 [fit×0.5, fit×6]；不用 `MapControls`。
- **按自由矩形拟合**：`useOverlayInsets` 用 ResizeObserver 量出左右面板 / 顶栏 / 模式切换条占掉的像素（侧栏只在明显伸到顶部浮层带以下 24px 时才算遮挡，底部固定 64px 留给工具条；「布局已修改」提示条不参与测量），`planFit()` 把花园（四周 1m 留白）居中拟合到剩下的自由矩形；自由矩形小于 240px 时忽略 insets 整幅拟合。正交相机下 1 世界米 = zoom 像素。
- **进入 plan 的联动**（`Workbench`）：右栏自动收起（离开时恢复）、左栏变窄（`min(300px, 24vw)`）、选中卡停靠进左栏、`<main>` 加 `plan-mode` class 与 `data-view`。`Environment` 在 plan 模式不挂雾与 Sky（正交下会被吞掉 / 露出盒底）、关阴影、铺 `PlanGrid`。
- **CameraRig 的稳定规则**（评审后定型）：拟合值只依赖花园尺寸、画布像素宽高与 insets 数值（不按 r3f `size` 对象引用记忆化，它每次 Canvas 渲染都换新对象）；透视预设 effect 绝不依赖拟合值（面板开合、状态栏变化都不能把用户转过的环绕视角拉回预设），正交拟合只在视角切换、拟合值变化与「适应花园」（`fitToken`）时重新施加；**拖拽期间冻结拟合**（中途面板开合 / resize 只在松手后生效，否则被拖对象会跳）。「重置视角」总是回到环绕视角并重新施加预设。相机快照经 `onCameraChange` 直写 `section[data-camera]`（不走 React state）。
- `PlanSymbols`（只在 plan 模式挂载）：每株一个冠幅圆（两个 InstancedMesh，`depthTest:false`）、模板项描边（drei `Line`，禁植区虚线，现有乔木按冠幅画圆）、名称标签（drei `Html`，`pointer-events:none`，`zIndexRange=[12,1]` 压在面板之下；植物标签 ≥ 40 px/m、模板项标签 ≥ 24 px/m 才显示，总数 ≤ 30，相撞的往下错行）；「平面符号」开关隐藏叶片与树冠只留符号。

### 5.5 坐标语义集中在 `geometry.js`

所有函数以 template 为第一参数；`groundYAt(template, x, z)` 由 terraces 数据计算（无模板特例）；`surfaceYAt` 在其上加种植床板厚度（0.09m，床板以床心地面为准），植株基座、命中代理、悬停 / 选中环、幽灵都站在板面上；`structureBaseY` 决定结构基座（台阶以南缘落地）；`nextDropPoint / nextTemplateDropPoint` 螺旋找空位；模板项可越界 0.2m（墙与栅栏贴边界）；`withNormalizedState` 在加载 / 恢复版本时归一化坐标并迁移遗留自定义植物。

### 5.6 渲染

3D 植物渲染以 `plantsById`（目录 + 自定义档案合并，selector 单槽缓存）驱动：`form` 花型决定轮廓（`GardenPlant` 分派到 16 个程序化造型器），成熟株高 / 冠幅决定尺度，株序号提供确定性抖动；常绿锥体带实心内核以便正交俯视有足迹。规则冲突株（`hardWarnings.relatedSpecimenIds`）头顶渲染红色菱形标记。`PlantCluster` 为 `React.memo`，拖拽时只有被移动的植物组重渲染；幽灵 / 悬停只重渲染订阅了交互 store 的小组件。实时评估：state 变化 180ms 防抖调 `POST /api/evaluate`。

### 5.7 视觉体系

`styles.css` 顶部为设计令牌（色板 / 圆角 / 阴影 / 焦点环），浮动面板统一半透明白 + 大圆角 + 中阴影；阶段 1 四个功能层各占一个样式文件（`styles/interaction.css`、`editor.css`、`plan-layout.css`、`palette.css`），由 `styles.css` 顶部 `@import`。

## 6. 测试与验证

| 层 | 命令 | 说明 |
|---|---|---|
| Go 单测 | `go test ./...` | 各包 + 模板 CRUD / 渲染 / 上传 / 删除端点（`GOTOOLCHAIN=local`） |
| 前端测试 | `npm test` | 33 个文件 / 343 用例：撤销内核与命令（history / commands / editorStore 含多边形 / useDesignEditor）、交互层纯函数与工具（pointerToGround / dragMath / handleMath / snapping / useDragTool / usePolygonDraw / paletteDrag / cursor / interactionStore）、场景组件（Terrain / PlanSymbols / TransformHandles / SnapGuides / DragDimensions / SceneToolbar）、相机与拟合（cameras / CameraRig）、浮层插入量与平面布局（useOverlayInsets / planLayout）、快捷键、Workbench 交互与撤销场景、几何（含多边形）、VersionReview、PlantingPack。测试模式下 Canvas 是桩（`.scene-test-canvas`），WebGL 行为靠 Playwright |
| 构建 | `npm run build` | vite 默认清空 `dist/`；若把验证产物放在 `dist/verify`，请用 `npm run build -- --no-emptyOutDir` |
| 浏览器冒烟 | `npm run verify:scene`、`npm run verify:closed-loop` | 需先起 API + Vite；闭环含 mock 效果图生成、无模式植物编辑与布局另存 |
| 平面模式验收 | `npm run verify:plan` | 正交相机、整园落在自由矩形内（矩形内不是纸底色 / 外是纸底色、常绿灌木有足迹）、左键拖空白是平移且选中不丢、滚轮缩放夹在 [fit×0.5, fit×6]、「适应花园」回到 fit、切回环绕后旋转恢复且切页签 / 收起左栏不改相机 |
| 拖拽落点探测 | `npm run probe:drag` | `scripts/drag-accuracy-probe.mjs`：C / T1（跨台地高差）松手后指针下必须是同一对象，E（抓花头顶部平移 150px）+ 撤销回到初始签名，F / G（环绕 / 平面模式拖台地 30 步）落点单调、G 的 zoom 全程不变；`PROBE_OUT` 指定截图目录，不满足则非零退出 |
| 平面编辑验收 | `npm run verify:plan-edit` | `scripts/verify-plan-editing.mjs`：平面标签可见且不拦截指针、「平面符号」开关；东边手柄 Alt 拖 1m → 宽 4.4 / 西边不动 / 一条历史，吸附开启时吸到平台西边 −1.125 → 宽 4.475 + 引导线；旋转 90° / Alt 自由角；移动吸网格 / 吸边引导线 / 尺寸标注 / Alt 不吸 |
| 多边形验收 | `npm run verify:polygon` | `scripts/verify-polygon.mjs`：画小径（四点吸 0.1 网格 + 标签 + 选中卡「顶点 4 个」）、拖顶点 + ⌃Z 逐字复原、保存布局后山茶落在小径上触发「通行净空」硬警告（写 scratch DB） |
| 截图自审 | `npm run verify:shots`、`npm run verify:shots-2a` | `scripts/stage1-shots.mjs` / `scripts/stage2a-shots.mjs`：环绕 / 平面 / 悬停 / attach / 幽灵 / 撤销重做 / 快捷键说明 / 停靠与浮动选中卡；阶段 2A 的符号与标签、手柄、吸附标注、绘制、表面卡、建造面板、工具条开关，输出到 `SHOTS_OUT`，人工查看（无叠影、入口 3 秒可见） |

Playwright 的抓手：`section.scene-panel` 上的 `data-scene-signature`（植物 / 结构 / 区域坐标签名；区域段末尾追加 `:shape:surface:points`，`surfaces` 作为第四段）、`data-view`、`data-dragging`、`data-camera`（相机快照 JSON），`.status-pill` 文案，`.scene-view-hint` 提示行，`.plan-label` / `.drag-dimension`，`document.body.style.cursor`，dev 模式下的 `window.__garden`（`groundHitFromClient` / `beginAttach` / `beginDraw` / `interactionStore`，含 `guides` / `draw`）。跑浏览器脚本时用独立数据库（`GARDEN_DB_PATH=<scratch>/garden-verify.db`），closed-loop 会写库。

一键启动：`./scripts/local-test-macos.sh` / Windows PowerShell 脚本。图像服务：启动后端前设置 `GEMINI_API_KEY` 或 `OPENAI_API_KEY`。

## 7. 关键设计约定（迭代时保持）

1. **版本不可变**（唯一例外 prompt 回填）；对比、brief、清单基于版本快照。
2. **坐标即事实**：新规则一律从 specimen 坐标反解位置，`zoneId` 只是历史偏好字段。
3. **纯函数领域层**：rules / prompts / planting 不碰 IO；新规则附带 related IDs，前端聚焦自动生效。
4. **规则数据驱动**：任何植物 / 模板相关判断走档案属性与模板几何，不得写死具体植物 ID 或分区 ID。
5. **内置模板只读**：代码是内置模板的唯一事实源（启动 UPSERT）；用户改动一律走"另存为自定义模板"。
6. **前后端枚举同步**：习性枚举、verdict/tags 白名单在 `domain`/`api` 与 `labels.js` 双侧维护。
7. **一次交互一条历史**：拖拽 / attach 放置走批次，连续键入走合并键，命令没有变化必须返回原 `doc`；新的编辑动作一律进 `commands.js` 而不是直接 `setState`。
8. **场景内只有代理体接指针事件**：植株命中走 `SpecimenHitProxy`，结构走定位 group，地形走 Terrain 的 mesh；造型器 / 叶卡 / 网格 / 幽灵不挂 handler。指针 → 世界坐标只走 `cameraRay.js` 一条路径。
9. **相机不被 UI 状态牵动**：拟合与预设按数值记忆化，拖拽期间冻结；任何会改变 insets 的新浮层要么进 `useOverlayInsets` 的测量列表，要么像脏提示条一样落在留白里。
10. **aria-label 与 data-* 抓手冻结**：环绕视角 / 正面视角 / 俯视视角 / 重置视角 / 适应花园 / 种植模式 / 建造模式 / 添加X / 选择X / 整组向东移动 / 保存布局 / 保存版本 / 撤销 / 重做 / 快捷键 等被测试与脚本使用的标签，以及 `data-scene-signature / data-view / data-dragging / data-camera`，改文案不改标签。
11. **光标清空写 `""`**，让 CSS 接管；样式按功能层分文件。
12. **换新机制必删旧机制**：拆分后不留死代码（`DragPlane`、`useDragSession`、重复的 `findItem` 已删）；`SEAM:*` 注释标出容器组件里的接缝，新功能优先在接缝处接线而不是改容器内部。

## 8. 已知局限

真实图像 API 未实测（无 key）；效果图为氛围级而非逐株精确；自定义地形仅平地矩形台地；模板删除会让旧设计静默回退内置模板；渲染同步阻塞；`fixtures.js` 与后端默认状态双份维护；ID 时间戳（同一毫秒内连续添加结构会撞 id）；上传目录无清理；植物数据为策展估值。

阶段 1 遗留（详见迭代报告「遗留」一节）：抓取点悬空在台地边缘外的植株拖拽会有几像素漂移；布局与设计仍是两套保存、无自动保存；同一物种只能有一组（2B）；plan 模式截图仍是平面视角。阶段 2A 已知局限：标签去重叠按拟合缩放的固定米制尺寸估算，深度缩放后可能多错几行；多边形顶点按 0.01 存储，吸到 −1.125 这类候选边时落在 −1.12 / −1.13；现有乔木仍用叶卡树冠（2C 换程序化配方）。
