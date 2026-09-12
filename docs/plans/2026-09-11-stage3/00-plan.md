# 阶段 3（2026-09-11）：单文档自动保存 · 骨架乔木 · 草坪曝光 · 无 key 贴图

用户在阶段 2 收尾时点了三件事，外加一个问题：

1. 布局与设计合并为单文档并加自动保存；
2. 乔木用 glTF 资产替换程序化模型；
3. 草坪色偏淡、曝光再微调；
4. 「接入花叶贴图」没有 API key，要一个 workaround。

做完后测试，测试通过后 push 到 remote。本目录：`00-plan.md`（本文，范围与裁决）、`03-texture-workaround.md`（第 4 项）、
`tree-skeleton/`（第 2 项的做法、参数与截图）、`textures/`（第 4 项的样张）。结果汇总在 `docs/ITERATION-REPORT.md` 顶部「阶段 3」。

## 裁决

### 1. 单文档 + 自动保存

- **数据**：`DesignState.layout`（Go `*GardenTemplate`，`omitempty`）是设计自带的布局。服务端在创建设计时把所解析的模板
  拷进去（`Builtin=false`，`templateId` 只做来源记录），保存 / 评估时校验（`spatial.ValidateTemplate`），评估 / brief /
  清单 / 版本快照全部走 `templateFor(state)` → 有 `layout` 用 `layout`。旧设计没有 `layout` 时照旧按 `templateId` 查目录，
  前端打开时把目录模板拷成私有布局，第一次真正编辑后随设计一起写回。
- **前端**：`doc = { state }`，`state.layout` 取代 `templateDraft`/`layoutDirty`；`selectTemplate = state.layout || 目录模板`；
  `editTemplateCommand` 把改动写回 `state.layout`。植物与布局同一条历史（撤销跨两者）、同一次保存。
- **自动保存**：`useDesignEditor` 在文档变化后 800 ms 写回（拖拽 / 连续键入只重排计时器），进行中的写回未结束时排队一次；
  失败按 3 s / 8 s / 20 s 退避重试并在顶栏显示；切换 / 新建 / 删除设计与保存版本前 `flushSave`；页面隐藏 / 关闭用
  `fetch keepalive` 发最后一次。顶栏徽标 `已自动保存 HH:MM / 有改动，稍后自动保存 / 保存中… / 保存失败，将自动重试`，
  「保存设计」与 ⌘S 立即写回。「保存布局」按钮、"未保存布局"提示、内置模板另存副本流程全部删除；模板目录只剩"新建设计时的起点"。
- **不做**：另存为模板（`POST /api/templates` 仍在，UI 入口本轮不加）；多端并发编辑的冲突合并（单用户本地工具）。

### 2. 乔木：CC0 扫描件的骨架 + 本项目的叶卡

- 调研：Poly Haven 的乔木扫描件（`tree_small_02`、`island_tree_02` 等）每棵 70–470 万三角、40–500 MB，叶片是逐片建模，
  直接用超预算 20 倍；Kenney / Quaternius 一类 CC0 低模树又比现在的画笔卡更"抽象"。poly.pizza 要 key、Sketchfab 要登录。
- **裁决**：只取扫描件的**树干 + 分枝网格**（meshopt simplify 到 6k + 14k 三角，diffuse × AO 烘成 512 贴图）和**叶位点云**
  （叶片网格做连通分量 → 质心 / 法线 / 尺寸 → 分层抽样 3000 个，存成 glTF POINTS 原语 `leaf_sites`），归一化到高 1 m，
  打成 ≤ 3 MB 的 `.glb`。运行时 `skeletonParts` 把配方的叶卡 / 花卡落在这些叶位上（数量 / 尺寸 / 画笔 / 风摆 / LOD 沿用配方），
  树干走实例化模型部件。物种身份仍由配方决定（槭树掌状红叶、桂花密冠金花、紫薇粉色圆锥花序、玉兰白杯花），
  真实分枝结构来自扫描件。两份骨架：`tree-upright`（← Tree Small 02，桂花 / 紫薇 / 玉兰 / 类型缺省）、
  `tree-spreading`（← Island Tree 02，鸡爪槭 / `tree:layered` / 场地既有乔木）。
- 原始扫描件不入库（记 URL / md5），产物入库；未加载完成前程序化树做 Suspense fallback，加载后只剩骨架版本（不叠影）。

### 3. 草坪 / 曝光

- 草坪 `#91aa68 → #78984d`、台地面 `#a3b578 → #8aa25c`、草坪表面 `#9cb86f → #80a055`；环绕曝光 `0.8 → 0.74`，平面模式不变。
- 验证脚本不写死草坪色（平移跟随 / 纸底对比都是相对采样）；单测改锁新值。

### 4. 贴图无 key 的替代路径

见 `03-texture-workaround.md`：覆盖目录接缝（`src/assets/plants/textures/<painter>[.tint].png`）+ 四条零费用来源
（无 key 在线 Pollinations / 本地 SD / 网页版手动出图 / CC0 照片），`scripts/gen-plant-textures.mjs` 一条命令生成并抠图。

## 执行方式

主会话直接实现 1 / 3 / 4，第 2 项交给一个 worktree 子 agent（文件不重叠：`scene/plants/*`、`scripts/extract-*`、
`src/assets/plants/*`），最后合并、跑全部验证脚本、截图复审、写报告、push。验证用独立端口（vite 5175 → API 8793，
`.claude/launch.json` 的 `garden-verify`）与 scratch DB，不碰用户正在跑的 5173 / 8791 与 `data/garden.db`；
自动保存会把每个脚本的改动持久化，所以每个验证脚本前重建一次 scratch DB（`dist/verify/stage3/run-suite.sh`）。
