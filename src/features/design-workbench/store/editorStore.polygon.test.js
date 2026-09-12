import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { areaPoints, isSimplePolygon, withNormalizedState } from "../geometry.js";
import { createEditorStore } from "./editorStore.js";
import { selectTemplate, selectUndoLabel } from "./selectors.js";

// 多边形绘制 / 顶点编辑的状态层：addPolygonArea / updateAreaPoints / moveVertex / insertVertex / removeVertex /
// convertAreaToPolygon，以及 select / deleteSelection / nudgeSelection 对 vertexIndex 的处理。

function setup() {
  // 模板项 id 用 Date.now()：连续添加要落在不同毫秒
  let clock = 1_700_000_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => (clock += 1));
  return createEditorStore({
    catalog: { templates: [createBuiltinTemplate()], plants: [] },
    state: withNormalizedState(createBuiltinTemplate(), createDefaultState())
  });
}

const past = (store) => store.getState().history.past;
const templateOf = (store) => selectTemplate(store.getState());
const round2 = (points) => points.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
// 下层草坪上的 2×2 正方形（全部在花园内，不会被夹紧）
const square = [[0, 1.5], [2, 1.5], [2, 3.5], [0, 3.5]];

afterEach(() => vi.restoreAllMocks());

describe("editorStore：addPolygonArea", () => {
  test("种植床：顶点吸 0.1 网格、锚点归为质心、删掉 width/depth、同时建 zone、选中、一条历史", () => {
    const store = setup();
    const { addPolygonArea } = store.getState();
    // L 形，带浮点毛刺（吸到 0.1 网格）
    expect(addPolygonArea({ areaKind: "area" }, [[2.02, 1.98], [4, 2], [4, 3], [3, 3], [3, 4], [2, 4]])).toBe(true);
    const bed = templateOf(store).plantableAreas.at(-1);
    expect(bed.id.startsWith("bed-")).toBe(true);
    expect(bed).toMatchObject({ shape: "polygon", name: "种植床 3", zoneId: bed.id });
    expect(bed).not.toHaveProperty("width");
    expect(bed).not.toHaveProperty("depth");
    // 面积质心 (2 + 5/6, 2 + 5/6)
    expect(bed.x).toBeCloseTo(2.83);
    expect(bed.z).toBeCloseTo(2.83);
    expect(round2(areaPoints(bed))).toEqual([[2, 2], [4, 2], [4, 3], [3, 3], [3, 4], [2, 4]]);
    expect(templateOf(store).zones.some((zone) => zone.id === bed.id && zone.name === "种植床 3")).toBe(true);
    expect(store.getState().selection).toEqual({ kind: "area", id: bed.id });
    expect(selectUndoLabel(store.getState())).toBe("添加多边形种植床");
    expect(past(store)).toHaveLength(1);
    expect(store.getState().doc.state.layout).toBeTruthy();
  });

  test("表面按材质计数命名并带 surface；禁植区「禁植区 N」；两点 / 自交 / 未知种类或材质不入历史", () => {
    const store = setup();
    const { addPolygonArea } = store.getState();
    expect(addPolygonArea({ areaKind: "surface", surface: "path" }, [[-5, 3], [-3, 3], [-3, 4], [-5, 4]])).toBe(true);
    const path = templateOf(store).surfaces.at(-1);
    expect(path).toMatchObject({ name: "小径 1", surface: "path", shape: "polygon", x: -4, z: 3.5, points: [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]] });
    expect(path.id.startsWith("surface-")).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("添加小径");
    expect(store.getState().selection).toEqual({ kind: "surface", id: path.id });

    expect(addPolygonArea({ areaKind: "exclusion" }, [[0, 3], [1, 3], [1, 4]])).toBe(true);
    const exclusion = templateOf(store).exclusionAreas.at(-1);
    expect(exclusion).toMatchObject({ name: "禁植区 1", shape: "polygon" });
    expect(exclusion.id.startsWith("exclusion-")).toBe(true);
    expect(selectUndoLabel(store.getState())).toBe("添加多边形禁植区");

    const before = store.getState().doc;
    expect(addPolygonArea({ areaKind: "area" }, [[0, 0], [1, 1]])).toBe(false);
    expect(addPolygonArea({ areaKind: "area" }, [[0, 0], [2, 2], [2, 0], [0, 2]])).toBe(false);
    expect(addPolygonArea({ areaKind: "rock" }, [[0, 0], [1, 0], [1, 1]])).toBe(false);
    expect(addPolygonArea({ areaKind: "surface", surface: "marble" }, [[0, 0], [1, 0], [1, 1]])).toBe(false);
    expect(store.getState().doc).toBe(before);
    expect(past(store)).toHaveLength(2);
  });
});

