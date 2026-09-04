# 编辑器状态层设计：撤销/重做 + 键盘快捷键（B1 / B2 / B7 / D2 前置）

> 规划 agent 产出，2026-09-03。实现时以 `00-plan.md` 的裁决为准。

## 0. 代码审读得到的关键事实

- 可编辑文档由 3 个独立 `useState` 组成（`Workbench.jsx` 第 72–74 行）：`state`、`templateDraft`、`layoutDirty`；`template = templateDraft || savedTemplate`（第 94 行），`savedTemplate` 由 `templates` 目录 + `state.templateId` 派生（第 90 行）。`selection`（79）、`editTarget`（81）是独立 UI 状态。
- 14 个文档变更函数（第 179–380 行）全部闭包捕获渲染时的 `template` / `plantsById`，然后 `setState(fn)` 或 `editTemplate(mutate)`（每次 `JSON.parse(JSON.stringify(...))` 深拷贝模板）。`setSelection` 共 15 处调用，其中 10 处嵌在变更函数里。
- 拖拽链路：`GardenWorld.beginDrag`（pointerdown 时选中 + `setDragging`）→ `DragPlane.handleMove`（每帧调用 `onMovePlant` / `onMoveTemplateItem`）→ `endDrag`（`window` `pointerup`）。**每帧一次 `setState`**，这是合并成一条历史的必需切入点。
- 评估副作用（164–175 行）依赖 `[api, design, state]`，180ms 防抖，拖拽中每帧只是重置定时器，不会额外请求；新状态层只要保持 `state` 引用语义不变即可。
- **`zustand@5.0.14` 已经在 `node_modules` 顶层**（`@react-three/fiber` 的直接依赖 `^5.0.3`），把它加为直接依赖零成本。
- 测试环境：`import.meta.env.MODE === "test"` 时 `GardenScene` 只渲染占位 div，但 `data-scene-signature` 仍按 `state`/`template` 计算，可以用来断言撤销后的坐标；`userEvent` 14.6 支持 `{Meta>}z{/Meta}` 组合键，事件从 `document.body` 冒泡到 `window`。
- smoke 脚本用 `page.locator("header").getByRole("button", { name: "保存布局" })`，顶栏新增按钮不能与现有 aria-label 冲突。
- 结构旋转已是数据字段 `structure.rotationDeg`，R 键旋转只需改这个字段；`StructureCard` 对 `stairs` 隐藏旋转输入。

## 1. 方案对比与推荐

| 维度 | (i) zustand `editorStore` | (ii) `useUndoableDocument()` 自定义 hook | (iii) `useReducer` + action log |
|---|---|---|---|
| Workbench 改动量 | 大：14 个变更函数迁入 store，`useState` 换成订阅 | 小：函数留在 Workbench，`setState(fn)` 改成 `commit(label, fn)` | 中 |
| 无需渲染即可单测 | 是（`createStore` 返回 `getState/setState/subscribe`） | 只有底层 `history.js` 可以 | 是 |
| 场景/面板免 prop 钻取 | 是，拖拽层可直接调 `beginBatch/movePlant` | 否，仍要穿三层 | 否 |
| 与"拆 panels/*.jsx"的冲突 | 低：变更函数从 Workbench 消失 | 中 | 中 |
| 陈旧闭包风险 | 消除：命令在执行时 `get()` 取当前 `template` | 保留现状 | 消除 |
| 幽灵放置 / 悬停 / 多选（阶段 2） | 天然可加 slice | 每加一项都要新 `useState` + props | 可加，样板多 |

**推荐 (i)：zustand vanilla store（每个 Workbench 实例一份，经 context 提供）+ 与框架无关的纯 `history.js` 内核。** 理由：依赖已在树里；审计文档"架构调整建议"明确要 `store/editorStore.js`；交互层和面板拆分都要从 Workbench 之外调用变更函数；单测不依赖 React 渲染；改动虽大但机械（14 个函数的函数体原样搬进 `commands.js`，把 `setState(current => …)` 换成 `(doc, ctx) => doc'`）；消除陈旧闭包。

## 2. 目录与模块

