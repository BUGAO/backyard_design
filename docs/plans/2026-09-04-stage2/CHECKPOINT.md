# 检查点：阶段 2 执行暂停（2026-09-04 15:10）

> **已恢复并完成（2026-09-04 晚）**：Workflow 2A 从此检查点恢复后跑完集成 → 多边形工具 → 验证 → 评审 → 修复 → 文档（提交 `365274f` … `405f621` + 文档提交），结果见 [docs/ITERATION-REPORT.md](../../ITERATION-REPORT.md)「阶段 2A —— 平面编辑器」。下面的内容是暂停时的历史记录；接下来按 `00-plan.md` 启动 Workflow 2C（精细植物）与 2B（高级编辑）。

用户要求暂停。此文件记录当前状态与恢复方法，供下一次会话直接接续。

## 已完成

- 阶段 1（路线 C 第一阶段：地形射线拖拽、撤销/重做、正交平面模式、从库拖入）已验收并 **fast-forward 合回 `main`**（`4e7c2bb`）。
- 阶段 2 计划已批准，分支 `stage2/route-c` 从 main 开出，基线提交 `c499a92`（计划 `00-plan.md` + 三份设计 + 阶段 1 的 before 截图）。
- Workflow 2A（平面编辑器）阶段 1 的五路功能 agent **全部完成并各自提交**在功能分支上（均从 `c499a92` 开出，尚未合并）：

| 分支 | 提交 | 内容 |
|---|---|---|
| `stage2/backend-surfaces` | `6bdc960` | Go：`surfaces` 列表、polygon 判定与校验、`surface_conflict`/`path_clearance` 规则、brief 描述、内置小径 |
| `stage2/polygon-render` | `6e5c455` | geometry.js 多边形 helpers、Terrain 多边形床/表面渲染、PolygonHandles、DrawPreview、surfaceMaterials、fixtures 镜像 |
| `stage2/plan-symbols` | `cfb6071` | planSymbols.js、PlanSymbols.jsx、PlanLabel.jsx（drei Html）、Planting `foliageVisible`、`planStyle` 键 |
| `stage2/handles` | `08cc9d0` | handleMath.js、TransformHandles.jsx、useDragTool `handle` 分支 + `snapper` 接缝 + `onResizeTemplateItem` |
| `stage2/snapping` | `ca3aab1` | snapping.js（createSnapper）、SnapGuides、DragDimensions、interactionStore `snap/guides`、SceneToolbar「吸附」 |

这些分支对应的 worktree 在 `.claude/worktrees/wf_1dc1dfd4-237-{1..5}`（已加入 .gitignore；可用 `git worktree remove --force <path>` 清理，分支不受影响）。

## 停在哪里

Workflow 2A 的 **阶段 2「集成」agent 刚启动即被停止**，主工作树 `stage2/route-c` 干净（无部分合并、无未提交改动）。后续未做：集成接线、多边形绘制工具（阶段 3）、验证、评审、修复、文档；以及 Workflow 2C（精细植物）与 2B（高级编辑）尚未启动。

## 如何恢复

在 Claude Code 会话里（同一项目目录）执行 Workflow 恢复，已完成的五个 agent 会从缓存回放，集成 agent 从头运行：

```
Workflow({
  scriptPath: "/Users/skyerstorm/.claude/projects/-Users-skyerstorm-personal-projects-backyard-design/5ab7368c-4649-454b-9cb7-203812c24010/workflows/scripts/stage2a-plane-editor-wf_1dc1dfd4-237.js",
  resumeFromRunId: "wf_1dc1dfd4-237"
})
```

若脚本文件丢失，可按 `00-plan.md`「Workflow 2A」表与 `01/02` 设计文档重写：阶段 2 集成（merge 五个分支 → 接线 GardenWorld/GardenScene/Workbench）→ 阶段 3 多边形工具 → 验证（`probe:drag`、`verify:plan`、新 `verify:plan-edit`、`verify:polygon`、`verify:closed-loop`）→ 评审 → 修复 → 文档。之后再依次执行 2C、2B（见 `00-plan.md`）。

恢复前检查：`git status` 干净、`git branch --list 'stage2/*'` 五个功能分支都在、端口 8791/5173 空闲。

## 环境备忘

- 预览服务已全部停止；数据库 `data/garden.db` 未被 workflow 修改（验证一律用 `dist/verify/` 下的副本）。
- node/npm 需 `export PATH=/opt/homebrew/bin:$PATH`；Go 在 `/Users/skyerstorm/.local/go/bin/go`（`GOTOOLCHAIN=local`）。

## 阶段 2C 复审整改（phase 7，2026-09-05）

复审清单（visual V1–V14、correctness-2c-01…07、performance-perf-2c-01…09）已按 `fix: address stage-2C review findings` 落地，要点：

