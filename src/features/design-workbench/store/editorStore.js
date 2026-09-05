import { createStore } from "zustand/vanilla";

import { createDefaultState } from "../fixtures.js";
import { findTemplateItem } from "../geometry.js";
import { structureKindLabel, surfaceKindLabel } from "../labels.js";
import { nextPlantGroupId, plantGroupNameById } from "../plantGroups.js";
import {
  POLYGON_ID_PREFIX,
  addBedCommand,
  addCustomPlantCommand,
  addExclusionCommand,
  addPlantCommand,
  addPolygonAreaCommand,
  addStructureCommand,
  addSurfaceCommand,
  addTerraceCommand,
  convertAreaToPolygonCommand,
  editTemplateCommand,
  insertVertexCommand,
  movePlantCommand,
  moveTemplateItemCommand,
  moveVertexCommand,
  reconcileSelection,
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

// 编辑器 store（zustand vanilla，每个 Workbench 实例一份）。
//
// 状态：
//   doc        { state, templateDraft, layoutDirty } —— 唯一入历史的部分
//   history    见 history.js
//   selection  null | { kind: "plant"|"structure"|"terrace"|"area"|"exclusion"|"surface", id, index?, vertexIndex? }
//              （vertexIndex：选中了多边形区域的某个顶点；Delete 删该点、方向键微调该点）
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

    function reconcile(selection, doc) {
      return reconcileSelection(selection, doc, savedTemplateFor(doc));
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
        set({ doc: nextDoc, history: createHistory(limit), selection: keepSelection ? reconcile(s.selection, nextDoc) : null });
      },
      // 可撤销的整体替换（一条历史）；restoreVersion 用。
      replaceDocument(patch, { label = "替换文档" } = {}) {
        closeBatch(DRAG_LABEL);
        const changed = commit(label, (doc) => ({ ...doc, ...patch }));
        if (changed) set((s) => ({ selection: reconcile(s.selection, s.doc) }));
        return changed;
      },

      // —— 选择 / 模式 / 放置 ——
      select(selection) {
        set((s) => ({ selection: typeof selection === "function" ? selection(s.selection) : selection }));
      },
      setEditTarget(target) {
        set({ editTarget: target, selection: null });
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
        set({ doc: result.doc, history: result.history, selection: reconcile(s.selection, result.doc) });
        return result.label;
      },
      redo() {
        closeBatch(DRAG_LABEL);
        const s = get();
        const result = historyRedo(s.history, s.doc);
        if (!result) return null;
        set({ doc: result.doc, history: result.history, selection: reconcile(s.selection, result.doc) });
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
        set({ history, doc, selection: reconcile(s.selection, doc) });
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
        set((s) => ({ selection: s.selection?.kind === "plant" && s.selection.id === groupId ? null : s.selection }));
        return changed;
      },
      removeSpecimen(groupId, index) {
        const changed = commit(`移除${plantName(groupId)}第${index + 1}株`, (doc, ctx) => removeSpecimenCommand(doc, ctx, groupId, index));
        if (changed) set((s) => ({ selection: reconcile(s.selection, s.doc) }));
        return changed;
      },
      // 同一物种可以反复添加：每次一个新组（id 在这里生成：首组 = plantId，之后带时间戳；redo 恢复同一 id），并选中新组。
      addPlant(profile, at) {
        const groupId = nextPlantGroupId(get().doc.state, profile.id);
        const changed = commit(`添加${profile.commonName || profile.id}`, (doc, ctx) => addPlantCommand(doc, ctx, profile, at, groupId));
        set({ selection: { kind: "plant", id: groupId, index: null } });
        return changed;
      },
      addCustomPlant(custom, at) {
        const groupId = nextPlantGroupId(get().doc.state, custom.id);
        const changed = commit(`添加自定义植物${custom.name}`, (doc, ctx) => addCustomPlantCommand(doc, ctx, custom, at, groupId));
        set({ selection: { kind: "plant", id: groupId, index: null } });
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
        set({ selection: null });
        return changed;
      },
      updateZone(zoneId, patch, opts) {
        const keys = Object.keys(patch);
        return commit("修改种植床条件", (doc, ctx) => updateZoneCommand(doc, ctx, zoneId, patch), { coalesceKey: coalesceKeyFor(opts, `zone:${zoneId}:${keys.join(",")}`) });
      },
      addBed(at) {
        const id = `bed-${Date.now()}`;
        const changed = commit("添加种植床", (doc, ctx) => addBedCommand(doc, ctx, id, at));
        if (changed) set({ selection: { kind: "area", id } });
        return changed;
      },
      addExclusion(shape, at) {
        const id = `exclusion-${Date.now()}`;
        const changed = commit(shape === "circle" ? "添加圆形禁植区" : "添加矩形禁植区", (doc, ctx) => addExclusionCommand(doc, ctx, id, shape, at));
        if (changed) set({ selection: { kind: "exclusion", id } });
        return changed;
      },
      addTerrace(at) {
        const id = `terrace-${Date.now()}`;
        const changed = commit("添加台地", (doc, ctx) => addTerraceCommand(doc, ctx, id, at));
        if (changed) set({ selection: { kind: "terrace", id } });
        return changed;
      },
      addSurface(surface, at) {
        const id = `surface-${Date.now()}`;
        const changed = commit(`添加${surfaceKindLabel(surface)}`, (doc, ctx) => addSurfaceCommand(doc, ctx, id, surface, at));
        if (changed) set({ selection: { kind: "surface", id } });
        return changed;
      },
      addStructure(kind, at) {
        const id = `${kind}-${Date.now()}`;
        const changed = commit(`添加${structureKindLabel(kind)}`, (doc, ctx) => addStructureCommand(doc, ctx, id, kind, at));
        if (changed) set({ selection: { kind: "structure", id } });
        return changed;
      },
      resetTerrain() {
        const changed = commit("恢复默认地形", (doc, ctx) => resetTerrainCommand(doc, ctx));
        if (changed) set({ selection: null });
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
        if (changed) set({ selection: { kind: areaKind, id } });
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
        if (changed) set({ selection: { kind: areaKind, id, vertexIndex: index } });
        return changed;
      },
      // 三角形不能再删（命令返回原 doc → false）；删后选中退回整个区域。
      removeVertex(areaKind, id, index) {
        const changed = commit(`删除${itemName(areaKind, id)}顶点`, (doc, ctx) => removeVertexCommand(doc, ctx, areaKind, id, index));
        if (changed) {
          set((s) => (s.selection?.kind === areaKind && s.selection.id === id ? { selection: { kind: areaKind, id } } : {}));
        }
        return changed;
      },
      convertAreaToPolygon(areaKind, id) {
        return commit(`${itemName(areaKind, id)}转为多边形`, (doc, ctx) => convertAreaToPolygonCommand(doc, ctx, areaKind, id));
      },

      // —— 面向选择集的复合命令（键盘用） ——
      // 单株 → 删该株；整组 → 删组；多边形顶点 → 删该点（三角形拒绝）；模板项 → 删项（含床位的 zone 级联）。
      deleteSelection() {
        const { selection, removeSpecimen, removePlant, removeTemplateItem, removeVertex } = get();
        if (!selection) return false;
        if (selection.kind === "plant") {
          return Number.isInteger(selection.index) ? removeSpecimen(selection.id, selection.index) : removePlant(selection.id);
        }
        if (Number.isInteger(selection.vertexIndex)) return removeVertex(selection.kind, selection.id, selection.vertexIndex);
        return removeTemplateItem(selection.kind, selection.id);
      },
      // ↑ = 北 = z−，→ = 东 = x+；默认按选择集合并（一段连按一条历史）。
      nudgeSelection(dx, dz, opts) {
        const s = get();
        const { selection } = s;
        if (!selection) return false;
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
