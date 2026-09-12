# 迭代报告：阶段 3 —— 单文档自动保存 · 骨架乔木 · 草坪曝光 · 无 key 贴图（2026-09-11）

> 分支 `stage3/route-c`（从 `stage2/route-c` 9c6f5e9 开出，包含阶段 2 全部提交）。提交：`342ba31` 依赖 → `5e8674b` 单文档 + 自动保存 → `4b58441` 草坪 / 曝光 → `a31d4c9` 贴图覆盖目录 + 无 key 生成脚本 → `b518d33` ⌘S + 计划文档 → `1d21643` SQLite 单连接 → `da57783` / `7de86e2` / `845b138` 骨架乔木（worktree 子 agent，`e072971` 合并）→ 本报告。
> 用户在阶段 2 收尾时点了三件事（布局与设计合并为单文档并加自动保存；乔木用 glTF 资产替换程序化模型；草坪色偏淡、曝光再微调）并要求给「接入花叶贴图但没有 API key」想一个 workaround，做完后测试并 push。计划与裁决见 [docs/plans/2026-09-11-stage3/00-plan.md](plans/2026-09-11-stage3/00-plan.md)。
> 结论先行：四项全部落地。布局住进设计文档（`state.layout`），每次改动 0.8 s 后自动写回，「保存布局」按钮与"未保存布局"提示消失，植物与布局同一条历史、同一份版本快照；乔木换成从 Poly Haven CC0 扫描件提取的真实树干 / 分枝骨架，叶卡 / 花卡落在扫描件的真实叶位上（默认设计 135 draw call / 11.8 万三角 / 19 个 program，预算内）；草坪压深、环绕曝光 0.8 → 0.74；贴图无 key 的替代路径做成"覆盖目录 + 一条命令生成并抠图"，本机用 Pollinations 实测出图。`go test` 全绿、`npm test` 634 例、全部 Playwright 脚本通过。

## 本轮改动

| 项 | 做了什么 | 关键文件 |
|---|---|---|
| **1 单文档 + 自动保存** | Go：`DesignState.Layout *GardenTemplate`（`omitempty`），创建设计时把所解析的模板拷进去（`Builtin=false`），保存 / 评估校验 `ValidateTemplate`，评估 / brief / 清单 / 版本全走 `templateFor(state)`（有 layout 用 layout，旧设计仍按 templateId）。前端：`doc = { state }`，`selectTemplate = state.layout \|\| 目录模板`，`editTemplateCommand` 写回 `state.layout`，`templateDraft / layoutDirty` 删除；`useDesignEditor` 自动保存（800 ms 防抖、进行中排队一次、3 / 8 / 20 s 退避重试、切换 / 新建 / 删除设计与保存版本前 `flushSave`、页面隐藏 / 关闭 `fetch keepalive`）；顶栏 `SaveStateBadge`（`已自动保存 HH:MM` / `有改动，稍后自动保存` / `保存中…` / `保存失败，将自动重试：…`，`aria-label="保存状态"`、`data-status`），「保存设计」与 ⌘S（输入框里、拖拽中也拦截）立即写回；`BuildPanel` 去掉保存按钮与"内置模板另存副本"文案 | `internal/domain/types.go`、`internal/api/router.go`、`store/{selectors,commands,editorStore,history,useDesignEditor}.js`、`Workbench.jsx`、`panels/BuildPanel.jsx`、`hooks/useEditorShortcuts.js`、`app/apiClient.js`、`styles.css` |
| **2 骨架乔木** | `scripts/extract-tree-skeleton.mjs`：读 Poly Haven 多文件 glTF → 树干 / 分枝 `simplifyPrimitive`（meshopt）到 6k + 14k 三角、diffuse × AO 烘成 512² JPEG → 叶片网格并查集连通分量（3 万片）取质心 / 法线 / 尺寸，8×8×8 体素分层抽样 3000 个叶位写成 POINTS 原语 `leaf_sites` → 归一化（高 1 m、树干基部为原点）→ meshopt 压缩 `.glb`（362 / 401 KiB）。清单 `role: "skeleton"`（`resolveSkeleton`，`hasPlantModel` 只认整模）。运行时 `TreeSkeleton.jsx`（`useGLTF` + 按 scene 缓存 `skeletonDataFor`）+ 纯函数 `skeletonParts`（叶卡按种子从叶位抽 `recipe.leaf.cards` 个、法线朝向 + 外偏、花卡 surface / tips 取外壳叶位、树干 kind `model`、平面足迹卡按叶位包围盒），`PlantBodies.RecipeCluster` 在配方带 `skeleton` 时 `<Suspense fallback={程序化}><SkeletonCluster/>`。配方：桂花 / 紫薇 / 玉兰 / `tree:*` 缺省 → `tree-upright`（Tree Small 02），鸡爪槭 / `tree:layered` → `tree-spreading`（Island Tree 02）；既有李子树与自定义乔木经 `recipeFor` 自动受益 | `scripts/extract-tree-skeleton.mjs`、`scripts/tree-skeleton-shots.mjs`、`src/assets/plants/{manifest.json,CREDITS.md,models/tree-*.glb}`、`scene/plants/{TreeSkeleton.jsx,skeletonParts.js,modelManifest.js,PlantBodies.jsx,recipes/*}`、`STYLE.md` §8 |
| **3 草坪 / 曝光** | 草坪 `#91aa68 → #78984d`、台地面 `#a3b578 → #8aa25c`、草坪表面 `#9cb86f → #80a055`；`ORBIT_EXPOSURE 0.8 → 0.74`（平面模式仍 1.0）。截图对比：旧值在太阳 1.9 + PMREM 下被 ACES 抬成粉白薄荷色 | `scene/ground.js`、`scene/surfaceMaterials.js`、`scene/ToneExposure.jsx` |
| **4 贴图无 key 替代** | `foliage.js`：`src/assets/plants/textures/<painter>.png` 覆盖该画笔的卡贴图（`.tint.png` 按选色乘法染色），构建期 `import.meta.glob` 收集、异步画进同一张 CanvasTexture；目录默认为空。`scripts/gen-plant-textures.mjs`：`--provider pollinations`（无 key）/ `openai` / `gemini`（只读环境变量）/ `--from 本地图`，60 个画笔键的描述性提示词，右下角标裁剪，边框参考色 + 洪泛填充 + 羽化的抠图。方案对比与实测见 [03-texture-workaround.md](plans/2026-09-11-stage3/03-texture-workaround.md)：芍药一次出图可用（[textures/peony-in-scene.png](plans/2026-09-11-stage3/textures/peony-in-scene.png)），绣球 / 槭叶要换种子 | `foliage.js`、`scripts/gen-plant-textures.mjs`、`src/assets/plants/textures/README.md` |
| **附带修复** | 自动保存的写与评估的读并发时 modernc sqlite 报 `database is locked (SQLITE_BUSY)`（错误横幅还挡住了画布的指针）→ `SetMaxOpenConns(1)` + `busy_timeout(5000)` + WAL；vitest `exclude` `.claude/**`（并行 agent 的 worktree 带整套测试）；`drag-accuracy-probe` 支持 `GARDEN_VERIFY_URL`；`.claude/launch.json` 加 `garden-verify`（vite 5175 → API 8793） | `internal/store/store.go`、`vite.config.js`、`scripts/drag-accuracy-probe.mjs` |

## 架构决策（实际采用）

1. **布局是设计文档的一个字段，不是"设计引用模板"**：`state.layout` 随植物一起进历史（撤销跨两者）、一起自动保存、一起进版本快照；模板目录退化成"新建设计时的起点"。旧设计不带 `layout` 时服务端仍按 `templateId` 解析，前端打开时拷成私有布局——迁移零脚本。评估 `POST /api/evaluate` 带整份 state，所以"评分仍基于已保存布局"的提示与概念一起消失。
2. **自动保存只有一个入口 `flushSave`**：防抖计时、退避重试、切换设计前的冲刷、keepalive 收尾、⌘S、「保存设计」都调它；`savedJson` 基线在打开设计时设为归一化后的状态，打开本身不触发写回。
3. **乔木 = 扫描件骨架 + 画笔叶卡**，而不是整棵扫描件：Poly Haven 乔木每棵 70–470 万三角、40–500 MB，叶片逐片建模，直接用超预算 20 倍；Kenney / Quaternius 低模树又比现在的画笔卡更抽象。骨架保留了扫描件最有价值的部分（真实分枝结构 + 树皮），物种身份仍由配方决定（掌状红叶、金花、粉色圆锥花序、白杯花），风格与其它画笔植物一致。
4. **贴图来源与接缝分离**：覆盖目录是固定接缝，来源随意（无 key 在线 / 本地 SD / 网页版手动 / CC0 照片）；AI 生成图默认不入库，采用与否由用户看图决定。
5. **验证栈与用户栈隔离**：用户自 9 月 6 日起一直跑着 5173 / 8791 与 `data/garden.db`（Chrome 连着），所有验证走 5175 / 8793 + scratch 库；自动保存会持久化每个脚本的改动，`dist/verify/stage3/run-suite.sh` 每条脚本前重拷一份 `dist/verify/garden-verify.db`。

## 验证

- `GOTOOLCHAIN=local go test ./...` 六个包全绿（新增 `TestDesignOwnsItsLayoutAsASingleDocument`：创建即内嵌布局、私有布局删小径后 `path_clearance` 消失而目录模板不变、版本快照带布局、非法内嵌布局 400）。
- `npm test` **634 例 / 71 文件**（阶段 2 结束 600 例）：自动保存两条 Workbench 用例（有改动 → 已自动保存、撤销仍可用、⌘S 不重复请求；失败徽标 + 手动重试）、⌘S 守卫、贴图覆盖解析 / 染色、抠图纯函数、骨架提取纯函数（并查集 / 抽样 / 法线定向 / 归一化）、`skeletonParts`、`TreeSkeleton`。
- `npm run build -- --no-emptyOutDir` 通过；两份骨架随包 371 / 411 KB（fern 980 KB 不变）。
- Playwright（1440×1000、SwiftShader、`GARDEN_VERIFY_URL=http://127.0.0.1:5175/`，日志 `dist/verify/stage3/verify-all.log`）：`verify:scene`、`probe:drag`（ACCEPTANCE PASS）、`verify:plan`、`verify:plan-edit`、`verify:polygon`（不再点「保存布局」，等「已自动保存」）、`verify:advanced-edit`、`verify:closed-loop`（断言设计自带布局且恢复默认地形后平台数回到内置值）、`shots:skeleton`、`shots:fidelity` 全部通过。
- 截图自审：[tree-skeleton/](plans/2026-09-11-stage3/tree-skeleton/)（鸡爪槭扭曲宽展主干 + 掌状红叶、桂花密圆冠、紫薇冠顶粉色圆锥花序、玉兰直立白杯花、既有李子树、平面视角）；草坪前后对比与芍药覆盖贴图见 `dist/verify/stage3/` 与 [textures/](plans/2026-09-11-stage3/textures/)。

## 遗留

- 两条验收脚本（`verify:plan-edit` 步骤 1 标签中心抓月季、`verify:advanced-edit` 刷种 2–3 株）依赖 `dist/verify/garden-verify.db` 里用户摆过的月季位置：空库的默认设计里组质心离每株 0.9 m（代理半径 0.55 m）、刷种路径撞上既有株距——阶段 2A 报告已记；本轮没改脚本，只在 runner 里拷这份库。改法：按"某株投影落在标签框内"选株、刷种走空行。
- 骨架乔木：一种骨架一个轮廓（多株同种只差 yaw / 缩放 / 叶位子集）；叶只长在扫描件有叶的地方（tree-upright 从 32% 高度起，桂花冠底比旧椭球高）；x/z 拉伸夹在 0.75–1.35，很窄的自定义乔木会比目录冠幅宽；Island Tree 的树皮天然偏灰。树干按普通 Mesh 逐株渲染（实例化会多编译一个 program，触及 < 20 的预算），乔木数量大时可回到 InstancedMesh 并放宽预算。
- 贴图：Pollinations 免费但构图不稳（`mophead` 一词曾生成短发女孩，已改描述性提示词）、右下角有站点角标（已裁）、白底其实是暖灰（已按边框参考色抠）；按物种覆盖（同画笔不同物种不同图）只需给覆盖表加 `<species>@<painter>.png` 一层。
- 单文档：没有"另存为模板"入口（`POST /api/templates` 仍在）；多端并发编辑不做冲突合并。
- 未合 main：`stage3/route-c` 包含阶段 2 + 3，已 push；合并由用户决定（`git checkout main && git merge --ff-only stage3/route-c`）。

---

# 迭代报告：阶段 2B —— 高级编辑（2026-09-05）

> 日期：2026-09-05。分支 `stage2/route-c`，基线 commit `1782693`（阶段 2C 报告 + 架构更新）。本轮提交（串行，共享 commands / Planting / PlantPanel 所以不并行）：`d381826` F6 同物种多组（组 id、清单按物种合并）→ `b940825` F4 多选 / 框选 / 群移 / 复制 / 对齐 → `cf71efc` F5 植物刷 → `f0b67e8` 验收脚本 `verify:advanced-edit` 与验证修正 → `e87cf7f` 评审修复 → 本文档提交。
> 本轮迭代目标：落实 [docs/plans/2026-09-04-stage2/00-plan.md](plans/2026-09-04-stage2/00-plan.md) 的 Workflow 2B —— 验收表「2B 高级编辑」三行（同物种多组 / 多选·复制·对齐 / 植物刷子）与技术裁决 11（组 id）、12（单选 + `extra`，平面模式 Shift 框选、环绕模式「框选模式」M）；设计文本见 [编辑器功能设计](plans/2026-09-04-stage2/01-editor-features-design.md) §4–§6 与 §7 步骤 4–5。这是阶段 2 的最后一个 workflow，本节末尾附「阶段 2 总结」。
> 结论先行：一个 workflow 三段串行功能 → 验证 → 三路只读评审 + 核实 → 修复 → 文档，全部完成。同一物种可以加多组（「灌木月季 #2」，清单按物种合并）；⌘ / Ctrl 加选、平面视角 Shift 框选、任何视角的「框选模式」、群移、⌘D 复制、6 向对齐 / 等距分布、批量删除各一条历史；按住 B 或列表行「刷种」沿床拖动按株距落株，一笔一条历史。`npm test` 从 534 例增至 **600 例**（59 个文件），既有测试零删改（唯一按计划替换的用例：`已在设计中的植物被拒绝` → `同物种再拖入生成第二组`）；`go test`、`build`、新 `verify:advanced-edit` 与全部回归脚本全绿；渲染成本零增长（样例设计的 fidelity 指标与 2C 基线逐字节相同）。

## 目标

计划表「2B 高级编辑」三行 + 全局约束，不加范围：

1. **同物种多组**（裁决 11）：`PlantSelection.id` 组 id（迁移 `id = plantId`），Go `ID omitempty`，`planting.BuildPack` 按 `PlantID` 合并行；显示名首组无后缀（现有 aria-label 全部保留），第二组「灌木月季 #2」。
2. **多选 / 复制 / 对齐**（裁决 12）：保留单选 `selection` + `extra[]`；⌘ / Ctrl 点击加选；平面模式 Shift 左拖是 OrbitControls 的空闲手势 → 框选；环绕模式用工具条「框选模式」(M)；群移、⌘D 复制、对齐 / 等距、一次删除一条历史。
3. **植物刷子**：按住 B 沿床拖动按株距落株，只落在床内，一笔一条历史；`useDragTool` 的 `group` / `brush` 目标与 `interactionStore.marquee / brush`。

验收（计划 §「交付物与验收」+ 设计 §7 步骤 4–5）：面板显示「灌木月季 #2」、清单按物种合并；Shift 框选 → 「已选中 N 个对象」、`.marquee-rect` 可见；⌘D 复制；选月季组 B + 拖 3m → `rose-` 单株 +2～3 且在床内，撤销一次全部消失。全局约束：零回归（既有 534 例保留）、aria-label 与命中代理 / 拖拽路径冻结（第一组保留今天的标签，第二组加 ` #2`）、造型体不挂指针事件、场景签名段只追加、不加依赖。

## 本轮改动（按验收项）