describe("editorStore：顶点编辑", () => {
  test("updateAreaPoints：整体换轮廓一条「修改X轮廓」历史；非法轮廓返回原 doc", () => {
    const store = setup();
    const { updateAreaPoints } = store.getState();
    const before = store.getState().doc;
    expect(updateAreaPoints("surface", "stair-path", [[0, 0], [2, 2], [2, 0], [0, 2]])).toBe(false);
    expect(updateAreaPoints("surface", "stair-path", [[0, 0], [1, 1]])).toBe(false);
    expect(store.getState().doc).toBe(before);

    expect(updateAreaPoints("surface", "stair-path", square)).toBe(true);
    const path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(path).toMatchObject({ x: 1, z: 2.5, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]], surface: "path", name: "中央台阶与平台" });
    expect(selectUndoLabel(store.getState())).toBe("修改中央台阶与平台轮廓");
    expect(past(store)).toHaveLength(1);
  });

  test("moveVertex：吸 0.1 网格、锚点归心；同位不入历史；自交拒绝；越界索引拒绝", () => {
    const store = setup();
    const { moveVertex, updateAreaPoints } = store.getState();
    const pathBefore = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(round2(areaPoints(pathBefore))[0]).toEqual([-0.95, -0.5]);
    expect(moveVertex("surface", "stair-path", 0, -1.26, -0.54)).toBe(true);
    let path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(round2(areaPoints(path))[0]).toEqual([-1.3, -0.5]);
    // 锚点跟着质心走，其余顶点绝对位置不变
    expect(path.x).not.toBe(0);
    expect(round2(areaPoints(path)).slice(1)).toEqual(round2(areaPoints(pathBefore)).slice(1));
    expect(selectUndoLabel(store.getState())).toBe("移动中央台阶与平台顶点");
    expect(past(store)).toHaveLength(1);

    // 同一位置（吸附后）：不入历史
    const doc = store.getState().doc;
    expect(moveVertex("surface", "stair-path", 0, -1.31, -0.49)).toBe(false);
    expect(store.getState().doc).toBe(doc);
    expect(moveVertex("surface", "stair-path", 9, 0, 0)).toBe(false);
    expect(moveVertex("surface", "stair-path", 0, Number.NaN, 0)).toBe(false);
    expect(moveVertex("area", "sunny-west-bed", 0, 0, 0)).toBe(false); // 矩形没有顶点

    // 正方形的一个角挪到对边上：自交，拒绝
    updateAreaPoints("surface", "stair-path", square);
    const squareDoc = store.getState().doc;
    expect(moveVertex("surface", "stair-path", 0, 2, 2.5)).toBe(false);
    expect(store.getState().doc).toBe(squareDoc);
    path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(isSimplePolygon(areaPoints(path))).toBe(true);
  });

  test("moveVertex({ snap: false })：拖拽吸附器 / 卡片输入给出的最终值不再吸 0.1 网格，只按 0.01 夹紧；缺省仍吸网格", () => {
    const store = setup();
    const { moveVertex } = store.getState();
    // 首顶点 (−0.95, −0.5) → (−0.95, 0.34)：两个坐标都不在 0.1 网格上，原样存下
    expect(moveVertex("surface", "stair-path", 0, -0.95, 0.34, { snap: false })).toBe(true);
    let path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(round2(areaPoints(path))[0]).toEqual([-0.95, 0.34]);
    expect(selectUndoLabel(store.getState())).toBe("移动中央台阶与平台顶点");
    // 0.01 以内的差别仍算同一位置：不入历史
    const doc = store.getState().doc;
    expect(moveVertex("surface", "stair-path", 0, -0.951, 0.344, { snap: false })).toBe(false);
    expect(store.getState().doc).toBe(doc);
    // 缺省（键盘微调 / 旧调用方）照旧吸 0.1 网格
    expect(moveVertex("surface", "stair-path", 0, -1.24, 0.27)).toBe(true);
    path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(round2(areaPoints(path))[0]).toEqual([-1.2, 0.3]);
    expect(past(store)).toHaveLength(2);
  });

  test("insertVertex + moveVertex 在一个批次里 = 一条历史，新顶点被选中；64 点封顶", () => {
    const store = setup();
    const { beginBatch, endBatch, insertVertex, moveVertex, undo } = store.getState();
    beginBatch();
    expect(insertVertex("surface", "stair-path", 1, { x: 0, z: -0.5 })).toBe(true);
    expect(store.getState().selection).toEqual({ kind: "surface", id: "stair-path", vertexIndex: 1 });
    expect(moveVertex("surface", "stair-path", 1, 0, -0.9)).toBe(true);
    expect(past(store)).toHaveLength(0);
    endBatch("拖动中央台阶与平台顶点");
    expect(past(store)).toHaveLength(1);
    const path = templateOf(store).surfaces.find((surface) => surface.id === "stair-path");
    expect(path.points).toHaveLength(7);
    expect(round2(areaPoints(path))[1]).toEqual([0, -0.9]);

    // 缺省插在边中点
    expect(insertVertex("surface", "stair-path", 3)).toBe(true);
    expect(templateOf(store).surfaces.find((surface) => surface.id === "stair-path").points).toHaveLength(8);
    expect(insertVertex("surface", "stair-path", 1.5)).toBe(false);

    // 撤销插入后选中的顶点越界 → 退化为整个区域
    store.getState().select({ kind: "surface", id: "stair-path", vertexIndex: 7 });
    expect(undo()).toBe("插入中央台阶与平台顶点");
    expect(store.getState().selection).toEqual({ kind: "surface", id: "stair-path" });

    // 64 点封顶
    const many = Array.from({ length: 64 }, (_, index) => {
      const angle = (index / 64) * Math.PI * 2;
      return [3 + Math.cos(angle), 3 + Math.sin(angle)];
    });
    expect(store.getState().updateAreaPoints("surface", "stair-path", many)).toBe(true);
    expect(insertVertex("surface", "stair-path", 1)).toBe(false);
  });

  test("removeVertex：四边形 → 三角形，选中退回整个区域；三角形拒绝", () => {
    const store = setup();
    const { updateAreaPoints, removeVertex, select } = store.getState();
    updateAreaPoints("surface", "stair-path", square);
    select({ kind: "surface", id: "stair-path", vertexIndex: 3 });
    expect(removeVertex("surface", "stair-path", 3)).toBe(true);
    expect(templateOf(store).surfaces.find((surface) => surface.id === "stair-path").points).toHaveLength(3);
    expect(store.getState().selection).toEqual({ kind: "surface", id: "stair-path" });
    expect(selectUndoLabel(store.getState())).toBe("删除中央台阶与平台顶点");
    const doc = store.getState().doc;
    expect(removeVertex("surface", "stair-path", 0)).toBe(false);
    expect(removeVertex("surface", "stair-path", 5)).toBe(false);
    expect(store.getState().doc).toBe(doc);
  });

  test("convertAreaToPolygon：矩形 → 4 角、圆 → 16 段，保留名字 / zone / 材质并删掉尺寸；已是多边形返回 false", () => {
    const store = setup();
    const { convertAreaToPolygon } = store.getState();
    expect(convertAreaToPolygon("area", "sunny-west-bed")).toBe(true);
    const bed = templateOf(store).plantableAreas.find((area) => area.id === "sunny-west-bed");
    expect(bed).toMatchObject({ shape: "polygon", x: -3.9, z: -0.55, zoneId: "sunny-side-beds", name: "西侧向阳花床" });
    expect(bed).not.toHaveProperty("width");
    expect(round2(areaPoints(bed))).toEqual([[-5.6, -1.5], [-2.2, -1.5], [-2.2, 0.4], [-5.6, 0.4]]);
    expect(selectUndoLabel(store.getState())).toBe("西侧向阳花床转为多边形");

    expect(convertAreaToPolygon("exclusion", "plum-root-zone")).toBe(true);
    const root = templateOf(store).exclusionAreas.find((area) => area.id === "plum-root-zone");
    expect(root.points).toHaveLength(16);
    expect(root).not.toHaveProperty("radius");
    expect(root.x).toBeCloseTo(0, 1);
    expect(root.z).toBeCloseTo(-2, 1);

    expect(convertAreaToPolygon("surface", "stair-path")).toBe(false);
    expect(convertAreaToPolygon("area", "missing")).toBe(false);
    expect(past(store)).toHaveLength(2);
  });

  test("deleteSelection 带 vertexIndex 删顶点；nudgeSelection 带 vertexIndex 微调顶点并合并；三角形上 Delete 返回 false", () => {
    const store = setup();
    const { convertAreaToPolygon, select, deleteSelection, nudgeSelection } = store.getState();
    convertAreaToPolygon("area", "sunny-west-bed");
    select({ kind: "area", id: "sunny-west-bed", vertexIndex: 0 });
    expect(nudgeSelection(0.1, 0)).toBe(true);
    expect(nudgeSelection(0.1, 0)).toBe(true);
    let bed = templateOf(store).plantableAreas.find((area) => area.id === "sunny-west-bed");
    expect(round2(areaPoints(bed))[0]).toEqual([-5.4, -1.5]);
    expect(round2(areaPoints(bed))[1]).toEqual([-2.2, -1.5]);
    expect(selectUndoLabel(store.getState())).toBe("移动西侧向阳花床顶点");
    // 同一段连按合并为一条
    expect(past(store)).toHaveLength(2);

    expect(deleteSelection()).toBe(true);
    bed = templateOf(store).plantableAreas.find((area) => area.id === "sunny-west-bed");
    expect(bed.points).toHaveLength(3);
    expect(store.getState().selection).toEqual({ kind: "area", id: "sunny-west-bed" });

    select({ kind: "area", id: "sunny-west-bed", vertexIndex: 1 });
    expect(deleteSelection()).toBe(false);
    expect(templateOf(store).plantableAreas.find((area) => area.id === "sunny-west-bed").points).toHaveLength(3);
    // 床本身仍在（没有退化成删区域）
    expect(templateOf(store).zones.some((zone) => zone.id === "sunny-side-beds")).toBe(true);
  });
});
