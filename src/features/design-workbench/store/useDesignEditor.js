import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { createDefaultState } from "../fixtures.js";
import { MIN_POLYGON_POINTS, defaultPolygonPoints, findTemplateItem, isPolygon, polygonProblem, withNormalizedState } from "../geometry.js";
import { interactionStore, selectBrush, setBrush } from "../interaction/interactionStore.js";
import { DRAW_HINT, STRUCTURE_KIND_LABELS, SURFACE_KIND_LABELS, surfaceKindLabel } from "../labels.js";
import { findPlantGroup, plantGroupId, plantGroupNameById } from "../plantGroups.js";
import { BRUSH_MIN_GAP_RATIO, MAX_SPECIMENS_PER_GROUP, cloneTemplate, templateItemName } from "./commands.js";
import { createEditorStore } from "./editorStore.js";
import {
  selectCanRedo,
  selectCanUndo,
  selectPlantsById,
  selectRedoLabel,
  selectSavedTemplate,
  selectSelectedItems,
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
//
// 与场景的接缝（sceneApiRef / bridgeRef 由这里创建，Workbench 透传给 GardenScene）：
//   - 点击库按钮：add*() 先在 nextDropPoint 添加并选中，有相机桥时再 beginAttach 让对象吸附到指针上
//     （画布内点击落下、画布外按下原地落下、Esc 取消）；beginBatch 在添加前、endBatch 在落下时，
//     添加 + 定位合并成一条「添加并放置X」历史，Esc 的 cancelBatch 连同刚添加的对象一起回滚。
//   - 从库拖入画布：placeFromPalette(payload, x, z) 分发到 add*(…, at)，无落点时命令退回 nextDropPoint。
//   - 多边形绘制：drawPolygonArea(spec) 有场景 API / 相机桥时 beginDraw 进入逐点绘制（闭合经 onCommitPolygon →
//     commitPolygon → addPolygonArea，一条「添加X」历史；取消 / 拒绝只写状态栏）；没有画布（测试桩）时床位 / 禁植区
//     直接放一块默认多边形，表面放一块默认矩形（与拖入画布相同）。
//   - 绘制会话只能有一个活的工具：库按钮（attach）、拖入画布、切换种植 / 建造都先 cancelDraw（经 sceneApi），
//     否则绘制的 window 监听会继续吃画布点击。
//   - 顶点拖拽：dragVertex 以 snap:false 调 moveVertex——吸附器已做过边优先 / 网格 / Alt 反转，命令不再吸网格。
//   - 植物刷（F5）：armBrush（按住 B，非粘性）/ toggleStickyBrush（面板「用X刷种」）写 interactionStore.brush；
//     GardenWorld 据此挂 BrushCatcher，每次落株经 onBrushStamp → appendSpecimen；一笔 = 一条「刷种X（N 株）」历史
//     （onDragStart 记下笔前株数，onDragEnd 算差）。刷子跟着选中走：选中换成别的对象 / 离开种植模式 / 组消失即收刷。
//   - 单文档 + 自动保存（阶段 3）：布局住在 state.layout（打开旧设计时把目录模板拷成私有布局），植物与布局同一条历史、
//     同一次保存；文档任何变化后 autosaveDelayMs 内 PUT 回服务端（失败按 AUTOSAVE_RETRY_MS 退避重试），切换 / 新建 /
//     删除设计与保存版本前先 flushSave，页面隐藏 / 关闭时用 keepalive 立即发一次；saveState 给顶栏显示。
export const AUTOSAVE_DELAY_MS = 800;
export const AUTOSAVE_RETRY_MS = [3000, 8000, 20000];

export function useDesignEditor(api, { autosaveDelayMs = AUTOSAVE_DELAY_MS } = {}) {
  const [store] = useState(() => createEditorStore());
  const sceneApiRef = useRef(null);
  const bridgeRef = useRef(null);
  const [designs, setDesigns] = useState([]);
  const [design, setDesign] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [versions, setVersions] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [versionNotes, setVersionNotes] = useState("");
  const [comparisonVersionId, setComparisonVersionId] = useState("");
  const [status, setStatus] = useState("正在加载工作台…");
  const [error, setError] = useState("");
  // { status: "idle" | "saved" | "dirty" | "saving" | "error", savedAt, error }
  const [saveState, setSaveState] = useState({ status: "idle", savedAt: null, error: "" });
  const saveRef = useRef({ savedJson: null, inflight: null, queued: false, timer: null, retries: 0 });
  const designRef = useRef(null);
  const stateRef = useRef(null);

  const { templates, plants } = useStore(store, (s) => s.catalog);
  const { state } = useStore(store, (s) => s.doc);
  designRef.current = design;
  stateRef.current = state;
  const selection = useStore(store, (s) => s.selection);
  const extra = useStore(store, (s) => s.extra);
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
    // 离开当前设计前把未保存的改动写回（同一设计重新打开也一样）
    if (designRef.current) await flushSave();
    const rawState = nextDesign.state || createDefaultState();
    // 设计自带的布局优先；旧设计（没有 layout）把目录模板拷成私有布局，从此布局随设计一起保存
    const designTemplate = rawState.layout
      || templateList.find((candidate) => candidate.id === rawState.templateId)
      || templateList.find((candidate) => candidate.builtin)
      || null;
    const layout = rawState.layout || (designTemplate ? { ...cloneTemplate(designTemplate), builtin: false } : undefined);
    const nextState = withNormalizedState(designTemplate, layout ? { ...rawState, layout } : rawState);
    if (!mounted) return;
    // 打开即视为已保存基线：归一化 / 拷布局本身不触发一次写回，第一次真正的编辑才保存
    clearAutosaveTimer();
    saveRef.current.savedJson = JSON.stringify(nextState);
    saveRef.current.retries = 0;
    setSaveState({ status: "saved", savedAt: nextDesign.updatedAt ? Date.parse(nextDesign.updatedAt) || null : null, error: "" });
    setDesign(nextDesign);
    actions.loadDocument({ state: nextState });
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

  // —— 自动保存 ——
  function clearAutosaveTimer() {
    const ref = saveRef.current;
    if (ref.timer) window.clearTimeout(ref.timer);
    ref.timer = null;
  }

  // 立即把当前文档写回服务端（已是最新则不发请求）。返回 Promise<boolean>：是否成功（或无需保存）。
  // 进行中的写回未结束时只排队一次，结束后若文档又变了再发。失败：saveState.error + 退避重试。
  function flushSave(options = {}) {
    const ref = saveRef.current;
    clearAutosaveTimer();
    const target = designRef.current;
    if (!target) return Promise.resolve(false);
    const json = JSON.stringify(stateRef.current);
    if (json === ref.savedJson) {
      setSaveState((current) => (current.status === "saved" || current.status === "saving" ? current : { ...current, status: "saved" }));
      return Promise.resolve(true);
    }
    if (ref.inflight) {
      ref.queued = true;
      return ref.inflight;
    }
    setSaveState((current) => ({ ...current, status: "saving" }));
    ref.inflight = (async () => {
      try {
        const updated = await api.updateDesign(target.id, { name: target.name, state: JSON.parse(json) }, options);
        ref.savedJson = json;
        ref.retries = 0;
        setDesigns((current) => current.map((candidate) => (candidate.id === updated.id ? { ...candidate, name: updated.name, updatedAt: updated.updatedAt } : candidate)));
        setSaveState({ status: "saved", savedAt: Date.now(), error: "" });
        return true;
      } catch (saveError) {
        const delay = AUTOSAVE_RETRY_MS[Math.min(ref.retries, AUTOSAVE_RETRY_MS.length - 1)];
        ref.retries += 1;
        ref.lastError = saveError.message;
        setSaveState((current) => ({ ...current, status: "error", error: saveError.message }));
        clearAutosaveTimer();
        ref.timer = window.setTimeout(() => flushSave(), delay);
        return false;
      } finally {
        ref.inflight = null;
        if (ref.queued) {
          ref.queued = false;
          if (JSON.stringify(stateRef.current) !== ref.savedJson) flushSave();
        }
      }
    })();
    return ref.inflight;
  }

  // 文档变化 → 标脏并重排一次延迟写回（拖拽 / 连续键入期间只重排计时器，松手后才发）。
  useEffect(() => {
    if (!design) return undefined;
    const ref = saveRef.current;
    if (JSON.stringify(state) === ref.savedJson) return undefined;
    setSaveState((current) => (current.status === "saving" ? current : { ...current, status: "dirty" }));
    clearAutosaveTimer();
    ref.timer = window.setTimeout(() => flushSave(), autosaveDelayMs);
    return clearAutosaveTimer;
  }, [design, state, autosaveDelayMs]);

  // 页面隐藏 / 关闭：keepalive 立即写回（fetch keepalive 在卸载后仍会完成）。
  useEffect(() => {
    function onHide() {
      if (document.visibilityState === "hidden") flushSave({ keepalive: true });
    }
    function onPageHide() {
      flushSave({ keepalive: true });
    }
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  // 植物刷跟随选中：选中不再是刷子所在组、离开种植模式、组被删除 → 收刷（sticky 与否都一样）。
  useEffect(() => {
    const brush = selectBrush(interactionStore.getState());
    if (!brush) return;
    const alive = editTarget === "plants" && selection?.kind === "plant" && selection.id === brush.groupId && findPlantGroup(state, brush.groupId);
    if (!alive) setBrush(null);
  }, [selection, editTarget, state]);

  // 窗口失焦（pointerup 可能丢失）由拖拽工具自己收尾：它的 blur 监听会落地最后一帧并经 onDragEnd 关闭批次。
  // 这里不再另挂 blur 监听——它注册得更早、先把批次关掉，随后拖拽工具落地的那一帧就会多记一条历史。

  // —— 目标 / 标签 ——
  // target: { kind: "plant", id, index?, scope? } | { kind: "structure"|"terrace"|"area"|"exclusion"|"surface", id }
  //       | { kind: "handle", itemKind, id, handle }（缩放 / 旋转手柄：名字取 itemKind 的项）
  //       | { kind: "vertex", areaKind, id, index }（多边形顶点：名字 = 区域名 + 顶点）
  //       | { kind: "brush", id: groupId }（植物刷的一笔：名字 = 组名）

  function targetName(target) {
    if (!target) return "对象";
    if (target.kind === "plant" || target.kind === "brush") {
      const s = store.getState();
      return plantGroupNameById(s.doc.state, selectPlantsById(s), target.id);
    }
    const kind = target.kind === "handle" ? target.itemKind : target.kind === "vertex" ? target.areaKind : target.kind;
    const name = templateItemName(kind, findTemplateItem(selectTemplate(store.getState()), kind, target.id));
    return target.kind === "vertex" ? `${name}顶点` : name;
  }

  function dragLabel(target) {
    if (!target) return "拖动";
    const name = targetName(target);
    if (target.kind === "brush") return `刷种${name}`;
    if (target.kind === "handle") return target.handle === "rotate" ? `旋转${name}` : `调整${name}尺寸`;
    if (target.kind === "plant" && target.scope !== "cluster" && Number.isInteger(target.index)) return `拖动${name}第${target.index + 1}株`;
    return `拖动${name}`;
  }

  function batchLabel(target, mode, group) {
    if (target?.kind === "brush") return `刷种${targetName(target)}（${brushStrokeCount()} 株）`;
    if (mode !== "attach" && Array.isArray(group) && group.length > 1) return `移动 ${group.length} 个对象`;
    return mode === "attach" ? `添加并放置${targetName(target)}` : dragLabel(target);
  }

  // add*() 之后 store 的 selection 就是新对象；转成拖拽工具的 target（植物按整组吸附）。
  function attachTargetOf(selection) {
    if (!selection) return null;
    if (selection.kind === "plant") return { kind: "plant", id: selection.id, index: null, scope: "cluster" };
    return { kind: selection.kind, id: selection.id };
  }

  // 进行中的多边形绘制会话（若有）取消：状态栏经 onCancelPolygon 提示。返回是否取消了一段绘制。
  function abandonDraw() {
    const scene = sceneApiRef.current;
    if (!scene?.isDrawing?.()) return false;
    scene.cancelDraw?.();
    return true;
  }

  // —— 库按钮点击：添加 → 吸附到指针（attach 模式） ——
  // 没有场景 API / 相机桥（测试桩、场景未就绪）时只添加；显式给了落点（attach=false）也只添加。
  function addAndAttach(add, attach = true) {
    const scene = sceneApiRef.current;
    if (!attach || !scene?.beginAttach || !bridgeRef.current) return add();
    // 正在画多边形：先取消绘制（两套 window 监听不能同时吃一次点击；beginAttach 在绘制中也会拒绝）
    abandonDraw();
    // 上一个 attach 还没落下（键盘触发按钮时不会经过画布外的 pointerdown）：先原地落下并结算它的批次。
    if (scene.isActive?.()) scene.endDrag?.();
    actions.beginBatch();
    const changed = add();
    if (!changed) {
      actions.cancelBatch();
      return false;
    }
    const target = attachTargetOf(store.getState().selection);
    if (!target || !scene.beginAttach(target)) {
      actions.endBatch(target ? batchLabel(target, "attach") : "添加");
      return changed;
    }
    setStatus(`已添加${targetName(target)}：移动指针定位，点击落下，Esc 取消`);
    return changed;
  }

  function addPlant(profile, at) {
    return addAndAttach(() => actions.addPlant(profile, at), !at);
  }

  function addCustomPlant(custom, at) {
    setStatus(`已添加自定义植物「${custom.name}」，其习性将参与规则评估`);
    return addAndAttach(() => actions.addCustomPlant(custom, at), !at);
  }

  function addBed(at) {
    return addAndAttach(() => actions.addBed(at), !at);
  }

  function addExclusion(shape, at) {
    return addAndAttach(() => actions.addExclusion(shape, at), !at);
  }

  function addTerrace(at) {
    return addAndAttach(() => actions.addTerrace(at), !at);
  }

  function addStructure(kind, at) {
    return addAndAttach(() => actions.addStructure(kind, at), !at);
  }

  function addSurface(surface, at) {
    return addAndAttach(() => actions.addSurface(surface, at), !at);
  }

  // —— 多边形绘制（建造面板的「多边形种植床 / 多边形禁植区」与表面按钮） ——
  // spec = { areaKind: "area" | "exclusion" | "surface", surface? }

  function polygonSpecName(spec) {
    if (spec?.areaKind === "surface") return surfaceKindLabel(spec.surface);
    return spec?.areaKind === "exclusion" ? "禁植区" : "种植床";
  }

  function drawPolygonArea(spec) {
    const scene = sceneApiRef.current;
    if (scene?.beginDraw && bridgeRef.current) {
      // 上一个 attach 还没落下：先原地落下并结算它的批次，再进入绘制
      if (scene.isActive?.()) scene.endDrag?.();
      if (scene.beginDraw(spec)) {
        setStatus(`正在绘制${polygonSpecName(spec)}：${DRAW_HINT}`);
        return true;
      }
    }
    // 没有画布可画（测试桩 / 场景未就绪）：表面放默认矩形（与拖入画布一致），床位 / 禁植区放默认多边形
    if (spec?.areaKind === "surface") return addSurface(spec.surface);
    return commitPolygon(spec, defaultPolygonPoints(selectTemplate(store.getState()), spec));
  }

  // 绘制闭合：一条「添加X」历史并选中新区域；轮廓非法时只提示（会话已结束，重新绘制）。
  function commitPolygon(spec, absPoints) {
    const changed = actions.addPolygonArea(spec, absPoints);
    if (changed) setStatus(`已添加${targetName(attachTargetOf(store.getState().selection))}`);
    else setStatus(`无法添加${polygonSpecName(spec)}：${polygonProblem(absPoints) || "轮廓无效"}`);
    return changed;
  }

  function cancelPolygon(spec) {
    setStatus(`已取消绘制${polygonSpecName(spec)}`);
  }

  function rejectPolygon(reason) {
    setStatus(reason || "无法落下顶点");
  }

  // Delete / ⌫：选中的是多边形顶点且只剩 3 个时拒绝并提示（返回 true：按键已处理，不交给浏览器）。
  // 多选（extra 非空）时整个选择集一次删除（store 一条「删除 N 个对象」历史）。
  function deleteSelection() {
    const { selection, extra: extraItems } = store.getState();
    if (extraItems.length > 0) {
      const count = extraItems.length + 1;
      const changed = actions.deleteSelection();
      if (changed) setStatus(`已删除 ${count} 个对象`);
      return changed;
    }
    if (selection && Number.isInteger(selection.vertexIndex)) {
      const item = findTemplateItem(selectTemplate(store.getState()), selection.kind, selection.id);
      if (isPolygon(item) && item.points.length <= MIN_POLYGON_POINTS) {
        setStatus(`多边形至少保留 ${MIN_POLYGON_POINTS} 个顶点，不能再删`);
        return true;
      }
    }
    return actions.deleteSelection();
  }

  // —— 从库拖入画布：payload 来自 paletteDrag（已校验），x/z 是指针处的地面命中；无相机桥时为 undefined，
  // 命令退回 nextDropPoint / nextTemplateDropPoint。落点的边界夹紧与取整在命令里做。 ——
  function placeFromPalette(payload, x, z) {
    if (!payload?.kind) return false;
    const at = Number.isFinite(x) && Number.isFinite(z) ? { x, z } : undefined;
    const snapshot = store.getState();
    // 拖入画布时若还在画多边形：落下的对象会被选中，绘制会话没有意义了，先取消
    abandonDraw();
    let changed = false;
    switch (payload.kind) {
      case "plant": {
        const profile = snapshot.catalog.plants.find((candidate) => candidate.id === payload.plantId);
        if (!profile) return false;
        // 同一物种再拖入 → 第二组（不再拒绝「已在设计中」）
        changed = actions.addPlant(profile, at);
        break;
      }
      case "structure":
        if (!Object.hasOwn(STRUCTURE_KIND_LABELS, payload.structureKind)) return false;
        changed = actions.addStructure(payload.structureKind, at);
        break;
      case "terrace":
        changed = actions.addTerrace(at);
        break;
      case "bed":
        changed = actions.addBed(at);
        break;
      case "exclusion":
        changed = actions.addExclusion(payload.shape === "circle" ? "circle" : "rectangle", at);
        break;
      case "surface":
        if (!Object.hasOwn(SURFACE_KIND_LABELS, payload.surface)) return false;
        changed = actions.addSurface(payload.surface, at);
        break;
      default:
        return false;
    }
    if (changed) setStatus(`已把${targetName(attachTargetOf(store.getState().selection))}放到画布上`);
    return changed;
  }

  // —— 带状态栏反馈的包装 ——

  function resetTerrain() {
    if (actions.resetTerrain()) setStatus("已恢复默认后院地形");
  }

  // 种植 / 建造切换：进行中的多边形绘制先取消（绘制只在建造模式有意义；否则它的监听会继续在种植模式里落顶点）。
  function switchEditTarget(target) {
    abandonDraw();
    actions.setEditTarget(target);
  }

  // 顶点拖拽（GardenScene 的 onMoveVertex）：吸附器已给出最终点，命令不再吸 0.1m 网格（否则边吸附 / Alt 都被覆盖）。
  function dragVertex(areaKind, id, index, x, z) {
    return actions.moveVertex(areaKind, id, index, x, z, { snap: false });
  }

  // —— 多选（F4）的带状态栏包装 ——
  function getSelectedItems() {
    return selectSelectedItems(store.getState());
  }

  // 框选松手：items 为空 → 清空选中；否则整批选中并提示数量。
  function selectMany(items) {
    actions.selectMany(items);
    const count = getSelectedItems().length;
    if (count > 1) setStatus(`已框选 ${count} 个对象`);
  }

  function duplicateSelection() {
    const count = getSelectedItems().length;
    if (count === 0) return false;
    const changed = actions.duplicateSelection();
    if (changed) setStatus(`已复制 ${count} 个对象（副本已选中，向东南偏移 0.5 m）`);
    return changed;
  }

  function selectAll() {
    const any = actions.selectAll();
    const count = getSelectedItems().length;
    if (any) setStatus(`已全选 ${count} 个对象`);
    return any;
  }

  function alignSelection(mode) {
    const changed = actions.alignSelection(mode);
    if (changed) setStatus(`已对齐 ${getSelectedItems().length} 个对象`);
    return changed;
  }

  function distributeSelection(axis) {
    const count = getSelectedItems().length;
    if (count < 3) {
      setStatus("等距分布至少需要 3 个对象");
      return false;
    }
    const changed = actions.distributeSelection(axis);
    if (changed) setStatus(`已等距分布 ${count} 个对象`);
    return changed;
  }

  // —— 植物刷（F5） ——
  function groupCount(groupId) {
    return findPlantGroup(store.getState().doc.state, groupId)?.count || 0;
  }

  // 一笔新增的株数：onDragStart 记下笔前株数（brushStrokeRef），结束时相减。
  const brushStrokeRef = useRef(null);
  function brushStrokeCount() {
    const stroke = brushStrokeRef.current;
    if (!stroke) return 0;
    return Math.max(groupCount(stroke.groupId) - stroke.before, 0);
  }

  // 装上植物刷：种植模式且选中了植物组 / 单株。sticky=false（按住 B）；已是粘性刷时按 B 不降级。返回是否装上。
  function armBrush({ sticky = false } = {}) {
    const s = store.getState();
    const group = s.editTarget === "plants" && s.selection?.kind === "plant" ? findPlantGroup(s.doc.state, s.selection.id) : null;
    if (!group) {
      // 种植模式下按 B 却没有可刷的组：给出提示（建造模式 B 无意义，不提示）
      if (s.editTarget === "plants") setStatus("植物刷：先选中一个植物组（或点列表行的「刷种」）");
      return false;
    }
    const current = selectBrush(interactionStore.getState());
    if (current?.groupId === group.id && (current.sticky || !sticky)) return true;
    const profile = selectPlantsById(s)[group.plantId];
    const spacingM = Number.isFinite(profile?.spacingM) && profile.spacingM > 0 ? profile.spacingM : 0.5;
    setBrush({ groupId: plantGroupId(group), plantId: group.plantId, spacingM, sticky });
    // 状态胶囊只有 360px：文案要短（完整操作说明在工具条 BRUSH_HINT）
    setStatus(`植物刷「${targetName({ kind: "plant", id: plantGroupId(group) })}」：沿床拖动落株 · 株距 ${spacingM} m${sticky ? " · Esc 退出" : " · 松开 B 结束"}`);
    return true;
  }

  // 松开 B：只收非粘性刷。返回是否收了。
  function disarmBrush() {
    const current = selectBrush(interactionStore.getState());
    if (!current || current.sticky) return false;
    setBrush(null);
    return true;
  }

  // Esc / 面板再点一次：无论粘性与否都退出。返回是否退出了。
  function exitBrush() {
    if (!selectBrush(interactionStore.getState())) return false;
    setBrush(null);
    setStatus("已退出植物刷");
    return true;
  }

  // 面板「用X刷种」：选中该组并装上粘性刷；已是该组的粘性刷 → 退出。
  function toggleStickyBrush(groupId) {
    const current = selectBrush(interactionStore.getState());
    if (current?.groupId === groupId && current.sticky) return exitBrush();
    actions.select({ kind: "plant", id: groupId, index: null });
    return armBrush({ sticky: true });
  }

  // 每次落株（GardenScene 的 onBrushStamp）：床外 / 过近 / 已满 48 株时命令拒绝，返回 false。
  function brushStamp(groupId, x, z) {
    const brush = selectBrush(interactionStore.getState());
    return actions.appendSpecimen(groupId, x, z, { spacingM: brush?.groupId === groupId ? brush.spacingM : undefined });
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
  // pointer 模式：onDragStart 开批次、onDragEnd 关批次（一次拖拽一条历史）；attach 模式的批次在
  // addAndAttach 里已开启，onDragEnd 落下时以「添加并放置X」关闭，Esc 取消则回滚（刚添加的对象一并消失）。

  function onDragStart(target) {
    // 刷子一笔：记下笔前株数，结束时算新增
    brushStrokeRef.current = target?.kind === "brush" ? { groupId: target.id, before: groupCount(target.id) } : null;
    actions.beginBatch();
  }

  function onDragEnd(target, { cancelled = false, mode = "pointer", group } = {}) {
    // 名字要在回滚前取：Esc 取消 attach 后自定义植物已不在文档里
    const name = targetName(target);
    if (cancelled) {
      actions.cancelBatch();
      brushStrokeRef.current = null;
      if (mode === "attach") setStatus(`已取消添加${name}`);
      else if (target?.kind === "brush") setStatus(`已取消这一笔刷种${name}`);
      return;
    }
    const label = batchLabel(target, mode, group);
    actions.endBatch(label);
    if (mode === "attach") setStatus(`已添加并放置${name}`);
    if (target?.kind === "brush") {
      const added = brushStrokeCount();
      brushStrokeRef.current = null;
      setStatus(added > 0 ? `已刷种${name} ${added} 株（共 ${groupCount(target.id)} 株）` : `没有落株：只在床内、株距 ≥ ${BRUSH_MIN_GAP_RATIO} 且 ≤ ${MAX_SPECIMENS_PER_GROUP} 株`);
    }
  }

  // —— 设计 / 版本 ——

  // 顶栏「保存设计」/ ⌘S：立即写回（平时每次改动后都会自动保存）。
  async function saveDesign() {
    if (!design) return false;
    setError("");
    const ok = await flushSave();
    if (ok) setStatus("设计已保存");
    else setStatus("保存失败，稍后自动重试");
    return ok;
  }

  async function saveVersion() {
    if (!design) return;
    setError("");
    if (!(await flushSave())) throw new Error(saveRef.current.lastError || "设计尚未保存成功，无法保存版本");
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
    // 版本快照带自己的布局（单文档）；更早的版本没有 layout 时沿用当前布局
    const snapshot = version.snapshot?.layout ? version.snapshot : { ...version.snapshot, layout: selectTemplate(store.getState()) };
    actions.replaceDocument(
      { state: withNormalizedState(snapshot.layout, snapshot) },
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
    // 要删的设计不再写回：取消计时器并把当前文档视为已保存，避免删除后补发一次 PUT
    clearAutosaveTimer();
    saveRef.current.savedJson = JSON.stringify(stateRef.current);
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

  // 点击规则条目选中相关植物组：先按单株 id 找到所在组（同物种多组时不会选错组），再退回该物种的第一组。
  // 前缀兜底（count=0 的组没有单株、规则给的是 `${groupId}-cluster`）取最长的组 id：`rose-k2xyz-cluster` 属于 `rose-k2xyz` 而不是 `rose`。
  function selectRule(rule) {
    const { plants } = store.getState().doc.state;
    const specimenId = rule?.relatedSpecimenIds?.[0];
    const byPrefix = () =>
      plants
        .filter((plant) => specimenId.startsWith(`${plantGroupId(plant)}-`))
        .sort((a, b) => plantGroupId(b).length - plantGroupId(a).length)[0] || null;
    const bySpecimen = specimenId
      ? plants.find((plant) => (plant.specimens || []).some((specimen) => specimen.id === specimenId)) || byPrefix()
      : null;
    const plantId = rule?.relatedPlantIds?.[0];
    const group = bySpecimen || (plantId ? plants.find((plant) => plant.plantId === plantId) : null);
    if (group) actions.select({ kind: "plant", id: plantGroupId(group), index: null });
  }

  return {
    store,
    // 场景接缝（Workbench 透传给 GardenScene）
    sceneApiRef,
    bridgeRef,
    // 数据
    templates,
    plants,
    designs,
    design,
    state,
    template,
    saveState,
    evaluation,
    versions,
    selectedVersion,
    versionNotes,
    selection,
    extra,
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
    // 多选（F4）
    toggleSelect: actions.toggleSelect,
    selectMany,
    selectAll,
    clearExtra: actions.clearExtra,
    getSelectedItems,
    moveItems: actions.moveItems,
    duplicateSelection,
    alignSelection,
    distributeSelection,
    // 植物刷（F5）
    armBrush,
    disarmBrush,
    exitBrush,
    toggleStickyBrush,
    brushStamp,
    appendSpecimen: actions.appendSpecimen,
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
    addPlant,
    addCustomPlant,
    editTemplate: actions.editTemplate,
    setTemplateMeta: actions.setTemplateMeta,
    moveTemplateItem: actions.moveTemplateItem,
    updateTemplateItem: actions.updateTemplateItem,
    renameArea: actions.renameArea,
    removeTemplateItem: actions.removeTemplateItem,
    updateZone: actions.updateZone,
    addBed,
    addExclusion,
    addTerrace,
    addStructure,
    addSurface,
    addPolygonArea: actions.addPolygonArea,
    drawPolygonArea,
    commitPolygon,
    cancelPolygon,
    rejectPolygon,
    updateAreaPoints: actions.updateAreaPoints,
    moveVertex: actions.moveVertex,
    dragVertex,
    insertVertex: actions.insertVertex,
    removeVertex: actions.removeVertex,
    convertAreaToPolygon: actions.convertAreaToPolygon,
    placeFromPalette,
    resetTerrain,
    switchEditTarget,
    flushSave,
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
    deleteSelection,
    nudgeSelection: actions.nudgeSelection,
    rotateSelection: actions.rotateSelection,
    startPlacement: actions.startPlacement,
    cancelPlacement: actions.cancelPlacement,
    onDragStart,
    onDragEnd
  };
}