| 验收项 | 做了什么 | 关键文件 |
|---|---|---|
| **F6 同物种多组** | `state.plants[]` 的每项是种植组：`id` 组 id、`plantId` 物种 id。迁移 `withNormalizedState` 里 `id = plant.id \|\| plant.plantId`；`plantGroups.nextPlantGroupId` 首组 = `plantId`（单株 id `rose-1`、签名前缀、aria-label 与脚本选择器全部不变），之后 `${plantId}-${Date.now().toString(36)}`（同毫秒撞 id 加 `-n`），单株 id `${groupId}-${n}`；`plantGroupName` 按 `state.plants` 顺序给同物种编号（第二组起「 #2」，首组删掉后顺延）。commands / editorStore / useDesignEditor / selectors / dragMath / Planting / planSymbols / PlantPanel / SelectionCard / Workbench 全部按组 id 找组；植物库始终列全部物种，`placeFromPalette` 不再拒绝「已在设计中」；`selectRule` 先按 `relatedSpecimenIds[0]` 找所在组（前缀兜底取最长组 id）；`removePlant` 在别的组还引用自定义档案时保留 `customPlants`。Go：`PlantSelection.ID omitempty`、`rules.effectiveSpecimens` 兜底 id 按组 id、`planting.BuildPack` 按 `PlantID` 合并（数量相加、成本按总数、单株合池算株距、分区取首组） | `plantGroups.js`、`geometry.js`、`store/*`、`scene/Planting.jsx`、`scene/planSymbols.js`、`panels/PlantPanel.jsx`、`cards/SelectionCard.jsx`、`internal/domain/types.go`、`internal/rules/rules.go`、`internal/planting/pack.go` |
| **F4 多选 / 框选 / 群移 / 复制 / 对齐** | store 保留单选 `selection` 加 `extra[]`：`select()` 清空 extra，`toggleSelect / selectMany / selectAll / clearExtra` 维护，撤销 / 重做 / 取消批次 / 装载 / 删除后 `reconcileSelectionSet` 校正；`selectionSet.js` 纯函数（`isInSelectionSet / selectionItemOfTarget / dragTargetOfItem / dedupe…`）。命令 `moveItems / alignItems（left/right/top/bottom/centerX/centerZ，按 AABB）/ distributeItems（x/z，两端不动等间隙）/ duplicateItems（模板项克隆 + 「副本」+ 床位连 zone；单株追加本组；整组 → 同物种新组）/ removeItems（单株 → 整组 → 模板项，床位级联 zone）`，`selectionItemBounds`、`nextSpecimenId`。`useDragTool`：⌘ / Ctrl 按下 → `onToggleSelect` 不开拖拽；按在选择集里的项 → 群移（`session.group`，snapper 只作用于被抓项，其余跟随）→ `onMoveItems`，`onDragEnd` 带 `group` 起「移动 N 个对象」。`useMarqueeTool` + `MarqueeOverlay`（`interactionStore.marquee / marqueeMode`）：平面视角 Shift 左拖空白或框选模式（任何视角，同步禁用 OrbitControls）→ 3px 起框 → 松手 `projectToClient` 投影候选（整组全在框内 → 整组项，否则单株各一项；建造模式按模板项中心）→ `onSelectMany`。快捷键 ⌘D / ⌘A / M，Esc 顺序 放置 → 说明 → 加选 → 选中。`MultiSelectionCard`「已选中 N 个对象」：6 对齐 + 2 等距（≥ 3 项）+ 复制 / 取消加选 / 删除；`Terrain / Structures / Planting / PlanSymbols` 按选择集画足迹 / 光环 / 描边，手柄与顶点手柄只为单选挂；工具条「框选模式」胶囊 + 提示行 | `store/selectionSet.js`、`store/commands.js`、`store/editorStore.js`、`store/useDesignEditor.js`、`interaction/useDragTool.js`、`interaction/useMarqueeTool.js`、`interaction/MarqueeOverlay.jsx`、`interaction/cameraRay.js`、`interaction/interactionStore.js`、`cards/MultiSelectionCard.jsx`、`scene/GardenWorld.jsx`、`scene/SceneToolbar.jsx`、`hooks/useEditorShortcuts.js`、`panels/ShortcutLegend.jsx`、`styles/multiselect.css` |
| **F5 植物刷** | `interactionStore.brush = { groupId, plantId, spacingM, sticky }`（`setBrush / selectBrush`）：按住 B（`armBrush`，keyup `disarmBrush`）或列表行「用X刷种」（`toggleStickyBrush`，再点 / Esc 退出）；株距取物种档案。`appendSpecimenCommand`：不在任何种植床内、与本组单株距离 < `spacingM × 0.9`、组满 48 株时返回原 doc；id = `nextSpecimenId`。`useDragTool` `brush` 目标：不 `onSelect`、十字光标、按下先落一株、沿弧长每 `spacingM` 落一株（一帧跨多段逐段插值）→ `onBrushStamp`；一笔经既有 `onDragStart / onDragEnd` 批次收口，标签「刷种X（N 株）」。`GardenWorld` 装刷时挂不可见全园 `BrushCatcher` 平面（`Planting` 不交互）。刷子跟随选中（换选 / 点空 / 离开种植模式 / 组消失即收刷）；`SceneToolbar` 刷种提示、`ShortcutLegend` 行 | `interaction/interactionStore.js`、`store/commands.js`、`store/editorStore.js`、`store/useDesignEditor.js`、`interaction/useDragTool.js`、`scene/GardenWorld.jsx`、`panels/PlantPanel.jsx`、`hooks/useEditorShortcuts.js`、`scene/SceneToolbar.jsx`、`styles/brush.css` |
| **验证脚本** | `scripts/verify-advanced-edit.mjs`（`npm run verify:advanced-edit`，只改内存状态）：(0) 框选模式开关 → (a) 两次「添加灌木月季」三行 + 签名三段 + 第二组单株 id + 撤销 → (b) ⌘ 点击加选两组 → 删除所选 → 撤销 → (c) 平面视角 Shift 框选芍药组（`.marquee-rect` 与指针矩形 ≤ 4px）→ (d) 建造模式添加平台 → ⌘D（偏移恰 (0.5, 0.5)）→ (e) 选中月季按住 B 沿西侧向阳花床拖 3m 30 步（+3 株在床内、间距 ≥ 0.9、一次撤销全消）→ (f) 撤销到空签名逐字一致 + 重跑 verify-plan-mode 的拟合 / 采样 / 常绿断言；`GARDEN_VERIFY_HEIGHT=900` 兼作 1440×900 截图自审。签名植物段同物种多组时 `plantId` 重复，脚本按组解析成数组（`parsePlantGroups`）而不是按 `plantId` 建键 | `scripts/verify-advanced-edit.mjs`、`package.json` |
| **评审修复**（`e87cf7f`） | 见下表：添加类提交清空 `extra`、`absorbGroupSpecimens`、单株复制的 48 上限、`resetTerrain` 清 `extra`、刷子文案缩短 + 状态栏 `title`、加选行 `.in-set`、平面提示提到 Shift 框选、B 无选中时提示、对齐行可见标签 + 方位 title、`selectRule` 最长前缀、框选 rect 每笔一次 + 批量投影、删除死导出、列表行文字不换行 | `store/editorStore.js`、`store/commands.js`、`store/useDesignEditor.js`、`panels/PlantPanel.jsx`、`cards/MultiSelectionCard.jsx`、`scene/SceneToolbar.jsx`、`interaction/useMarqueeTool.js`、`interaction/cameraRay.js`、`src/styles.css` |

## 架构决策（实际采用）

1. **首组 id = `plantId`，而不是设计文档写的一律时间戳**：三个既有测试（useDesignEditor attach 期望 selection id `camellia`；Workbench 两处匹配单株 id `rose-1:`）与「不删不弱化测试」的规则要求第一组的 id、单株 id 前缀、签名前缀不变；只有已有同物种时才生成 `${plantId}-${ts36}`。旧设计零迁移（Go `omitempty`、前端装载补 id）。
2. **多选 = 单选 + `extra[]`**（裁决 12）：不改 `selection` 的形状，所有单选路径（选中卡、手柄、顶点、方向键）零改动；集合在 `selectors.selectSelectedItems` 单槽缓存，`Planting` 每组只收一个 `selectionKey` 字符串，选择变化只重渲染涉及的组。任何改文档的动作后集合经 `reconcileSelectionSet`；**添加类提交总是清空 `extra`**（复审 correctness-2b-1）。
3. **框选是 window 捕获阶段的"空闲手势"检测**：不给草坪 / 对象加新 handler —— 拖过 3px 时若 `interactionStore.drag` 仍空说明按在了空处；对象上的按下由 r3f handler → `useDragTool` 先接管，框选让路。平面视角 Shift + 左键在 three-stdlib OrbitControls 里直接 return（核实过），环绕视角要开「框选模式」才同步关 controls。候选投影走 `cameraRay.projectPointsToClient`（与正向射线同一文件，rect / 相机矩阵每批只读一次）。
4. **群移复用单拖会话**：不加 `group` 命中代理 —— 按下的目标在集合里且集合 > 1 项时把整个集合的按下中心记进 `session.group`，每帧还是同一条地形射线 + snapper（只作用于被抓项），其余按同一位移跟随；`onDragEnd` 带 `group` 让门面起「移动 N 个对象」。移动类命令先 `absorbGroupSpecimens`（整组吸收其单株，否则移两次；复审 correctness-2b-2）。
5. **植物刷的命中面是一块不可见平面**（`BrushCatcher`，约定 8 的显式例外）：装刷时 `Planting` 不交互，按在既有株上也是刷；地面点仍由拖拽工具的地形射线求解（不用这块面的交点，跨台地一致）；命令层只对本组单株与床位做拒绝，其他物种 / 禁植区交给规则引擎事后报。一笔的历史用既有的 `onDragStart / onDragEnd` 批次，不加新的历史机制。
6. **刷子跟随选中而不是独立模式**：`useDesignEditor` 的 effect 在选中不再是刷子所在组 / 离开种植模式 / 组消失时收刷，所以「点空清选中」「删除组」自然退出刷子，不需要额外的模式栈；Esc 顺序 放置 → 说明 → 刷子 → 加选 → 选中。
7. **Go 端最小改动**：只有 `ID omitempty`、规则兜底单株 id 按组 id、清单按 `PlantID` 合并；brief / prompt 仍每组一条（同一物种两床各一条对效果图描述反而更准确），`DefaultDesignState` 不带 id。

## 验证

阶段 2 验证 + 修复后重跑（1440×1000 视口、SwiftShader、scratch DB `dist/verify/garden-verify.db`，日志在 `dist/verify/*.log`）：

| 项目 | 结果 |
|---|---|
| `GOTOOLCHAIN=local go test ./...` | PASS：api / planting（`TestBuildPackMergesGroupsOfOneSpecies`）/ prompts / rules（`TestEvaluateCoversEverySpecimenAcrossGroupsOfOneSpecies`）/ spatial / store |
| `npm test` | PASS：59 个文件 / **600** 例（534 → F6 / F4 后 574 → F5 后 589 → 修复 +11 → 600；既有测试零删改，唯一按计划替换的用例 `已在设计中的植物被拒绝` → `同物种再拖入生成第二组`） |
| `npm run build -- --no-emptyOutDir` | PASS：vite 7.3.6，1.99 s；只有既有的 > 1400 kB chunk 警告 |
| `npm run verify:advanced-edit`（新） | PASS（1440×1000）：(0) 框选模式 M / 点击切换 + 提示；(a) 三行「灌木月季 / #2 / #3」、签名三段 rose、第二组单株 id `rose-<组id>-n`、撤销 → 两组、`选择 / 移除 / 用X刷种` 带 ` #2`、平面标签「灌木月季 #2 ×3」；(b) 「已选中 2 个对象」6 对齐 + 2 等距（禁用）+ 复制 / 取消加选 / 删除 → 删除所选两行消失、撤销标签「删除 2 个对象」、一次撤销都回来；(c) `.marquee-rect` 拖拽中可见且与指针矩形 ≤ 4px、松手「已选中芍药」、签名不变；(d) 两个 `platform-`、副本偏移恰 (0.5, 0.5)、「已选中平台副本」、撤销标签「复制 1 个对象」；(e) +3 株 `rose-5/6/7` 在 x = −5.4 / −4.4 / −3.4、z = −1.0，全在西侧向阳花床、间距 ≥ 0.9m、撤销标签「刷种灌木月季（3 株）」、一次撤销全消、松开 B 收刷；(f) 撤销到空签名与初始逐字一致、「适应花园」zoom 75.14、平面拟合 + 常绿足迹 5/7。`GARDEN_VERIFY_HEIGHT=900` 再跑一次写 `dist/verify/shots-2b`（全部通过） |
| `npm run verify:scene` | PASS：桌面 1440×1000 colors=300 nonWhite=18008；移动 390×900 colors=175 nonWhite=4152 |
| `npm run probe:drag` | PASS：C / T1 / E / undoAfterE / F / G 全 true；G 落点单调、zoom 68.11 全程不变 |
| `npm run verify:plan` | PASS：zoom 75.14，花园 962×646 px 落在自由矩形 [314,106]–[1440,946] 内，常绿足迹 5/7，平移 / 缩放 / 切回环绕断言通过 |
| `npm run verify:plan-edit` | PASS：标签 + 平面符号开关、Alt / 吸附缩放、旋转 90° + Alt 自由角、网格 / 边吸附 + 尺寸标注、平面拟合回归（常绿 5/7） |
| `npm run verify:polygon` | PASS：四点小径 + 标签「小径 1」、顶点拖拽 + 撤销、山茶落在小径上报「通行净空」硬警告 |
| `npm run shots:fidelity` | PASS：环绕 draw call 131（≤ 300）、三角形 43,020、贴图 9.1 MB、程序 18（< 20）；平面 108；离线无外部请求。**样例设计的指标与 2C 基线逐字节相同**（90 calls / 1,406 实例），2B 没有增加渲染成本；默认设计 112 → 131 calls、4,521 → 4,911 实例的差异来自 `data/garden.db` 里保存的设计本身变了，所以再生的 `model-fidelity/` 文件已回退、未提交 |
| `npm run verify:closed-loop`（最后跑） | PASS：版本、brief、评审记录、效果图、清单、无模式植物编辑与布局另存链路全部通过 |
| 截图复审（`dist/verify/shots-2b`，1440×900） | 清洁：00 环绕视角框选开关激活 + 提示「拖动框选对象 · ⌘ / Ctrl 点击加选 · M 退出框选模式」；01 第二组行「灌木月季 #2 × 3」带自己的刷种 / 移除按钮、平面标签「灌木月季 #2 ×3」、状态「已撤销：添加并放置灌木月季 #3」；02 多选卡「已选中 2 个对象 · 多选」6 个对齐图标 + 2 个（禁用）等距 + 复制 / 取消加选 / 删除，场景里绣球 + 灌木月季 #2 都有黄色光环；03 拖拽中琥珀色虚线框清晰可见（放大裁切核对），03b 松手后芍药卡；04 平台 + 平台副本（副本带手柄）、状态「已复制 1 个对象（副本已选中，向东南偏移 0.5 m）」；05 笔画上 3 株新月季沿床带光环、标签「灌木月季 ×7」、提示「沿种植床拖动落株 · 松开 B / Esc 结束」，05b「已刷种灌木月季 3 株（共 7 株）」；06 平面拟合恢复。每行刷种按钮、工具条「框选」胶囊与提示几秒内可发现，无重叠 UI，全部中文 |

## 评审发现与修复（阶段 3 / 4）

三路只读评审（正确性 / UX / 回归与性能）共 14 条，核实全部成立，修复提交 `e87cf7f`（+11 个测试）：

| 编号 | 发现 | 修复 |
|---|---|---|
| correctness-2b-1 | `addPlant / addCustomPlant / addBed / addExclusion / addTerrace / addSurface / addStructure / addPolygonArea / insertVertex` 设新 `selection` 但不清 `extra`：`selectMany([rose, peony])` 后 `addPlant(hydrangea)` → 选择集仍 2 项，出现多选卡、Delete 连旧项一起删、下一次拖拽变群移 | 所有添加类提交与 `insertVertex / removeVertex` 一并 `extra: []`；测试「添加对象后清空 extra」 |
| correctness-2b-2 | `translateItems` 对整组项与同组单株项各移一次：选单株 → ⌘ 点「选择灌木月季」行（`index:null` 与 `0` 视为不同项）→ 微调 0.1 → 该株移 0.2；影响群移 / 微调 / 对齐 / 等距 | `commands.absorbGroupSpecimens(items)`（整组吸收其单株）；`translateItems` 与 `duplicateSelection` 的计划都先归一；测试「整组与其单株同在集合时只移动一次」 |
| correctness-2b-3 | `duplicateItemsCommand` 单株分支没有 48 上限：48 株组复制单株 → count 49、第 49 株持久化但永不渲染、选中指向不存在的株 | 命令与 store 计划都在 `specimens.length >= MAX_SPECIMENS_PER_GROUP` 时跳过（计划为空返回 false）；测试「满 48 株的组复制单株被拒绝」 |
| correctness-2b-4 | `resetTerrain` 只 `selection: null` 不清 `extra`：Esc 被「取消加选」吞掉却什么都没显示，撤销后陈旧项升为主选中 | `resetTerrain` → `{ selection: null, extra: [] }`；既有测试扩展断言 `extra` 为空 |
| ux-2b-01 | 装刷 / 空笔的状态文案（「植物刷：沿种植床拖动为「灌木月季」落株（株距 1 m…」≈ 40 字）被 360px 状态胶囊截断，落空的原因看不见 | 文案改为「植物刷「X」：沿床拖动落株 · 株距 N m · 松开 B 结束 / Esc 退出」、「没有落株：只在床内、株距 ≥ 0.9 且 ≤ 48 株」（保留测试断言的「没有落株」），状态胶囊加 `title`；测试文案 ≤ 40 字 |
| ux-2b-02 | 面板行只按主选中高亮：⌘ 点击加选的行没有任何视觉反馈 | `Workbench` 把 `extra` 传给 `PlantEditor`，集合里非主选中的行 `.plant-row.in-set` 描边；PlantPanel / Workbench 测试 |
| ux-2b-03 | 「灌木月季 #2 × 3」「鸡爪槭 自定义 × 1」行的「数量」被挤成两行 | `.plant-row label span { white-space: nowrap }`、`.count-inline { flex-shrink: 0 }`、`.plant-select { min-width: 0 }` |
| ux-2b-04 | 平面视角提示行不提 Shift 框选（只在 title 与快捷键说明里） | `VIEW_HINTS.top` 加「· Shift 拖框选」；Shift 框选进行中（`marquee` 非空）也显示 `MARQUEE_HINT`；SceneToolbar 测试 |
| ux-2b-05 | 没有可刷的组时按 B 无任何反馈 | 种植模式下提示「植物刷：先选中一个植物组（或点列表行的「刷种」）」，建造模式不提示；测试 |
| ux-2b-06 | 对齐行 6 个纯图标键没有可见文字，上 = 北 的约定只在代码注释里 | 行前可见「对齐」标签，title 带方位（左对齐（西）/ 上对齐（北）…），aria-label 冻结不变；Workbench 多选测试断言 |
| regression-R1 | `docs/ARCHITECTURE.md` 没有多选 / 框选 / 植物刷 / 组 id；文件树缺 7 个新文件；测试数 55 / 534 过期；约定 8 / 10 未提 BrushCatcher 与新标签；§6 缺 `verify:advanced-edit` | 本文档提交更新（组 id 数据模型、选择集、框选 / 刷子交互、Go 合并、约定 17 / 18、59 / 600、验收行） |
| regression-R2 | 框选 `onMove` 每次 pointermove 都 `getBoundingClientRect` + `setState`，`collectMarqueeItems` 逐点 `projectToClient`（各自重读 rect 与相机矩阵）| **部分**：`cameraRay.projectPointsToClient`（rect + `updateMatrixWorld` 一次）批量投影，画布 rect 每笔按下时读一次；`publish()` 的 rAF 合并未做（框选测试同步驱动 pointermove 并立即断言矩形） |
| regression-R3 | 死导出 `isSelected / isMarqueeMode / isBrushArmed / selectGroupsByPlantId / groupsByPlantId` 无调用方 | 全部删除（build + 测试确认无引用） |
| regression-R4 | `selectRule` 的前缀兜底取数组第一组：`rose-k2xyz-cluster` 也满足 `startsWith('rose-')` 而选中首组 | 前缀匹配取最长组 id（`byPrefix()` 按 id 长度降序）；测试「规则条目的单株 id 前缀匹配选中最长的组 id」 |

## 遗留

### 阶段 2B 未尽事项

- **组 id 规则与设计文本的偏差**：设计写「新组一律 `${profile.id}-${Date.now().toString(36)}`」，实现是首组 = `plantId`、之后才加时间戳（见架构决策 1）。要改成严格规则需同时改三个既有测试。整组复制走 `duplicateItemsCommand` 的 `newId`（缺省 `nextPlantGroupId`），刷子追加的单株 id 用 `nextSpecimenId(groupId, specimens)`（同一函数），两者已统一。
- **Go 与夹具不带 id**：`DefaultDesignState` 与 `fixtures.js` 仍无 `id`，靠前端迁移 / Go `omitempty`；brief / prompt 仍每组一条（只有清单按物种合并）。
- **框选的 rAF 合并未做**（R2 部分）：`publish()` 每次 pointermove 写一次 `interactionStore.marquee`（rect 每笔一次、投影已批处理）；镜像 `useDragTool.schedule/flush` 需要给框选测试加 rAF 桩。
- **刷子的边界**：只对本组单株（`spacingM × 0.9`）与床位做拒绝，其他物种 / 禁植区由规则引擎事后报；地面点来自地形射线，环绕 / 正面视角按在天空上时首株不落、射线回到地面后继续；一笔刷到一半松开 B 收刷（BrushCatcher 卸载、Planting 恢复交互）但当前笔画经 window 监听继续到松手；`BrushCatcher` 的按下不先 `beginDrag`，框选靠 `interactionStore.drag` 让路。
- **多选细节**：等距分布按 AABB 等间隙（盒子重叠退回中心等距；坐标 0.01 取整所以间隙相等到 ±0.01）；`removeTemplateItem` 在 `extra` 为空时保持旧行为（清空选中，既有测试断言），非空时校正集合；批量删床位只级联与床同 id 且不再被引用的 zone（与 `removeTemplateItemCommand` 一致）；对齐 / 等距 / 复制入口只在多选卡（单选 ⌘D 仍可复制）；`toggleSelect` 把 `{rose, 0}` 与 `{rose, null}` 视为不同项（命令层用 `absorbGroupSpecimens` 归一）。
- **验证**：`useDesignEditor.test.jsx` 里一个既有用例在 `act()` 外调 `armBrush()`，修复后它会 `setStatus`，测试输出可能多一条 React act 警告（用例通过）；框选在平面模式依赖 three-stdlib OrbitControls 对 Shift + 左键直接 return（阶段 2 设计里核实，Playwright (c) 步骤在浏览器里通过）；默认设计的 fidelity 指标随 `data/garden.db` 的保存设计变化，`model-fidelity/` 未再生。