```
src/features/design-workbench/
  store/
    history.js            纯函数：快照栈 + 合并 + 批次（无 React、无 zustand）
    commands.js           纯函数：(doc, ctx, ...args) => doc'，从 Workbench 搬来的 14 个变更 + reconcileSelection
    selectors.js          selectSavedTemplate / selectTemplate / selectPlantsById / selectCanUndo …
    editorStore.js        createEditorStore({ catalog, limit })：zustand/vanilla createStore
    EditorStoreProvider.jsx  context + useEditorStore(selector)（面板/场景订阅用）
    useDesignEditor.js    Workbench 用的门面：创建 store 实例、装载 api 生命周期函数，返回稳定动作对象
  hooks/
    useEditorShortcuts.js 键盘快捷键（window keydown + 焦点守卫）
    useAutosave.js        阶段 2 可选（B7）
```

**不进历史的东西**：`selection`、`editTarget`、`catalog`（templates/plants）、`placement`（幽灵放置）、`evaluation`、`status`、面板开合。`design`/`versions`/`designs` 继续留在 Workbench 的 `useState`（它们是服务端实体，不是编辑文档）。

## 3. API 设计

### 3.1 `store/history.js`（纯函数，可独立单测）

```js
// Doc = { state, templateDraft, layoutDirty }   —— 三者作为一个不可变对象整体入栈
// Entry = { doc, label, key, at }               —— doc 是"变更前"快照，label 描述该变更

export function createHistory(limit = 100)
  // -> { past: [], future: [], limit, batchDepth: 0, batchBase: null, lastCommit: null }

export function record(history, prevDoc, { label, coalesceKey = null, coalesceMs = 500, now = Date.now() })
  // 批次进行中 (batchDepth > 0)：原样返回（不入栈）
  // coalesceKey 与 lastCommit.key 相同且 now - lastCommit.at <= coalesceMs：不新增条目，只滑动 lastCommit.at
  // 否则 past.push({doc: prevDoc, label, key, at}).slice(-limit)，future = []

export function undo(history, presentDoc)   // -> { history, doc, label } | null
export function redo(history, presentDoc)   // -> { history, doc, label } | null
export function beginBatch(history, presentDoc)          // depth 0→1 时记 batchBase = presentDoc
export function endBatch(history, presentDoc, label)     // depth 归零且 presentDoc !== batchBase 才 push 一条；清 future 与 lastCommit
export function cancelBatch(history)                     // 裁决新增：depth 归零，返回 { history, doc: batchBase } 让 store 回滚
export function seal(history)                            // lastCommit = null：下一次同 key 提交必新建条目（输入框失焦用）
export const canUndo = (h) => h.past.length > 0
export const canRedo = (h) => h.future.length > 0
export const undoLabel = (h) => h.past.at(-1)?.label ?? null
export const redoLabel = (h) => h.future[0]?.label ?? null
```

undo 把 `present` 压进 `future[0]`（label 沿用条目的 label），redo 镜像。深度 100 时丢最旧。快照是引用共享的：`state` 用 spread 更新，只有被改的那一株 plant 是新对象；`templateDraft` 目前每次 `editTemplate` 深拷贝（约 5KB），100 条上限约 0.5MB，可接受。**命令绝不能原地修改 `doc.state`**（历史条目持有引用）；`editTemplate` 里 `Object.assign(item, patch)` 只改克隆体，安全。

### 3.2 `store/editorStore.js`

```js
import { createStore } from "zustand/vanilla";

export function createEditorStore({ catalog = { templates: [], plants: [] }, limit = 100, now } = {})
```

状态形状：

