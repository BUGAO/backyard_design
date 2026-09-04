# 项目架构（花境设计工作台）

> 本文档描述当前代码库的整体架构，作为后续迭代的基础。最近一次大迭代内容见 [docs/ITERATION-REPORT.md](ITERATION-REPORT.md)（2026-07-25：自由 DIY 模板、46 种植物库、AI 效果图、中文化）。
> 最初的产品 spec 见 [docs/superpowers/specs/2026-07-09-fixed-backyard-closed-loop-design.md](superpowers/specs/2026-07-09-fixed-backyard-closed-loop-design.md)。

## 1. 项目定位

面向园艺爱好者的本地优先（local-first）**花境设计工具**：自由 DIY 花园布局与植物搭配，实时获得基于植物习性的规则反馈，通过 AI 生成效果图直观预览设计，并以不可变版本持续迭代。核心闭环：

```
满屏 3D 画布内直接编辑一切（地形台地/硬景观结构/床位/禁植区/植物，无模式交互）
→ 实时规则评估（习性/空间约束，冲突株场景内标红） → 保存不可变版本
→ AI 生成效果图（3D 截图 img2img）/ 手动 ChatGPT 流程
→ 评审效果图（结论+差异标签） → 版本对比 → 导出种植清单
```

> 2026-08-13 大迭代：借鉴游戏"自建家园"范式重做交互 —— 画布铺满视口、
> 拖对象即移动/拖空白即转视角（删除了编辑模式开关）、硬景观（挡土墙/台阶/
> 围栏/平台/现有乔木）与台地全部参数化进模板数据、2D 布局编辑器并入俯视角
> （TemplateEditor 已删除）。

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Go（标准库 `net/http`，无框架），SQLite（`modernc.org/sqlite`，纯 Go 驱动） |
| 前端 | React 19 + Vite 7，three.js / @react-three/fiber / drei（3D），SVG（2D 布局编辑器），全中文界面 |
| 图像生成 | Gemini `gemini-3.1-flash-image` / OpenAI `gpt-image-2`（img2img，环境变量 key 启用），mock 占位图兜底 |
| 测试 | Go `testing`；Vitest + Testing Library；Playwright 冒烟脚本（`scripts/*.mjs`） |

前端开发时 Vite 把 `/api` 代理到 Go 服务 `127.0.0.1:8791`。

## 3. 目录结构

```
cmd/server/main.go        # 入口：SQLite（GARDEN_DB_PATH，默认 data/garden.db）+ HTTP（GARDEN_API_ADDR，默认 :8791）
internal/
  domain/    types.go     # 领域类型 + CustomPlant.Profile() + MergedProfiles()（目录+自定义合并）
  catalog/   catalog.go    # 46 种内置植物档案（中文名+拉丁名+完整习性+人民币成本）+ 内置后院模板
  spatial/   spatial.go    # 坐标 → 分区/禁植区解析（矩形/圆形）
  rules/     rules.go      # 属性驱动规则引擎：有序量表邻接兼容 + 空间冲突 + 6 项分类得分
  prompts/   prompts.go    # 结构化 brief + 确定性英文图像 prompt（自定义模板用通用地形描述）
  planting/  pack.go       # 种植清单（含自定义植物，成本/间距/备注）
  imagegen/  imagegen.go   # Provider 注册表：gemini / openai / mock（img2img，base PNG 可选）
  store/     store.go      # SQLite：designs / design_versions / image_validations / garden_templates
  api/       router.go     # 路由 + handler；启动时播种内置模板；模板按 state.templateId 解析
src/
  app/apiClient.js        # fetch 封装（含 FormData 上传）
  features/design-workbench/
    Workbench.jsx         # 顶层容器：满屏画布 + 浮动面板（左植物抽屉/右标签页/选中上下文卡/顶栏），布局草稿与另存逻辑
    GardenScene.jsx       # 3D 场景：数据驱动地形与硬景观（terraces/structures 参数化渲染）、无模式指针交互、按档案类型渲染植物、截图导出
    VersionReview.jsx     # 效果图生成（provider 选择 + 截图底图）、上传、评审、画廊
    PlantingPack.jsx      # 种植清单（人民币）
    geometry.js           # 模板驱动几何纯函数（边界/台地地面高度/结构基座/环形布点/状态归一化）
    labels.js             # 枚举 → 中文标签（含结构种类）
    fixtures.js           # 测试用默认状态与内置模板夹具（与后端 catalog 对应，人工同步）
scripts/                  # 本地启动脚本 + Playwright 冒烟（verify:scene / verify:closed-loop）
```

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

