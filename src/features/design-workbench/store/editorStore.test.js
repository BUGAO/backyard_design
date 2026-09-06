import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { resolveSpecimenPositions, templateBounds, withNormalizedState } from "../geometry.js";
import { MAX_SPECIMENS_PER_GROUP, appendSpecimenCommand, duplicateItemsCommand, selectionItemBounds } from "./commands.js";
import { createEditorStore } from "./editorStore.js";
import { selectCanRedo, selectCanUndo, selectPlantsById, selectSelectedItems, selectTemplate, selectUndoLabel } from "./selectors.js";

const PLANTS = [
  { id: "hydrangea", commonName: "绣球", label: "Hydrangea", type: "shrub", spacingM: 1.25 },
  { id: "rose", commonName: "灌木月季", label: "Rosa hybrids", type: "shrub", spacingM: 1 }
];

function setup(options = {}) {
  let clock = 1000;
  const store = createEditorStore({
    catalog: { templates: [createBuiltinTemplate()], plants: PLANTS },
    now: () => clock,
    state: withNormalizedState(createBuiltinTemplate(), createDefaultState()),
    ...options
  });
  return { store, tick: (ms) => { clock += ms; } };
}

const rose = (store) => store.getState().doc.state.plants.find((plant) => plant.plantId === "rose");
const past = (store) => store.getState().history.past;

afterEach(() => vi.restoreAllMocks());