```js
{
  doc: { state: DesignState, templateDraft: Template | null, layoutDirty: boolean },
  history: History,
  selection: null | { kind: "plant" | "structure" | "terrace" | "area" | "exclusion", id: string, index?: number | null },
  editTarget: "plants" | "build",
  catalog: { templates: Template[], plants: PlantProfile[] },
  placement: null | { kind: "plant" | "structure", payload },   // 幽灵放置（交互层用，不入历史）

  // —— 目录 / 生命周期 ——
  setCatalog(patch)                                            // { templates?, plants? }
  loadDocument(doc, { keepSelection = false } = {})            // 整体替换 + 清空历史 + 关闭批次；openDesign / saveLayout 用
  replaceDocument(docPatch, { label })                         // 可撤销的整体替换（一条历史）；restoreVersion 用

  // —— 选择 / 模式 / 放置 ——
  select(selection), setEditTarget(target)                     // setEditTarget 同时 select(null)
  startPlacement(payload), cancelPlacement() -> boolean

  // —— 历史 ——
  undo() -> label | null, redo() -> label | null               // 批次未关时先 endBatch 再撤销
  beginBatch(), endBatch(label = "拖动"), cancelBatch(), sealHistory()

  // —— 植物（函数体来自 Workbench 179–271 行）——
  updatePlant(plantId, patch, opts?)         // 默认 coalesceKey = `plant:${plantId}:${Object.keys(patch).join(",")}`
  movePlant(plantId, x, z, opts?)            // opts: { specimenIndex?, moveSpecimens?, coalesceKey? }，默认不合并
  removePlant(plantId)                       // 同时删 customPlants 条目；清同 id 选择
  removeSpecimen(plantId, index)             // 新增：删单株，count = specimens.length；归零时退化为 removePlant
  addPlant(profile, at?)                     // at 可选 {x,z}，供拖入/幽灵落点；默认 nextDropPoint
  addCustomPlant(custom, at?)

  // —— 布局模板（函数体来自 275–380 行）——
  editTemplate(mutate, { label, coalesceKey }?)
  setTemplateMeta(patch)                     // 现 onMeta；name 用 coalesceKey `template:meta:name`
  moveTemplateItem(kind, id, x, z, opts?)
  updateTemplateItem(kind, id, patch, opts?) // 默认 coalesceKey = `${kind}:${id}:${keys}`；opts.coalesceKey = null 关闭合并（步进按钮）
  renameArea(id, name)                       // 新增：一次提交同时改 area.name 与 zone.name
  removeTemplateItem(kind, id), updateZone(zoneId, patch)
  addBed(at?), addExclusion(shape, at?), addTerrace(at?), addStructure(kind, at?), resetTerrain()

  // —— 面向选择集的复合命令（键盘用）——
  deleteSelection()                          // plant+index → removeSpecimen；plant 整组 → removePlant；模板项 → removeTemplateItem
  nudgeSelection(dx, dz, { coalesceKey }?)   // 单株/整组/模板项统一走 movePlant / moveTemplateItem
  rotateSelection(deltaDeg)                  // 仅 structure 且 kind !== "stairs"：rotationDeg = ((cur + d) % 360 + 360) % 360
}
```

内部统一入口（不导出）：

```js
function commit(set, get, label, produceDoc, opts = {}) {
  const { doc, history } = get();
  const ctx = { template: selectTemplate(get()), plantsById: selectPlantsById(get()), builtin: selectBuiltinTemplate(get()) };
  const next = produceDoc(doc, ctx);
  if (next === doc) return;
  set({ doc: next, history: record(history, doc, { label, ...opts, now: now() }) });
}
```

`undo()` / `redo()` / `removePlant` / `removeTemplateItem` / `loadDocument` 之后调用 `reconcileSelection(selection, doc, savedTemplate)`。所有 action 引用稳定（zustand 创建一次），可以直接作为 props 传给现有面板，名字与现在完全一致。

### 3.3 `store/commands.js`

每个命令签名 `(doc, ctx, ...args) => doc`，例如：

```js
export function movePlantCommand(doc, { template, plantsById }, plantId, x, z, options = {})   // 体 = Workbench 193–220 行
export function editTemplateCommand(doc, { template }, mutate)                                  // clone → mutate → { ...doc, templateDraft: next, layoutDirty: true }
export function removeSpecimenCommand(doc, ctx, plantId, index)
export function reconcileSelection(selection, doc, savedTemplate) {
  if (!selection) return null;
  if (selection.kind === "plant") {
    const plant = doc.state.plants.find((p) => p.plantId === selection.id);
    if (!plant) return null;
    return Number.isInteger(selection.index) && selection.index >= plant.count ? { ...selection, index: null } : selection;
  }
  return findTemplateItem(doc.templateDraft || savedTemplate, selection.kind, selection.id) ? selection : null;
}
```

### 3.4 `store/selectors.js` 与 React 绑定