## 阶段 2 总结（2A + 2C + 2B）

阶段 2 在 `stage2/route-c` 上按 [00-plan.md](plans/2026-09-04-stage2/00-plan.md) 串行跑完三个 workflow，每个都经过 功能 → 验证 → 三路只读评审 + 核实 → 修复 → 文档：

- **2A 平面编辑器**（2026-09-04，本报告「阶段 2A —— 平面编辑器」一节）：冠幅圆 + 名称标签的平面符号（可隐藏叶片）、8 个缩放手柄 + 旋转手柄、0.1m 网格与边缘吸附 + 红色引导线 + 尺寸标注（Alt 反转）、逐点绘制的多边形种植床 / 禁植区与第三个区域列表 `surfaces`（小径 / 铺装 / 砾石 / 草坪 / 木平台，前后端同一套多边形判定，小径 / 铺装 / 木平台阻挡种植）。
- **2C 精细植物**（2026-09-05，本报告「阶段 2C —— 精细植物」一节）：46 种物种级程序化配方（体型模板 × 叶画笔 × 花画笔，烘焙明暗的贴图，每个部件一个 InstancedMesh），风摆与法线弯曲，太阳光 + 阴影 + Sky 生成的 PMREM 环境光，程序化草坪 / 床土 / 台地贴图与接触阴影，可选 CC0 glTF（观赏蕨）；默认设计 draw call 2039 → 112，零网络请求，旧造型器全部删除。
- **2B 高级编辑**（2026-09-05，本节）：同物种多组、⌘ / Ctrl 加选 + 框选 + 群移 + ⌘D 复制 + 对齐 / 等距 + 批量删除、植物刷。

累计：`npm test` 343 例（阶段 1 结束）→ 444（2A）→ 534（2C）→ **600**（2B），59 个文件，全程零删改；Go 六个包全绿；九个 Playwright 脚本（scene / closed-loop / plan / plan-edit / polygon / advanced-edit / probe:drag / shots:fidelity / shots:species）全绿。所有 aria-label、命中代理与拖拽路径自阶段 1 起冻结未变；架构文档 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 的约定已增至 18 条。阶段 2 到此完成，分支停在 `stage2/route-c`，**是否合回 `main` 由用户决定**（`git checkout main && git merge --ff-only stage2/route-c`，见 [CHECKPOINT.md](plans/2026-09-04-stage2/CHECKPOINT.md) 末尾）。

**剩余 backlog（阶段 3 候选）**：① 布局与设计合并为**统一文档 + 自动保存**（一个保存按钮 + 防抖，版本快照存整份文档，顺带解决悬挂模板引用与「保存布局后清历史」）；② **AI 生成贴图**（设计 03 §5 模块 D：`POST /api/imagegen` 透传 provider、色键去背、`textureOverrides.js`，需要 Gemini / OpenAI key）与真实图像 API 实测；③ **乔木的 glTF 资产**（Quaternius CC0 枫树等，`@gltf-transform` 离线归一化 / meshopt 压缩）；④ 阶段 3 想法：地形从矩形平顶台地升级为高程 / 坡度、效果图底图固定为正面 + 平面两张、草坪 / 曝光调色（`ORBIT_EXPOSURE` / `GROUND_BUMP_SCALE`）、框选 rAF 合并、组 id 严格时间戳化、后处理（等 `@react-three/postprocessing` 与 fiber 9 的 peer 对齐）、三份轮廓构造器与两套取整 helper 归并、模板项 id 去时间戳。

---

# 迭代报告：阶段 2C —— 精细植物（2026-09-05）

> 日期：2026-09-05。分支 `stage2/route-c`，基线 commit `f78faeb`（阶段 2A 报告 + 架构更新）。本轮提交：并行三路基础 —— `6a1a1d1` A 光照 / 环境 / 地面、`b2a9949` + `cd1d36b` B0 植物基础设施与三个样例配方、`7abc406` + `33683ac` C glTF 管线与 CC0 蕨类 —— 合并 `19867d8` / `5221ed9` / `a80a0bc` + 集成 `58f81bd`；并行四路物种配方 —— `28cecdb` B1 灌木 12 种、`ea724d1` B2 乔木 4 + 藤本 3 + 地被 2、`a404665` B3 宿根 18 种、`6eaf2b3` B4 观赏草 3 + 球根 4 —— 合并 `1926ba5` / `b69d6d8` / `ec52dfb` / `8d7f9e5` + 集成与风格统一 `c9a7712`；验证脚本与截图 `39e85b0`；评审修复 `e31e0f7`；本文档提交。
> 本轮迭代目标：落实 [docs/plans/2026-09-04-stage2/00-plan.md](plans/2026-09-04-stage2/00-plan.md) 的 Workflow 2C —— 用户在三个方向里选了「**风格化但精细**」：零成本程序化模型 + CC0 资产，不做后处理，没有保真度开关，换新模型必须删掉旧模型。设计文本见 [植物精细化设计](plans/2026-09-04-stage2/03-plant-fidelity-design.md)，计划里的技术裁决 8（光照）/ 9（植物架构）/ 10（glTF）优先于设计文本；风格指南定稿在 [scene/plants/STYLE.md](../src/features/design-workbench/scene/plants/STYLE.md)。
> 结论先行：一个 workflow 8 个阶段（A / B0 / C 三路 worktree 并行 → 集成 → B1–B4 四路并行 → 集成 + 风格统一 → 验证 → 三路只读评审 + 核实 → 修复 → 文档）完成。46 种目录物种全部有物种级配方，不看标签能认出的物种见下表；默认设计 draw call 从 2039 降到 **112**（三角形 41k、植物贴图 8.3 MiB、程序 17），46 种同场也只有 253 个 draw call、43.7 MiB 贴图；全程零网络请求；旧的 16 个造型器 / `GardenPlant` / `FoliageCards` / 旧画笔已删除，场景里没有叠影。`npm test` 从 343 例增至 **534 例**（55 个文件），既有测试零删改；`go test`、`build`、`verify:scene` / `probe:drag` / `verify:plan` / `verify:plan-edit` / `verify:polygon` / `verify:closed-loop` 全绿。

## 目标

计划表「2C 精细植物」三行 + 全局约束，不加范围：

1. **光照 / 环境 / 地面**（裁决 8）：PCFShadowMap、阴影相机覆盖整园、半球光 + Sky 生成 PMREM 环境光（零资产、离线）、程序化草坪 / 床土 / 护根贴图、实例化接触阴影贴片；平面模式保持纸面。
2. **46 种物种配方**（裁决 9）：`recipe → parts → 每个部件一个 InstancedMesh（按物种组）`，`instanceColor` 明暗抖动、深度材质同步（阴影 alpha 裁剪）、法线弯向株心、花瓣卡弯曲、`onBeforeCompile` 风摆 + `customProgramCacheKey`；画笔带烘焙明暗；13 个无 `form` 的物种按设计表指定体型；`ExistingTree` 走同一配方；**删除** `forms.jsx`、`FoliageCards.jsx`、`GardenPlant.jsx`、旧 painter；平面模式每株保留一张足迹卡。
3. **glTF 管线（可选）**（裁决 10）：drei `useGLTF` 默认 meshopt（不拷 Draco）、每个 part 一个 `InstancedMesh`、局部 `Suspense` 以配方为 fallback、离线归一化脚本、CC-BY 致谢 / NC 排除；尝试获取 Quaternius CC0 枫树。

验收（设计文档 §6）：特写不看标签能认出物种；平面模式每株有色块足迹、纸面无阴影噪声；draw call ≤ 300（目标 ≤ 150）、三角形 ≤ 400k、植物贴图 ≤ 64 MiB、program < 20；无叠影（`stats().instances` 与配方预算一致 + 截图复审）；`captureRef` 截图非空；`probe:drag` 与 `verify:plan` 通过；离线无 CDN 请求。全局约束：零回归（既有 444 例测试保留）、aria-label 与命中代理 / 拖拽路径冻结、造型体不挂指针事件、不加依赖（`npm install` 禁止）。

## 本轮改动（按模块）

| 模块 | 做了什么 | 关键文件 |
|---|---|---|
| **A 光照 / 环境 / 地面** | 暖白太阳方向光（1.9）+ 2048 阴影贴图，阴影相机 ±0.7 × max(宽, 深) 覆盖整园，`bias −0.0004 / normalBias 0.03 / radius 3` 压叶卡阴影痤疮，Canvas `shadows={{ type: PCFShadowMap }}`（消除 r185 弃用警告；不用 VSM）；半球光 0.5 + 环境光 0.15；drei `<Environment frames={1} resolution={256}>` 把 `Sky` + 深绿地面盘渲成 PMREM（零资产、无网络）；ACES 曝光按视角（环绕 0.8 / 平面 1）；程序化地面材质（草坪 / 床土 / 护根 / 台地 / 砾石：512px 贴图 + bump / roughness，按世界坐标平铺、37° 二次采样防平铺、所有地面共享一个 program）；接触阴影贴片（一个 `InstancedMesh`，半径 = 冠幅 × 0.45）。平面模式不挂雾 / Sky / 阴影 / 贴片 | `scene/Environment.jsx`、`scene/ToneExposure.jsx`、`scene/ground.js`、`scene/ContactBlobs.jsx`、`scene/Terrain.jsx`（只换材质行）、`GardenScene.jsx`（`SEAM:renderer` 一行）|
| **B0 植物基础设施** | 配方注册表（46 条骨架 + `FORM_DEFAULTS` / `TYPE_DEFAULTS` 兜底 + `resolvePartStyle`）；25 个体型模板把配方展开成确定性实例列表（`groupParts`，每株实例数受 `INSTANCE_BUDGET`）；一个部件一个原生 `InstancedMesh`（`instanceMatrix` / `instanceColor` / `aBend`，`castShadow` + 同贴图深度材质，远距 LOD）；风摆 + 法线弯曲（`onBeforeCompile`，固定 `customProgramCacheKey`）；`PlantBodies` 分派器（glTF 局部 Suspense，配方 fallback）；`foliage.js` 改成 画笔 × 颜色 [× 物种] 的贴图缓存 + retain / release 淘汰；`window.__garden.stats()`；三个样例配方（绣球 / 薰衣草 / 鸡爪槭）与 6 个定稿画笔 + 风格指南；**删除** `GardenPlant.jsx` / `forms.jsx`（16 个造型器）/ `FoliageCards.jsx` / 旧 256px 画笔；`Planting` / `Structures.ExistingTree` 接入 | `scene/plants/{recipes/index.js, parts.js, InstancedCards.jsx, PlantBodies.jsx, wind.js, stats.js, painters/common.js, STYLE.md}`、`foliage.js`、`scene/Planting.jsx`、`scene/Structures.jsx`、`interaction/sceneApi.js` |
| **C glTF 管线** | `manifest.json` 清单（schema 校验、`import.meta.glob` 构建期 URL、孤儿文件单测）；`PlantModel.jsx` / `modelParts.js`（包围盒归一化、变体轮换、每 (变体 × part) 一个 `InstancedMesh`、`raycast` 置空、按组克隆染色）；`normalize-plant-model.mjs`（`@gltf-transform` 完整路径 + 无依赖 `--pack` 兜底）与 `bake-plant-texture.mjs`（漫反射 × AO + alpha → RGBA）；Poly Haven **fern_02**（CC0）烘成 957 KiB 的 `fern.glb`（4 个变体），`CREDITS.md` 登记来源 / md5 / 许可；Quaternius 枫树无直链未获取 | `scene/plants/{PlantModel.jsx, modelParts.js, modelManifest.js}`、`src/assets/plants/{manifest.json, CREDITS.md, models/fern.glb, incoming/fern_02/}`、`scripts/normalize-plant-model.mjs`、`scripts/bake-plant-texture.mjs`、`vite.config.js` |
| **B1 灌木 12 种** | 画笔 broad-serrate / mophead / pinnate-glossy / tiny-glossy / glossy-ovate / small-ovate / heart / ovate / pinnate-red / rose-layered / funnel-mass / panicle / tubular-cluster / corymb-flat / berry-cluster；配方 shrub-mound（绣球 / 木绣球）、shrub-upright（月季）、shrub-ovoid（常绿）、dome（黄杨 / 山茶 / 杜鹃 / 栀子）、tree-shrub（紫丁香）、shrub-arching（锦带花）、shrub-mound-low（绣线菊）、shrub-cane（南天竹） | `scene/plants/{painters,recipes}/shrubs.js` |
| **B2 乔木 4 + 藤本 3 + 地被 2** | 画笔 palmate / sparse-ovate / tiny / axillary-dots / cup-large / star-flat / tubular-pair / button-mass（canopy-top 由 B0 保留）；配方 tree-round-dense（桂花）、tree-layered（鸡爪槭）、tree-vase（紫薇）、tree-upright（玉兰）、obelisk（铁线莲 / 藤本月季 / 金银花，花架 frame）、spike-clump（筋骨草）、mat（铺地百里香） | `scene/plants/{painters,recipes}/trees-climbers-groundcover.js` |
| **B3 宿根 18 种** | 画笔 linear-grey / spike-lavender / lobed-peony / peony-bomb / spike / sword / iris-flower / strap / trumpet / broad-ribbed / pinnate / plume / lobed-round / frond / lanceolate / cone-daisy / panicle-dome / lobed / fleshy-round / umbel-flat / linear / button；配方 clump（芍药 / 天蓝绣球 / 落新妇）、daisy-stems（松果菊 / 金光菊 / 大滨菊）、spike-clump（薰衣草 / 蓝紫宿根组合 / 林荫鼠尾草 / 猫薄荷 / 大花飞燕草）、fan（鸢尾）、fountain（萱草）、rosette（玉簪 / 矾根 / 观赏蕨）、mound（八宝景天 / 石竹） | `scene/plants/{painters,recipes}/perennials.js` |
| **B4 观赏草 3 + 球根 4** | 画笔 blade / fine-blade / bottlebrush-plume / silver-plume / cup-tulip / narcissus-corona / allium-sphere / trumpet-recurved；配方 fountain（观赏草组合）、fountain-tall（细叶芒）、fountain-low（苔草）、bulb-stem（郁金香 / 洋水仙 / 大花葱 / 百合）；穗色固定米粉 / 银白，组选色只染叶 | `scene/plants/{painters,recipes}/grasses-bulbs.js` |
| **集成 + 风格统一** | 合并四路；三机位截图对照统一色调与密度（目录尺寸下的卡缩放：冠幅大的物种 `size` 写小）；足迹卡只在平面模式创建（环绕视角下它是穿过冠层的一条黑带）；曝光从 1.0 降到 0.8、太阳 2.6 → 1.9（草坪粉白）；程序数、贴图预算核对 | `c9a7712` |
| **验证脚本** | `scripts/model-fidelity-shots.mjs`（`npm run shots:fidelity`：默认设计 + 保真度样例，orbit / eye / close / plan，gl.info + stats 对照预算，`page.on("request")` 无网络断言，before / after 联络表，metrics.md / json）、`scripts/species-gallery.mjs`（`npm run shots:species`：46 种画廊、逐种特写、平面足迹采样、活贴图预算、联络表）、`scripts/stage2c-shots.mjs`（`verify:shots-2c`）；`verify-plan-editing.mjs` 的「平面符号卸掉造型体」阈值从按逐株网格设的 `callsSymbols < callsOverlay × 0.25`（前置 `callsOverlay > 300`）改为 `callsSymbols < callsOverlay && 三角形 < 50%`（前置 `calls > 40 && triangles > 10000`）—— 实例化后每组只剩 ≤ 5 个 draw call，旧阈值无法成立 | `scripts/*.mjs`、`package.json` |

## 前后指标

联络表：[docs/plans/2026-09-04-stage2/model-fidelity/contact-sheet.png](plans/2026-09-04-stage2/model-fidelity/contact-sheet.png)（上排 before = 阶段 1 的 `before/01-orbit.png` / `02-plan.png`，下排 after = 修复后重跑的 `after/*.png`）；逐机位截图与 `metrics.md` / `metrics.json` 同目录。46 种画廊的联络表与逐种特写在 `dist/verify/species/`（不入库，`npm run shots:species` 再生）。默认设计（我的后院设计，7 个物种组约 50 株 + 既有李子树）、1440×1000 视口、SwiftShader。

| 机位 | before（阶段 2A，逐株网格 + 叶卡） | 2C 基础（B0 三样例 + 旧配方兜底，全 512px） | 2C 集成（46 种配方，修复前） | **2C 修复后（本轮结果）** |
|---|---:|---:|---:|---:|
| default / orbit：draw calls | 2039（`verify:plan-edit` 记录；三角形未记录） | 140 | 132 | **112** |
| default / orbit：三角形 | — | 41,828 | 43,214 | **41,318** |
| default / orbit：植物贴图 | — | 22 张 / 30.8 MiB | 22 张 / 29.3 MiB | **13 张 / 8.3 MiB** |
| default / orbit：程序 | — | 18 | 18 | **17** |
| default / orbit：实例 / 部件 | — | 4,739 / 30 | 4,901 / 30 | **4,521 / 20**（足迹卡不再在环绕视角创建） |
| default / eye | — | 140 calls | 129 calls / 43,182 tris | **110 calls / 41,294 tris** |
| default / plan | 2038（符号开关前）/ 82（只留符号） | — | 110 calls / 29,100 tris | **89 calls / 27,696 tris**，20 张贴图 / 10.7 MiB，程序累计 26 |
| 保真度样例 eye / 特写 / plan | — | — | 90 / 69–84 / 76 calls | **90 / 69–84 / 76 calls**，15,342 / ~15,100 / 9,888 tris，6–10 张贴图 / 4.0–5.3 MiB |
| 物种画廊（46 种同场，预算范围外） | — | — | 全景 253 calls，115 张贴图 / 153 MiB（进平面后） | 全景 **253 calls / 27,040 tris**、特写 243、平面 180；活贴图 **80 张 / 43.7 MiB**（平面 85 / 43.3 MiB） |

预算核对（`metrics.md`）：orbit draw calls 112 ≤ 300（目标 150）PASS、三角形 41,318 ≤ 400k PASS、贴图 8.7 MB ≤ 64 MiB PASS、程序 17 < 20 PASS；plan 89 / 27,696 / 11.2 MB PASS；画廊三机位 calls ≤ 253、贴图 ≤ 45.4 MiB 全部 PASS。程序数只核环绕视角：`gl.info.programs` 是累计缓存，进平面模式后同一批材质再各编译一份无雾 / 无阴影变体（+ 平面符号的 Line 材质，约 +10）。打包体积：主 chunk 1,575 kB（gzip 456 kB）+ 按需加载的 `fern.glb` 980 kB。