describe("editorStore", () => {
  test("拖拽批次只产生一条历史，undo 回到起点坐标", () => {
    const { store } = setup();
    const { beginBatch, movePlant, endBatch, undo } = store.getState();
    const before = rose(store);

    beginBatch();
    for (let step = 1; step <= 10; step += 1) movePlant("rose", -4.28 + step * 0.1, -0.7, { moveSpecimens: true });
    expect(past(store)).toHaveLength(0);
    endBatch("拖动灌木月季");

    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("拖动灌木月季");
    expect(rose(store).x).toBeCloseTo(-3.28);
    expect(undo()).toBe("拖动灌木月季");
    expect(rose(store)).toBe(before);
    expect(selectCanRedo(store.getState())).toBe(true);
  });

  test("按下不动（批次内无变化）零条；undo 时先结算未关闭的批次", () => {
    const { store } = setup();
    const { beginBatch, endBatch, movePlant, undo } = store.getState();
    beginBatch();
    endBatch("拖动");
    expect(past(store)).toHaveLength(0);

    beginBatch();
    movePlant("rose", 0, 0, { moveSpecimens: true });
    expect(undo()).toBe("拖动");
    expect(rose(store).x).toBe(-4.28);
    expect(store.getState().history.batchDepth).toBe(0);
  });

  test("cancelBatch 回滚到批次起点且不记历史", () => {
    const { store } = setup();
    const { beginBatch, movePlant, cancelBatch } = store.getState();
    const before = store.getState().doc;
    expect(cancelBatch()).toBe(false);
    beginBatch();
    movePlant("rose", 1, 1, { moveSpecimens: true });
    expect(cancelBatch()).toBe(true);
    expect(store.getState().doc).toBe(before);
    expect(past(store)).toHaveLength(0);
  });

  test("removePlant 自定义植物 → undo 后 customPlants 与 plants 都恢复", () => {
    const { store } = setup();
    const { removePlant, undo, select } = store.getState();
    select({ kind: "plant", id: "custom-maple", index: null });
    expect(selectPlantsById(store.getState())["custom-maple"].commonName).toBe("鸡爪槭");

    removePlant("custom-maple");
    expect(store.getState().doc.state.customPlants).toHaveLength(0);
    expect(store.getState().doc.state.plants.some((plant) => plant.plantId === "custom-maple")).toBe(false);
    expect(store.getState().selection).toBeNull();
    expect(selectPlantsById(store.getState())["custom-maple"]).toBeUndefined();

    expect(undo()).toBe("移除鸡爪槭");
    expect(store.getState().doc.state.customPlants).toHaveLength(1);
    expect(store.getState().doc.state.plants.some((plant) => plant.plantId === "custom-maple")).toBe(true);
    expect(selectPlantsById(store.getState())["custom-maple"].commonName).toBe("鸡爪槭");
  });

  test("deleteSelection 单株：count 4→3 且剩余单株 id 不变；删到 0 → 整组消失、selection 为 null", () => {
    const { store } = setup();
    const { select, deleteSelection } = store.getState();
    select({ kind: "plant", id: "rose", index: 1 });
    expect(deleteSelection()).toBe(true);
    expect(rose(store).count).toBe(3);
    expect(rose(store).specimens.map((specimen) => specimen.id)).toEqual(["rose-1", "rose-3", "rose-4"]);
    expect(rose(store).specimens[1]).toMatchObject({ x: -5, z: -0.1 });
    expect(store.getState().selection).toEqual({ kind: "plant", id: "rose", index: 1 });

    select({ kind: "plant", id: "rose", index: 2 });
    deleteSelection();
    expect(rose(store).count).toBe(2);
    // index 超出 count → 退化为整组
    expect(store.getState().selection).toEqual({ kind: "plant", id: "rose", index: null });

    select({ kind: "plant", id: "rose", index: 0 });
    deleteSelection();
    select({ kind: "plant", id: "rose", index: 0 });
    deleteSelection();
    expect(rose(store)).toBeUndefined();
    expect(store.getState().selection).toBeNull();
    expect(selectUndoLabel(store.getState())).toBe("移除灌木月季第1株");
    expect(past(store)).toHaveLength(4);

    select(null);
    expect(deleteSelection()).toBe(false);
  });

  test("deleteSelection 整组与模板项；床位删除级联 zone", () => {
    const { store } = setup();
    const { select, deleteSelection, addBed, undo } = store.getState();
    select({ kind: "plant", id: "rose", index: null });
    deleteSelection();
    expect(rose(store)).toBeUndefined();
    expect(selectUndoLabel(store.getState())).toBe("移除灌木月季");

    addBed();
    const bedId = store.getState().selection.id;
    expect(selectTemplate(store.getState()).zones.some((zone) => zone.id === bedId)).toBe(true);
    deleteSelection();
    expect(selectTemplate(store.getState()).plantableAreas.some((area) => area.id === bedId)).toBe(false);
    expect(selectTemplate(store.getState()).zones.some((zone) => zone.id === bedId)).toBe(false);
    expect(store.getState().selection).toBeNull();
    expect(selectUndoLabel(store.getState())).toBe("删除种植床 3");

    undo();
    expect(selectTemplate(store.getState()).zones.some((zone) => zone.id === bedId)).toBe(true);
  });

  test("addStructure → undo：selection 清空、layoutDirty 回到 false、redo 恢复同一 id", () => {
    const { store } = setup();
    const { addStructure, undo, redo } = store.getState();
    expect(store.getState().doc.layoutDirty).toBe(false);
    addStructure("platform");
    const { selection } = store.getState();
    expect(selection.kind).toBe("structure");
    expect(store.getState().doc.layoutDirty).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("添加平台");

    expect(undo()).toBe("添加平台");
    expect(store.getState().selection).toBeNull();
    expect(store.getState().doc.layoutDirty).toBe(false);
    expect(store.getState().doc.templateDraft).toBeNull();

    expect(redo()).toBe("添加平台");
    expect(selectTemplate(store.getState()).structures.some((structure) => structure.id === selection.id)).toBe(true);
  });

  test("loadDocument 清空 past/future 并关闭批次；replaceDocument 生成一条可撤销历史", () => {
    const { store } = setup();
    const { addStructure, undo, beginBatch, loadDocument, replaceDocument, select } = store.getState();
    addStructure("fence");
    undo();
    beginBatch();
    expect(selectCanRedo(store.getState())).toBe(true);

    select({ kind: "plant", id: "rose", index: null });
    loadDocument({ state: createDefaultState(), templateDraft: null, layoutDirty: false }, { keepSelection: true });
    expect(selectCanUndo(store.getState())).toBe(false);
    expect(selectCanRedo(store.getState())).toBe(false);
    expect(store.getState().history.batchDepth).toBe(0);
    expect(store.getState().selection).toEqual({ kind: "plant", id: "rose", index: null });

    loadDocument({ state: createDefaultState() });
    expect(store.getState().selection).toBeNull();

    const snapshot = { ...createDefaultState(), plants: [] };
    select({ kind: "plant", id: "rose", index: null });
    expect(replaceDocument({ state: snapshot }, { label: "恢复版本 1" })).toBe(true);
    expect(store.getState().doc.state.plants).toHaveLength(0);
    expect(store.getState().selection).toBeNull();
    expect(past(store)).toHaveLength(1);
    expect(undo()).toBe("恢复版本 1");
    expect(rose(store)).toBeDefined();
  });

  test("rotateSelection：从 0 减 15 得 345；台阶上无效；每次按键独立成条", () => {
    const { store } = setup();
    const { addStructure, rotateSelection, select } = store.getState();
    addStructure("fence");
    const fenceId = store.getState().selection.id;
    expect(rotateSelection(-15)).toBe(true);
    expect(selectTemplate(store.getState()).structures.find((structure) => structure.id === fenceId).rotationDeg).toBe(345);
    expect(rotateSelection(15)).toBe(true);
    expect(rotateSelection(15)).toBe(true);
    expect(selectTemplate(store.getState()).structures.find((structure) => structure.id === fenceId).rotationDeg).toBe(15);
    expect(past(store)).toHaveLength(4);
    expect(selectUndoLabel(store.getState())).toBe("旋转围栏");

    select({ kind: "structure", id: "central-stairs" });
    expect(rotateSelection(15)).toBe(false);
    select({ kind: "plant", id: "rose", index: null });
    expect(rotateSelection(15)).toBe(false);
  });

  test("nudgeSelection：植物整组/单株、台地走 moveTemplateItem 并被 templateBounds 夹住", () => {
    const { store, tick } = setup();
    const { select, nudgeSelection } = store.getState();
    select({ kind: "plant", id: "rose", index: null });
    expect(nudgeSelection(0.1, 0)).toBe(true);
    expect(rose(store).x).toBe(-4.18);
    expect(rose(store).specimens[0].x).toBe(-4.9);
    nudgeSelection(0.5, 0);
    expect(rose(store).x).toBe(-3.68);
    // 同一段连按合并为一条
    expect(past(store)).toHaveLength(1);
    tick(600);
    nudgeSelection(0, -0.1);
    expect(rose(store).z).toBe(-0.8);
    expect(past(store)).toHaveLength(2);

    // 整组已向北移 0.1：第 1 株从 -1.3 到 -1.4；单株再向南 0.1 → -1.3，整组中心不变
    select({ kind: "plant", id: "rose", index: 0 });
    expect(rose(store).specimens[0].z).toBe(-1.4);
    nudgeSelection(0, 0.1);
    expect(rose(store).specimens[0].z).toBe(-1.3);
    expect(rose(store).x).toBe(-3.68);

    select({ kind: "terrace", id: "upper-terrace" });
    const bounds = templateBounds(selectTemplate(store.getState()));
    for (let step = 0; step < 40; step += 1) nudgeSelection(0.5, 0);
    const terrace = selectTemplate(store.getState()).terraces.find((item) => item.id === "upper-terrace");
    expect(terrace.x).toBe(bounds.maxX + 0.2);
    expect(selectUndoLabel(store.getState())).toBe("移动上层种植台地");

    select(null);
    expect(nudgeSelection(1, 1)).toBe(false);
  });

  test("输入合并：同字段 500ms 内合并、sealHistory 后另起一条、步进 coalesce:false 每次一条", () => {
    const { store, tick } = setup();
    const { updatePlant, sealHistory, addStructure, updateTemplateItem, undo } = store.getState();
    updatePlant("hydrangea", { count: 0 });
    updatePlant("hydrangea", { count: 9 });
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("修改绣球数量");
    updatePlant("hydrangea", { color: "#ff0000" });
    expect(past(store)).toHaveLength(2);
    sealHistory();
    updatePlant("hydrangea", { color: "#00ff00" });
    expect(past(store)).toHaveLength(3);
    tick(1000);
    updatePlant("hydrangea", { color: "#0000ff" });
    expect(past(store)).toHaveLength(4);

    addStructure("retaining-wall");
    const wallId = store.getState().selection.id;
    updateTemplateItem("structure", wallId, { height: 0.9 }, { coalesce: false });
    updateTemplateItem("structure", wallId, { height: 1.0 }, { coalesce: false });
    expect(past(store)).toHaveLength(7);
    undo();
    expect(selectTemplate(store.getState()).structures.find((structure) => structure.id === wallId).height).toBe(0.9);

    updateTemplateItem("structure", wallId, { width: 4.5 });
    updateTemplateItem("structure", wallId, { width: 5 });
    expect(past(store)).toHaveLength(7);
  });

  test("renameArea 一次提交同时改床位名与 zone 名；resetTerrain 可撤销", () => {
    const { store } = setup();
    const { renameArea, resetTerrain, addStructure, undo, select } = store.getState();
    renameArea("sunny-west-bed", "向阳花境");
    const template = selectTemplate(store.getState());
    expect(template.plantableAreas.find((area) => area.id === "sunny-west-bed").name).toBe("向阳花境");
    expect(template.zones.find((zone) => zone.id === "sunny-side-beds").name).toBe("向阳花境");
    expect(past(store)).toHaveLength(1);
    renameArea("sunny-west-bed", "向阳花境二");
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("重命名西侧向阳花床");

    addStructure("platform");
    // 多选中恢复地形：整个选择集清空（extra 不能留下已被换掉的对象）
    store.getState().toggleSelect({ kind: "area", id: "sunny-west-bed" });
    expect(store.getState().extra).toHaveLength(1);
    expect(resetTerrain()).toBe(true);
    expect(store.getState().selection).toBeNull();
    expect(store.getState().extra).toEqual([]);
    expect(selectTemplate(store.getState()).structures.some((structure) => structure.kind === "platform" && structure.id !== "stair-landing")).toBe(false);
    undo();
    expect(selectTemplate(store.getState()).structures.some((structure) => structure.id.startsWith("platform-"))).toBe(true);

    select({ kind: "structure", id: "rear-fence" });
    store.getState().setEditTarget("plants");
    expect(store.getState().selection).toBeNull();
    expect(store.getState().editTarget).toBe("plants");
  });

  test("addSurface：按种类默认矩形 + 「木平台 1」计数命名 + 选中；重命名 / 微调 / 删除 / resetTerrain 都认识表面；未知种类不入历史", () => {
    // 模板项 id 用 Date.now()：连续两次添加要落在不同毫秒
    let clock = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => (clock += 1));
    const { store } = setup();
    const { addSurface, renameArea, removeTemplateItem, resetTerrain, nudgeSelection, undo } = store.getState();
    const surfaces = () => selectTemplate(store.getState()).surfaces;

    expect(addSurface("deck")).toBe(true);
    const deck = surfaces().at(-1);
    expect(deck).toMatchObject({ name: "木平台 1", shape: "rectangle", surface: "deck", width: 3, depth: 2.4 });
    expect(store.getState().selection).toEqual({ kind: "surface", id: deck.id });
    expect(selectUndoLabel(store.getState())).toBe("添加木平台");
    expect(store.getState().doc.layoutDirty).toBe(true);

    expect(addSurface("deck", { x: 1.02, z: -2.51 })).toBe(true);
    const second = surfaces().at(-1);
    expect(second).toMatchObject({ name: "木平台 2", x: 1, z: -2.5 });
    expect(second.id).not.toBe(deck.id);
    expect(addSurface("marble")).toBe(false);
    expect(past(store)).toHaveLength(2);

    // 方向键微调走 moveTemplateItem（findTemplateItem 认识 surface）
    expect(nudgeSelection(0.1, 0)).toBe(true);
    expect(surfaces().at(-1).x).toBeCloseTo(1.1);
    expect(selectUndoLabel(store.getState())).toBe("移动木平台 2");

    renameArea(deck.id, "后院木平台");
    expect(selectUndoLabel(store.getState())).toBe("重命名木平台 1");
    expect(surfaces().find((surface) => surface.id === deck.id).name).toBe("后院木平台");

    expect(removeTemplateItem("surface", deck.id)).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("删除后院木平台");
    expect(store.getState().selection).toBeNull();
    expect(surfaces().map((surface) => surface.id)).toEqual(["stair-path", second.id]);

    // 恢复默认地形连内置的中央小径一起找回，用户加的表面被换掉；可撤销
    removeTemplateItem("surface", "stair-path");
    expect(surfaces().some((surface) => surface.id === "stair-path")).toBe(false);
    expect(resetTerrain()).toBe(true);
    expect(surfaces().map((surface) => surface.id)).toEqual(["stair-path"]);
    expect(surfaces()[0]).toMatchObject({ shape: "polygon", surface: "path" });
    undo();
    expect(surfaces().map((surface) => surface.id)).toEqual([second.id]);
  });

  test("旧自定义模板里禁植区与表面共用 stair-path：renameArea 按种类改对对象，resetTerrain 只留表面里的一份", () => {
    const builtin = createBuiltinTemplate();
    const legacy = {
      ...createBuiltinTemplate(),
      id: "tpl_legacy",
      name: "旧布局",
      builtin: false,
      exclusionAreas: [
        ...builtin.exclusionAreas,
        { id: "stair-path", name: "中央台阶与平台", shape: "rectangle", x: 0, z: 0.5, width: 1.9, depth: 2.3 }
      ]
    };
    const { store } = setup({
      catalog: { templates: [builtin, legacy], plants: PLANTS },
      state: withNormalizedState(legacy, { ...createDefaultState(), templateId: "tpl_legacy" })
    });
    const { renameArea, resetTerrain } = store.getState();
    const surface = () => selectTemplate(store.getState()).surfaces.find((item) => item.id === "stair-path");
    const exclusion = () => selectTemplate(store.getState()).exclusionAreas.find((item) => item.id === "stair-path");

    expect(renameArea("stair-path", "中央小径", { kind: "surface" })).toBe(true);
    expect(surface().name).toBe("中央小径");
    expect(exclusion().name).toBe("中央台阶与平台");
    expect(selectUndoLabel(store.getState())).toBe("重命名中央台阶与平台");
    expect(renameArea("stair-path", "旧台阶禁区", { kind: "exclusion", coalesce: false })).toBe(true);
    expect(exclusion().name).toBe("旧台阶禁区");
    expect(surface().name).toBe("中央小径");
    expect(selectUndoLabel(store.getState())).toBe("重命名中央台阶与平台");
    // 不带种类：沿用床位 → 禁植区 → 表面的兜底顺序
    expect(renameArea("stair-path", "兜底", { coalesce: false })).toBe(true);
    expect(exclusion().name).toBe("兜底");
    expect(surface().name).toBe("中央小径");

    expect(resetTerrain()).toBe(true);
    const template = selectTemplate(store.getState());
    expect(template.surfaces.map((item) => item.id)).toEqual(["stair-path"]);
    expect(template.surfaces[0]).toMatchObject({ shape: "polygon", surface: "path", name: "中央台阶与平台" });
    expect(template.exclusionAreas.map((item) => item.id)).toEqual(["plum-root-zone"]);
    expect(selectUndoLabel(store.getState())).toBe("恢复默认地形");
  });

  test("无变化的编辑不入历史、不置脏：同值模板项 / 布局元数据、移到同一坐标的模板项与植株", () => {
    const { store } = setup();
    const { updateTemplateItem, moveTemplateItem, setTemplateMeta, movePlant, updateZone } = store.getState();
    const terrace = selectTemplate(store.getState()).terraces[0];
    const before = store.getState().doc;

    // 高度步进到下限：HeightField 夹紧后仍是同一个值
    expect(updateTemplateItem("terrace", "upper-terrace", { elevation: terrace.elevation }, { coalesce: false })).toBe(false);
    expect(moveTemplateItem("terrace", "upper-terrace", terrace.x, terrace.z)).toBe(false);
    expect(setTemplateMeta({ widthM: 12.8 })).toBe(false);
    expect(updateZone("sunny-side-beds", { light: "full-sun" })).toBe(false);
    expect(store.getState().doc).toBe(before);
    expect(store.getState().doc.layoutDirty).toBe(false);
    expect(store.getState().doc.templateDraft).toBeNull();

    const roseBefore = rose(store);
    expect(movePlant("rose", roseBefore.x, roseBefore.z, { moveSpecimens: true })).toBe(false);
    expect(movePlant("rose", roseBefore.specimens[0].x, roseBefore.specimens[0].z, { specimenIndex: 0 })).toBe(false);
    // 贴着边界再往外拖：夹紧后落在原坐标
    const bounds = templateBounds(selectTemplate(store.getState()));
    expect(movePlant("rose", bounds.minX, roseBefore.z, { moveSpecimens: true })).toBe(true);
    const clamped = rose(store);
    expect(movePlant("rose", bounds.minX - 5, roseBefore.z, { moveSpecimens: true })).toBe(false);
    expect(rose(store)).toBe(clamped);
    expect(movePlant("nope", 0, 0, { moveSpecimens: true })).toBe(false);
    expect(past(store)).toHaveLength(1);
    expect(selectCanUndo(store.getState())).toBe(true);

    // 真正的变化照常记录
    expect(updateTemplateItem("terrace", "upper-terrace", { elevation: terrace.elevation + 0.1 }, { coalesce: false })).toBe(true);
    expect(store.getState().doc.layoutDirty).toBe(true);
    expect(past(store)).toHaveLength(2);
  });

  test("没有内置模板时 resetTerrain 不入历史；placement 槽位可取消", () => {
    const { store } = setup({ catalog: { templates: [{ ...createBuiltinTemplate(), builtin: false }], plants: PLANTS } });
    expect(store.getState().resetTerrain()).toBe(false);
    expect(past(store)).toHaveLength(0);

    expect(store.getState().cancelPlacement()).toBe(false);
    store.getState().startPlacement({ kind: "plant", payload: { id: "rose" } });
    expect(store.getState().cancelPlacement()).toBe(true);
    expect(store.getState().placement).toBeNull();
  });
});