```js
export const selectSavedTemplate = (s) => s.catalog.templates.find((t) => t.id === s.doc.state.templateId) || s.catalog.templates.find((t) => t.builtin) || null;
export const selectTemplate = (s) => s.doc.templateDraft || selectSavedTemplate(s);
export const selectPlantsById = (s) => …   // 对 (catalog.plants, doc.state.customPlants) 做单槽缓存，避免 selector 每次返回新对象触发重渲染
export const selectCanUndo = (s) => canUndo(s.history);  selectCanRedo / selectUndoLabel / selectRedoLabel
```

`EditorStoreProvider.jsx`：`const EditorStoreContext = createContext(null); export function useEditorStore(selector) { return useStore(useContext(EditorStoreContext), selector); }`。Workbench 用 `const [store] = useState(() => createEditorStore())` 创建实例并 `<EditorStoreContext.Provider value={store}>` 包住 `<main>`；**不用模块级单例**，否则 vitest 里连续 `render(<Workbench/>)` 会互相泄漏历史。返回对象的 selector 用 `useShallow` 包裹。

## 4. Workbench.jsx 改动清单（按模式分组）

**A. 状态声明 → store 订阅**
- `const [state, setState] = useState(createDefaultState())` → `const state = useStore(store, (s) => s.doc.state)`；`templateDraft`、`layoutDirty`、`selection`、`editTarget` 同理。
- `savedTemplate` / `template` / `plantsById` 三个 `useMemo` → `useStore(store, selectTemplate)` 等。
- `templates` / `plants` 迁入 `catalog`：加载处 `setTemplates/setPlants` → `store.getState().setCatalog({ templates, plants })`；`saveLayout` → `setCatalog({ templates: nextTemplates })`。`resetTerrain` 读 `templates` → 命令内从 `ctx.builtin` 取。

**B. 文档变更函数整体迁出**（14 个函数，从 Workbench 删除）
- 代表 1 `updatePlant` → `updatePlantCommand`，`normalizePlantSpecimens(ctx.template, …, ctx.plantsById[plantId]?.spacingM)`。
- 代表 2 `editTemplate` + `moveTemplateItem/updateTemplateItem/removeTemplateItem/updateZone/addBed/addExclusion/addTerrace/addStructure/resetTerrain` → 全部基于 `editTemplateCommand`；各自附 label：`"移动挡土墙"`、`"添加台地"`、`"恢复默认地形"`。
- 代表 3 `addPlant/addCustomPlant` → 命令 + `select(...)`；`setStatus` 那一行留在 Workbench 的包装里。
- JSX 处的引用不变：`updatePlant={updatePlant}` 等改为 `const { updatePlant, movePlant, … } = store.getState()`（一次解构，引用稳定）。
- `onMeta={(patch) => editTemplate(...)}` → `onMeta={setTemplateMeta}`。

**C. 替换整份文档的生命周期函数**（保留在 Workbench/useDesignEditor，因为含 `api` 调用）
- `openDesign` 的 4 个 set → `store.getState().loadDocument({ state: nextState, templateDraft: null, layoutDirty: false })`（清历史、清选择）。
- `saveLayout` → 成功后一次 `loadDocument({ state: { ...doc.state, templateId: saved.id }, templateDraft: null, layoutDirty: false }, { keepSelection: true })`；**历史清空**（见第 8 节）。
- `restoreVersion` → `replaceDocument({ state: withNormalizedState(template, version.snapshot) }, { label: \`恢复${version.name}\` })`，可撤销一条。
- `saveDesign`/`saveVersion` 读 `store.getState().doc.state`，避免闭包陈旧。

**D. 选择写入**（15 处）
- 嵌在变更函数里的 10 处随函数迁入 store；JSX 处 `onSelect={setSelection}` → `onSelect={select}`；`selectRule` → `select(...)`；`switchEditTarget` → `setEditTarget`。

**E. 新增 JSX / hook**
- 顶栏 `.topbar-actions` 在"保存设计"前插入撤销/重做按钮组；加"快捷键"按钮；`useEditorShortcuts(...)` 在组件顶部调用一次；`ShortcutLegend` 挂在 `<main>` 内。
- `SelectionCard` 各卡的 `.card-hint` 追加一行快捷键提示；卡片根 `<div className="selection-card" onBlur={sealHistory}>`（React 的 `onBlur` 会冒泡，实现"按焦点分段"）。
- `HeightField` 步进按钮调用 `onChange(next, { coalesce: false })`；`StructureCard/TerraceCard` 的 `update` 透传 `opts`，让每次点击独立成条；`NumberField` 键入则走默认合并。
- `AreaCard` 名称输入 → `renameArea(area.id, value)`。