## 物种覆盖（46 种）

体型模板 / 叶画笔 / 花画笔 / 组选色染哪部分 来自 `recipes/*.js`（`node` 直接读 `RECIPES` 导出）；「复审」列是阶段 6 观感评审 + 修复后重看画廊特写（`dist/verify/species/<id>.png`）的结论：✓ = 不看标签能认出，△ = 可认但有备注。

**灌木（B1）**

| id | 中文名 | 体型 | 叶画笔 | 花画笔（布局 / 位置） | 选色 | 复审 |
|---|---|---|---|---|---|---|
| hydrangea | 绣球 | shrub-mound | broad-serrate | mophead（cross3 / surface） | 花 | ✓ 蓝色球形花序压在大叶团上；修复后花球有不透明底盘、不再漏光 |
| viburnum | 木绣球 | shrub-mound | broad-serrate | mophead（cross3 / surface） | 花 | ✓ 白色球花 |
| rose | 灌木月季 | shrub-upright | pinnate-glossy | rose-layered（facing / surface） | 花 | ✓ 修复后花朝外、不再露秃枝 |
| evergreen | 常绿结构灌木 | shrub-ovoid | tiny-glossy | — | 叶 | ✓ 修复后实心卵球，不再透出天空 |
| boxwood | 小叶黄杨 | dome | tiny-glossy | — | 叶 | ✓ 小叶圆球 |
| camellia | 山茶 | dome | glossy-ovate | rose-layered（facing / surface） | 花 | ✓ 修复后花朝外 |
| azalea | 杜鹃 | dome | small-ovate | funnel-mass（facing2 / surface） | 花 | ✓ |
| gardenia | 栀子 | dome | glossy-ovate | rose-layered（facing / surface） | 花 | ✓ 修复后白花朝外 |
| lilac | 紫丁香 | tree-shrub | heart | panicle（cross / surface） | 花 | ✓ 圆头小乔木 + 圆锥花序 |
| weigela | 锦带花 | shrub-arching | ovate | tubular-cluster（facing2 / surface） | 花 | ✓ 粉色管状花簇（管身在特写下偏淡） |
| spirea | 绣线菊 | shrub-mound-low | small-ovate | corymb-flat（flat / surface） | 花 | ✓ |
| nandina | 南天竹 | shrub-cane | pinnate-red | berry-cluster（cross / tips） | 叶 | ✓ 红色羽叶 + 直立茎 |

**乔木 / 藤本 / 地被（B2）**

| id | 中文名 | 体型 | 叶画笔 | 花画笔（布局 / 位置） | 选色 | 复审 |
|---|---|---|---|---|---|---|
| osmanthus | 桂花 | tree-round-dense | glossy-ovate | axillary-dots（facing / scatter） | 花 | △ 圆头密冠可认，金色小花散在冠内偏隐蔽 |
| maple | 鸡爪槭 | tree-layered | palmate | — | 叶 | ✓ 修复后分层掌状叶坐在枝端、叶背酒红不发黑 |
| crape-myrtle | 紫薇 | tree-vase | ovate | panicle（cross / surface） | 花 | △ 花瓶形树可认；花序在上层侧翼（2.46–3.52 m），特写机位只框到 3 m，仍多在画面顶边 |
| magnolia | 玉兰 | tree-upright | sparse-ovate | cup-large（facing2 / surface） | 花 | △ 灰干 + 稀疏卵叶 + 白杯花；逆光的杯花发灰，主要靠受光面辨认 |
| clematis | 铁线莲 | obelisk | ovate | star-flat（facing / surface） | 花 | ✓ 花架 + 星形花 |
| climbing-rose | 藤本月季 | obelisk | pinnate-glossy | rose-layered（facing / surface） | 花 | ✓ 修复后花 0.16 朝外 |
| honeysuckle | 金银花 | obelisk | ovate | tubular-pair（facing / surface） | 花 | ✓ |
| ajuga | 筋骨草 | spike-clump | small-ovate | spike（cross / tips） | 花 | ✓ 矮穗地被 |
| thyme | 铺地百里香 | mat | tiny | button-mass（flat / surface） | 花 | ✓ 贴地垫 |

**宿根（B3）**

| id | 中文名 | 体型 | 叶画笔 | 花画笔（布局 / 位置） | 选色 | 复审 |
|---|---|---|---|---|---|---|
| peony | 芍药 | clump | lobed-peony | peony-bomb（facing2 / tips） | 花 | ✓ 白色重瓣压在裂叶上 |
| phlox | 天蓝绣球 | clump | lanceolate | panicle-dome（cross3 / tips） | 花 | ✓ |
| astilbe | 落新妇 | clump | pinnate | plume（cross / tips） | 花 | ✓ 羽状叶 + 羽穗 |
| echinacea | 松果菊 | daisy-stems | lanceolate | cone-daisy（flat / tips） | 花 | ✓ 锥心菊；平面足迹 0.15 m 在画廊缩放下低于像素阈值 |
| rudbeckia | 金光菊 | daisy-stems | lanceolate | cone-daisy（深心） | 花 | ✓ |
| shasta-daisy | 大滨菊 | daisy-stems | lanceolate | cone-daisy（黄心） | 花 | ✓ |
| lavender | 薰衣草 | spike-clump | linear-grey | spike-lavender（cross / tips） | 花 | ✓ 灰绿细穗丛 |
| perennial | 蓝紫宿根组合 | spike-clump | linear-grey | spike（cross / tips） | 花 | ✓ |
| salvia | 林荫鼠尾草 | spike-clump | ovate | spike（cross / tips） | 花 | ✓ |
| catmint | 猫薄荷 | spike-clump | small-ovate | spike（cross / tips） | 花 | ✓ 修复后叶色 `#6f8a6a`，不再灰白 |
| delphinium | 大花飞燕草 | spike-clump | lobed | spike（cross / tips） | 花 | ✓ 修复后茎 0.6–0.75 H，高穗 |
| iris | 鸢尾 | fan | sword | iris-flower（cross / tips） | 花 | ✓ 剑叶扇 + 鸢尾花，修复后两张卡都受光 |
| daylily | 萱草 | fountain | strap | trumpet（facing / tips） | 花 | ✓ |
| hosta | 玉簪 | rosette | broad-ribbed | — | 叶 | ✓ 修复后莲座抬起（卡顶 1.06 H），宽叶有脉 |
| heuchera | 矾根 | rosette | lobed-round | — | 叶 | ✓ 修复后 0.77 H，不再是拳头大的团 |
| fern | 观赏蕨 | rosette（fallback） | frond | — | 叶 | ✓ **glTF**：Poly Haven 扫描蕨，修复后 `fit: "spread"` 缩到 0.6 m 冠幅；比画笔植物更"照片" |
| sedum | 八宝景天 | mound | fleshy-round | umbel-flat（flat / surface） | 花 | ✓ |
| dianthus | 石竹 | mound | linear | button（flat / surface） | 花 | ✓ |

**观赏草 / 球根（B4）**

| id | 中文名 | 体型 | 叶画笔 | 花画笔（布局 / 位置） | 选色 | 复审 |
|---|---|---|---|---|---|---|
| grass | 观赏草组合 | fountain | blade | bottlebrush-plume（cross / tips，固定米粉色） | 叶 | ✓ 修复后目录默认色改叶绿 `#8fa35c`，绿丛 + 草穗 |
| miscanthus | 细叶芒 | fountain-tall | blade | silver-plume（cross / tips，固定银白） | 叶 | ✓ 默认色 `#9aab63`，高喷泉 + 银穗 |
| carex | 苔草 | fountain-low | fine-blade | — | 叶 | ✓ |
| tulip | 郁金香 | bulb-stem | sword | cup-tulip（cross / tips） | 花 | ✓ 红杯 + 剑叶；平面足迹 0.15 m 在画廊缩放下约 3 px、低于阈值 |
| narcissus | 洋水仙 | bulb-stem | linear | narcissus-corona（facing / tips） | 花 | ✓ |
| allium | 大花葱 | bulb-stem | strap | allium-sphere（cross / tips） | 花 | △ 高茎紫球可认；十字布局的另一张卡在球面投影，球体约为显示色的 0.55 倍偏暗 |
| lily | 百合 | bulb-stem | lanceolate | trumpet-recurved（facing2 / tips） | 花 | ✓ |

自定义植物：`custom-<目录id>` 复用目录配方，其余按 `type:form` → `type` 兜底（`FORM_DEFAULTS` / `TYPE_DEFAULTS`，recipes.test 覆盖每种 type）。既有李子树（`Structures.ExistingTree`）走 `tree-round` 配方。

## 验证

阶段 5 验证 + 修复后重跑（1440×1000 视口、SwiftShader、scratch DB `dist/verify/garden-verify.db`，日志在 `dist/verify/*.log`）：

| 项目 | 结果 |
|---|---|
| `GOTOOLCHAIN=local go test ./...` | PASS：api / planting / prompts / rules / spatial / store（catalog / domain / imagegen / cmd 无测试） |
| `npm test` | PASS：55 个文件 / **534** 例（修复后重跑仍 534/534；基线 343 → 集成前 444 → 本轮 534，既有测试零删改；`PlantModel.test` 的蕨类断言按 `fit: "spread"` 更新为更强的冠幅 / 高度检查） |
| `npm run build -- --no-emptyOutDir` | PASS：`index-*.js` 1,575 kB（gzip 456 kB），2.1 s；只有常规的 > 1400 kB chunk 警告 |
| `npm run shots:fidelity` | PASS：默认设计 orbit / eye / plan + 保真度样例（绣球 ×3 李子树半阴床、薰衣草 ×6 挡土墙沿、鸡爪槭 ×1 西侧向阳床）eye / 三个特写 / plan，8 张 PNG + 联络表 + metrics；预算全部 PASS（上表）；样例设计结束时删除 |
| 离线断言 | PASS：装载 + 全部机位期间 `page.on("request")` 没有 127.0.0.1 / localhost 以外的请求（保真度与画廊两次运行） |
| `npm run shots:species` | 46 张特写 + 全景 + 平面 + 联络表；画廊三机位预算 PASS（活贴图 43.7 / 43.7 / 45.4 MiB）；平面足迹 44/46（缺 echinacea、tulip：小足迹低于 45 像素差阈值） |
| `npm run verify:scene` | PASS：桌面 1440×1000 colors=195 nonWhite=18921；移动 390×900 colors=102 nonWhite=4227 |
| `npm run probe:drag` | PASS：C / T1 / E / undoAfterE / F / G 全 true（第一次跑失败只因上一轮的 36×30 m 画廊设计被当最新设计打开 —— 截图脚本现在结束时清理画廊 / 样例设计；场景 E 在冷页面首次拖拽偶发滞后，重跑即过） |
| `npm run verify:plan` | PASS：zoom 75.14，花园 962×646 px 落在自由矩形内，常绿足迹 5/7 可见，平移 / 缩放 / 适应 / 切回环绕 / UI 开合全部通过（地面贴图与曝光没有动到纸底 / 草坪 / 床的像素采样） |
| `npm run verify:plan-edit` | PASS：缩放（Alt / 吸附）、旋转 90° / Alt 40°、吸附移动、吸边引导线、Alt 移动、平面拟合回归（常绿 5/7）；「平面符号」阈值按实例化改写（见上表） |
| `npm run verify:polygon` | PASS：四点小径 + 标签「小径 1」、顶点拖拽 + 撤销、山茶落在小径上报「通行净空」硬警告 |
| `npm run verify:closed-loop`（最后跑） | PASS：版本、brief、评审记录、效果图、清单、无模式植物编辑与布局另存链路全部通过；库里只剩「我的后院设计」 |
| 截图复审（阶段 4 / 6 / 7） | 联络表 + 24 种四组特写逐张看：无叠影（`stats().instances` 与配方部件一致）、无纯黑 / 纯白卡（芍药 / 草穗刻意白）、土 / 草坪 / 墙上阴影无痤疮、灌木与宿根脚下有接触阴影、地面贴图看不出平铺；平面模式默认设计 23 条标签、每组都留色盘 |

## 评审发现与修复（阶段 6 / 7）

三路只读评审（正确性 / 观感对照物种表 / 性能与回归）共 30 条，核实全部成立，修复提交 `e31e0f7`；要点也记在 [CHECKPOINT.md](plans/2026-09-04-stage2/CHECKPOINT.md)「阶段 2C 复审整改」。

| 编号 | 发现 | 修复 |
|---|---|---|
| V1 | 法线弯曲在顶点阶段做，双面卡的背面被 `normal_fragment_begin` 乘 `faceDirection` 翻成朝株心只剩环境光：同一棵槭树一半叶卡发黑、鸢尾一紫一黑、大花葱黑球、绣球藏青卡 | `wind.js` 顶点阶段只传视空间弯向 `vBend`，`#include <normal_fragment_begin>` 之后再 `mix(normal, vBend, uBend)`；wind.test 锁定片元补丁与顺序；槭 / 绣球 / 鸢尾特写两面都受光 |
| 2c-01 | 蕨类 `fit: "height"`：扫描件高 : 宽 ≈ 1 : 2.3，0.6 m 高的蕨铺成 1.28–1.67 m 宽（目录冠幅 0.6） | `manifest.json` `fit: "spread"`；PlantModel.test 改成按冠幅归一化 + 渲染 xz 包络 ≤ 1.1 × 冠幅 |
| 2c-07 / perf-01 | `getCardTexture` 插入后才淘汰，且一次挂 46 组时已装进网格、尚未 retain 的贴图被淘汰再重传；46 种的贴图键 117 个 ≈ 156 MiB（全 512px），画廊「40 张 / 55.9 MiB」是漏报 | 插入前淘汰到 `TEXTURE_LIMIT − 1`；`InstancedCards` 在 useMemo 里 `issueMaterial`、layout effect 里 retain + settle，淘汰跳过活着 / 已签发的材质；默认贴图 256px（只有 ≤ 20 个大卡画笔 512）；足迹卡只在平面模式烘；`species-gallery` 改核 `textureBudget()` 的活贴图（43.7 MiB PASS）并写 metrics.md |
| perf-02 | 取色器每个原生 input 事件都 `updatePlant`，每次烘一张 512px 贴图 + 材质 + 重建 InstancedMesh；`Planting` 的株位 memo 依赖整个 selection 对象 | `ThrottledColorInput`（`useThrottledColor`：首次立即、60ms 尾随、卸载冲刷）；株位 memo 只依赖 plantId / x / z / count / specimens；`releaseMaterial` 归零立即淘汰 |
| V2 | 观赏草 / 细叶芒 `colorTarget: leaf` 而目录默认色是草秆色，叶片被染成米色 / 银白 | 目录默认色改叶绿（`#8fa35c` / `#9aab63`，Go 目录 + `types.go` + `fixtures.js` + `commands.js` 同步）；`paintBlade` 明暗上限 1.12、尖端染色降低 |
| V3 | 玉簪 / 矾根莲座卡几乎平躺（卡顶 0.57 H / 0.37 H） | rosette lean [0.45, 0.9]、sizeRef 0.4；玉簪叶 0.42、矾根 0.3（卡顶 1.06 H / 0.77 H）；新 parts.test 断言 46 种卡包络高 ≥ 0.6 H、半径 ≤ 2.2 × 半冠幅 |
| V4 | 常绿灌木透出天空与地面、偏蓝 | 叶卡 0.3、shrub-ovoid 外壳 75%、`paintTinyGlossy` 加不透明内叶团、光泽 0.4 偏暖 |
| V5 / V6 / V9 | 月季秃枝 + 花侧视成薄片；山茶 / 栀子 / 藤本月季 facing2 双卡从视平线看是扁椭圆 | 月季叶 120 × 0.24、枝顶 [0.45, 0.8] H、花 0.15 `facing` minY −0.1；山茶 0.19 / 栀子 0.18 / 藤本月季 0.16 改 `facing`；`emitBloom` 上仰 0.45 → 0.3（≈ 23°） |
| V7 | 紫薇花序只在冠顶 16%（2.95–3.54 m） | bloom minY −0.2、数量 [18, 24]、尺寸 0.34（2.46–3.52 m，上层侧翼） |
| V8 | 大花葱球体烘成近黑 | 体渐变 1.05 → 0.8、小花 ≥ 0.92、`bakeRadial` 高光 0.26 / 阴影 0.14；剩余暗度来自十字布局自遮挡（遗留） |
| V10 / V11 | 球根叶卡半径 2.3–2.9 × 半冠幅；飞燕草茎只到 0.62 H、花架 0.70 H | bulb-stem k ≤ 1.5、叶 0.16–0.18（1.6–1.9 ×）；飞燕草茎 [0.6, 0.75] H；花架 `clamp(0.85 H, 0.9, 2.8)` |
| V12 / V14 | 绣球花球无不透明底、alphaTest 出洞；猫薄荷灰白 | `paintMophead` 先铺 `shade(color, 0.7)` 底盘再画大小花；绣球 minY −0.1；猫薄荷叶 `#6f8a6a` |
| V13 | 草坪在环绕视角偏淡（薄荷灰绿） | **未做**：改 `ground.js` 草坪底色 / dryMix 会牵动 verify 脚本的像素采样，留到下一轮连同曝光一起调 |
| 2c-02 | LOD 只每 8 帧修剪，拖拽时远组的 count 在满量与截断之间跳 | 上次 LOD 比例记在 ref，`fillInstances` 后立刻套用 |
| 2c-03 | 树干几何缓存无上限（结构缩放每 0.01 m 一份） | `trunkGeometryFor` 32 条 LRU，淘汰时 dispose（PlantBodies.test） |
| 2c-04 / 2c-05 / 2c-06 | `PlantBodies` 头注释与 `Planting` 的 visible 包裹矛盾；glTF 集群不提亮选中株；StrictMode 双调 useMemo | 注释改为「只有 ExistingTree 保留树干」；`selectedIndex` 透传到 `instancePlacement`（× `SELECTED_SHADE`，tested）；StrictMode 行为写进 InstancedCards 头注释 |
| perf-03 / 04 | 环绕视角也烘 canopy-top 足迹贴图；metrics 没说明程序数为何只核环绕 | `PartMesh` 非平面模式对 disc 返回 null；fidelity / gallery 的 metrics.md 注明程序累计与平面 +10 |
| perf-06 / 07 / 09 | ARCHITECTURE 仍写 GardenPlant / forms / FoliageCards；`verify-plan-editing` 阈值放宽未记录；`incoming/fern_02` 源文件入库未说明 | 架构文档 plants 子树与 5.6 重写（本文档提交再补光照 / 地面 / glTF / 预算 / 脚本）；阈值理由记进 CHECKPOINT.md；CREDITS.md 记录来源凭证与打包基线 |
| perf-08 | 每组一个 `WindClock`，每帧分配迭代器判断是否 writer | 模块级 writer 引用，非 writer 直接返回 |

## 架构决策（实际采用）