describe("同物种多组（F6）", () => {
  const roseProfile = () => PLANTS[1];
  const roses = (store) => store.getState().doc.state.plants.filter((plant) => plant.plantId === "rose");

  test("迁移：没有 id 的组 id = plantId；已有 id 的组保留；单株兜底 id 以组 id 为前缀", () => {
    const template = createBuiltinTemplate();
    const migrated = withNormalizedState(template, createDefaultState());
    expect(migrated.plants.every((plant) => plant.id === plant.plantId)).toBe(true);

    const raw = {
      ...createDefaultState(),
      customPlants: [],
      plants: [
        { plantId: "rose", x: -4, z: -0.7, count: 2, color: "#d96f85", enabled: true, specimens: [] },
        { id: "rose-k2", plantId: "rose", x: 3, z: -0.7, count: 2, color: "#d96f85", enabled: true, specimens: [] }
      ]
    };
    const state = withNormalizedState(template, raw);
    expect(state.plants.map((plant) => plant.id)).toEqual(["rose", "rose-k2"]);
    expect(state.plants[0].specimens.map((specimen) => specimen.id)).toEqual(["rose-1", "rose-2"]);
    expect(state.plants[1].specimens.map((specimen) => specimen.id)).toEqual(["rose-k2-1", "rose-k2-2"]);
    expect(resolveSpecimenPositions(template, { id: "rose-k2", plantId: "rose", x: 0, z: 0, count: 1 }).map((specimen) => specimen.id)).toEqual(["rose-k2-1"]);
  });

  test("addPlant 同物种：第二组 id 带时间戳并被选中；历史标签与显示名带「 #2」；改 / 移第二组不碰第一组", () => {
    const { store } = setup();
    const { addPlant, updatePlant, movePlant, removePlant, undo } = store.getState();
    const first = rose(store);
    addPlant(roseProfile());
    expect(roses(store)).toHaveLength(2);
    const second = roses(store)[1];
    expect(second.id).toMatch(/^rose-[0-9a-z]+$/);
    expect(second.specimens.map((specimen) => specimen.id)).toEqual([`${second.id}-1`, `${second.id}-2`, `${second.id}-3`]);
    expect(store.getState().selection).toEqual({ kind: "plant", id: second.id, index: null });
    expect(selectUndoLabel(store.getState())).toBe("添加灌木月季");

    updatePlant(second.id, { count: 5 });
    expect(selectUndoLabel(store.getState())).toBe("修改灌木月季 #2数量");
    expect(roses(store)[1].count).toBe(5);
    expect(roses(store)[0]).toBe(first);

    movePlant(second.id, 1, 1, { moveSpecimens: true });
    expect(selectUndoLabel(store.getState())).toBe("移动灌木月季 #2");
    expect(roses(store)[0]).toBe(first);

    removePlant(second.id);
    expect(selectUndoLabel(store.getState())).toBe("移除灌木月季 #2");
    expect(roses(store)).toHaveLength(1);
    expect(rose(store)).toBe(first);
    expect(store.getState().selection).toBeNull();

    // 删掉第一组后剩余的组顺延为首组（名字不带后缀）
    undo();
    removePlant("rose");
    expect(roses(store)).toHaveLength(1);
    updatePlant(roses(store)[0].id, { count: 2 });
    expect(selectUndoLabel(store.getState())).toBe("修改灌木月季数量");
  });

  test("removePlant 自定义植物的第二组：customPlants 保留；删最后一组才删档案", () => {
    const { store } = setup();
    const { addCustomPlant, removePlant } = store.getState();
    const custom = store.getState().doc.state.customPlants[0];
    expect(custom.id).toBe("custom-maple");
    addCustomPlant({ ...custom, count: 2 });
    const groups = store.getState().doc.state.plants.filter((plant) => plant.plantId === "custom-maple");
    expect(groups).toHaveLength(2);
    expect(groups[1].id).toMatch(/^custom-maple-[0-9a-z]+$/);
    // 档案不重复登记
    expect(store.getState().doc.state.customPlants.filter((entry) => entry.id === "custom-maple")).toHaveLength(1);

    removePlant(groups[1].id);
    expect(store.getState().doc.state.plants.filter((plant) => plant.plantId === "custom-maple")).toHaveLength(1);
    expect(store.getState().doc.state.customPlants).toHaveLength(1);
    expect(selectPlantsById(store.getState())["custom-maple"].commonName).toBe("鸡爪槭");

    removePlant("custom-maple");
    expect(store.getState().doc.state.customPlants).toHaveLength(0);
    expect(selectPlantsById(store.getState())["custom-maple"]).toBeUndefined();
  });

  test("selection 按组 id 校正：删第二组后选中清空、第一组的选中不受影响；deleteSelection 单株按组 id 删", () => {
    const { store } = setup();
    const { addPlant, select, deleteSelection, removePlant } = store.getState();
    addPlant(roseProfile());
    const second = roses(store)[1];
    select({ kind: "plant", id: second.id, index: 1 });
    expect(deleteSelection()).toBe(true);
    expect(roses(store)[1].count).toBe(2);
    expect(roses(store)[0].count).toBe(4);
    expect(selectUndoLabel(store.getState())).toBe("移除灌木月季 #2第2株");

    select({ kind: "plant", id: "rose", index: null });
    removePlant(second.id);
    expect(store.getState().selection).toEqual({ kind: "plant", id: "rose", index: null });
  });
});