**F. GardenScene 契约**（与交互层协调）
- `GardenScene` 新增 `onDragStart` / `onDragEnd` props：拖拽开始调用 `beginBatch()`，结束调用 `endBatch("拖动" + 对象名)`，取消调用 `cancelBatch()`。此外在 `pointercancel` 与 `window blur` 时也调 `endBatch`，防止批次悬挂。
- 批次内 `onMovePlant`/`onMoveTemplateItem` 只更新 `doc`，不入栈。

## 5. 合并规则汇总

| 交互 | 机制 | 结果 |
|---|---|---|
| 画布拖拽 | pointerdown `beginBatch()`，每帧 `movePlant/moveTemplateItem`（批次内不入栈），pointerup `endBatch(label)` | 一次拖拽一条；只点不动（`present === batchBase`）零条 |
| 上下文卡"北南西东"按钮 | `movePlant(..., { coalesceKey: undefined })` | 每次点击一条 |
| 方向键微调（含按住自动重复） | `nudgeSelection(dx, dz, { coalesceKey: \`nudge:${kind}:${id}:${index}\` })`，500ms 滑动窗口 | 一次按键或一段连按一条 |
| 数字/颜色/名称输入 | 默认 `coalesceKey = kind:id:field`，500ms 滑动窗口；卡片 `onBlur → sealHistory()` | 一段连续输入一条 |
| 高度/标高 +/− 步进 | `{ coalesce: false }` | 每次点击一条 |
| 植物库 / 结构库添加 | 单次 `commit`（attach 模式下由 Workbench 包进 batch） | 一条，label "添加绣球" / "添加并放置绣球" |
| 打开设计 / 保存布局 | `loadDocument` | 历史清空 |
| 恢复版本 | `replaceDocument` | 一条可撤销 |

评估副作用不需要改：批次内 `doc.state` 引用每帧变化与今天完全一样，180ms 防抖仍只在停手后请求一次。建议把依赖里的 `design` 改成 `design?.id`。

## 6. 键盘：`hooks/useEditorShortcuts.js`

放在 Workbench（不放 GardenScene）：快捷键在指针悬停于面板上时也应生效，而且 `<canvas>` 不获焦点。`window` 上的 `keydown` 监听，每次渲染用 ref 存最新回调，避免频繁重绑。

```js
export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function useEditorShortcuts({
  enabled = true,
  isDragging,             // 裁决新增：() => boolean，interactionStore.drag 非空时全部放行（Esc 交给拖拽工具）
  undo, redo, clearSelection, deleteSelection,
  nudgeSelection,         // (dx, dz, opts)
  rotateSelection,        // (deltaDeg)
  cancelPlacement,        // () => boolean
  toggleLegend
})
```

键位表：

| 键 | 条件 | 行为 |
|---|---|---|
| ⌘Z / ⌃Z | 焦点不在输入控件（否则交给浏览器原生撤销） | `undo()`，`setStatus("已撤销：" + label)` |
| ⇧⌘Z / ⌃Y / ⌃⇧Z | 同上 | `redo()` |
| Delete / Backspace | 有选择 | `deleteSelection()`；`preventDefault` |
| Esc | 任意 | `cancelPlacement?.() || (legendOpen ? closeLegend() : clearSelection())` |
| ↑ ↓ ← → | 有选择 | `nudgeSelection(±0.1 或 Shift ±0.5)`；↑ = 北 = z−，→ = 东 = x+；`preventDefault` 防页面滚动 |
| R / ⇧R | `selection.kind === "structure"` 且非 stairs | `rotateSelection(+15 / −15)`；`event.repeat` 时忽略 |
| ? | 任意（非输入） | `toggleLegend()` |

守卫顺序：`if (!enabled || event.isComposing || isDragging?.()) return;`（中文输入法合成中必须忽略）→ `if (isTypingTarget(event.target)) return;` → 匹配键位。`metaKey || ctrlKey` 同时接受。

## 7. UI

顶栏（`.topbar-actions` 内、"保存设计"之前）：

