import { createStore } from "zustand/vanilla";

import { createDefaultState } from "../fixtures.js";
import { findTemplateItem } from "../geometry.js";
import { structureKindLabel, surfaceKindLabel } from "../labels.js";
import { findPlantGroup, nextPlantGroupId, plantGroupId, plantGroupNameById } from "../plantGroups.js";
import {
  MAX_SPECIMENS_PER_GROUP,
  POLYGON_ID_PREFIX,
  TEMPLATE_LISTS,
  addBedCommand,
  addCustomPlantCommand,
  addExclusionCommand,
  addPlantCommand,
  addPolygonAreaCommand,
  addStructureCommand,
  addSurfaceCommand,
  absorbGroupSpecimens,
  addTerraceCommand,
  alignItemsCommand,
  appendSpecimenCommand,
  convertAreaToPolygonCommand,
  distributeItemsCommand,
  duplicateItemsCommand,
  editTemplateCommand,
  insertVertexCommand,
  movePlantCommand,
  moveTemplateItemCommand,
  moveItemsCommand,
  moveVertexCommand,
  reconcileSelectionSet,
  removeItemsCommand,
  removePlantCommand,
  removeSpecimenCommand,
  removeTemplateItemCommand,
  removeVertexCommand,
  renameAreaCommand,
  resetTerrainCommand,
  selectionPosition,
  templateItemName,
  updateAreaPointsCommand,
  updatePlantCommand,
  updateTemplateItemCommand,
  updateZoneCommand
} from "./commands.js";
import {
  beginBatch as historyBeginBatch,
  cancelBatch as historyCancelBatch,
  createHistory,
  endBatch as historyEndBatch,
  inBatch,
  record,
  redo as historyRedo,
  seal,
  undo as historyUndo
} from "./history.js";
import { selectBuiltinTemplate, selectPlantsById, selectSavedTemplate, selectTemplate } from "./selectors.js";
import { dedupeSelectionItems, normalizeSelectionItem, sameSelectionItem, selectionSetOf } from "./selectionSet.js";

// 编辑器 store（zustand vanilla，每个 Workbench 实例一份）。
//
// 状态：
//   doc        { state, templateDraft, layoutDirty } —— 唯一入历史的部分
//   history    见 history.js
//   selection  null | { kind: "plant"|"structure"|"terrace"|"area"|"exclusion"|"surface", id, index?, vertexIndex? }
//              （vertexIndex：选中了多边形区域的某个顶点；Delete 删该点、方向键微调该点）
//   extra      追加选中项 []（多选，F4）：选择集 = [selection, ...extra]（selectionSet.js / selectors.selectSelectedItems）；
//              select() 总是清空 extra，toggleSelect / selectMany / selectAll / clearExtra 维护它；
//              撤销 / 删除 / 装载后整个集合经 reconcileSelectionSet 校正；extra 非空时 deleteSelection / nudgeSelection 作用于整个集合
//   editTarget "plants" | "build"
//   catalog    { templates, plants }（服务端目录，不入历史）
//   placement  null | { kind, payload }（幽灵放置槽位，交互层/拖入源用，不入历史）
//
// 变更动作名字与参数与拆分前的 Workbench 函数一致；每个动作返回 boolean 表示文档是否变化。
// 可选的末尾 opts：{ coalesce?: false, coalesceKey?: string|null, label?: string }。

const PLANT_FIELD_LABELS = { count: "数量", color: "颜色", enabled: "启用状态", zoneId: "所属区域" };
const TEMPLATE_META_LABELS = { name: "名称", widthM: "宽度", depthM: "深度" };
const DRAG_LABEL = "拖动";