## 5. 前端架构（游戏编辑器范式，2026-08-13 重做）

- **满屏画布**：3D 场景铺满视口（`.studio-shell`），其余全部是浮动面板 —— 顶栏（设计管理/保存/评分丸/状态）、左侧植物抽屉（可收起）、右侧标签页（评分/布局/版本/效果图/清单，点当前 tab 可收起）、左下选中上下文卡、右下视角切换（环绕/正面/俯视）。
- **种植 / 建造 编辑目标二分**（2026-08-14，画布顶部中央切换）：相机两种模式下都自由（空白处拖拽=转视角、滚轮缩放、拖拽期间相机暂停）；种植模式只有植物可点选拖拽（单株直接拖、Shift+拖整组），建造模式只有结构/床位/禁植区/台地可编辑且植物不拦截点击。建造模式左侧抽屉为建造面板（结构库/种植区域/尺寸/恢复默认后院地形/保存布局）。俯视视角即原 2D 布局编辑器（TemplateEditor 已删除）。
- **选中上下文卡**（`SelectionCard`）：选中植物→数量/颜色/单株选择/方向微调/移除；选中结构→宽深高/台阶数/旋转数字输入；选中床位→尺寸 + 光照/水分/pH 分区属性；选中台地→范围/标高；均可删除。
- **布局草稿与另存**：结构/地形/区域编辑先落在 `templateDraft`（不落库），顶栏出现「保存布局」；内置模板保存时自动另存为自定义副本并应用到当前设计（服务端内置模板只读），自定义模板原地更新。未保存期间顶部有提示（评分仍基于已保存布局）。
- **坐标语义集中在 `geometry.js`**：所有函数以 template 为第一参数；`groundYAt(template, x, z)` 由 terraces 数据计算（无模板特例）；`structureBaseY` 决定结构基座（台阶以南缘落地）。`withNormalizedState` 在加载/恢复版本时归一化坐标并迁移遗留自定义植物。
- 3D 植物渲染以 `plantsById`（目录 + 自定义档案合并）驱动：**`form` 花型决定轮廓**（12 种程序化造型器，见 `GardenPlant` 分派），成熟株高/冠幅决定尺度，株序号提供确定性抖动。规则冲突株（hardWarnings.relatedSpecimenIds）头顶渲染红色菱形标记。
- 实时评估：state 变化 180ms 防抖调 `POST /api/evaluate`。
- 视觉体系：`styles.css` 顶部为设计令牌（色板/圆角/阴影/焦点环），浮动面板统一半透明白 + 大圆角 + 中阴影。

## 6. 测试与验证

| 层 | 命令 | 说明 |
|---|---|---|
| Go 单测 | `go test ./...` | 各包 + 模板 CRUD/渲染/上传/删除端点 |
| 前端测试 | `npm test` | 22 用例（Workbench 交互与布局编辑/几何/VersionReview/PlantingPack） |
| 构建 | `npm run build` | |
| 浏览器冒烟 | `npm run verify:scene`、`npm run verify:closed-loop` | 需先起 API + Vite；闭环含 mock 效果图生成 |

一键启动：`./scripts/local-test-macos.sh` / Windows PowerShell 脚本。图像服务：启动后端前设置 `GEMINI_API_KEY` 或 `OPENAI_API_KEY`。

## 7. 关键设计约定（迭代时保持）

1. **版本不可变**（唯一例外 prompt 回填）；对比、brief、清单基于版本快照。
2. **坐标即事实**：新规则一律从 specimen 坐标反解位置，`zoneId` 只是历史偏好字段。
3. **纯函数领域层**：rules / prompts / planting 不碰 IO；新规则附带 related IDs，前端聚焦自动生效。
4. **规则数据驱动**：任何植物/模板相关判断走档案属性与模板几何，不得写死具体植物 ID 或分区 ID。
5. **内置模板只读**：代码是内置模板的唯一事实源（启动 UPSERT）；用户改动一律走"另存为自定义模板"。
6. **前后端枚举同步**：习性枚举、verdict/tags 白名单在 `domain`/`api` 与 `labels.js` 双侧维护。

## 8. 已知局限（详见迭代报告第四节）

真实图像 API 未实测（无 key）；效果图为氛围级而非逐株精确；自定义地形仅平地矩形；模板删除会让旧设计静默回退内置模板；渲染同步阻塞；`fixtures.js` 与后端默认状态双份维护；ID 纳秒时间戳；上传目录无清理；植物数据为策展估值。