```jsx
<div className="history-controls" role="group" aria-label="历史操作">
  <button type="button" onClick={handleUndo} disabled={!canUndo} aria-label="撤销" aria-keyshortcuts="Meta+Z Control+Z"
          title={canUndo ? `撤销：${undoLabel}（⌘Z）` : "撤销（⌘Z）"}><Undo2 size={15} /></button>
  <button type="button" onClick={handleRedo} disabled={!canRedo} aria-label="重做" aria-keyshortcuts="Meta+Shift+Z Control+Y"
          title={canRedo ? `重做：${redoLabel}（⇧⌘Z）` : "重做（⇧⌘Z）"}><Redo2 size={15} /></button>
  <button type="button" onClick={toggleLegend} aria-label="快捷键" aria-pressed={legendOpen} title="快捷键（?）"><Keyboard size={15} /></button>
</div>
```

`Undo2`、`Redo2`、`Keyboard` 在 lucide-react 0.562 中均存在。`ShortcutLegend`：`<section role="dialog" aria-label="快捷键说明">` 浮在画布右下（避开左下上下文卡），一个 `<dl>` 列出上表，Esc 或再按 ? 关闭。选中卡里的 `.card-hint` 追加一行，例如结构卡："拖动移动 · 方向键微调 0.1m（Shift 0.5m）· R 旋转 15° · Delete 删除"；植物卡："方向键微调 · Delete 移除本株/整组 · Esc 取消选中"。撤销/重做后 `status` 显示"已撤销：移动灌木月季"。

## 8. 边界情况与决策

1. **跨 `editTarget` 撤销**：`editTarget` 不入历史，撤销不切模式；`reconcileSelection` 只在对象消失时清选择；状态栏 label 告知用户改了什么。
2. **`saveLayout` 改了 `templateId` 之后**：历史清空。保存前的条目持有基于内置模板的 `templateDraft` 和旧 `templateId`，撤回去会让界面显示一份"未保存草稿"而服务端设计已指向新模板，再点保存布局会又复制一份模板。
3. **选择引用已删除对象**：撤销"添加平台"后 `selection` 指向不存在的 id → 置 null。单株 index 超出 `count` → 退化为整组。
4. **自定义植物删除/撤销**：`customPlants` 与 `plants` 都在 `doc.state`，一条快照同时恢复。
5. **Delete 语义**：单株选中 → `removeSpecimen`（保留其余单株的手工坐标与 id，`count = specimens.length`），删到 0 株 → 整组移除；整组选中 → `removePlant`；模板项 → `removeTemplateItem`（含 area 的 zone 级联）。
6. **批次悬挂**：`pointerup` 丢失（窗口失焦）时 `endBatch` 未调用会把后续所有提交吞进批次。对策：`pointercancel`/`window blur` 也调 `endBatch`；`undo()`/`loadDocument()` 先强制关闭批次。
7. **`Date.now()` id**：`addBed/addStructure` 的 id 生成在命令外；redo 恢复的是同一份快照，id 不变。
8. **恢复版本时 `templateId` 不同**：与现状一致，作为一条历史可撤销；`evaluation` 不入历史，撤销后 180ms 评估自动修正。
9. **输入框内 ⌘Z**：不拦截，浏览器原生撤销文本；Delete/Backspace 在输入框内只删字符。
10. **React StrictMode**：store 在 `useState` 初始化器中创建，双调用只保留一份。
11. **selector 返回新对象**：`selectPlantsById` 做单槽缓存或用 `useShallow`，否则 `useSyncExternalStore` 报无限循环。

## 9. 自动保存（B7，阶段 2 可选，本轮不做）

`hooks/useAutosave.js`：`useAutosave({ api, designId, doc, batchActive, enabled, delayMs = 1500, onSaved, onError })`。依赖 `doc.state` 引用；`batchActive` 或 `state === lastSavedState` 时不调度；1.5s 后 `api.updateDesign(designId, { name, state })`；成功记 `savedAt`，状态栏 pill 显示"已自动保存 14:32"。`保存布局` 必须保持显式；`saveLayout` 成功后调用 `markSaved(nextState)`。通过 `Workbench({ api, autosaveMs })` 显式开启，测试默认不传即关闭。

## 10. 测试用例