1. **一个物种组一次渲染、一个部件一个 `InstancedMesh`**：draw call 与株数无关（每组 ≤ 5 × 2 含阴影）；实例按株轮流排布，LOD 截断后每株都还在；`frustumCulled=false`（包围球按原点算会误剔除）。造型体不挂指针事件，命中 / 拖拽路径一行没动。
2. **精细感来自贴图不是几何**：画笔是纯函数（`ctx, size, { color, species, seed, random }`），一张卡画"一簇"，画完烘焙明暗；实时光照只给整体明暗与阴影。贴图 256px 为主（特写下 0.3 m 的卡只占约 150px），512 只给 ≤ 20 个大卡 / 细构图画笔。
3. **法线弯曲在片元阶段**（V1）：双面材质的 `faceDirection` 翻转之后再弯，正反面同向朝外；`customProgramCacheKey` 固定，全部叶卡一个 program。
4. **贴图缓存的生命周期由网格决定**：渲染期 issue → layout effect retain → 卸载 release；淘汰只碰没有引用的贴图，`textureBudget()` 报活贴图 —— 46 种同场 43.7 MiB 是真实数字而不是缓存上限。
5. **零资产、离线**：PMREM 由场景内 `Sky` 渲一次生成；地面贴图程序化并按世界坐标平铺；glTF 随构建打包、内置 meshopt；`shots:fidelity` 把「无外部请求」当验收项。
6. **平面模式不变**：不挂雾 / Sky / 阴影 / 接触贴片、曝光 1.0；每株一张足迹卡只在此时创建；`verify:plan` 的纸底 / 草坪 / 常绿足迹像素采样与阶段 1 相同。
7. **换模型删旧模型**：`GardenPlant.jsx` / `forms.jsx` / `FoliageCards.jsx` / 旧画笔一次性删除，没有保真度开关；既有李子树走同一配方。
8. **程序数按环绕视角核**：`gl.info.programs` 累计（进平面模式后 +9–10），预算「< 20」对环绕 17 成立，平面行只记录。

## 遗留

### 阶段 2C 未尽事项

- **AI 生成贴图（模块 D）未做**：没有 Gemini / OpenAI key；设计文档 03 §5 保留（`POST /api/imagegen`、色键去背脚本、`textureOverrides.js` 覆盖表）。有 key 后可按物种生成 flower-top / flower-side / leaf 三张覆盖画笔贴图。
- **glTF 资产只有观赏蕨**：Quaternius CC0 枫树无直链（poly.pizza API 需 key，官网只有 > 100 MB 整包），乔木全部程序化；Poly Haven 其他植物与目录物种不匹配。`@gltf-transform` 未安装（并行 worktree 禁止 `npm install`），`fern.glb` 只是无损重打包（980 KB 按需加载，未 meshopt 压缩 / 减面 / 离线归一化，运行时按包围盒归一化所以观感一致）；扫描件去掉了法线 / ARM 贴图并把 AO 烘进底色，仍比画笔植物更"照片"。关掉只需删 `manifest.json` 的 `models.fern`。
- **草坪偏淡（V13）**：环绕视角草坪读作薄荷灰绿（`#91aa68` 底色 + dryMix 0.15 + PMREM 0.7 + 半球 0.5，曝光 0.8）；`ORBIT_EXPOSURE` 降到 ~0.72 会更饱和（`dist/verify/exposure-probe` 有探针帧），但草坪 / 床 / 台地底色被验证脚本的像素采样钉住，留到下一轮连同 `GROUND_BUMP_SCALE`（0.3–0.55）、Sky-PMREM 亮度一起调；旋钮都是 `Environment.jsx` / `ground.js` / `ToneExposure.jsx` 的导出常量。雾从 0.55 × maxDistance（≈ 11 m）起，全景远角仍偏向背景色。
- **个别物种的观感**：大花葱球体约为显示色的 0.55 倍（十字布局的另一张卡在球面投影；要么单张 facing 卡、要么花卡不自遮挡）；紫薇花序已到上层侧翼但画廊特写只框 3 m，仍多在画面顶边；玉兰逆光的白杯花发灰；桂花 `scatter` 的金色小花在 250 张常绿叶卡里偏隐蔽（可提 count 或改 `surface`）；锦带花管身在 13 cm 卡上偏淡；facing2 的花（杜鹃 / 百合 / 芍药）从某些角度仍是薄片。
- **平面足迹**：画廊 44/46（松果菊、郁金香 0.15 m 的足迹在画廊缩放下约 3 px、株心 vs 土面色差 43 < 45），默认设计的常绿足迹 5/7（脚本最低要求，与阶段 1 相同）；地面贴图在平面模式也显示（材质共享，纸面 / 网格 / 足迹断言仍过），若要纯平涂可在 `view === "top"` 换材质。台地侧面仍是平涂 `#d2c09c`。
- **预算与缓存**：`gl.info.programs` 累计到 26–28（环绕 17 + 平面变体 + glTF 材质），一次会话摸遍所有模式会超过「< 20」的字面值；花贴图按选色缓存，颜色很多的设计会让 40 张 LRU 周转（`TEXTURE_LIMIT × 1.33 MiB ≈ 53 MiB` 上限）；`LOD_FAR_M = 22 m` 而环绕 maxDistance 20.5 m，只有全景远角的组会降到 `lod.farCards`。
- **命中与拖拽**：既有乔木的造型体在带 handler 的结构 group 之下，r3f 仍会对它的 InstancedMesh 求交（与旧 FoliageCards 相同，包围球每次重填时失效）；种植株的造型体没有 handler 祖先、永远不被求交。`probe:drag` 场景 E 在冷页面首次拖拽偶发滞后（重跑即过）。
- **验证脚本**：`verify-plan-editing` 的「平面符号」阈值按实例化改写（理由见 CHECKPOINT.md）；`species-gallery` / `model-fidelity-shots` 会写 scratch 库并在结束时删除自己的设计（`*_KEEP=1` 保留）；`data/garden.db` 里的默认设计仍有三株绣球 / 月季在床外（红色冲突菱形在每张截图里都有，是数据不是渲染）。vitest 偶发一次「Multiple instances of Three.js」警告（worker 模块缓存产物，非失败）。
- **文档 / 仓库**：`incoming/fern_02/` 的原始源文件（≈ 1.15 MB）刻意入库作来源凭证；打包基线主 chunk 1.58 MB（gzip 457 KB）+ fern.glb 980 KB，新增资产前对照。

### 下一步（计划 2B）

- **Workflow 2B 高级编辑**（裁决 11 / 12）：同物种多组（`PlantSelection.id`，「灌木月季 #2」，清单按物种合并）；⌘/Ctrl 加选、平面模式 Shift 框选、群移、⌘D 复制、对齐 / 等距；植物刷子（B + 沿床拖动按株距落株）；`useDragTool` 的 `group` / `brush` 目标与 `interactionStore.marquee / brush`。
- 计划外但记录在案：模块 D AI 贴图（需 key）；更多 CC0 glTF（乔木）；草坪 / 曝光调色；布局与设计合并为单文档 + 自动保存；后处理（peer 依赖不符）；地形从矩形平顶台地升级为高程 / 坡度。

---

# 迭代报告：阶段 2A —— 平面编辑器（2026-09-04）

> 日期：2026-09-04。分支 `stage2/route-c`（阶段 1 已 fast-forward 合回 `main`），基线 commit `c499a92`（阶段 2 执行计划 + 三份设计 + 阶段 1 的 before 截图）；本轮 5 个功能提交（`6bdc960` 后端表面 / `6e5c455` 多边形几何与渲染 / `cfb6071` 平面符号 / `08cc9d0` 手柄 / `ca3aab1` 吸附标注）+ 5 次合并 + 集成 `365274f` + 多边形工具 `51d7b79` + 验证脚本 `cfaa969` + 评审修复 `405f621` + 本文档提交。
> 本轮迭代目标：落实 [docs/plans/2026-09-04-stage2/00-plan.md](plans/2026-09-04-stage2/00-plan.md) 的 Workflow 2A —— 把阶段 1 做出来的正交平面模式变成真正的平面编辑器：平面符号与标签、缩放 / 旋转手柄、网格 / 边缘吸附与尺寸标注、多边形床位与表面材质。两份设计（[编辑器功能](plans/2026-09-04-stage2/01-editor-features-design.md) / [多边形与表面](plans/2026-09-04-stage2/02-polygon-surfaces-design.md)）同目录，计划里的技术裁决优先于设计文本。
> 结论先行：一个 workflow 7 个阶段（P / G / F1 / F2 / F3 五路 worktree 并行 → 集成 → 多边形工具（串行）→ 验证 → 三路只读评审 + 核实 → 修复 → 文档）完成，中途按用户要求暂停过一次（`CHECKPOINT.md`）并从缓存恢复。四项验收全部通过：平面标签中心可抓到植株、东边手柄拖 1m 宽 +1 且西边不动、吸到平台西边出红线、画四点小径后山茶落上去报「通行净空」；`npm test` 从 151 例增至 343 例，既有测试零删改。

## 目标

计划表「2A 平面编辑器」四行，不加范围：

1. **平面符号与标签**：俯视下每株冠幅圆 + 每组「名称 ×数」标签 + 床 / 禁植区 / 台地 / 结构描边与名称；标签不拦截指针（标签中心仍能抓到植株）；「平面符号」开关可隐藏叶片。
2. **手柄**：选中床 / 禁植区 / 台地 / 结构出现 8 个缩放手柄（圆形为半径手柄）+ 结构旋转手柄；拖东边手柄 1m → 宽 +1、西边世界坐标不变；一次手势一条历史（「调整X尺寸」/「旋转X」）。
3. **吸附与标注**：移动 / 缩放吸 0.1m 网格与其他项边缘（0.15m 内出红色引导线），Alt 临时反转，工具条「吸附」开关；拖动时显示「3.40 m × 1.90 m」。
4. **多边形与表面**：建造面板可画多边形种植床 / 禁植区，可添加小径 / 铺装 / 砾石 / 草坪 / 木平台（逐点绘制、Enter 闭合、Esc 取消；矩形可「转为多边形」；顶点可拖、边中点可插入、Delete 删点）；植株落在小径上触发「通行净空」硬警告，落在草坪 / 砾石上不报表面冲突；内置模板的中央台阶变成小径表面。

全局约束：零回归 —— `go test`、`npm test`（151 例保留）、`build`、`verify:scene`、`verify:closed-loop`、`probe:drag`、`verify:plan` 全绿；aria-label 与导入路径冻结；场景签名只追加；不加依赖；换新机制必删旧机制。

## 本轮改动（按验收项）

| # | 验收项 | 做了什么 | 验收数据（阶段 4 验证 + 修复后重跑，1440×1000 视口，`dist/verify/*.log`） |
|---|---|---|---|
| 1 | 平面符号与标签 | `scene/planSymbols.js`（纯函数：冠幅圆 / 组标签 / 模板项描边与标签 / 缩放阈值 / 错行与预算）+ `PlanSymbols.jsx`（冠幅圆两个 InstancedMesh、描边 drei `Line`、标签 drei `Html` 经 `PlanLabel.jsx`，`zIndexRange=[12,1]`、`pointer-events:none`）；`Planting foliageVisible` + `interactionStore.planStyle`；工具条「平面符号」开关（plan 视角才出现，放在冻结的「3D 视角控制」组之外） | `verify:plan-edit` 步骤 1：23 条标签；「灌木月季 ×4」中心距该组单株质心投影 1.4px；在标签中心按下抓到的是 灌木月季；「西侧向阳花床」可见。点「平面符号」：`data-scene-signature` 不变，draw call 2039 → 82 → 2038，32 个株心采样里 4 个像素色变化 > 30（最大 evergreen-5 Δ44，叶片隐藏后露出冠幅圆） |
| 2 | 缩放 / 旋转手柄 | `interaction/handleMath.js`（局部坐标系与 `Structures` 的 `rotation.y = −θ` 一致、按下快照、对边固定、手柄水平面求交、最小尺寸、光标）+ `scene/TransformHandles.jsx`（mesh 手柄，`calculateScaleFactor` 每帧钉像素大小，12px 隐形命中球，旋转手柄局部北侧 28px + 虚线牵引，台阶无旋转手柄）；`useDragTool` 加 `handle` 目标、`modifiers` 快照与 `snapper` 接缝；补丁走 `onResizeTemplateItem → updateTemplateItem`，不加新命令 | 步骤 2：东边手柄悬停光标 `ew-resize`；按住 Alt 向东拖 1m → 宽 3.4 → 4.4、中心 X −3.9 → −3.4、西边世界坐标 −5.6 不变，标注「4.40 m × 1.90 m(−3.40, −0.55)」，撤销标签「调整西侧向阳花床尺寸」，撤销一次签名逐字复原且历史为空；吸附开启再拖 → 运动边吸到台阶下石板平台西边 −1.125（红色引导线 id=stair-landing）→ 宽 4.475、中心 X −3.3625，标注「4.475 m × 1.90 m」；选中平台拖旋转手柄四分之一圆弧 → 90°、标注「90°」、撤销标签「旋转台阶下石板平台」；Alt 拖到 40° 方向 → 40°（不是 15° 的倍数） |
| 3 | 吸附与尺寸标注 | `interaction/snapping.js`（`createSnapper`：0.1m 网格 + 其他项边 / 中心线 + 花园边界；吸边不吸中心、边优先于网格、每轴一条引导线、旋转结构只吸尺寸与中心、植株仅平面模式吸中心、Alt 反转）+ `SnapGuides.jsx`（红色虚线）+ `DragDimensions.jsx`（drei `Html` 标注）；`interactionStore.snap / guides`（偏好存 localStorage `garden.snap`）；工具条「吸附」开关；快捷键说明加 Alt 行 | 步骤 3：拖平台向南 0.9m → 北边吸到 0.1 网格、中心 Z 2.9（中心 X 保持 0）；向西拖到西边距西侧花床东边 0.03m → `guides` 含 `{axis:"x", value:−2.2, id:"sunny-west-bed", edge:"max"}`，`.drag-dimension`「2.25 m × 1.80 m(−1.075, 2.05)」，落点西边 = −2.2；按住 Alt 向南 0.35m → 中心 Z 2.35（不在网格上）、无引导线。截图自审确认引导线在原生分辨率下沿 x=−1.125 有 191 个红色像素 |
| 4 | 多边形与表面 | 后端：`GardenTemplate.Surfaces` 第三列表、`SpatialArea.points`（相对锚点）、`SurfaceKinds`、`spatial.PointInPolygon / IsSimplePolygon / ValidateTemplate`、`rules` 的 `surface_conflict` / `path_clearance`、brief 的 surfaces、内置 `stair-path` 改六边形小径、POST / PUT 模板 400 校验。前端：`geometry.js` 多边形 helpers（与 Go 相同夹具单测）、`Terrain` 的 `ExtrudeGeometry` / `ShapeGeometry` + `surfaceMaterials.js` 程序化贴图、`markers.PolygonOutline`（软渲染退化 lineLoop）、`PolygonHandles` / `DrawPreview`、`usePolygonDraw`（window 级监听、≤3px 点击、Enter / Esc / Backspace、拒绝原因进状态栏）、`useDragTool` 的 `vertex` 目标（插入 + 拖动一条历史）与绘制守卫、7 个多边形命令、建造面板「多边形种植床 / 多边形禁植区 / 小径 / 铺装 / 砾石 / 草坪 / 木平台」、选中卡「表面类型」「转为多边形」顶点行 | `verify:polygon`：「添加小径」进入绘制（十字光标、工具条换绘制提示、签名不变）→ 草坪空白四点 + Enter → 签名多出 `polygon:path` 段，锚点 (2.6, 2.4)、顶点 [1.6,1.9] [3.6,1.9] [3.6,2.9] [1.6,2.9] 全在 0.1 网格上，标签「小径 1」，选中卡「顶点 4 个」；拖第 0 个顶点 (1.6,1.9)→(2.9,2) 后 ⌃Z 签名逐字复原；「保存布局」→ 种植模式「添加山茶」落在小径中央 → 硬警告「山茶 阻挡了「小径 1」的通行净空」。Go：`(0, 0.8)` 解析为 `SurfaceID == "stair-path"`，默认设计仍零硬警告，2 点多边形 / 自交 / 未知材质 POST → 400 |
| 附 | 回归 | 探测 / 平面模式脚本改为共用 `scripts/lib/garden-verify.mjs`，断言不变 | `probe:drag` ACCEPTANCE PASS {C, T1, E, undoAfterE, F, G}：E 在 (884,308) 抓绣球平移 150px 后仍是绣球且撤销复原；F 30 步落点 −1.825 … 3.125 `backJumps=[]`（边吸附开启仍单调）；G 平面模式落点单调、zoom 恒为 68.11。`verify:plan`：fit zoom 75.14、target [−2.183, 0, −0.333]、花园 962×646px 落在自由矩形 [314,106]–[1440,946] 内、常绿 5/7 可见、平移 Δx −2.662、缩放 79.095 / 夹到 75.14、切回环绕 position 移动 9.31m 而 target 0.000m |

## 架构决策（实际采用）

1. **表面是第三个列表 `template.surfaces`**，不塞进禁植区：禁植区 = 看不见的约束，表面 = 看得见的材质，每种材质在 Go `SurfaceKinds` 里声明 `BlocksPlanting`（path / paving / deck 阻挡，lawn / gravel 不阻挡）。`shape: "polygon"` 同时适用于三个列表，**多边形 `points` 是相对锚点的偏移**，锚点 = 质心，归心只在前端 `normalizePolygonArea`（唯一写入者）做，Go 只校验（3..64 点、坐标有限、相邻不重复、不自交、面积 ≥ 0.01）。内置 `stair-path` 改为旧矩形子集的六边形小径，默认设计仍零硬警告；数据库零迁移，旧自定义模板里残留的 `stair-path` 禁植区在规则层保留 `path_clearance` 文案。
2. **多边形渲染**：床 `ExtrudeGeometry`、表面 / 禁植区 `ShapeGeometry`，2D 点用 `(x, −z)`（单测锁定）；描边与引导线用 drei `Line`（像素线宽），软渲染下退化原生 `lineLoop`；表面材质先纯色后程序化 CanvasTexture（离线、零资产、按种类缓存、按米制 UV 重复）。
3. **标签用 drei `Html`** 而不是 troika `Text`（离线要自带 CJK 字体子集且小字发糊）：`zIndexRange=[12,1]` 压在面板之下、`pointer-events:none`、缩放阈值（植物 ≥ 40 px/m、模板项 ≥ 24 px/m）、总数 ≤ 30（超出先留选中项，再模板项，最后植物组）；评审后加了相撞往下错行（按固定米制标签框贪心估算）。叶片默认保留，「平面符号」开关用 `<group visible={false}>` 隐藏（命中代理照常）。
4. **手柄用 mesh**（走 r3f raycast，与命中代理同机制），每帧 `calculateScaleFactor` 保持像素大小；指针与**手柄所在水平面**求交（不用地形求解，跨台地不会不连续）；按下快照、对边固定、幂等；全部复用 `updateTemplateItem`，不加新命令。与设计的偏差：自由拖动尺寸步进 0.01m（设计 0.05；模板里有 0.38 / 0.15 这类尺寸，按下不动不能产生幻影变化）、中心只清理浮点尾数（设计 roundTo 0.01；否则固定边会动）。
5. **吸附只经一个 `snapper` 接缝**进入 `useDragTool`（`move / edge / size / angle / end`），吸边不吸中心、边优先于网格、每轴一条引导线、Alt 反转（Shift 语义不动）。吸到的值**原样提交**：设计里 `snapper.move` 之后仍 `roundTo 0.05`，但 2.25m 宽的平台半宽 1.125 吸到候选边后会被再挪 0.025，集成时去掉了这层取整，签名因此可能出现 −3.375 / 4.475 这类三位小数，验证脚本改为断言项的边而不是中心。顶点默认在命令层吸 0.1 网格（键盘微调 / 无吸附器的调用方），拖拽路径与卡片输入传 `snap:false`（评审 C1）。
6. **多边形绘制是 window 级监听的会话**（`interactionStore.draw`），OrbitControls 保持可用，click 判定 ≤ 3px；顶点目标 `{ kind: "vertex", areaKind, id, index, insert? }` 走 `useDragTool`，插入 + 拖动合成一条历史；`shouldIgnorePointerMissed` 在绘制中为真。同一时刻只有一个活的工具：库按钮 attach / 拖入画布 / 种植 ↔ 建造切换先取消绘制，绘制中 `beginDrag / beginAttach` 拒绝（评审 UX-01 / 02）。无画布（jsdom、场景未就绪）时表面按钮退化为默认矩形（冻结的 Workbench 测试断言「添加小径」得到 3×0.9 矩形），床位 / 禁植区退化为默认多边形；真实应用里五个表面按钮全部进入绘制。
7. **并行策略沿用阶段 1**：五路功能 agent 各自 worktree、文件所有权不重叠，共享文件（`useDragTool` 的 `snapper` 接缝由 F2 预留、`interactionStore` 各加自己的键、`styles.css` 的 `@import`）由集成步一次接线；多边形工具因为要改 commands / editorStore / useDesignEditor / useDragTool 串行执行。合并冲突只落在 `interactionStore` 初始形状与 `styles.css` 的 `@import` 行。
8. **纯函数与桩**：几何（`geometry.polygon.test` 与 Go 用相同夹具）、手柄数学、吸附、平面符号、绘制工具全部在 jsdom 单测；`src/test/setup.js` 装内存 localStorage（Node ≥ 22 的实验性 localStorage 在 jsdom 里不可用）；WebGL 行为交给 Playwright（`verify:plan-edit` / `verify:polygon` / `verify:shots-2a`），三个探测脚本共用 `scripts/lib/garden-verify.mjs`。
9. **命名与 id**：新表面 / 禁植区取第一个空闲序号（「小径 1」即使内置小径存在；删掉再加复用名字），床位 / 台地沿用 length+1；模板项 id 仍是 `${kind}-${Date.now()}`。

