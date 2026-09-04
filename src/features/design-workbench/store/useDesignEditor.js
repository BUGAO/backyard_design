import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { createDefaultState } from "../fixtures.js";
import { findTemplateItem, withNormalizedState } from "../geometry.js";
import { cloneTemplate, templateItemName } from "./commands.js";
import { createEditorStore } from "./editorStore.js";
import {
  selectCanRedo,
  selectCanUndo,
  selectPlantsById,
  selectRedoLabel,
  selectSavedTemplate,
  selectTemplate,
  selectUndoLabel
} from "./selectors.js";

const selectHistoryView = (s) => ({
  canUndo: selectCanUndo(s),
  canRedo: selectCanRedo(s),
  undoLabel: selectUndoLabel(s),
  redoLabel: selectRedoLabel(s)
});

// 设计编辑器门面：每个 Workbench 实例创建一份 editorStore，装载服务端生命周期
// （设计/模板/版本、评估防抖），把 store 的动作与撤销/重做/批次/快捷键复合命令
// 以稳定的名字暴露给 Workbench。Workbench 只负责把这里返回的对象接到面板与场景上。
export function useDesignEditor(api) {
  const [store] = useState(() => createEditorStore());
  const [designs, setDesigns] = useState([]);
  const [design, setDesign] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [versions, setVersions] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [versionNotes, setVersionNotes] = useState("");
  const [comparisonVersionId, setComparisonVersionId] = useState("");
  const [status, setStatus] = useState("正在加载工作台…");
  const [error, setError] = useState("");

  const { templates, plants } = useStore(store, (s) => s.catalog);
  const { state, layoutDirty } = useStore(store, (s) => s.doc);
  const selection = useStore(store, (s) => s.selection);
  const editTarget = useStore(store, (s) => s.editTarget);
  const placement = useStore(store, (s) => s.placement);
  const template = useStore(store, selectTemplate);
  const plantsById = useStore(store, selectPlantsById);
  const { canUndo, canRedo, undoLabel, redoLabel } = useStore(store, useShallow(selectHistoryView));

  // store 动作引用稳定（createStore 只建一次），可直接作为 props 传给面板。
  const actions = store.getState();

  const conflictSpecimenIds = useMemo(() => {
    const ids = new Set();
    for (const warning of evaluation?.hardWarnings || []) {
      for (const id of warning.relatedSpecimenIds || []) ids.add(id);
    }
    return ids;
  }, [evaluation]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const [nextTemplates, nextPlants, existingDesigns] = await Promise.all([
          api.listTemplates(),
          api.getPlants(),
          api.listDesigns()
        ]);
        if (!mounted) return;
        actions.setCatalog({ templates: nextTemplates, plants: nextPlants });
        setDesigns(existingDesigns);
        const nextDesign = existingDesigns[0] || (await api.createDesign({ name: "我的后院设计" }));
        if (!mounted) return;
        if (!existingDesigns[0]) setDesigns([nextDesign]);
        await openDesign(nextDesign, nextTemplates, mounted);
        if (mounted) setStatus("就绪");
      } catch (loadError) {
        if (mounted) {
          setError(loadError.message);
          setStatus("离线");
        }
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [api]);

  async function openDesign(nextDesign, templateList = store.getState().catalog.templates, mounted = true) {
    const designTemplate = templateList.find((candidate) => candidate.id === nextDesign.state?.templateId)
      || templateList.find((candidate) => candidate.builtin)
      || null;
    const nextState = withNormalizedState(designTemplate, nextDesign.state || createDefaultState());
    if (!mounted) return;
    setDesign(nextDesign);
    actions.loadDocument({ state: nextState, templateDraft: null, layoutDirty: false });
    const [nextEvaluation, nextVersions] = await Promise.all([
      api.evaluateState(nextState),
      api.listVersions(nextDesign.id)
    ]);
    if (!mounted) return;
    setEvaluation(nextEvaluation);
    setVersions(nextVersions);
    setSelectedVersion(nextVersions[0] || null);
  }

  useEffect(() => {
    if (!design || !api.evaluateState) return undefined;
    const timeout = window.setTimeout(async () => {
      try {
        const nextEvaluation = await api.evaluateState(state);
        setEvaluation(nextEvaluation);
      } catch (evaluateError) {
        setError(evaluateError.message);
      }
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [api, design, state]);

  // 窗口失焦时 pointerup 可能丢失：把未关闭的拖拽批次结算掉，防止后续提交被吞进批次。
  useEffect(() => {
    const settle = () => actions.endBatch();
    window.addEventListener("blur", settle);
    return () => window.removeEventListener("blur", settle);
  }, [actions]);

  // —— 带状态栏反馈的包装 ——

  function addCustomPlant(custom, at) {
    actions.addCustomPlant(custom, at);
    setStatus(`已添加自定义植物「${custom.name}」，其习性将参与规则评估`);
  }

  function resetTerrain() {
    if (actions.resetTerrain()) setStatus("已恢复默认后院地形（记得保存布局）");
  }

  function undo() {
    const label = actions.undo();
    if (label) setStatus(`已撤销：${label}`);
    return label;
  }

  function redo() {
    const label = actions.redo();
    if (label) setStatus(`已重做：${label}`);
    return label;
  }

  // —— 拖拽批次契约（GardenScene 的 onDragStart / onDragEnd 直接接这两个函数） ——
  // target: { kind: "plant", id, index?, scope? } | { kind: "structure"|"terrace"|"area"|"exclusion", id }

  function dragLabel(target) {
    if (!target) return "拖动";
    if (target.kind === "plant") {
      const name = selectPlantsById(store.getState())[target.id]?.commonName || target.id;
      return target.scope !== "cluster" && Number.isInteger(target.index) ? `拖动${name}第${target.index + 1}株` : `拖动${name}`;
    }
    return `拖动${templateItemName(target.kind, findTemplateItem(selectTemplate(store.getState()), target.kind, target.id))}`;
  }

  function onDragStart() {
    actions.beginBatch();
  }

  function onDragEnd(target, { cancelled = false } = {}) {
    if (cancelled) {
      actions.cancelBatch();
      return;
    }
    actions.endBatch(dragLabel(target));
  }

  // —— 布局保存（服务端往返；成功后整体装载、历史清空） ——

  async function saveLayout() {
    const snapshot = store.getState();
    const currentTemplate = selectTemplate(snapshot);
    const savedTemplate = selectSavedTemplate(snapshot);
    if (!currentTemplate) return;
    setError("");
    try {
      const payload = cloneTemplate(currentTemplate);
      let saved;
      let templateId = snapshot.doc.state.templateId;
      if (currentTemplate.builtin || !payload.id) {
        delete payload.id;
        payload.builtin = false;
        if (savedTemplate?.builtin && payload.name === savedTemplate.name) {
          payload.name = `${savedTemplate.name}（自定义副本）`;
        }
        saved = await api.createTemplate(payload);
        templateId = saved.id;
        if (design) {
          const nextState = { ...store.getState().doc.state, templateId };
          const updated = await api.updateDesign(design.id, { name: design.name, state: nextState });
          setDesign(updated);
          setDesigns((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
        }
      } else {
        saved = await api.updateTemplate(payload.id, payload);
      }
      const nextTemplates = await api.listTemplates();
      actions.setCatalog({ templates: nextTemplates });
      actions.loadDocument(
        { state: { ...store.getState().doc.state, templateId }, templateDraft: null, layoutDirty: false },
        { keepSelection: true }
      );
      setStatus(`花园布局「${saved.name}」已保存`);
    } catch (saveError) {
      setError(saveError.message);
    }
  }

  // —— 设计 / 版本 ——

  async function saveDesign() {
    if (!design) return;
    setError("");
    const updated = await api.updateDesign(design.id, { name: design.name, state: store.getState().doc.state });
    const nextEvaluation = await api.evaluateDesign(design.id);
    setDesign(updated);
    setDesigns((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
    setEvaluation(nextEvaluation);
    setStatus("设计已保存");
  }

  async function saveVersion() {
    if (!design) return;
    await saveDesign();
    const version = await api.createVersion(design.id, {
      name: `版本 ${versions.length + 1}`,
      notes: versionNotes
    });
    setVersions((current) => [version, ...current.filter((candidate) => candidate.id !== version.id)]);
    setSelectedVersion(version);
    setStatus("版本已保存");
  }

  // 恢复版本是一条可撤销的整体替换。
  function restoreVersion(version) {
    setSelectedVersion(version);
    actions.replaceDocument(
      { state: withNormalizedState(selectTemplate(store.getState()), version.snapshot) },
      { label: `恢复${version.name}` }
    );
    setEvaluation(version.evaluation);
    setStatus("已恢复到该版本");
  }

  function updateVersion(updatedVersion) {
    setVersions((current) => current.map((version) => version.id === updatedVersion.id ? updatedVersion : version));
    setSelectedVersion(updatedVersion);
  }

  async function createNewDesign({ name, templateId }) {
    const created = await api.createDesign({ name, templateId });
    setDesigns((current) => [created, ...current]);
    await openDesign(created);
    setStatus(`已创建设计「${created.name}」`);
  }

  async function deleteCurrentDesign() {
    if (!design) return;
    if (!window.confirm(`确认删除设计「${design.name}」及其所有版本？此操作不可恢复。`)) return;
    await api.deleteDesign(design.id);
    const remaining = designs.filter((candidate) => candidate.id !== design.id);
    setDesigns(remaining);
    if (remaining[0]) {
      await openDesign(remaining[0]);
    } else {
      const created = await api.createDesign({ name: "我的后院设计" });
      setDesigns([created]);
      await openDesign(created);
    }
    setStatus("设计已删除");
  }

  function selectRule(rule) {
    const plantId = rule?.relatedPlantIds?.[0];
    if (plantId && store.getState().doc.state.plants.some((plant) => plant.plantId === plantId)) {
      actions.select({ kind: "plant", id: plantId, index: null });
    }
  }

  return {
    store,
    // 数据
    templates,
    plants,
    designs,
    design,
    state,
    template,
    layoutDirty,
    evaluation,
    versions,
    selectedVersion,
    versionNotes,
    selection,
    editTarget,
    placement,
    comparisonVersionId,
    status,
    error,
    plantsById,
    conflictSpecimenIds,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    // 直接暴露给面板的 setter
    setSelection: actions.select,
    select: actions.select,
    setEditTarget: actions.setEditTarget,
    setSelectedVersion,
    setVersionNotes,
    setComparisonVersionId,
    setStatus,
    setError,
    // 动作（名字与参数与拆分前的 Workbench 函数一致）
    openDesign,
    updatePlant: actions.updatePlant,
    movePlant: actions.movePlant,
    removePlant: actions.removePlant,
    removeSpecimen: actions.removeSpecimen,
    addPlant: actions.addPlant,
    addCustomPlant,
    editTemplate: actions.editTemplate,
    setTemplateMeta: actions.setTemplateMeta,
    moveTemplateItem: actions.moveTemplateItem,
    updateTemplateItem: actions.updateTemplateItem,
    renameArea: actions.renameArea,
    removeTemplateItem: actions.removeTemplateItem,
    updateZone: actions.updateZone,
    addBed: actions.addBed,
    addExclusion: actions.addExclusion,
    addTerrace: actions.addTerrace,
    addStructure: actions.addStructure,
    resetTerrain,
    switchEditTarget: actions.setEditTarget,
    saveLayout,
    saveDesign,
    saveVersion,
    restoreVersion,
    updateVersion,
    createNewDesign,
    deleteCurrentDesign,
    selectRule,
    // 历史 / 批次 / 键盘复合命令 / 放置槽位
    undo,
    redo,
    beginBatch: actions.beginBatch,
    endBatch: actions.endBatch,
    cancelBatch: actions.cancelBatch,
    sealHistory: actions.sealHistory,
    deleteSelection: actions.deleteSelection,
    nudgeSelection: actions.nudgeSelection,
    rotateSelection: actions.rotateSelection,
    startPlacement: actions.startPlacement,
    cancelPlacement: actions.cancelPlacement,
    onDragStart,
    onDragEnd
  };
}