- **V1 法线弯曲搬到片元阶段**（`wind.js`）：双面卡的背面被 `normal_fragment_begin` 乘 `faceDirection` 翻转，顶点阶段弯过的法线会指向株心、只剩环境光（同一棵槭树一半叶卡发黑）。现在顶点阶段只传视空间弯向 `vBend`，片元阶段在翻转之后再 `mix(normal, vBend, uBend)`，正反面同向朝外。
- **贴图预算**（`foliage.js`）：默认 256px（512 只给 ≤ 20 个大卡 / 细构图画笔）；淘汰在插入前做、跳过"已装进网格未 retain"的材质（`issueMaterial` / `settleIssuedMaterials`），活贴图永不淘汰、`textureBudget()` 如实上报；足迹卡只在平面模式创建；取色器提交经 `useThrottledColor` 节流；`Planting` 的株位 memo 只依赖 plantId / x / z / count / specimens。
- **fern.glb 按冠幅缩放**（`manifest.json` `fit: "spread"`）：扫描蕨高 : 宽 ≈ 1 : 2.3，按高度缩放会把 0.6 m 的蕨铺成 1.4–1.7 m 宽。
- 配方 / 画笔：月季 / 山茶 / 栀子 / 藤本月季的花改单张朝外（`facing`，上仰 23°）并铺满外壳；紫薇花序 minY -0.2；常绿灌木卡 0.3 + 外壳 75% + 不透明内叶团；玉簪 / 矾根莲座抬起（lean 0.45–0.9）；球根叶卡缩小（k ≤ 1.5）；飞燕草茎 0.6–0.75 H；花架高度 0.85 H（上限 2.8）；大花葱球体 0.95→0.7 + 高光 0.24；绣球花球加不透明底盘；观赏草 / 细叶芒目录默认色改叶绿（穗色固定米粉 / 银白），草叶明暗上限 1.12。
- 程序数预算只核**环绕视角**：`gl.info.programs` 是渲染器的累计缓存，进平面模式后同一批材质再各编译一份无雾 / 无阴影变体（外加平面符号的 Line 材质，约 +10，28 个常驻），metrics.md 已注明。
- `verify-plan-editing.mjs` 的阈值在阶段 2C 从 `callsSymbols < callsOverlay × 0.25` 放宽为 `callsSymbols < callsOverlay && 三角形 < 50%`、前置条件从 `callsOverlay > 300` 改为 `calls > 40 && triangles > 10000`：实例化后每组只剩 ≤ 5 个 draw call，原来按逐株网格设的 300 / 25% 无法成立，改按三角形量核"平面符号确实卸掉了造型体"。
- 打包体积基线：主 chunk 约 1.58 MB（gzip 457 KB）+ 按需 fern.glb 980 KB；`incoming/fern_02/` 源文件是刻意入库的来源凭证（CREDITS.md）。
- 未做 / 待观察：V13 草坪偏淡（改 `ground.js` 草坪底色会牵动 verify 脚本的像素采样，留到下一轮连同曝光一起调）。

## 阶段 2 完成（2026-09-05）

Workflow 2B（高级编辑）已跑完：`d381826` 同物种多组 → `b940825` 多选 / 框选 / 群移 / 复制 / 对齐 → `cf71efc` 植物刷 → `f0b67e8` 验收脚本 `verify:advanced-edit` → `e87cf7f` 评审修复 → 文档提交，结果见 [docs/ITERATION-REPORT.md](../../ITERATION-REPORT.md)「阶段 2B —— 高级编辑」（末尾有阶段 2 总结）。至此 `00-plan.md` 的三个 workflow（2A 平面编辑器、2C 精细植物、2B 高级编辑）全部完成并各自通过验证 / 评审 / 修复：`go test` 全绿、`npm test` 59 个文件 / 600 例、全部 Playwright 脚本通过。

**阶段 2 停在分支 `stage2/route-c`，工作树干净、全部已提交，未 push。是否合回 `main` 由用户决定**：确认后 `git checkout main && git merge --ff-only stage2/route-c`（阶段 1 也是这样 fast-forward 合回的）。阶段 1 的五个 2A 功能分支（`stage2/backend-surfaces` 等）与 `.claude/worktrees/` 下的 worktree 早已合并，可按需 `git branch -d` / `git worktree remove` 清理。下一步候选（统一文档 + 自动保存、AI 贴图需要 key、乔木 glTF、阶段 3 想法）记在迭代报告 2B 一节的「阶段 2 总结」。


## 阶段 3（2026-09-11）

阶段 2 的三个候选（单文档 + 自动保存、乔木 glTF、草坪 / 曝光）加"贴图无 key 的替代路径"在分支 `stage3/route-c`（从本分支 9c6f5e9 开出）完成，
计划在 [../2026-09-11-stage3/00-plan.md](../2026-09-11-stage3/00-plan.md)，报告在 [docs/ITERATION-REPORT.md](../../ITERATION-REPORT.md) 顶部「阶段 3」。