describe("多选（F4）", () => {
  const item = (kind, id, index) => (kind === "plant" ? { kind, id, index: index ?? null } : { kind, id });
  const plantById = (store, id) => store.getState().doc.state.plants.find((plant) => plant.id === id);
  const structure = (store, id) => selectTemplate(store.getState()).structures.find((candidate) => candidate.id === id);

  test("toggleSelect：加选 / 取消加选；取消主选中时 extra 第一项升为主选中；select 清空 extra；setEditTarget 清空", () => {
    const { store } = setup();
    const { select, toggleSelect, selectMany, clearExtra, setEditTarget } = store.getState();
    toggleSelect(item("plant", "rose"));
    expect(store.getState()).toMatchObject({ selection: item("plant", "rose"), extra: [] });
    toggleSelect(item("plant", "hydrangea"));
    expect(store.getState().extra).toEqual([item("plant", "hydrangea")]);
    toggleSelect(item("plant", "hydrangea"));
    expect(store.getState().extra).toEqual([]);
    toggleSelect(item("plant", "hydrangea"));
    toggleSelect(item("plant", "rose"));
    expect(store.getState()).toMatchObject({ selection: item("plant", "hydrangea"), extra: [] });

    selectMany([item("plant", "rose"), item("structure", "stair-landing"), item("plant", "rose")]);
    expect(store.getState()).toMatchObject({ selection: item("plant", "rose"), extra: [item("structure", "stair-landing")] });
    expect(selectSelectedItems(store.getState())).toEqual([item("plant", "rose"), item("structure", "stair-landing")]);
    expect(clearExtra()).toBe(true);
    expect(store.getState().extra).toEqual([]);
    expect(clearExtra()).toBe(false);

    selectMany([item("plant", "rose"), item("plant", "hydrangea")]);
    select(item("plant", "peony"));
    expect(store.getState()).toMatchObject({ selection: item("plant", "peony"), extra: [] });
    selectMany([item("plant", "rose"), item("plant", "hydrangea")]);
    setEditTarget("build");
    expect(store.getState()).toMatchObject({ selection: null, extra: [] });
  });

  test("selectAll：种植模式全部植物组，建造模式全部模板项", () => {
    const { store } = setup();
    const { selectAll, setEditTarget } = store.getState();
    expect(selectAll()).toBe(true);
    const plants = selectSelectedItems(store.getState());
    expect(plants).toHaveLength(store.getState().doc.state.plants.length);
    expect(plants.every((candidate) => candidate.kind === "plant" && candidate.index === null)).toBe(true);
    setEditTarget("build");
    expect(selectAll()).toBe(true);
    const template = selectTemplate(store.getState());
    const expected = template.terraces.length + template.structures.length + template.plantableAreas.length + template.exclusionAreas.length + template.surfaces.length;
    expect(selectSelectedItems(store.getState())).toHaveLength(expected);
    expect(selectSelectedItems(store.getState()).some((candidate) => candidate.kind === "structure" && candidate.id === "stair-landing")).toBe(true);
  });

  test("selectMany + deleteSelection：一条「删除 N 个对象」历史，undo 全部恢复；单株 + 整组 + 模板项混合", () => {
    const { store } = setup();
    const { selectMany, deleteSelection, undo } = store.getState();
    const before = store.getState().doc;
    selectMany([item("plant", "rose"), item("plant", "hydrangea", 1), item("structure", "stair-landing"), item("area", "sunny-west-bed")]);
    expect(deleteSelection()).toBe(true);
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("删除 4 个对象");
    expect(rose(store)).toBeUndefined();
    expect(plantById(store, "hydrangea").count).toBe(2);
    expect(plantById(store, "hydrangea").specimens.map((specimen) => specimen.id)).toEqual(["hydrangea-1", "hydrangea-3"]);
    expect(structure(store, "stair-landing")).toBeUndefined();
    const template = selectTemplate(store.getState());
    expect(template.plantableAreas.some((area) => area.id === "sunny-west-bed")).toBe(false);
    // zone 级联与单项删除同一规则：只删与床位同 id 且不再被引用的 zone（内置床位的 zone id 不同于床位 id，保留）
    expect(template.zones.some((zone) => zone.id === "sunny-side-beds")).toBe(true);
    expect(store.getState()).toMatchObject({ selection: null, extra: [] });

    expect(undo()).toBe("删除 4 个对象");
    expect(store.getState().doc).toBe(before);
  });

  test("moveItems：整个集合平移同一位移（逐项夹紧），一条「移动 N 个对象」历史；nudgeSelection 在多选时走 moveItems", () => {
    const { store } = setup();
    const { selectMany, moveItems, nudgeSelection, undo } = store.getState();
    const items = [
      { ...item("plant", "rose"), startX: -4.28, startZ: -0.7 },
      { ...item("structure", "stair-landing"), startX: 0, startZ: 2 }
    ];
    expect(moveItems(items, 1, 0.5)).toBe(true);
    expect(rose(store).x).toBeCloseTo(-3.28);
    expect(rose(store).z).toBeCloseTo(-0.2);
    expect(rose(store).specimens[0]).toMatchObject({ id: "rose-1", x: -4, z: -0.8 });
    expect(structure(store, "stair-landing")).toMatchObject({ x: 1, z: 2.5 });
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("移动 2 个对象");

    // 夹紧：把平台推出花园边界 → 停在 ±0.2m 的边界上
    const { maxX } = templateBounds(selectTemplate(store.getState()));
    moveItems([{ ...item("structure", "stair-landing"), startX: 1, startZ: 2.5 }], 100, 0);
    expect(structure(store, "stair-landing").x).toBeCloseTo(maxX + 0.2);
    undo();

    selectMany([item("plant", "rose"), item("structure", "stair-landing")]);
    expect(nudgeSelection(0.1, 0)).toBe(true);
    expect(rose(store).x).toBeCloseTo(-3.18);
    expect(structure(store, "stair-landing").x).toBeCloseTo(1.1);
    expect(selectUndoLabel(store.getState())).toBe("移动 2 个对象");
    // 同一段连按合并为一条
    nudgeSelection(0.1, 0);
    expect(past(store)).toHaveLength(2);
  });

  test("duplicateSelection：模板项克隆（床位连 zone，名字加「副本」）+ 整组 → 新组、单株 → 追加；偏移 0.5m；一条历史并选中副本", () => {
    const { store } = setup();
    const { selectMany, duplicateSelection, undo } = store.getState();
    selectMany([item("area", "sunny-west-bed"), item("structure", "stair-landing"), item("plant", "rose"), item("plant", "hydrangea", 0)]);
    expect(duplicateSelection()).toBe(true);
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("复制 4 个对象");

    const template = selectTemplate(store.getState());
    const bedCopy = template.plantableAreas.at(-1);
    expect(bedCopy.id).toMatch(/^bed-/);
    expect(bedCopy).toMatchObject({ zoneId: bedCopy.id, name: "西侧向阳花床副本", x: -3.4, z: -0.05, width: 3.4, depth: 1.9 });
    const zoneCopy = template.zones.find((zone) => zone.id === bedCopy.id);
    expect(zoneCopy).toMatchObject({ name: "西侧向阳花床副本", light: "full-sun" });
    const platformCopy = template.structures.at(-1);
    expect(platformCopy.id).toMatch(/^platform-/);
    expect(platformCopy.id).not.toBe("stair-landing");
    expect(platformCopy).toMatchObject({ kind: "platform", name: "台阶下石板平台副本", x: 0.5, z: 2.5, width: 2.25 });

    const roses = store.getState().doc.state.plants.filter((plant) => plant.plantId === "rose");
    expect(roses).toHaveLength(2);
    const roseCopy = roses[1];
    expect(roseCopy.id).toMatch(/^rose-[0-9a-z]+$/);
    expect(roseCopy).toMatchObject({ x: -3.78, z: -0.2, count: 4 });
    expect(roseCopy.specimens.map((specimen) => specimen.id)).toEqual([1, 2, 3, 4].map((n) => `${roseCopy.id}-${n}`));
    expect(roseCopy.specimens[0]).toMatchObject({ x: -4.5, z: -0.8 });
    const hydrangea = plantById(store, "hydrangea");
    expect(hydrangea.count).toBe(4);
    expect(hydrangea.specimens.at(-1)).toMatchObject({ id: "hydrangea-4", x: -0.8, z: -0.65 });

    expect(store.getState().selection).toEqual({ kind: "area", id: bedCopy.id });
    expect(store.getState().extra).toEqual([
      { kind: "structure", id: platformCopy.id },
      { kind: "plant", id: roseCopy.id, index: null },
      { kind: "plant", id: "hydrangea", index: 3 }
    ]);

    expect(undo()).toBe("复制 4 个对象");
    expect(selectTemplate(store.getState()).structures.some((candidate) => candidate.id === platformCopy.id)).toBe(false);
    expect(store.getState().doc.state.plants.filter((plant) => plant.plantId === "rose")).toHaveLength(1);
    // 副本已不存在 → 从集合剔除；追加的单株序号越界 → 退化为该组整组并升为主选中
    expect(store.getState()).toMatchObject({ selection: item("plant", "hydrangea"), extra: [] });
  });

  test("alignSelection('left')：各项包围盒 minX 对齐到集合最小值；两端项在 distributeSelection('x') 后不动、中间项间隙相等", () => {
    const { store } = setup();
    const { selectMany, alignSelection, distributeSelection, undo } = store.getState();
    const bounds = (candidate) => selectionItemBounds(candidate, store.getState().doc, {
      template: selectTemplate(store.getState()),
      plantsById: selectPlantsById(store.getState())
    });
    selectMany([item("structure", "stair-landing"), item("plant", "rose")]);
    const roseMinX = bounds(item("plant", "rose")).minX;
    expect(bounds(item("structure", "stair-landing")).minX).toBeCloseTo(-1.125);
    expect(alignSelection("left")).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("对齐 2 个对象");
    expect(bounds(item("structure", "stair-landing")).minX).toBeCloseTo(roseMinX);
    expect(bounds(item("plant", "rose")).minX).toBeCloseTo(roseMinX);
    expect(structure(store, "stair-landing").z).toBe(2);
    undo();

    expect(alignSelection("top")).toBe(true);
    expect(bounds(item("structure", "stair-landing")).minZ).toBeCloseTo(bounds(item("plant", "rose")).minZ);
    undo();

    selectMany([item("plant", "rose"), item("plant", "hydrangea"), item("plant", "peony")]);
    expect(distributeSelection("x")).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("等距分布 3 个对象");
    expect(rose(store).x).toBeCloseTo(-4.28);
    expect(plantById(store, "peony").x).toBeCloseTo(3.2);
    const left = bounds(item("plant", "hydrangea")).minX - bounds(item("plant", "rose")).maxX;
    const right = bounds(item("plant", "peony")).minX - bounds(item("plant", "hydrangea")).maxX;
    // 植株坐标按 0.01 取整，间隙相等到 ±0.05
    expect(left).toBeCloseTo(right, 1);
    // 少于 3 项不动、少于 2 项不对齐
    selectMany([item("plant", "rose"), item("plant", "peony")]);
    expect(distributeSelection("x")).toBe(false);
    selectMany([item("plant", "rose")]);
    expect(alignSelection("left")).toBe(false);
  });

  test("reconcileSelectionSet：undo 后消失的项从集合里剔除，主选中消失时 extra 升为主选中", () => {
    const { store } = setup();
    const { addStructure, select, toggleSelect, undo, redo } = store.getState();
    addStructure("platform");
    const platformId = store.getState().selection.id;
    toggleSelect(item("plant", "rose"));
    expect(store.getState()).toMatchObject({ selection: { kind: "structure", id: platformId }, extra: [item("plant", "rose")] });
    undo();
    expect(store.getState()).toMatchObject({ selection: item("plant", "rose"), extra: [] });

    redo();
    select(item("plant", "rose"));
    toggleSelect({ kind: "structure", id: platformId });
    toggleSelect(item("plant", "hydrangea", 2));
    undo();
    expect(store.getState()).toMatchObject({ selection: item("plant", "rose"), extra: [item("plant", "hydrangea", 2)] });
    // 单株序号越界 → 退化为整组并去重
    const { updatePlant } = store.getState();
    updatePlant("hydrangea", { count: 1 });
    toggleSelect(item("plant", "hydrangea"));
    expect(store.getState().extra).toEqual([item("plant", "hydrangea", 2), item("plant", "hydrangea")]);
    undo();
    redo();
    expect(store.getState().extra).toEqual([item("plant", "hydrangea")]);
  });
  test("添加对象后清空 extra：多选中再添加植物 / 床位 / 结构 / 台地，只有新对象被选中", () => {
    const { store } = setup();
    const { selectMany, addPlant, addBed, addStructure, addTerrace } = store.getState();
    selectMany([item("plant", "rose"), item("plant", "hydrangea")]);
    expect(addPlant({ id: "camellia", commonName: "山茶", spacingM: 1.2 })).toBe(true);
    expect(store.getState()).toMatchObject({ selection: item("plant", "camellia"), extra: [] });
    expect(selectSelectedItems(store.getState())).toHaveLength(1);

    selectMany([item("plant", "rose"), item("plant", "hydrangea")]);
    expect(addBed()).toBe(true);
    expect(store.getState().selection.kind).toBe("area");
    expect(store.getState().extra).toEqual([]);

    selectMany([item("plant", "rose"), item("structure", "stair-landing")]);
    expect(addStructure("platform")).toBe(true);
    expect(store.getState()).toMatchObject({ selection: { kind: "structure" }, extra: [] });

    selectMany([item("plant", "rose"), item("structure", "stair-landing")]);
    expect(addTerrace()).toBe(true);
    expect(store.getState()).toMatchObject({ selection: { kind: "terrace" }, extra: [] });
    expect(selectSelectedItems(store.getState())).toHaveLength(1);
  });

  test("整组与其单株同在集合时只移动一次（nudge / moveItems / align 共用的归一），复制也只复制整组", () => {
    const { store } = setup();
    const { select, toggleSelect, nudgeSelection, alignSelection, duplicateSelection, undo } = store.getState();
    const roseXs = () => resolveSpecimenPositions(selectTemplate(store.getState()), rose(store), 1).map((specimen) => specimen.x);
    const before = roseXs();
    // 画布上选中第 1 株，再 ⌘ 点列表行加选整组（index 0 与 null 是两个不同的项），再加选绣球
    select(item("plant", "rose", 0));
    toggleSelect(item("plant", "rose"));
    toggleSelect(item("plant", "hydrangea"));
    expect(selectSelectedItems(store.getState())).toHaveLength(3);
    expect(nudgeSelection(0.1, 0)).toBe(true);
    roseXs().forEach((x, index) => expect(x - before[index]).toBeCloseTo(0.1));
    undo();
    roseXs().forEach((x, index) => expect(x).toBeCloseTo(before[index]));

    // 对齐：整组按包围盒移一次，第 1 株不再单独被拉
    const hydrangeaBefore = plantById(store, "hydrangea").x;
    expect(alignSelection("left")).toBe(true);
    const shifted = roseXs();
    const delta = shifted[0] - before[0];
    shifted.forEach((x, index) => expect(x - before[index]).toBeCloseTo(delta));
    expect(plantById(store, "hydrangea").x).not.toBe(hydrangeaBefore);
    undo();

    expect(duplicateSelection()).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("复制 2 个对象");
    expect(rose(store).count).toBe(4);
    expect(store.getState().doc.state.plants.filter((plant) => plant.plantId === "rose")).toHaveLength(2);
  });

  test("满 48 株的组复制单株被拒绝：不追加第 49 株，也不给它排副本选中项", () => {
    const { store } = setup();
    const { updatePlant, selectMany, duplicateSelection } = store.getState();
    updatePlant("rose", { count: MAX_SPECIMENS_PER_GROUP });
    expect(rose(store).count).toBe(MAX_SPECIMENS_PER_GROUP);

    // 命令层：满组的单株直接返回原 doc
    const s = store.getState();
    const ctx = { template: selectTemplate(s), plantsById: selectPlantsById(s) };
    expect(duplicateItemsCommand(s.doc, ctx, [{ item: item("plant", "rose", 0) }])).toBe(s.doc);

    selectMany([item("plant", "rose", 0), item("plant", "hydrangea")]);
    expect(duplicateSelection()).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("复制 1 个对象");
    expect(rose(store).count).toBe(MAX_SPECIMENS_PER_GROUP);
    expect(resolveSpecimenPositions(selectTemplate(store.getState()), rose(store), 1)).toHaveLength(MAX_SPECIMENS_PER_GROUP);
    const hydrangeas = store.getState().doc.state.plants.filter((plant) => plant.plantId === "hydrangea");
    expect(hydrangeas).toHaveLength(2);
    expect(store.getState()).toMatchObject({ selection: item("plant", hydrangeas[1].id), extra: [] });

    // 只剩满组的单株：没有可复制的项，不入历史
    selectMany([item("plant", "rose", 0), item("plant", "rose", 1)]);
    expect(duplicateSelection()).toBe(false);
    expect(past(store)).toHaveLength(2);
  });
});