## 验证

| 验证 | 结果 |
|---|---|
| `GOTOOLCHAIN=local go test ./...` | ✅ internal/api、planting、prompts、rules、spatial、store 全部 ok（cmd/server、catalog、domain、imagegen 无测试文件）；新增多边形判定 / 校验 / 表面规则 / brief / 模板 API 用例，`TestResolvePositionClassifiesPlantableAndExcludedAreas` 按设计 2.6 改为断言 `(0,0.8).SurfaceID == "stair-path"`（加强而非删除） |
| `npm test`（vitest 4.1.9） | ✅ 验证阶段 33 个文件 / 325 用例；评审修复后 33 个文件 / **343 用例**；既有 151 例全部保留未改 |
| `npm run build -- --no-emptyOutDir` | ✅ vite 7.3.6，`index-*.js` 1,334 kB（gzip 381 kB）/ `index-*.css` 25.97 kB |
| `npm run verify:scene` | ✅ 桌面 1440×1000：colors=347 nonWhite=18277；移动 390×900：colors=185 nonWhite=4113 |
| `npm run verify:closed-loop`（scratch DB `dist/verify/garden-verify.db`，最后跑） | ✅ 版本 → brief → 评审记录 → 效果图（mock）→ 清单 → 整组微调改签名 → 建造模式加平台 / 步进高度 / 恢复默认地形 / 布局另存 |
| `npm run probe:drag` | ✅ ACCEPTANCE PASS {C, T1, E, undoAfterE, F, G}（数字见上表；脚本只改为引用共用辅助，断言不变） |
| `npm run verify:plan` | ✅ 拟合 / 采样 / 平移 / 缩放 / 适应花园 / 切回环绕 / 切页签与收栏不改相机 全部通过（脚本引用 `scripts/lib/garden-verify.mjs`，断言不变） |
| `npm run verify:plan-edit`（新，`scripts/verify-plan-editing.mjs`） | ✅ 标签与符号开关、缩放 / 旋转手柄（Alt 自由 + 吸边 + 撤销标签）、网格 / 边缘吸附与尺寸标注、最后重跑平面拟合回归（zoom 75.14、962×646px、常绿 5/7）且签名回到初始值 |
| `npm run verify:polygon`（新，`scripts/verify-polygon.mjs`，写 scratch DB） | ✅ 画小径（四点吸附 + 标签 + 顶点 4 个）、拖顶点 + ⌃Z 复原、山茶落在小径上触发「通行净空」 |
| 截图自审（`npm run verify:shots-2a`，1440×900，16 张） | ✅ 01 平面标签 / 02 平面符号 / 03 床位手柄 / 04 缩放 + 标注 + 引导线 / 05 平台旋转手柄 / 06 绘制小径 + 顶点手柄 / 07 表面选中卡 + 顶点行 / 08 建造面板 / 09 工具条开关：无重复或叠影几何（各组只画一次、符号模式干净隐藏叶片），标签是不遮花园的小丸，8 个缩放手柄 + 虚线牵引的旋转手柄清晰可读，引导线与尺寸标注可见，多边形 4 顶点 + 4 中点手柄 + 标签，入口（多边形种植床 / 三种禁植区 / 五种表面、「符号」「吸附」开关）3 秒可见。发现并修复 2 处缺陷：绘制预览与选中多边形描边沉到床板下面；「成年李子树」标签完全盖住「李子树根系保护区」。注：被验证的保存设计本身得分 0（19 条既有硬警告：月季 / 绣球 / 黄杨在床外），红色冲突菱形是数据不是 UI 缺陷 |

## 评审发现与修复（阶段 5 / 6）

三位只读评审员（正确性 / UX 对照审查清单 / 回归与边界）并行给出 findings，核实员用 node 对真实模块逐条复现后再修，修完重跑验证（`405f621`）：

| 编号 | 问题（已复现） | 修复 |
|---|---|---|
| C1（必修） | `moveVertexCommand` 无条件再吸 0.1 网格，吸附器的边吸附（引导线 x=1.125）与 Alt 结果都被覆盖：请求 (1.125, −0.5) 存成 (1.1, −0.5)，卡片 0.01 输入 1.25 存成 1.3；违反裁决 5「边吸附优先于网格、Alt 反转」 | 命令加 `{ snap = true }`；门面 `dragVertex` 与卡片顶点输入传 `snap:false`；顶点精度保持 0.01（`geometry.polygon.test` 钉住 1.234 → 1.23），吸到 x.xx5 候选边时偏 5mm 记入已知局限 |
| C4（合并 REG-2，必修） | 表面出现前另存的自定义模板带 `stair-path` 矩形禁植区，`resetTerrain` 拷回内置表面后同 id 并存：同一株报两条相同的「通行净空」、重命名表面改到禁植区 | `resetTerrainCommand` 去掉与内置表面同 id 的禁植区；`renameArea(id, name, { kind })` 按选中种类找；`rules.go` 在 `SurfaceID == FeatureID` 时不重复报；模板迁移未做（运行时兜底） |
| UX-01（必修） | 种植 / 建造切换不取消绘制：会话监听继续在种植模式落顶点、所有植株按下都被绘制守卫吞掉、Enter 还能在种植模式提交多边形 | `switchEditTarget` 先 `cancelDraw` |
| UX-02（合并 REG-1，必修） | 绘制中点库按钮 / 拖入画布：两套 window 监听同吃一次点击（既落顶点又落对象），第一次 Esc 被绘制工具吞掉 | `addAndAttach` / `placeFromPalette` 先 `abandonDraw()`；`useDragTool.beginAttach` 在 `interactionStore.draw` 非空时返回 false |
| UX-03（必修） | 无标签碰撞处理：栅栏标签藏在「常绿结构灌木 ×8」下，「中央台阶与平台 / 中央台阶 / 灰色砌块挡土墙」三条叠在 y≈463/475/486；CSS 里已有一条按例特判 | `planSymbols.stackLabels`（固定米制标签框贪心首次适配，错行 → `translateY(级 × 22px)`）+ `budgetLabels`（≤ 30，选中 > 模板项 > 植物）；整园宽的挡土墙 / 栅栏改锚在西端；删除那条特判 CSS |
| UX-04（必修） | 绘制草坪表面时预览色 #9cb86f 与草坪地面 #91aa68 只差 19 个 RGB 单位，几乎看不见 | `drawPreviewStroke`（材质色压暗 0.6，与草坪地面差 ≈ 87）用于折线 / 橡皮筋 / 闭合虚线 / 顶点，草坪 / 砾石填充加到 0.35 |
| C2 | 角手柄同时吸 x 与 z 时，第二轴的 `setGuides` 抹掉第一轴的引导线（`ne` 手柄吸到平台西边但 `guides=[]`） | `createSnapper` 按轴保存引导线，`edge()` 同时发布两轴，`move()` / `end()` 重置 |
| C3 | 边中点插入 + 拖动时 `interactionStore.drag.target` 一直带 `insert:true, at`，`DragDimensions` 的 (x, z) 读数整段冻结在边中点 | `beginVertex` 在 `onInsertVertex` 之后从 store 目标里去掉 `insert / at`（会话目标不变，`onDragEnd` 仍拿到插入目标） |
| C5 | 两个顶点时点首顶点：`isClosable` 需要 ≥ 3 点，落到 `addVertex` 后第三点与首点重合，Enter 报误导性的「边不能相交」 | `addVertex` 在 < 3 点时点到首顶点按「顶点不足」拒绝 |
| UX-05 | 「平面符号」模式下现有乔木仍显示照片级树冠，而且描边是 2.9m 方框 | `foliageVisible` 透传到 `Structures.ExistingTree`；`structureOutlinePoints` 把 `tree` 画成 48 段圆 |
| UX-06 | 吸边后卡片显示 −3.3625 / 4.475 而拖动标注只显示「4.47 m」（存储值必须精确，脚本按 1e-6 断言） | `DragDimensions.fixedMeters` 显示最短的精确 2–4 位小数（「4.475 m × 1.90 m(−3.3625, −0.55)」） |
| UX-07 | 新矩形禁植区默认名「禁植区（如小径）」、卡片提示仍说小径净空，而小径现在是表面 | 默认名「禁植区（如管线 / 设备）」，提示指向「表面」 |
| UX-08 | 停靠选中卡（32vh）后建造面板被裁到「种植床 / 多边形种植床」，三种禁植区与整组表面按钮都在折叠线以下 | 停靠时隐藏面板说明段与标题注释（`plan-layout.css`），结构库 / 种植区域 / 表面三组全部可见 |
| REG-3 | 每一拖拽帧 `itemOutlines / itemLabels` 返回新数组 → drei `Line` 重建几何、`Html` 嵌套 root 重渲染（≈ 10 条线 + 15–20 个 root / 帧） | `OutlineLine` 按值键 `React.memo`，`PlanLabel` 按原始 props memo；测试断言结构相同的克隆重渲染 0 个叶子、移动一个床只重渲染一条线一条标签 |
| REG-4 | 新的反向依赖：store → interaction（`DRAW_HINT`）、interaction → hooks（`isTypingTarget`）、interaction → scene（`rotatedRectCorners`） | `rotatedRectCorners` 归 `geometry.js`、`DRAW_HINT` 归 `labels.js`、`isTypingTarget` 归 `interaction/dom.js`（旧位置保留 re-export） |
| REG-6 | `nearestVertex / relativePoints / SNAP_MAJOR_M / HANDLE_KINDS` 只被测试引用 | `normalizePolygonArea` 用 `relativePoints`、`isClosable` 用 `nearestVertex`、`PlanGrid cellSize = SNAP_MAJOR_M`、`beginHandle` 用 `HANDLE_KINDS` 拒绝未知手柄 |
| REG-7 | `ARCHITECTURE.md` 的目录 / 交互模型 / 测试数字过期 | 修复提交刷新 + 本次文档提交补数据模型 / 校验 / 决策 |
| REG-5（跳过） | 三份轮廓构造器（`geometry.areaPoints` 32 段绝对 / `Terrain.areaOutline` 48 段相对 / `planSymbols.areaOutlinePoints` 48 段绝对）与 `snapping.clean` / `handleMath.clean` / `geometry.roundTo` 两套取整重复；同名 `snapPoint` 签名不同 | 跨模块重构且数值等价性被多处测试钉住，本轮不动，记入遗留 |

## 遗留

### 阶段 2A 未尽事项

- **REG-5 未归并**：三份轮廓构造器与两套取整 helper（`snapping.js` toFixed(6) / `handleMath.js` toFixed(4) / `geometry.roundTo`）并存；`geometry.snapPoint(x, z, step)` 与 `snapping.snapPoint(point, step)` 同名不同签名（`snapping.test` 按名导入，改名会破坏测试）。
- **顶点精度 0.01m**：吸到 −1.125 这类候选边时顶点落在 −1.12 / −1.13（矩形项的边则精确到 −1.125）；提到 0.005 要改 `geometry.polygon.test` 的期望。
- **标签去重叠是估算**：按拟合缩放（≈ 70 px/m）的固定米制标签框估算，深度放大后可能多错几行；没有真正的像素级碰撞检测。
- **现有乔木仍用叶卡树冠**（`ExistingTree` → `FoliageCards`），符号模式下的隐藏没有 jsdom 测试（`<group visible>` 布尔属性在 mock fiber 里观察不到）；2C 裁决 9 会用程序化配方替换。
- **表面只在绘制路径下是多边形**：把表面按钮拖到画布、或无画布（jsdom）时只放默认矩形（冻结测试要求「添加小径」得到 3×0.9 矩形）；再「转为多边形」即可。
- **验证脚本对数据状态有依赖**：`verify:plan-edit` 步骤 1「按标签中心抓到月季」只在月季围绕组质心的库状态下成立（默认库里质心离每株 0.9m，超出 0.55m 的代理半径）；应改为按某株投影落在标签框内的植株。`verify:polygon` 会写库（保存布局另存内置模板副本并改设计的 templateId），要用 `GARDEN_DB_PATH=dist/verify/garden-verify.db`，并在 `probe:drag` / `closed-loop` 前重启一份干净副本。
- **模板校验的范围**：只在 POST / PUT `/api/templates` 校验；已入库模板与 `POST /api/evaluate` 的 `DesignState` 请求体不再复验，内置模板不经 API（`TestValidateTemplate` 覆盖 `catalog.DefaultGardenTemplate`）；`encoding/json` 会把少于 2 个元素的点数组补零、多余的丢掉，没有再加守卫。
- **表面重叠的判定差异**：Go `ResolvePosition` 在同一点上阻挡种植的表面优先于可种植的（与列表顺序无关）；前端命中测试按「列表里第一个」，只在草坪 / 砾石与小径 / 铺装 / 木平台重叠处不一致。`brief.constraints[].kind` 对禁植区是形状名、对阻挡表面是 prompt 名词。
- **内置小径的锚点** `(0, 0.65)` 不是质心 `(0, 0.635)`（冻结的契约数字，Go 只校验）：第一次在前端拖它的顶点会把锚点归心 1.5cm，绝对轮廓不变。`fixtures.js` 仍缺 Go 目录里的第三个禁植区 `retaining-wall-setback`（既有测试依赖当前列表）。
- **旧自定义模板未迁移**：表面出现前另存的模板仍带 `stair-path` 矩形禁植区，靠规则层去重与 `resetTerrain` 兜底；没有做一次性迁移。
- **手柄细节**：命中球固定 12px（设计里可选的触摸 18px 未做）；环绕视角下手柄也在项的顶面（高结构的手柄离地面较远）；`handles.css` 用了 `:has()`（Chromium / WebKit / Firefox ≥ 121）。
- **其他**：模板项 id 仍是 `Date.now()`（同一毫秒连发会撞）；`DragDimensions` 的负坐标用 U+2212；vitest 偶发一次「Multiple instances of Three.js」警告（worker 模块缓存产物，非失败）；被验证的保存设计 `data/garden.db` 本身得分 0（既有的月季 / 绣球 / 黄杨出床警告），本轮未动。

### 下一步（计划 2C / 2B）

- **Workflow 2C 精细植物**：光照 / 环境 / 地面（PCFShadowMap、阴影相机覆盖整园、半球光 + Sky 生成 PMREM、程序化草坪 / 床土 / 护根贴图、实例化接触阴影贴片）；46 种物种配方（体型模板 × 叶画笔 × 花画笔，每个 part 一个 InstancedMesh，风摆与法线弯曲），删除 16 个造型器 / `FoliageCards` / 256px 画笔；draw call ≤ 300（默认设计今天 2039）；glTF 管线可选。
- **Workflow 2B 高级编辑**：同物种多组（「灌木月季 #2」，清单按物种合并）；⌘/Ctrl 加选、平面模式 Shift 框选、群移、⌘D 复制、对齐 / 等距；植物刷子（B + 沿床拖动按株距落株）。
- 计划外但记录在案：布局与设计合并为单文档 + 自动保存、AI 生成贴图（无 key）、后处理（peer 依赖不符）、地形从矩形平顶台地升级为高程 / 坡度。

---

# 迭代报告：路线 C 阶段 1 —— 让拖拽听手（2026-09-03）

> 日期：2026-09-03。分支 `stage1/route-c`，基线 commit `2d6cdd1`（08-14 的模式二分改动 + 审查文档 + 探测脚本已提交为干净基线），共 19 个功能提交 + 本文档提交。
> 本轮迭代目标：落实 [docs/UX-AUDIT-2026-09-01.md](UX-AUDIT-2026-09-01.md) 第一阶段的 6 件事 —— 让拖拽跟手、补齐撤销 / 悬停 / 拖入 / 快捷键、把俯视做成真正的正交平面图。执行计划与技术裁决见 [docs/plans/2026-09-03-stage1/00-plan.md](plans/2026-09-03-stage1/00-plan.md)，三份设计（交互层 / 状态层 / 平面模式+布局+拆分）同目录。
> 结论先行：不换引擎；一个 workflow 8 个阶段（拆分 → A/B/C 三路 worktree 并行 → 集成 → 拖入画布 → 验证 → 三路只读评审 → 修复 → 文档）完成；审查报告里跨越 0.82m 台地高差就飞走的 C / T1 两个用例现在都"松手后仍在指针下"。

## 目标

审查报告确认"功能都在但很难用"缺的是三层根基，本轮只做第一阶段的 6 项，不加范围：

1. **拖拽机制**：指针被投到"按下时高度固定的隐形平面"上，跨台地高差就失准（A1），抓花头第一帧跳心（A2），重叠植株 19% 误选且无悬停反馈（A4），新对象总叠在同一点（A3）。
2. **编辑器基础设施**：没有撤销 / 重做、键盘操作、从库拖入（B1 / B2）。
3. **画布与视图**：1440 宽下画布可见区仅 45%，俯视是透视预设、一拖就转走（C1 / C2 / C3 / C4）。