function coalesceKeyFor(opts, defaultKey) {
  if (!opts) return defaultKey;
  if (opts.coalesce === false) return null;
  if (Object.hasOwn(opts, "coalesceKey")) return opts.coalesceKey;
  return defaultKey;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

export function createEditorStore({ catalog = {}, limit = 100, now = Date.now, state: initialState } = {}) {
  return createStore((set, get) => {
    function context() {
      const s = get();
      return {
        template: selectTemplate(s),
        savedTemplate: selectSavedTemplate(s),
        plantsById: selectPlantsById(s),
        builtin: selectBuiltinTemplate(s)
      };
    }

    function savedTemplateFor(doc) {
      const { templates } = get().catalog;
      return templates.find((candidate) => candidate.id === doc.state.templateId) || templates.find((candidate) => candidate.builtin) || null;
    }

    // 整个选择集（selection + extra）按新文档校正；返回可直接 set 的 { selection, extra }。
    function reconcileSet(s, doc) {
      return reconcileSelectionSet({ selection: s.selection, extra: s.extra }, doc, savedTemplateFor(doc));
    }

    function selectedItems() {
      const s = get();
      return selectionSetOf(s.selection, s.extra);
    }

    // 模板里已占用的 id（含 zone）。
    function takenTemplateIds(template) {
      const taken = new Set();
      for (const list of ["terraces", "structures", "plantableAreas", "exclusionAreas", "surfaces", "zones"]) {
        for (const item of template?.[list] || []) taken.add(item.id);
      }
      return taken;
    }

    // 新模板项 id：`${prefix}-${Date.now()}`，与已占用 id 撞（同一毫秒里复制刚添加的项 / 一次复制多项）时加序号；新 id 记入 taken。
    function uniqueTemplateId(taken, prefix) {
      const base = `${prefix}-${Date.now()}`;
      let candidate = base;
      for (let n = 2; taken.has(candidate); n += 1) candidate = `${base}-${n}`;
      taken.add(candidate);
      return candidate;
    }

    // 统一提交入口：命令在执行时取当前上下文；没有变化不入栈。
    function commit(label, produce, opts = {}) {
      const s = get();
      const next = produce(s.doc, context());
      if (next === s.doc) return false;
      set({
        doc: next,
        history: record(s.history, s.doc, { label, coalesceKey: opts.coalesceKey ?? null, coalesceMs: opts.coalesceMs, now: now() })
      });
      return true;
    }

    function closeBatch(label) {
      const s = get();
      if (!inBatch(s.history)) return;
      set({ history: historyEndBatch(s.history, s.doc, label) });
    }

    // 组的显示名：首组「灌木月季」、同物种第二组起「灌木月季 #2」（plantGroups.plantGroupName）。
    function plantName(groupId) {
      const s = get();
      return plantGroupNameById(s.doc.state, selectPlantsById(s), groupId);
    }

    // 区域重命名缺省以 "area" 调用：床位 / 禁植区 / 表面共用一个入口，依次兜底查找（给了 kind 则先按种类找）。
    function itemName(kind, id) {
      const template = selectTemplate(get());
      const item =
        findTemplateItem(template, kind, id) ||
        (kind === "area" ? findTemplateItem(template, "exclusion", id) || findTemplateItem(template, "surface", id) : null);
      return templateItemName(kind, item);
    }

    return {
      doc: { state: initialState || createDefaultState(), templateDraft: null, layoutDirty: false },
      history: createHistory(limit),
      selection: null,
      extra: [],
      editTarget: "plants",
      catalog: { templates: catalog.templates || [], plants: catalog.plants || [] },
      placement: null,

      // —— 目录 / 生命周期 ——
      setCatalog(patch) {
        set((s) => ({ catalog: { ...s.catalog, ...patch } }));
      },
      // 整体替换 + 清空历史 + 关闭批次；openDesign / saveLayout 用。
      loadDocument(doc, { keepSelection = false } = {}) {
        const s = get();
        const nextDoc = { state: doc.state ?? s.doc.state, templateDraft: doc.templateDraft ?? null, layoutDirty: !!doc.layoutDirty };
        set({ doc: nextDoc, history: createHistory(limit), ...(keepSelection ? reconcileSet(s, nextDoc) : { selection: null, extra: [] }) });
      },
      // 可撤销的整体替换（一条历史）；restoreVersion 用。
      replaceDocument(patch, { label = "替换文档" } = {}) {
        closeBatch(DRAG_LABEL);
        const changed = commit(label, (doc) => ({ ...doc, ...patch }));
        if (changed) set((s) => reconcileSet(s, s.doc));
        return changed;
      },

      // —— 选择 / 模式 / 放置 ——
      // 单选：总是清空追加选中（extra）。
      select(selection) {
        set((s) => ({ selection: typeof selection === "function" ? selection(s.selection) : selection, extra: [] }));
      },
      // ⌘ / Ctrl + 点击加选：不在集合里 → 追加；已在集合里 → 移除（主选中被移除时 extra 的第一项升为主选中）。
      toggleSelect(raw) {
        const item = normalizeSelectionItem(raw);
        if (!item) return;
        set((s) => {
          const current = normalizeSelectionItem(s.selection);
          if (!current) return { selection: item, extra: [] };
          if (sameSelectionItem(current, item)) return { selection: s.extra[0] || null, extra: s.extra.slice(1) };
          const index = s.extra.findIndex((candidate) => sameSelectionItem(candidate, item));
          if (index >= 0) return { selection: current, extra: s.extra.filter((_, i) => i !== index) };
          return { selection: current, extra: [...s.extra, item] };
        });
      },
      // 整批替换选择集（框选 / 复制后选中副本）：第一项为主选中，其余进 extra；空数组清空选中。
      selectMany(items) {
        const set_ = dedupeSelectionItems(items);
        set({ selection: set_[0] || null, extra: set_.slice(1) });
      },
      // ⌘A：种植模式选中全部植物组，建造模式选中全部模板项。返回是否选中了任何东西。
      selectAll() {
        const s = get();
        let items;
        if (s.editTarget === "build") {
          const template = selectTemplate(s);
          items = Object.entries(TEMPLATE_LISTS).flatMap(([kind, list]) => (template?.[list] || []).map((item) => ({ kind, id: item.id })));
        } else {
          items = s.doc.state.plants.map((plant) => ({ kind: "plant", id: plantGroupId(plant), index: null }));
        }
        s.selectMany(items);
        return items.length > 0;
      },
      // Esc 第一步：只清追加选中，保留主选中。返回是否清掉了什么。
      clearExtra() {
        if (get().extra.length === 0) return false;
        set({ extra: [] });
        return true;
      },
      setEditTarget(target) {
        set({ editTarget: target, selection: null, extra: [] });
      },
      startPlacement(payload) {
        set({ placement: payload });
      },
      cancelPlacement() {
        if (!get().placement) return false;
        set({ placement: null });
        return true;
      },

      // —— 历史 ——
      undo() {
        closeBatch(DRAG_LABEL);
        const s = get();
        const result = historyUndo(s.history, s.doc);
        if (!result) return null;
        set({ doc: result.doc, history: result.history, ...reconcileSet(s, result.doc) });
        return result.label;
      },
      redo() {
        closeBatch(DRAG_LABEL);
        const s = get();
        const result = historyRedo(s.history, s.doc);
        if (!result) return null;
        set({ doc: result.doc, history: result.history, ...reconcileSet(s, result.doc) });
        return result.label;
      },
      beginBatch() {
        set((s) => ({ history: historyBeginBatch(s.history, s.doc) }));
      },
      endBatch(label = DRAG_LABEL) {
        closeBatch(label);
      },
      // 回滚到批次起点；无批次时返回 false。
      cancelBatch() {
        const s = get();
        const { history, doc } = historyCancelBatch(s.history);
        if (doc === null) return false;
        set({ history, doc, ...reconcileSet(s, doc) });
        return true;
      },
      sealHistory() {
        const s = get();
        const sealed = seal(s.history);
        if (sealed !== s.history) set({ history: sealed });
      },

      // —— 植物 ——（第一个参数都是组 id：PlantSelection.id；迁移后的首组 id = plantId）
      updatePlant(groupId, patch, opts) {
        const keys = Object.keys(patch);
        const field = keys.length === 1 ? PLANT_FIELD_LABELS[keys[0]] || "" : "";
        return commit(
          `修改${plantName(groupId)}${field}`,
          (doc, ctx) => updatePlantCommand(doc, ctx, groupId, patch),
          { coalesceKey: coalesceKeyFor(opts, `plant:${groupId}:${keys.join(",")}`) }
        );
      },
      movePlant(groupId, x, z, options = {}) {
        const label = Number.isInteger(options.specimenIndex)
          ? `移动${plantName(groupId)}第${options.specimenIndex + 1}株`
          : `移动${plantName(groupId)}`;
        return commit(label, (doc, ctx) => movePlantCommand(doc, ctx, groupId, x, z, options), { coalesceKey: coalesceKeyFor(options, null) });
      },
      removePlant(groupId) {
        const changed = commit(`移除${plantName(groupId)}`, (doc, ctx) => removePlantCommand(doc, ctx, groupId));
        set((s) => reconcileSet(s, s.doc));
        return changed;
      },
      removeSpecimen(groupId, index) {
        const changed = commit(`移除${plantName(groupId)}第${index + 1}株`, (doc, ctx) => removeSpecimenCommand(doc, ctx, groupId, index));
        if (changed) set((s) => reconcileSet(s, s.doc));
        return changed;
      },
      // 植物刷（F5）每次落株：床外 / 过近 / 已满 48 株时命令返回原 doc → false。一笔的多次落株由拖拽批次收口成一条
      //「刷种X（N 株）」历史（useDesignEditor 的 onDragStart / onDragEnd）；批次外单独调用则每株一条「刷种X」。
      appendSpecimen(groupId, x, z, opts) {
        return commit(`刷种${plantName(groupId)}`, (doc, ctx) => appendSpecimenCommand(doc, ctx, groupId, x, z, { spacingM: opts?.spacingM }), {
          coalesceKey: coalesceKeyFor(opts, null)
        });
      },
      // 同一物种可以反复添加：每次一个新组（id 在这里生成：首组 = plantId，之后带时间戳；redo 恢复同一 id），并选中新组。
      // 所有「添加X」都把新对象设为唯一选中（extra 一并清空）：多选中再添加不能留下旧集合，否则出现多选卡 / 群移。
      addPlant(profile, at) {
        const groupId = nextPlantGroupId(get().doc.state, profile.id);
        const changed = commit(`添加${profile.commonName || profile.id}`, (doc, ctx) => addPlantCommand(doc, ctx, profile, at, groupId));
        set({ selection: { kind: "plant", id: groupId, index: null }, extra: [] });
        return changed;
      },
      addCustomPlant(custom, at) {
        const groupId = nextPlantGroupId(get().doc.state, custom.id);
        const changed = commit(`添加自定义植物${custom.name}`, (doc, ctx) => addCustomPlantCommand(doc, ctx, custom, at, groupId));
        set({ selection: { kind: "plant", id: groupId, index: null }, extra: [] });
        return changed;
      },

      // —— 布局（模板） ——
      editTemplate(mutate, opts) {
        return commit(opts?.label || "修改布局", (doc, ctx) => editTemplateCommand(doc, ctx, mutate), { coalesceKey: coalesceKeyFor(opts, null) });
      },
      setTemplateMeta(patch, opts) {
        const keys = Object.keys(patch);
        const field = keys.length === 1 ? TEMPLATE_META_LABELS[keys[0]] || "" : "";
        return commit(
          `修改布局${field}`,
          (doc, ctx) => editTemplateCommand(doc, ctx, (next) => Object.assign(next, patch)),
          { coalesceKey: coalesceKeyFor(opts, `template:meta:${keys.join(",")}`) }
        );
      },
      moveTemplateItem(kind, id, x, z, opts) {
        return commit(`移动${itemName(kind, id)}`, (doc, ctx) => moveTemplateItemCommand(doc, ctx, kind, id, x, z), { coalesceKey: coalesceKeyFor(opts, null) });
      },
      updateTemplateItem(kind, id, patch, opts) {
        const keys = Object.keys(patch);
        return commit(
          opts?.label || `修改${itemName(kind, id)}`,
          (doc, ctx) => updateTemplateItemCommand(doc, ctx, kind, id, patch),
          { coalesceKey: coalesceKeyFor(opts, `${kind}:${id}:${keys.join(",")}`) }
        );
      },
      // opts.kind（"area" | "exclusion" | "surface"）：选中卡传入选中项的种类，同 id 的禁植区 / 表面不会改错对象。
      renameArea(id, name, opts) {
        const kind = opts?.kind || "area";
        return commit(`重命名${itemName(kind, id)}`, (doc, ctx) => renameAreaCommand(doc, ctx, id, name, opts?.kind), {
          coalesceKey: coalesceKeyFor(opts, `${kind}:${id}:name`)
        });
      },
      removeTemplateItem(kind, id) {
        const changed = commit(`删除${itemName(kind, id)}`, (doc, ctx) => removeTemplateItemCommand(doc, ctx, kind, id));
        // 单选时沿用旧行为（删除后清空选中）；多选时按集合校正（其余项保持选中）
        set((s) => (s.extra.length === 0 ? { selection: null, extra: [] } : reconcileSet(s, s.doc)));
        return changed;
      },
      updateZone(zoneId, patch, opts) {
        const keys = Object.keys(patch);
        return commit("修改种植床条件", (doc, ctx) => updateZoneCommand(doc, ctx, zoneId, patch), { coalesceKey: coalesceKeyFor(opts, `zone:${zoneId}:${keys.join(",")}`) });
      },
      addBed(at) {
        const id = `bed-${Date.now()}`;
        const changed = commit("添加种植床", (doc, ctx) => addBedCommand(doc, ctx, id, at));
        if (changed) set({ selection: { kind: "area", id }, extra: [] });
        return changed;
      },
      addExclusion(shape, at) {
        const id = `exclusion-${Date.now()}`;
        const changed = commit(shape === "circle" ? "添加圆形禁植区" : "添加矩形禁植区", (doc, ctx) => addExclusionCommand(doc, ctx, id, shape, at));
        if (changed) set({ selection: { kind: "exclusion", id }, extra: [] });
        return changed;
      },
      addTerrace(at) {
        const id = `terrace-${Date.now()}`;
        const changed = commit("添加台地", (doc, ctx) => addTerraceCommand(doc, ctx, id, at));
        if (changed) set({ selection: { kind: "terrace", id }, extra: [] });
        return changed;
      },
      addSurface(surface, at) {
        const id = `surface-${Date.now()}`;
        const changed = commit(`添加${surfaceKindLabel(surface)}`, (doc, ctx) => addSurfaceCommand(doc, ctx, id, surface, at));
        if (changed) set({ selection: { kind: "surface", id }, extra: [] });
        return changed;
      },
      addStructure(kind, at) {
        const id = `${kind}-${Date.now()}`;
        const changed = commit(`添加${structureKindLabel(kind)}`, (doc, ctx) => addStructureCommand(doc, ctx, id, kind, at));
        if (changed) set({ selection: { kind: "structure", id }, extra: [] });
        return changed;
      },
      resetTerrain() {
        const changed = commit("恢复默认地形", (doc, ctx) => resetTerrainCommand(doc, ctx));
        if (changed) set({ selection: null, extra: [] });
        return changed;
      },

      // —— 多边形（绘制工具 / 顶点编辑） ——
      // spec = { areaKind: "area" | "exclusion" | "surface", surface? }，absPoints 是绝对顶点；成功后选中新区域。
      addPolygonArea(spec, absPoints) {
        const areaKind = spec?.areaKind;
        const prefix = POLYGON_ID_PREFIX[areaKind];
        if (!prefix) return false;
        const id = `${prefix}-${Date.now()}`;
        const label = areaKind === "area" ? "添加多边形种植床" : areaKind === "exclusion" ? "添加多边形禁植区" : `添加${surfaceKindLabel(spec.surface)}`;
        const changed = commit(label, (doc, ctx) => addPolygonAreaCommand(doc, ctx, id, spec, absPoints));
        if (changed) set({ selection: { kind: areaKind, id }, extra: [] });
        return changed;
      },
      updateAreaPoints(areaKind, id, absPoints, opts) {
        return commit(`修改${itemName(areaKind, id)}轮廓`, (doc, ctx) => updateAreaPointsCommand(doc, ctx, areaKind, id, absPoints), {
          coalesceKey: coalesceKeyFor(opts, null)
        });
      },
      // opts.snap === false：调用方已拿到最终坐标（拖拽吸附器 / 卡片 0.01 输入），命令不再吸 0.1m 网格。
      moveVertex(areaKind, id, index, x, z, opts) {
        return commit(
          `移动${itemName(areaKind, id)}顶点`,
          (doc, ctx) => moveVertexCommand(doc, ctx, areaKind, id, index, x, z, { snap: opts?.snap !== false }),
          { coalesceKey: coalesceKeyFor(opts, null) }
        );
      },
      // 新顶点成为第 index 个并被选中（拖拽工具的插入手柄：批次已开，插入 + 拖动合成一条历史）。
      insertVertex(areaKind, id, index, at) {
        const changed = commit(`插入${itemName(areaKind, id)}顶点`, (doc, ctx) => insertVertexCommand(doc, ctx, areaKind, id, index, at));
        if (changed) set({ selection: { kind: areaKind, id, vertexIndex: index }, extra: [] });
        return changed;
      },
      // 三角形不能再删（命令返回原 doc → false）；删后选中退回整个区域。
      removeVertex(areaKind, id, index) {
        const changed = commit(`删除${itemName(areaKind, id)}顶点`, (doc, ctx) => removeVertexCommand(doc, ctx, areaKind, id, index));
        if (changed) {
          set((s) => (s.selection?.kind === areaKind && s.selection.id === id ? { selection: { kind: areaKind, id }, extra: [] } : {}));
        }
        return changed;
      },
      convertAreaToPolygon(areaKind, id) {
        return commit(`${itemName(areaKind, id)}转为多边形`, (doc, ctx) => convertAreaToPolygonCommand(doc, ctx, areaKind, id));
      },

      // —— 面向选择集的复合命令（键盘用） ——
      // 单株 → 删该株；整组 → 删组；多边形顶点 → 删该点（三角形拒绝）；模板项 → 删项（含床位的 zone 级联）。
      // extra 非空：整个选择集一次删除（一条「删除 N 个对象」历史）。
      deleteSelection() {
        const { selection, extra, removeSpecimen, removePlant, removeTemplateItem, removeVertex } = get();
        if (!selection) return false;
        if (extra.length > 0) {
          const items = selectionSetOf(selection, extra);
          const changed = commit(`删除 ${items.length} 个对象`, (doc, ctx) => removeItemsCommand(doc, ctx, items));
          // 被删的对象不能留在选择集里（单株序号在同组里会「顺延」到别的株）：整个集合清空
          set({ selection: null, extra: [] });
          return changed;
        }
        if (selection.kind === "plant") {
          return Number.isInteger(selection.index) ? removeSpecimen(selection.id, selection.index) : removePlant(selection.id);
        }
        if (Number.isInteger(selection.vertexIndex)) return removeVertex(selection.kind, selection.id, selection.vertexIndex);
        return removeTemplateItem(selection.kind, selection.id);
      },
      // ↑ = 北 = z−，→ = 东 = x+；默认按选择集合并（一段连按一条历史）。
      nudgeSelection(dx, dz, opts) {
        const s = get();
        const { selection, extra } = s;
        if (!selection) return false;
        if (extra.length > 0) {
          const items = selectionSetOf(selection, extra);
          const key = items.map((item) => `${item.kind}:${item.id}:${item.index ?? ""}`).join("|");
          return s.moveItems(items, round2(dx), round2(dz), { coalesceKey: coalesceKeyFor(opts, `nudge:set:${key}`) });
        }
        const position = selectionPosition(selection, s.doc, context());
        if (!position) return false;
        const vertex = Number.isInteger(selection.vertexIndex) ? `v${selection.vertexIndex}` : "";
        const coalesceKey = coalesceKeyFor(opts, `nudge:${selection.kind}:${selection.id}:${selection.index ?? vertex}`);
        const x = round2(position.x + dx);
        const z = round2(position.z + dz);
        if (selection.kind === "plant") {
          return Number.isInteger(selection.index)
            ? s.movePlant(selection.id, x, z, { specimenIndex: selection.index, coalesceKey })
            : s.movePlant(selection.id, x, z, { moveSpecimens: true, coalesceKey });
        }
        if (vertex) return s.moveVertex(selection.kind, selection.id, selection.vertexIndex, x, z, { coalesceKey });
        return s.moveTemplateItem(selection.kind, selection.id, x, z, { coalesceKey });
      },
      // —— 多选（F4）：群移 / 复制 / 对齐 / 等距（作用于整个选择集，一条历史） ——
      // items 带 startX / startZ（拖拽按下时的中心；缺省当前中心），全部平移 (dx, dz)。
      moveItems(items, dx, dz, opts) {
        const count = (items || []).length;
        return commit(opts?.label || `移动 ${count} 个对象`, (doc, ctx) => moveItemsCommand(doc, ctx, items, dx, dz), { coalesceKey: coalesceKeyFor(opts, null) });
      },
      // ⌘D：复制选择集（副本偏移东南 0.5m），一条「复制 N 个对象」历史，随后选中副本。
      duplicateSelection() {
        const s = get();
        // 整组与其单株同在集合里时只复制整组（单株随组一起复制）
        const items = absorbGroupSpecimens(selectedItems());
        if (items.length === 0) return false;
        const template = selectTemplate(s);
        const taken = takenTemplateIds(template);
        const plan = [];
        const copies = [];
        const specimenCounts = new Map();
        const plannedGroups = [];
        for (const item of items) {
          if (item.kind === "plant") {
            const plant = findPlantGroup(s.doc.state, item.id);
            if (!plant) continue;
            if (Number.isInteger(item.index)) {
              const base = specimenCounts.get(item.id) ?? Math.max(plant.count || 0, (plant.specimens || []).length);
              // 组已满 48 株：该单株不复制（命令层同样拒绝），也不给它排副本选中项
              if (base >= MAX_SPECIMENS_PER_GROUP) continue;
              specimenCounts.set(item.id, base + 1);
              plan.push({ item });
              copies.push({ kind: "plant", id: item.id, index: base });
            } else {
              const newId = nextPlantGroupId({ plants: [...s.doc.state.plants, ...plannedGroups] }, plant.plantId);
              plannedGroups.push({ id: newId, plantId: plant.plantId });
              plan.push({ item, newId });
              copies.push({ kind: "plant", id: newId, index: null });
            }
          } else if (TEMPLATE_LISTS[item.kind] && findTemplateItem(template, item.kind, item.id)) {
            const prefix = item.kind === "structure" ? findTemplateItem(template, "structure", item.id).kind : item.kind === "area" ? "bed" : item.kind;
            const newId = uniqueTemplateId(taken, prefix);
            plan.push({ item, newId });
            copies.push({ kind: item.kind, id: newId });
          }
        }
        if (plan.length === 0) return false;
        const changed = commit(`复制 ${plan.length} 个对象`, (doc, ctx) => duplicateItemsCommand(doc, ctx, plan));
        if (changed) get().selectMany(copies);
        return changed;
      },
      alignSelection(mode) {
        const items = selectedItems();
        if (items.length < 2) return false;
        return commit(`对齐 ${items.length} 个对象`, (doc, ctx) => alignItemsCommand(doc, ctx, items, mode));
      },
      distributeSelection(axis) {
        const items = selectedItems();
        if (items.length < 3) return false;
        return commit(`等距分布 ${items.length} 个对象`, (doc, ctx) => distributeItemsCommand(doc, ctx, items, axis));
      },

      // 仅结构且非台阶；每次按键独立成条。
      rotateSelection(deltaDeg) {
        const s = get();
        const { selection } = s;
        if (selection?.kind !== "structure") return false;
        const item = findTemplateItem(selectTemplate(s), "structure", selection.id);
        if (!item || item.kind === "stairs") return false;
        const rotationDeg = ((((item.rotationDeg || 0) + deltaDeg) % 360) + 360) % 360;
        return s.updateTemplateItem("structure", selection.id, { rotationDeg }, { coalesce: false, label: `旋转${templateItemName("structure", item)}` });
      }
    };
  });
}