describe("植物刷（F5）：appendSpecimen", () => {
  const ids = (store) => rose(store).specimens.map((specimen) => specimen.id);
  const ctxOf = (store) => ({ template: selectTemplate(store.getState()), plantsById: selectPlantsById(store.getState()) });

  test("床内、与同组株距 ≥ 0.9 倍 → 追加一株：count+1、id = 最大序号 + 1、组中心不动；床外 / 过近 → 原 doc 不入历史", () => {
    const { store } = setup();
    const { appendSpecimen } = store.getState();
    const before = rose(store);
    expect(appendSpecimen("rose", -4.3, -0.7)).toBe(true);
    expect(rose(store).count).toBe(5);
    expect(ids(store)).toEqual(["rose-1", "rose-2", "rose-3", "rose-4", "rose-5"]);
    expect(rose(store).specimens[4]).toEqual({ id: "rose-5", x: -4.3, z: -0.7 });
    expect(rose(store).x).toBe(before.x);
    expect(rose(store).z).toBe(before.z);
    expect(selectUndoLabel(store.getState())).toBe("刷种灌木月季");
    expect(past(store)).toHaveLength(1);

    // 草坪（不在任何种植床内）
    expect(appendSpecimen("rose", 0, 3.2)).toBe(false);
    // 离 rose-1 (-5, -1.3) 只有 0.14m（株距 1m × 0.9 = 0.9m）
    expect(appendSpecimen("rose", -4.9, -1.2)).toBe(false);
    // 不存在的组 / 非法坐标
    expect(appendSpecimen("nope", -4.3, -0.7)).toBe(false);
    expect(appendSpecimen("rose", Number.NaN, -0.7)).toBe(false);
    expect(rose(store).count).toBe(5);
    expect(past(store)).toHaveLength(1);
  });

  test("组满 48 株后不再追加；删掉中间一株后新 id 仍取最大序号 + 1，不与既有 id 撞", () => {
    const { store } = setup();
    const { appendSpecimen, updatePlant, removeSpecimen } = store.getState();
    updatePlant("rose", { count: MAX_SPECIMENS_PER_GROUP });
    expect(rose(store).specimens).toHaveLength(48);
    expect(appendSpecimen("rose", -4.3, -0.7)).toBe(false);
    expect(rose(store).count).toBe(48);

    updatePlant("rose", { count: 4 });
    removeSpecimen("rose", 1); // 去掉 rose-2
    expect(ids(store)).toEqual(["rose-1", "rose-3", "rose-4"]);
    expect(appendSpecimen("rose", -4.3, -0.7)).toBe(true);
    expect(appendSpecimen("rose", -2.8, -0.7)).toBe(true);
    expect(ids(store)).toEqual(["rose-1", "rose-3", "rose-4", "rose-5", "rose-6"]);
    expect(new Set(ids(store)).size).toBe(5);
  });

  test("一笔多株经批次合成一条「刷种X（N 株）」历史，undo 一次全部消失；被拒绝的落株不算", () => {
    const { store } = setup();
    const { beginBatch, appendSpecimen, endBatch, undo, redo } = store.getState();
    beginBatch();
    expect(appendSpecimen("rose", -4.3, -0.7)).toBe(true);
    expect(appendSpecimen("rose", -4.32, -0.72)).toBe(false); // 过近
    expect(appendSpecimen("rose", -3.0, -0.7)).toBe(false); // 离 rose-2 (-3.55, -1.3) 0.81m，仍 < 0.9m
    expect(appendSpecimen("rose", -2.8, -0.7)).toBe(true);
    expect(appendSpecimen("rose", 0, 3.2)).toBe(false); // 床外
    expect(past(store)).toHaveLength(0);
    endBatch("刷种灌木月季（2 株）");
    expect(past(store)).toHaveLength(1);
    expect(selectUndoLabel(store.getState())).toBe("刷种灌木月季（2 株）");
    expect(rose(store).count).toBe(6);

    expect(undo()).toBe("刷种灌木月季（2 株）");
    expect(rose(store).count).toBe(4);
    expect(ids(store)).toEqual(["rose-1", "rose-2", "rose-3", "rose-4"]);
    redo();
    expect(ids(store)).toEqual(["rose-1", "rose-2", "rose-3", "rose-4", "rose-5", "rose-6"]);
  });

  test("appendSpecimenCommand：spacingM 选项覆盖档案株距；缺档案退回 0.5m；多边形床 / 圆形禁植区不算床", () => {
    const { store } = setup();
    const doc = store.getState().doc;
    const ctx = ctxOf(store);
    // 档案株距 1m：离 rose-1 0.7m 被拒；显式 spacingM 0.5 → 0.45m 门槛，放行
    expect(appendSpecimenCommand(doc, ctx, "rose", -5, -0.6, {})).toBe(doc);
    const next = appendSpecimenCommand(doc, ctx, "rose", -5, -0.6, { spacingM: 0.5 });
    expect(next).not.toBe(doc);
    expect(next.state.plants.find((plant) => plant.id === "rose").specimens.at(-1)).toEqual({ id: "rose-5", x: -5, z: -0.6 });
    // peony 无档案（PLANTS 里没有）：株距退回 0.5m；挡土墙沿种植带里的 (3.2, 0.65) 离 peony-5 (3.2, -0.05) 0.7m ≥ 0.45m → 放行
    //（显式 spacingM 1 → 门槛 0.9m → 拒绝）
    const peony = appendSpecimenCommand(doc, ctx, "peony", 3.2, 0.65);
    expect(peony.state.plants.find((plant) => plant.id === "peony").count).toBe(7);
    expect(appendSpecimenCommand(doc, ctx, "peony", 3.2, 0.65, { spacingM: 1 })).toBe(doc);
    // 李子树根系保护区（圆形禁植区）中心不在任何床里
    expect(appendSpecimenCommand(doc, ctx, "hydrangea", 0, -2)).toBe(doc);
  });
});