全局约束：零回归 —— `go test`、`npm test`（既有 25 例全保留）、`build`、`verify:scene`、`verify:closed-loop` 全绿；aria-label 与导入路径冻结；换新机制必删旧机制。

## 本轮改动（按验收项）

| # | 验收项 | 做了什么 | 验收数据（阶段 5 验证，1440×900 视口） |
|---|---|---|---|
| 1 | 地形射线取代虚拟平面 | `interaction/pointerToGround.js`：指针射线与 {0} ∪ 台地标高逐平面解析求交，只接受 `groundYAt` 相符的交点，台地侧壁 slab 法兜底返回墙顶边缘点；拖台地时排除自身；无命中时粘住上一有效点。`DragPlane` / `useDragSession` 删除 | 探测脚本 C（草坪 → 台地）：hydrangea-2 (3.87,3.67)→(0.31,0.12)，松手后指针下仍是绣球；T1（台地 → 草坪）：(−0.25,−0.46)→(3.87,3.67)，同样跟手；A / B / D 同样 `underCursorAfter.dragging=true` |
| 2 | 抓取偏移 | 按下时记录水平偏移与 `grabHeight`，求解时把地形整体抬高 `grabHeight` 再求交 —— 花头而不是根部始终在指针下，跨标高也成立 | 新用例 E：在初始状态沿列向上逼近绣球命中体上缘，在上缘下方 4px 的 (884,308) 抓起平移 150px，(1.72,−1.83)→(0.27,−0.67)，松手后同点仍抓到绣球 |
| 3 | 悬停高亮 + 光标 + 命中代理 | 每株一个 `visible={false}` 共享圆柱命中体（`HitProxy.jsx`），16 个造型器与叶卡不再挂指针事件；悬停：植株白色细地环、结构 / 床位 / 台地白色足迹描边、光标 `grab`（分层光标 `cursor.js`，离开写 `""`）；重叠植株只高亮最近一株 | 截图 03/03b：细白环 + `body.style.cursor === "grab"`，离开后清空；审查时 15/81 点误选的成因（叶卡透明矩形参与求交）已消除 |
| 4 | 从库拖入画布 + 点击后吸附指针 | 点击库按钮 = attach 模式（`nextDropPoint` 添加并选中 → 吸附到指针跟随 → 画布内点击落下 / Esc 取消并回滚）；库按钮内 `<span draggable>` 可直接拖到画布（`paletteDrag.js`，MIME 门控的拖入区 + `GhostProxy` 幽灵落点）；新对象螺旋找空位不再叠在同一点 | 截图 04：点「添加山茶」后对象跟随指针、光标 grabbing、状态栏与工具条提示；Esc 回滚（植物行 8 → 8）。截图 05：HTML5 拖拽时的半透明幽灵圆柱 + `.is-drop-target`，取消不添加。Workbench 测试：连续添加两种植物坐标不同 |
| 5 | 撤销 / 重做 + 快捷键 | `store/history.js` 纯函数内核 + `editorStore.js`（zustand vanilla）+ `commands.js` 纯命令；批次 / 合并键 / 上限三种合并；顶栏撤销 / 重做 / 快捷键说明按钮；`useEditorShortcuts`（⌘Z / ⇧⌘Z / ⌃Y、Delete、Esc、方向键、R、?） | E 用例拖完点「撤销」`data-scene-signature` 逐字回到初始值（一次拖拽一条历史）；F：建造模式拖台地 30 步也是一条；截图 06/06b/07；Workbench 测试覆盖 ⌘Z / ⌃Y / 按钮 / Delete（输入框内不拦截）/ 数量键入合并 / 方向键 / R / Esc / 保存布局后历史清空 |
| 6 | 俯视 = 正交平面 | `scene/cameras.jsx`：`<OrthographicCamera makeDefault up=-Z>` + 同一个 OrbitControls 两套映射（plan 左键平移、禁旋转、滚轮朝指针缩放）；`planFit` 按 `useOverlayInsets` 量出的自由矩形拟合；进入 plan 右栏自动收起、左栏变窄、选中卡停靠；`Environment` 换纸面环境 + 0.5m/5m 网格；工具条加「适应花园」与相机提示行 | `verify:plan`（1440×1000）：`data-camera.kind=orthographic`，fit zoom 75.14、target [−2.183, 0, −0.333]，花园投影 962×646px 完整落在自由矩形 [314,106]–[1440,946] 内（矩形内四角非纸色、外侧是纸色）；空白左拖 200px：Δtarget.x −2.662（期望 −2.662）、zoom 不变、签名不变、草坪像素随之平移；滚轮 zoom 79.095，缩到下限夹在 75.14，「适应花园」回到 75.14；切回环绕：perspective、右栏恢复、左拖 position 移动 9.24m 而 target 移动 0.000m |
| 附 | 台地拖拽单调性 | 拖台地时排除自身求解，台地上的植物 / 结构随 `groundYAt` 跟走 | F（环绕视角，抓台地空白处 (624,300) 向南 200px 30 步）：中心 Z 落点序列自 −2.08 起严格递增至 3.15，`backJumps=[]`；G（撤销后进入平面模式再拖 30 步，评审修复后新增）：落点单调、`data-camera` zoom 全程 68.11 不变 |

## 架构决策（实际采用）

1. **先拆分再并行**：阶段 1 是零行为变化的文件拆分（`Workbench.jsx` 1284 行 / `GardenScene.jsx` 1201 行 → store / interaction / scene / panels / cards / hooks / layout），拆分前后用真实浏览器比对：探测 JSON 逐字相同、`verify:scene` 与探测截图 8px 采样差异 0.000%。容器组件里以 `SEAM:*` 注释预声明接缝，四个功能层各占一个 CSS 文件，A / B / C 三个 agent 在各自 worktree 里只跑 vitest，合并冲突只落在 `package.json` 与容器组件的 import 行。
2. **状态层用 `zustand/vanilla`**（已是 r3f 依赖，加为直接依赖零成本），编辑器 store 与交互 store 各一份；历史单元是不可变的 `{ state, templateDraft, layoutDirty }`，命令是 `(doc, ctx) => doc'` 纯函数，没有变化返回原 doc。
3. **地面求解用解析法**而不是对网格做射线求交：纯函数、jsdom 可测、正交射线零改动；抓取高度用"抬高整个地形"的等价变换处理，一行代码解决 A2。
4. **拖拽改为 window 级监听 + rAF 节流**，按下时同步 `controls.enabled = false`（three-stdlib 首行检查 enabled，不等 React 重渲染）；指针 → 射线统一走 `clientX/Y → NDC → 当前相机`，按下、移动、HTML5 drop 同一路径。
5. **命中代理用 `visible={false}` 圆柱**（核实过 three 0.185 Raycaster 与 r3f 9 事件系统都不过滤 visible），共享一份几何按株缩放，零 draw call。
6. **点击库按钮走 attach 模式**而不是"幽灵预览再添加"：先添加并选中再吸附，现有 4 处"点击添加后立即出现选中卡"的测试与 smoke 断言一个不改；`draggable` 放在按钮内的 `<span>` 绕开 Firefox 对 `<button>` 不触发 dragstart 的问题。
7. **正交平面模式复用同一个 drei `<OrbitControls>`**（默认相机一换 drei 自动重建），不用 `MapControls`；`maxPolarAngle = π`、不挂雾与 Sky、drei `<Grid>` 直接躺在 XZ。
8. **"按自由矩形拟合"**：ResizeObserver 量浮层，花园居中拟合到未遮挡区域，而不是缩小面板了事；进入 plan 自动收右栏、左栏变窄、选中卡停靠。「重置视角」改为总是重新施加预设（小行为变化，接受）。
9. **撤销与拖拽的接缝只有两个回调**：交互层 `onDragStart / onDragEnd(target, { cancelled, mode })` ↔ store `beginBatch / endBatch(label) / cancelBatch`；attach 模式由门面在添加前开批次、落下时以「添加并放置X」关闭，Esc 的 `cancelBatch` 连同刚添加的对象一起回滚。
10. **快捷键守卫**：拖拽进行中不处理任何键（Esc 交给拖拽工具）；焦点在输入控件或输入法合成中全部放行。Delete 语义：单株 → 删该株并 count−1；整组 → 删组；模板项 → 删项（床位级联 zone）。`saveLayout` 后清空历史。
11. **相机的稳定规则**（评审后补上）：拟合只依赖数值（花园尺寸 / 画布像素 / insets 数字），透视预设 effect 不依赖拟合值，拖拽期间冻结拟合；脏提示条不参与 insets 测量。
12. `geometry.js` 成为坐标语义的唯一归属：归并两处重复的 `findItem`，新增 `surfaceYAt`（床板面）、`nextDropPoint / nextTemplateDropPoint`、`clampTemplateItemPosition`、`specimenFootprint`、`roundTo`。

## 验证

| 验证 | 结果 |
|---|---|
| `GOTOOLCHAIN=local go test ./...` | ✅ internal/api、planting、prompts、rules、spatial、store 全部 ok（cmd/server、catalog、domain、imagegen 无测试文件；本轮未改 Go） |
| `npm test`（vitest） | ✅ 验证阶段 19 个文件 / 140 用例；评审修复后 21 个文件 / 151 用例；既有 25 例全部保留未改 |
| `npm run build` | ✅ vite 7.3.6，2311 模块，`index-*.js` 1,244 kB / `index-*.css` 22.84 kB |
| `npm run verify:scene` | ✅ 桌面 1440×1000：colors=368 nonWhite=18200；移动 390×900：colors=202 nonWhite=4224 |
| `npm run verify:closed-loop`（独立 scratch DB） | ✅ 版本 → brief → 评审记录 → 效果图 → 清单 → 无模式植物编辑 → 布局另存全链路 |
| `npm run probe:drag`（`scripts/drag-accuracy-probe.mjs`） | ✅ ACCEPTANCE PASS {C, T1, E, undoAfterE, F}，评审修复后新增 G 亦通过（数字见上表） |
| `npm run verify:plan`（`scripts/verify-plan-mode.mjs`） | ✅ 通过（脚本修了一处侧栏遮挡判定，与 `computeInsets` 的 24px 松弛保持一致）；评审修复后新增步骤 4b：切右栏页签、收起 / 展开左栏，`data-camera` 不变 |
| 截图自审（`npm run verify:shots`，1440×900） | ✅ 01 环绕 / 02 平面 / 02b 平面+选中 / 03 悬停 / 04 attach / 05 幽灵 / 06 撤销重做 / 07 快捷键说明 / 08 停靠选中卡 / 09 浮动选中卡 / 10 台地卡：无重复或叠影模型（3 绣球、4 月季、6 芍药、8 常绿、宿根带、草带、1 鸡爪槭、1 黄杨各一次），无 DragPlane 残留；入口 3 秒可见（顶栏撤销 / 重做 / 快捷键、种植 / 建造切换、视角工具条 + 相机提示、库面板提示文案、状态丸）。发现并修复 1 处缺陷：停靠的台地 / 结构卡里「标高 / 高」步进输入框只有 35px 宽，值 0.82 不可见 |

## 评审发现与修复（阶段 6 / 7）

三位只读评审员（正确性 / UX 对照审查清单 / 回归与边界）并行给出 findings，只修被两位以上确认的问题，修完重跑验证：

| 编号 | 问题 | 修复 |
|---|---|---|
| C1（合并 UX-1 / R1） | `CameraPreset` 依赖按 r3f `size` 对象引用记忆化的拟合值；Canvas 每次渲染都 `setSize` 一个同值新对象，任何 UI 状态变化（选中、状态栏、拖拽帧）都把环绕相机拉回预设、平面模式丢掉用户的平移缩放 | 只订阅 `size.width / height`，拟合按数值记忆化；透视预设与正交拟合拆成两个 effect，前者绝不依赖拟合值；新增 `CameraRig.test.jsx`；`verify:plan` 步骤 4b |
| C2（合并 R2） | 建造模式拖拽第一帧置脏 → 挂出「布局已修改」提示条 → insets 变化 → 拖拽中途重新拟合相机，被拖对象跳动 | 拖拽期间冻结拟合（松手后生效）；提示条不再参与 insets 测量；探测新增 G 用例 |
| C3（部分） | 1px 的 pointermove 也会派发移动并记历史 | 命令层：夹紧 / 取整后坐标不变时返回原 doc；指针阈值门控未加（现有测试断言 1px 移动会派发 `onMovePlant`，不允许改测试） |
| C4 | `editTemplateCommand` 无条件返回新 doc，`HeightField` 在下限继续调 onChange → 幻影撤销条目与多余的「保存布局」按钮 | 命令序列化前后比对，无变化返回原 doc；步进控件跳过无效步 |
| UX-2 | 悬停 / 选中环画在地面高度，被 9cm 厚的实心床板盖住，床里的植株没有反馈 | `geometry.surfaceYAt`：植株基座、命中代理、环与幽灵都站在板面上 |
| UX-3 | 草坪 `pointerdown` 清选中：plan 模式平移 / 环绕旋转都会丢选中 | 改为 click + delta 阈值 + 点空守卫 + 最近命中判定（`Terrain.isLawnMiss`） |
| UX-4 | 常绿锥体只有竖直叶卡，正交俯视下完全不可见 | 加实心内锥；`verify:plan` 采样 7/7 株可见 |
| UX-5 | plan 模式变窄的左栏里植物名一字一行 | 植物行改两列 + 名字单行省略 |
| UX-6 | attach 状态文案被 300px 状态丸截断 | 工具条提示行显示「移动指针定位 · 点击落下 · Esc 取消」，状态文案缩短，状态丸放宽到 360px |
| UX-7 | 停靠的选中卡把植物库挤出视野 | 选中卡最高 32vh，植物列表限高 150px，搜索框与植物库保持可见 |
| UX-8 | 快捷键说明弹层盖住「建造」按钮 | 以右侧动作组为定位基准贴顶栏右缘展开 |
| UX-9 | 建造面板文案仍说「俯视」；重置按钮无 title | 文案改「平面」；加 `title` |
| R3 | 门面与拖拽工具各挂一个 window `blur` 监听，先关批次再落地最后一帧 → 一次拖拽两条历史 | 删除门面的 blur 监听，拖拽工具经 `onDragEnd` 关批次；新增回归测试 |
| R4 | `ARCHITECTURE.md` 的目录 / 交互模型 / 测试数字过期 | 本次文档提交 |

## 遗留

### 阶段 1 未尽事项

- **抓取点悬空在台地边缘外**：植株根部在台地内但花头悬到草坪上方时（例如把绣球拖到离南缘 2.5cm 处再抓花头），抬高后的地形在该点没有平面命中，求解落到墙顶边缘候选，150px 平移约漂 7px。需要一个求解语义决定（如在足迹容差内保留"被拖植株自身基座标高"的平面有效）；不在阶段 1 验收项内。
- **指针移动阈值**（C3 后半）：只在 `movedPx > 3px` 后才求解 —— 现有 `useDragTool` 测试断言 1px 移动会派发，需要先决定是否改测试的位移量。
- **`npm run build` 会清空 `dist/`**：验证产物放在 `dist/verify` 时用 `npm run build -- --no-emptyOutDir`，或把产物挪到 `dist/` 之外并更新计划里的验证命令。
- 探测脚本 F / G 松手后的 `underCursorAfter.head` 命中的是随台地一起移动的平台 / 不随台地移动的床位（信息性，验收用落点单调 + zoom 不变）。
- HTML5 拖入用合成 DragEvent 在 Chromium 验证（CDP 鼠标拖拽不触发原生 DnD）；Playwright `page.dragTo` 探测与 Firefox / Safari 手工检查仍欠。
- 结构 / 台地 id 仍是 `${kind}-${Date.now()}`，同一毫秒内连续添加（键盘连发）会撞 id；模板项默认落点只避免中心重叠（间距 1–2m），完整内置后院里新加 4m 长的墙 / 台地仍可能与邻居视觉重叠。
- `data-camera` 在环绕 / 正面视角下可能略滞后于阻尼结束后的最终位姿；attach 模式画布内任何 `pointerup` 都落下（点击落下的超集，触摸拖放也能落地）；悬停大台地会描出整块 12.8×4.45m 的足迹（正确但很大）；抓取高度取自代理圆柱表面而非渲染叶片（误差在 ≥0.25m 的代理半径内）；plan 模式下的效果图截图是平面视角（渲染前切到正面视角是阶段 2 项）。
- three 0.185 的 `THREE.Clock` / `PCFSoftShadowMap` 弃用警告为既有问题，未触碰。

### 阶段 2 待办（成为真正的编辑器）

- **平面符号与标签**：`scene/PlanSymbols.jsx` 槽位已挂在 plan 模式下（接收 state / template / plantsById / selection），用冠幅圆 + 名称标签代替叶片卡。
- **缩放 / 旋转手柄**：床位 / 台地 / 结构在平面模式显示 4 角 + 4 边缩放手柄与旋转手柄（今天靠数字输入与 R 键）。
- **多边形床位与小径**：点击画顶点、双击闭合；新增小径 / 铺装 / 草坪三种表面材质，"禁植区"改为派生概念。
- **网格吸附与尺寸标注**：0.5m / 0.1m 网格已铺，还缺边缘吸附与拖拽时的尺寸标注；框选多选、复制、等距分布、植物"刷子"。
- **统一场地文档 + 自动保存**：把布局（模板）与设计（植物）合并为一份文档，一个保存按钮 + 防抖自动保存（状态层设计 §9 已留 `useAutosave` 方案），版本快照存整份文档（顺带解决悬挂模板引用）；评估接受内联模板，建造过程中评分实时。
- **按物种分组种植**：`PlantSelection` 改为种植组（`groupId / speciesId / specimens[]`），同一物种可多组、分床管理数量与颜色（审查 D1）。
- 地形从矩形平顶台地升级为高程点 / 坡度；效果图底图固定为正面 + 平面两张。

---

# 迭代报告：从"能用"到"好用"——自建家园式编辑器

> 日期：2026-08-13。本轮迭代目标：解决"编辑别扭"的交互范式问题 —— 用户反馈：挡土墙种植带宽度改不了、楼梯穿模改不了、改植物时不能转视角、图形编辑区太小。
> 结论先行：不换游戏引擎，在 three.js 内落地游戏"自建家园"范式。

## 本轮改动

1. **硬景观与地形全面参数化**（根治"改不了"）
   - `domain.Terrace`（台地：范围+标高）与 `domain.Structure`（挡土墙/台阶/围栏/平台/现有乔木，位置/宽深高/旋转/台阶数）进入模板数据模型，SQLite JSON 透传。
   - 内置后院的全部硬编码 mesh（`BackyardStructure`/`Stairs`/`PlumTree`，约 90 行魔法数字）翻译成 `catalog.DefaultGardenTemplate` 数据后删除；台阶高度=台地标高由数据保证（测试锁定），楼梯穿模从根源消除。
   - `prompts.describeTerrain` 由同一份数据生成 AI 图像 prompt 的地形描述，删除模板 ID 特判。
2. **无模式交互**（根治"改植物不能转视角"）
   - 删除 `editMode` 开关与视角锁定；指针按在什么上面就拖什么：植物单株拖动、Shift+拖整组、结构/床位/禁植区/台地直接拖，空白处拖拽转视角、滚轮缩放，拖拽期间相机自动暂停。
   - 点选任何对象弹出左下上下文卡：植物（数量/颜色/单株微调/移除）、结构（宽深高/台阶数/旋转）、床位（尺寸+光照/水分/pH）、台地（范围/标高），均可删除。