`store/history.test.js`（纯函数）
- record → undo → redo 基本往返；新提交清空 future。
- `limit` 100：101 次提交后 `past.length === 100` 且最早一条被丢弃。
- 同 `coalesceKey` 500ms 内 3 次提交 → 1 条；不同 key → 2 条；`seal()` 后同 key → 新条目；超过窗口（注入 `now`）→ 新条目。
- `beginBatch` → 10 次 record → `endBatch` → 1 条；批次内无变化 → 0 条；嵌套批次只在最外层结算；`cancelBatch` 回到 batchBase 且 0 条。

`store/editorStore.test.js`（vanilla，无渲染）
- "拖拽批次只产生一条历史"：`beginBatch(); movePlant×10; endBatch("拖动");` → `past.length === 1`，`undo()` 回到起点坐标。
- `removePlant("custom-maple")` → `undo()` → `customPlants` 与 `plants` 都恢复。
- `deleteSelection()` 单株：count 4→3、剩余单株 id 不变；删到 0 → 整组消失、`selection === null`。
- `addStructure("platform")` → `undo()` → `selection === null`，`layoutDirty === false`。
- `loadDocument` 清空 `past/future` 并关闭批次；`replaceDocument` 生成一条。
- `rotateSelection(-15)` 从 0 得 345；stairs 上无效。
- `nudgeSelection` 对 terrace 走 `moveTemplateItem` 并被 `templateBounds` 夹住。

`hooks/useEditorShortcuts.test.jsx`（`renderHook` + `fireEvent.keyDown(window, …)`）
- `isTypingTarget` 对 input/textarea/select/contenteditable 返回 true，对 button 返回 false。
- `isComposing: true` 时不触发；`isDragging()` 为 true 时不触发。

`Workbench.test.jsx` 新增
- "整组向东移动 后 ⌘Z 回到原坐标"：签名含 `rose:-4.28:-0.7` → 东移 → `userEvent.keyboard("{Meta>}z{/Meta}")` → 签名恢复；`{Shift>}{Meta>}z{/Meta}{/Shift}` → 再次东移。
- "撤销/重做按钮随历史启用"：初始两者 `disabled`；东移后"撤销"可用；点击后"重做"可用。
- "Delete 删除选中结构"：建造模式 → 添加平台 → `{Delete}` → 签名不含 `platform-`、卡片消失；⌘Z → 平台回来。
- "输入框内按 Delete 不删除对象"：添加平台 → `userEvent.click(getByLabelText("宽（米）"))` → `{Delete}` → `已选中平台` 卡仍在。
- "数量输入连续改动合并为一条历史"：绣球数量 clear + type "9" → 一次 ⌘Z → 值回到 3。
- "方向键微调选中植物"：选中月季 → `{ArrowRight}` → 签名 `rose:-4.18`；`{Shift>}{ArrowRight}{/Shift}` → `-3.68`。
- "R 旋转选中结构 15°"：添加挡土墙 → `r` → "旋转（度）" 值 15；`{Shift>}r{/Shift}` → 0。
- "Esc 取消选中"、"? 切换快捷键说明"。
- "恢复默认后院地形可撤销"、"保存布局后撤销按钮禁用"。

Playwright：`closed-loop-smoke.mjs` 在"整组向东移动"后 `page.keyboard.press("ControlOrMeta+z")` 断言签名等于 `before`；`drag-accuracy-probe.mjs` 每次拖拽后断言"撤销"按钮可用且一次 ⌘Z 回到起点。

## 11. 实施顺序与工作量

| 步骤 | 内容 | 估算 |
|---|---|---|
| 1 | `package.json` 把 `zustand` 加为直接依赖（已在树中，无新下载）；`store/history.js` + 单测 | 0.5 天 |
| 2 | `store/commands.js`（搬 14 个函数 + `removeSpecimen/renameArea/reconcileSelection`）、`selectors.js`、`editorStore.js`、`EditorStoreProvider.jsx` + 单测 | 1 天 |
| 3 | `useDesignEditor` / Workbench 接线，顶栏按钮，跑通现有 25 例 | 1 天 |
| 4 | `useEditorShortcuts` + `ShortcutLegend` + 卡片提示 + 新增 Workbench 用例 | 0.5–1 天 |
| 5 | GardenScene `beginBatch/endBatch` 接线（集成步）、smoke/probe 脚本加断言 | 0.25 天 |