3. **满屏画布布局**（根治"编辑区太小"）
   - 3D 画布铺满视口；植物库变左侧可收起抽屉；评分/布局/版本/效果图/清单收进右侧标签页；评分变顶栏丸状按钮；规则冲突株在场景内头顶标红菱形。
4. **2D/3D 合一**
   - 俯视视角（正对北向、全园可见）即平面布局编辑器；床位/禁植区/结构在俯视下点选拖拽 + 布局面板添加元素。`TemplateEditor.jsx` 及其测试删除（换新必删旧）。
   - 布局修改先落草稿，「保存布局」时内置模板自动另存自定义副本并应用到当前设计，自定义模板原地更新。

## 验证

- `go test ./...` 全绿；`npm test` 22 用例全绿（新增布局编辑、结构另存副本、种植床改尺寸用例）。
- `npm run verify:scene`（桌面+移动截图非空校验）、`npm run verify:closed-loop`（版本→brief→评审→mock 效果图→清单→无模式编辑→布局另存全链路）通过。
- 浏览器人工自审：画布点选李子树→上下文卡、拖拽移动结构、空白拖拽转视角、俯视点选花床改宽深，均符合预期。

## 追加（2026-08-14，用户实测反馈修正）

用户上手后反馈：地形和植物混在一起编辑很乱、误删地形后无法恢复、高度调不了、不知道去哪加挡土墙。修正：

1. **种植 / 建造 模式二分**（画布顶部中央切换，相机两种模式下都自由）：种植模式只有植物可点选拖拽；建造模式只有结构/床位/禁植区/台地可编辑，**植物不再拦截点击**（可以直接抓植物脚下的床）。
2. **建造面板**成为建造模式的左侧抽屉（原右侧"布局"tab 删除）：结构库（挡土墙/台阶/围栏/平台/现有乔木/台地）与种植区域按钮一目了然。
3. **高度步进控件**：结构高度、台地标高带 −/＋ 按钮（HeightField），台地抬升时其上植物/结构实时跟随。
4. **恢复默认后院地形**一键把内置模板的台地+结构拷回草稿，误删可救。
5. 移除 drei `SoftShadows`：其 PCSS 着色器补丁在部分 GL 环境（软渲染）编译失败会导致所有标准材质整体消失，普通 PCF 阴影足够。

## 遗留

- 结构旋转仅数字输入（无旋转手柄）；床位/结构无角点缩放手柄（用数字输入代替）。
- 台地边缘无自动挡土墙吸附；真实图像 API（Gemini/OpenAI）仍未实测（无 key）。

---

# 迭代报告：从固定后院 MVP 到自由花境设计工具

> 日期：2026-07-25。本轮迭代目标：让园艺爱好者**自由 DIY 花境**、**实时获得植物习性反馈**、**用 AI 效果图直观看到设计**并持续迭代。
> 迭代前基线：commit `8559a67`（单一硬编码后院模板、6 种植物、英文界面、手动 ChatGPT 图像流程）。

---

## 一、迭代后架构

整体仍是「Go API + SQLite / React + three.js」双端结构，但三个核心维度都完成了泛化：

```
┌─ 前端 (React/Vite, 全中文) ─────────────────────────────────┐
│ Workbench（设计管理 + 工作台/花园布局 双视图）                │
│  ├─ GardenScene.jsx    3D 场景：模板驱动地形 + 按档案渲染植物 │
│  │                     + canvas 截图导出（img2img 底图）      │
│  ├─ TemplateEditor.jsx 2D 俯视布局编辑器（画床/禁植区/属性）  │
│  ├─ VersionReview.jsx  效果图生成、上传、评审、画廊           │
│  ├─ PlantingPack.jsx   种植清单（人民币）                     │
│  ├─ geometry.js        模板驱动几何纯函数（新抽出）           │
│  └─ labels.js          枚举中文标签（新）                     │
└──────────────────────────┬──────────────────────────────────┘
                           │ /api（Vite 代理）
┌─ 后端 (Go) ──────────────┴──────────────────────────────────┐
│ api/router.go   +模板 CRUD、/render、/uploads、删除端点       │
│ rules/          属性驱动规则引擎（光照/水分/pH 有序量表邻接）  │
│ catalog/        46 种内置植物档案（中文名+拉丁名+完整习性）    │
│ imagegen/       Provider 注册表：gemini / openai / mock       │
│ prompts/        brief 兼容自定义模板地形描述                   │
│ planting/       清单纳入自定义植物                             │
│ store/          +garden_templates 表、设计级联删除             │
│ domain/         CustomPlant→PlantProfile 转换、MergedProfiles │
└─────────────────────────────────────────────────────────────┘
```

### 关键架构决策

1. **模板落库，内置模板只读**。新增 `garden_templates` 表；固定后院成为启动时自动播种/刷新的内置模板（`south-backyard-v1`），API 层拒绝修改内置模板（另存为副本）。每个设计通过 `state.templateId` 解析自己的模板，找不到时回退内置模板。
2. **规则引擎完全属性驱动**。删除了 `SuitableZones` 分区白名单和 `plant.ID == "evergreen"` 特判。光照/水分/pH 改为**有序量表 + 邻档兼容**（如植物需"半阴"，落在"半日照"床内为兼容，落在"全日照"床内触发硬警告）；冬季结构由档案 `evergreen` 字段驱动。这使规则天然适用于任意自定义模板和自定义植物。
3. **自定义植物一等公民**。`CustomPlant` 升级为完整习性档案（类型/光照/水分/pH/维护/常绿/株高/冠幅/间距），通过 `Profile()` 转成 `PlantProfile` 后与目录合并（`domain.MergedProfiles`），参与规则评估、brief、种植清单的全链路。`PlantSelection` 可以直接引用自定义植物 ID；遗留的无坐标自定义植物在前端加载时自动迁移为可拖拽的选择项。
4. **img2img 保布局**。`imagegen.Provider` 接口扩展为「prompt + 可选 PNG 底图」。3D 场景以 `preserveDrawingBuffer` 截图，作为底图连同结构化 prompt 发给图像模型（"把这张 3D 布局截图转为写实渲染，保持所有位置不变"），显著提高效果图与设计布局的对应度。
5. **几何逻辑从渲染中抽离**。`geometry.js` 提供模板驱动的边界收敛、地面高度、环形布点等纯函数，3D 场景、工作台、2D 编辑器共用一套坐标语义。

## 二、新增功能清单

### 自由 DIY
- **2D 花园布局编辑器**：设定花园宽/深（米），添加/拖动/删除矩形种植床、矩形与圆形禁植区（树根、小径等），为每个床设置光照/水分/pH 条件；保存为自定义模板并自动应用到当前设计。
- **通用 3D 地形**：自定义花园按尺寸渲染平地 + 木栅栏 + 抬升种植床；内置后院保留原有台地/挡土墙/李子树精细地形。视角、雾距、拖拽边界均随花园尺寸自适应。
- **多设计管理**：设计下拉切换、按模板新建设计（自定义模板从空白开始）、删除设计（级联删除版本与验证记录）。
- **植物库 6 → 46 种**：覆盖灌木 12、乔木 4、宿根 17、观赏草 3、球根 4、藤本 3、地被 2；每种含中文名、拉丁名、习性、株高/冠幅/间距、观赏月份、维护等级、人民币成本区间与种植备注。植物面板支持按名称搜索与类型筛选。
- **自定义植物表单**：填写习性后加入设计，参与全部规则评估，界面上以「自定义」徽标区分。
- **3D 植物按档案渲染**：乔木（干+冠）、常绿灌木（锥形）、开花灌木/宿根（花丘）、观赏草（叶丛）、球根（茎+花头）、藤本（花架）、地被（矮垫），高度按成熟株高缩放。

### 习性反馈（既有引擎的泛化与中文化）
- 全部规则消息中文化，禁植区警告引用模板中的区域名称。
- 硬警告：出床、禁植区冲突、光照不匹配、成熟冠幅重叠；软建议：水分/pH 不匹配、常绿骨架不足、高维护占比、季相空窗。逐株定位 + 3D 聚焦不变。

### AI 效果图
- **双 Provider 可切换**：Gemini（`gemini-3.1-flash-image`，`GEMINI_API_KEY`）与 OpenAI（`gpt-image-2`，`OPENAI_API_KEY`），环境变量检测可用性，`GET /api/image-providers` 报告状态，前端只显示可用服务。
- **一键生成**：`POST /api/versions/{id}/render` 接收 provider + 3D 截图底图 + 可选 prompt 覆盖，生成图片存入 `data/uploads/`，自动落库为该版本的验证记录并进入画廊。
- **mock provider** 始终可用（本地生成占位 PNG，零费用），保证无 key 时闭环流程可完整演练。
- **本地图片上传**：`POST /api/uploads`（multipart），替代原来只能贴外部 URL 的方式；手动 ChatGPT 工作流保留且交接指令改为中文。
- 效果图画廊：验证卡片显示图片、中文评审结论/差异标签/来源。

### 其他
- 全界面中文化（含规则、清单、评审、状态提示），种植清单按人民币显示。
- 新增 REST 端点：模板 CRUD（`/api/templates*`）、渲染、上传、设计删除；CORS 支持 DELETE。

## 三、验证情况

| 验证 | 结果 |
|---|---|
| `go test ./...`（含新增：模板 CRUD、内置模板保护、mock 渲染落库、上传、设计级联删除、自定义植物触发规则、自定义模板评估） | ✅ 全绿 |
| `npm test`（21 个用例，6 个文件，含新增 TemplateEditor、效果图生成、上传回填、自定义植物入库） | ✅ 全绿 |
| `npm run build` | ✅ 通过 |
| `verify:scene`（真实浏览器渲染像素检查，桌面+移动） | ✅ 通过 |
| `verify:closed-loop`（真实浏览器全闭环：保存版本 → brief → 评审 → 清单 → 编辑约束 → **mock 生成效果图入画廊**） | ✅ 通过 |
| 花园布局编辑器端到端（建床 → 设属性 → 另存布局 → 自动应用 → 出现在新建设计模板列表） | ✅ 通过 |

## 四、存在的问题与后续建议

**功能性限制**
1. **真实图像 API 未经实测**：Gemini / OpenAI Provider 按官方 API 规格实现并通过 mock 链路验证，但本机没有 API key，未发起过真实计费调用。首次配置 key 后建议先用一张图验证（若接口字段有出入，改动集中在 `internal/imagegen/imagegen.go`）。
2. **效果图仍是"氛围级"呈现**：即使有截图底图，图像模型也不保证逐株精确还原（这是当前图像模型的本质限制）——评审 verdict/差异标签机制正是为此保留的。
3. **自定义花园地形只支持平地矩形**：坡地、多层台地、异形边界不支持；内置后院的立体地形是唯一特例。
4. **模板删除的悬挂引用**：删除自定义模板后，引用它的旧设计/版本会静默回退到内置模板评估，可能产生误导性的警告。建议后续：删除前检查引用，或版本内嵌模板快照。
5. **渲染是同步阻塞请求**：图像生成期间 HTTP 请求挂起（最长 180 秒超时），无进度反馈与排队；单用户本地场景可接受。

**工程性债务**
6. `fixtures.js`（前端）与 `domain.DefaultDesignState()`（后端）仍是双份默认状态，需人工同步。
7. `GardenScene.jsx` 虽已抽出 geometry.js，仍约 700 行（渲染 + 交互混合），可再拆。
8. ID 生成仍用纳秒时间戳；上传目录无清理机制，反复生成会累积图片文件。
9. 植物档案的习性/成本数据为策展估值，未经苗圃行情校准；观赏月份未区分南北气候带。
10. 规则量表的"邻档兼容"是启发式（如碱性花园种中性植物不告警），极端组合的园艺正确性有待园艺专业校对。
11. 版本快照在模板被编辑后不受影响（快照存的是植物坐标 + templateId，而非模板几何本身）——如果用户改动已有模板的床位，旧版本的评估结论可能与当前模板不再一致。

**建议的下一轮迭代**
- 版本对比增加效果图并排视图与逐项差异（植物增删、位置位移量）。
- 把观赏月份做成 12 个月甘特条，直观展示季相空窗。
- 植物库 JSON 化外置 + 用户导入；接入苗圃价格源。
- 渲染改异步任务 + 轮询，支持一版本多张候选图对比。

---

## 附录：2026-07-26 增量迭代（UI 现代化 + 3D 植物辨识度）

**目标**：更易用、更现代的界面；3D 植物展示种类特征、提升辨识度。

**3D 建模升级（路径判断：three.js 足够，瓶颈在数据维度与几何用法，无需更换 3D 库）**
- 植物档案新增 `form`（花/叶轮廓：spike 穗状 / daisy 菊形 / globe 球花 / cup 杯形 / plume 羽状 / rosette 叶丛 / fan 剑叶 / mound 垫状 / dome 修剪球 / blade 草丛）与 `displayColor`（特征色，作为加入设计时的默认颜色——薰衣草默认紫、金光菊默认金黄），46 种植物逐一标注。
- GardenScene 按 form 分派到 12 种程序化造型器：穗状花序（花茎+穗+尖）、菊形花盘（扁盘+花心）、球状花序、郁金香蛋形花冠、羽状圆锥、放射大叶丛、鸢尾剑叶扇、低垫花点、修剪型常绿球、喷泉形观赏草（含草穗）、多层冠乔木（含分枝）、方尖碑花架藤本。每株按株序号做确定性的旋转/缩放抖动，避免克隆感。
- 修正示例设计中鸡爪槭的冠幅数据（按幼树 0.9m），消除默认打开即报重叠警告的问题。

**UI 现代化**
- `styles.css` 全量重写为设计令牌体系：园艺主题色板（深绿主色/琥珀强调/暖白卡片）、三级圆角、双层阴影、统一焦点环；中文字体栈（PingFang SC / Noto Sans SC）。
- 玻璃拟态吸顶顶栏 + 胶囊式视图切换；主/次/危险三级按钮体系；植物库药丸式芯片；规则警告红/琥珀分级卡片；低于 70 分的分类评分自动琥珀高亮。
- 主工作区改为「左列：3D 场景 → 效果图与验证 → 种植清单 / 右列：植物编辑 → 规则评分 → 版本」双独立列布局，消除旧网格的大块留白。

**验证**：go test 6 包全绿、npm test 21/21、build 通过、verify:scene（桌面+移动）与 verify:closed-loop 真实浏览器冒烟通过；通过 Playwright 截图对环绕/正面/俯视三个机位做了视觉自审并迭代（草丛形态收紧、布局空洞修复）。

**遗留**：植物造型仍是低多边形风格化（非写实网格）；若要更进一步可引入 InstancedMesh 优化大数量场景、或接入 glTF 植物模型库（需资产管理，当前单文件 GardenScene 已约 900 行，建议先拆分再引入）。

### 2026-07-26 补充：贴图植被卡（写实化）与渲染缓存

- 新增 [src/features/design-workbench/foliage.js](../src/features/design-workbench/foliage.js)：用 Canvas 程序化绘制**叶簇 / 花瓣盘 / 草叶**三类带透明通道的纹理，贴在交叉面片上做 alpha 裁剪渲染（游戏植被的标准技术）。树冠、开花灌木、观赏草、菊形花与李子树均改为贴图卡渲染，剪影从几何体变为真实叶片轮廓。
- **渲染缓存**（回应性能问题）：纹理与材质按「种类 × 颜色」键控全局缓存、阴影深度材质缓存、全场景共享一份平面几何体——同种同色植物无论多少株只占一份 GPU 资源；`PlantCluster` 加 `React.memo`，拖拽时仅被移动的植物组重渲染。
- 写实路径说明：46 种植物的照片级 glTF 资产在开源生态几乎不存在且体积巨大，因此 3D 交互视图走"游戏植被级"贴图卡路线（自包含、适配任意自定义植物），照片级效果仍由 AI 效果图链路（img2img）承担。

### 2026-07-26 补充 2：简化模型全面退役

应用户要求，删除了所有残留的几何简化模型，3D 场景全面统一为贴图渲染：
- 新增四类纹理：**阔叶**（带主脉的尖椭圆叶，玉簪/矾根/蕨类每叶一张卡）、**剑叶**（鸢尾直立叶扇）、**松柏**（层叠下垂枝层剪影，替代平滑锥体）、**实叶填充**（不透明叶片马赛克，贴在修剪球/树冠内核/垫状植物等实心体表面）。
- 所有花卉造型器的绿色球体底座替换为小型叶片卡丛；藤本的实心叶球替换为攀附叶卡；杯形花底座使用剑叶纹理（郁金香叶）。
- 场景中不再存在任何纯色几何体植物部件；纹理/材质仍走 foliage.js 的全局缓存。

### 2026-07-26 补充 3：花朵模型细化

花卉的核心识别特征在花朵本身，为此新增三类花朵纹理并应用到对应造型器：
- **重瓣螺旋**（rose）：由外向内层层收拢的花瓣顶视图。月季 = 花苞球体 + 微倾的重瓣卡；山茶/杜鹃等 dome 灌木的花点同样升级。
- **小花密铺**（floret）：四瓣小花马赛克表面纹理，贴在绣球/木绣球的大花球以及芍药/福禄考/大花葱等球形花序上——绣球呈现出真实的 mophead 质感。
- **分瓣花冠**（cuppetal）：竖向花瓣条纹 + 瓣尖弧线，贴在郁金香/百合的花冠圆台上，花瓣有了分界。
- 藤本（铁线莲/藤本月季）的花朵改为朝外的花瓣卡（平展星形花）。
- 全部纹理/材质仍走 foliage.js 缓存（新增 rose/floret/cuppetal 三个键与花体表面材质缓存 getSurfaceMaterial）。

### 2026-07-26 补充 4：删除内核实心体

早期为体积感保留的内核球（树冠/李子树/开花灌木/球花灌木）在贴图卡后面露出，产生"新旧模型叠加"的观感，已全部删除；改为增加一张叶卡（3→4/5 张）补足体积。垫状植物移除重叠叶卡，只保留实叶填充坐垫。修剪球（黄杨/山茶）保留实叶填充球体——这是修剪灌木本来的形态，属于单一模型而非叠影。

### 2026-07-26 补充 5：立体花瓣结构（对照实物照片）

对照月季与绣球的实物照片，花朵从"贴图球"升级为真实的三维花瓣结构：
- **月季（RoseBloom）**：三圈立体花瓣（外圈 7 瓣展开约 60°、中圈 5 瓣半开、内圈 4 瓣近直立）+ 卷心，每瓣是一张带基深缘浅渐变的花瓣卡，呈现真实月季由外向内收拢的杯状形态。山茶/杜鹃等 dome 灌木花朵共用。
- **绣球（FloretBall）**：22 个方位（斐波那契球面分布）各贴一朵朝外的四瓣小花卡 + 内衬小花纹理球补隙，花球表面呈现凸起起伏的小花攒聚结构（mophead）。木绣球、芍药、大花葱、福禄考等球形花序共用（小花数按花型减配）。
- 新增纹理：rosepetal（单瓣）、floretcard（单朵四瓣小花），仍走全局缓存；花瓣方位表为模块级共享常量。
