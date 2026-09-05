import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { interactionStore, resetInteraction, selectGuides } from "./interactionStore.js";
import { installStorage, memoryStorage } from "./storage.testkit.js";
import {
  GARDEN_TARGET_ID,
  SNAP_EDGE_TOL_M,
  SNAP_GRID_M,
  collectSnapTargets,
  createSnapper,
  effectiveSnap,
  isAxisAligned,
  itemAabb,
  itemExtent,
  lookupTemplateItem,
  snapAngle,
  snapEdgeValue,
  snapMoveCircle,
  snapMoveRect,
  snapPoint
} from "./snapping.js";

const template = createBuiltinTemplate();
// 西侧向阳花床：中心 (−3.9, −0.55)，3.4 × 1.9 → x −5.6..−2.2，z −1.5..0.4
const westBed = template.plantableAreas.find((area) => area.id === "sunny-west-bed");
// 下面多处用「台阶下石板平台」stair-landing 当被拖项：中心 (0, 2)，2.25 × 1.8
const stairPath = {
  id: "stair-path",
  name: "中央台阶与平台",
  shape: "polygon",
  surface: "path",
  x: 0,
  z: 0.65,
  points: [
    [-0.95, -1.15],
    [0.95, -1.15],
    [0.95, 0.85],
    [0.75, 1.15],
    [-0.75, 1.15],
    [-0.95, 0.85]
  ]
};

// 缺省偏好会读 localStorage：装一个空的内存实现（默认开），也避开 Node 实验性 localStorage 的告警。
let restoreStorage = () => {};
beforeAll(() => {
  restoreStorage = installStorage(memoryStorage());
});
afterAll(() => restoreStorage());
afterEach(() => resetInteraction());

describe("itemAabb / itemExtent", () => {
  test("矩形床 / 圆形禁植区 / 多边形小径（相对锚点的点）/ 旋转 90° 结构的包围盒", () => {
    expect(itemAabb("area", westBed)).toEqual({ minX: -5.6, maxX: -2.2, minZ: -1.5, maxZ: 0.4, cx: -3.9, cz: -0.55 });
    const root = template.exclusionAreas.find((area) => area.id === "plum-root-zone");
    expect(itemAabb("exclusion", root)).toEqual({ minX: -0.72, maxX: 0.72, minZ: -2.72, maxZ: -1.28, cx: 0, cz: -2 });
    expect(itemAabb("surface", stairPath)).toEqual({ minX: -0.95, maxX: 0.95, minZ: -0.5, maxZ: 1.8, cx: 0, cz: 0.65 });
    // 4 × 0.4 的结构旋转 90°：角点落在 (±0.2, ±2)（与 Structures.jsx 的 rotation.y = −θ 同一约定）
    const bench = { id: "bench", kind: "platform", x: 0, z: 0, width: 4, depth: 0.4, rotationDeg: 90 };
    expect(itemAabb("structure", bench)).toEqual({ minX: -0.2, maxX: 0.2, minZ: -2, maxZ: 2, cx: 0, cz: 0 });
    expect(itemExtent("structure", bench).rotated).toBe(false);
    expect(itemExtent("structure", { ...bench, rotationDeg: 37 }).rotated).toBe(true);
    expect(itemExtent("structure", { ...bench, rotationDeg: -90 }).rotated).toBe(false);
    expect(itemAabb("area", null)).toBeNull();
    expect(itemAabb("area", { id: "bad", width: 1, depth: 1 })).toBeNull();
  });

  test("isAxisAligned：0 / 90 / 180 / 270 / 负角为真，其余为假", () => {
    for (const deg of [0, 90, 180, 270, 360, -90, -180]) expect(isAxisAligned(deg)).toBe(true);
    for (const deg of [1, 37, 45, 89.9, -30]) expect(isAxisAligned(deg)).toBe(false);
  });

  test("lookupTemplateItem：走 geometry.findTemplateItem（含内置模板的 surfaces），找不到返回 null", () => {
    expect(lookupTemplateItem(template, "area", "sunny-west-bed")).toBe(westBed);
    expect(lookupTemplateItem(template, "surface", "stair-path")).toBe(template.surfaces[0]);
    const withSurfaces = { ...template, surfaces: [stairPath] };
    expect(lookupTemplateItem(withSurfaces, "surface", "stair-path")).toBe(stairPath);
    expect(lookupTemplateItem(withSurfaces, "surface", "missing")).toBeNull();
  });
});

describe("collectSnapTargets", () => {
  test("含其他项的 min / max / center 与花园边界，排除被拖项自身，候选带来源项的垂直范围", () => {
    const targets = collectSnapTargets(template, { excludeId: "stair-landing", excludeKind: "structure" });
    const ids = new Set(targets.xs.map((line) => line.id));
    expect(ids.has("stair-landing")).toBe(false);
    expect(ids.has("sunny-west-bed")).toBe(true);
    expect(ids.has(GARDEN_TARGET_ID)).toBe(true);
    expect(targets.xs.filter((line) => line.id === GARDEN_TARGET_ID).map((line) => line.value)).toEqual([-6.4, 6.4, 0]);
    expect(targets.zs.filter((line) => line.id === GARDEN_TARGET_ID).map((line) => line.value)).toEqual([-4.3, 4.3, 0]);
    const bedEast = targets.xs.find((line) => line.id === "sunny-west-bed" && line.edge === "max");
    expect(bedEast).toEqual({ value: -2.2, id: "sunny-west-bed", kind: "area", edge: "max", span: [-1.5, 0.4] });
    expect(targets.zs.find((line) => line.id === "sunny-west-bed" && line.edge === "center").value).toBe(-0.55);
  });

  test("与花园同宽的挡土墙在 X 轴上不拿花园边界当候选（不自吸），Z 轴仍有；surfaces 列表也入候选", () => {
    const targets = collectSnapTargets(template, { excludeId: "retaining-wall", excludeKind: "structure" });
    expect(targets.xs.some((line) => line.id === GARDEN_TARGET_ID)).toBe(false);
    expect(targets.zs.some((line) => line.id === GARDEN_TARGET_ID)).toBe(true);
    const withSurfaces = { ...template, exclusionAreas: [], surfaces: [stairPath] };
    const surfaceLines = collectSnapTargets(withSurfaces, {}).zs.filter((line) => line.id === "stair-path");
    expect(surfaceLines.map((line) => [line.edge, line.value])).toEqual([
      ["min", -0.5],
      ["max", 1.8],
      ["center", 0.65]
    ]);
    expect(surfaceLines[0].kind).toBe("surface");
  });
});

describe("snapEdgeValue", () => {
  const candidates = [
    { value: -2.2, id: "bed", kind: "area", edge: "max", span: [-1.5, 0.4] },
    { value: 0, id: GARDEN_TARGET_ID, kind: "garden", edge: "center", span: [-4.3, 4.3] }
  ];

  test("0.15m 内取最近候选并返回 matched / delta；0.16m 外不吸", () => {
    expect(snapEdgeValue(-2.32, candidates)).toEqual({ value: -2.2, delta: 0.12, matched: candidates[0] });
    expect(snapEdgeValue(-2.36, candidates)).toEqual({ value: -2.36, delta: 0, matched: null });
    expect(snapEdgeValue(-2.35, candidates, SNAP_EDGE_TOL_M).matched).toBe(candidates[0]);
    expect(snapEdgeValue(-0.05, candidates).matched.id).toBe(GARDEN_TARGET_ID);
    expect(snapEdgeValue(1, undefined).matched).toBeNull();
  });

  test("多个候选取 |Δ| 最小者", () => {
    const dense = [
      { value: 1.7, id: "a", edge: "max", span: [0, 1] },
      { value: 1.8, id: "b", edge: "max", span: [0, 1] }
    ];
    expect(snapEdgeValue(1.74, dense).matched.id).toBe("a");
    expect(snapEdgeValue(1.76, dense).matched.id).toBe("b");
  });
});

describe("snapMoveRect / snapMoveCircle / snapPoint", () => {
  const bedEast = { xs: [{ value: -2.2, id: "bed", kind: "area", edge: "max", span: [-1.5, 0.4] }], zs: [] };

  test("无候选时西北角吸 0.1 网格再回推中心：(−5.63, −1.52) → (−5.6, −1.5) → 中心 (−3.9, −0.55)", () => {
    const result = snapMoveRect({ halfSize: { w: 1.7, d: 0.95 }, center: { x: -3.93, z: -0.57 }, targets: { xs: [], zs: [] } });
    expect(result).toEqual({ x: -3.9, z: -0.55, guides: [] });
  });

  test("候选边 0.12m 内优先于网格并给出引导线（matched id / 垂直范围外延 0.3m）；每轴最多一条", () => {
    // 平台 2.25 × 1.8：西边距花床东边（−2.2）0.12m → 中心 x = −2.2 + 1.125 + 0.12 = −0.955 → 吸到 −1.075
    const result = snapMoveRect({ halfSize: { w: 1.125, d: 0.9 }, center: { x: -0.955, z: 3.03 }, targets: bedEast });
    expect(result).toEqual({
      x: -1.075,
      z: 3,
      guides: [{ axis: "x", value: -2.2, from: -1.8, to: 4.2, id: "bed", edge: "max" }]
    });
  });

  test("0.16m 外不吸边，回到网格（西边 −2.04 → −2.0 → 中心 −0.875）", () => {
    const result = snapMoveRect({ halfSize: { w: 1.125, d: 0.9 }, center: { x: -0.915, z: 3.03 }, targets: bedEast });
    expect(result).toEqual({ x: -0.875, z: 3, guides: [] });
  });

  test("grid / edges 都关时原样返回；只开 edges 时未命中也不动", () => {
    const center = { x: -0.955, z: 3.03 };
    expect(snapMoveRect({ halfSize: { w: 1.125, d: 0.9 }, center, targets: bedEast, grid: false, edges: false })).toEqual({ x: -0.955, z: 3.03, guides: [] });
    expect(snapMoveRect({ halfSize: { w: 1.125, d: 0.9 }, center, targets: bedEast, grid: false, edges: true }).z).toBe(3.03);
  });

  test("多边形用不对称的 extent：北边（minDz）吸网格", () => {
    const extent = { minDx: -0.95, maxDx: 0.95, minDz: -1.15, maxDz: 1.15 };
    const result = snapMoveRect({ extent, center: { x: 0.02, z: 0.67 }, targets: { xs: [], zs: [] } });
    // 西北角 (−0.93, −0.48) → (−0.9, −0.5) → 中心 (0.05, 0.65)
    expect(result).toEqual({ x: 0.05, z: 0.65, guides: [] });
  });

  test("圆吸中心：中心线对候选吸附并出引导线，否则中心吸网格", () => {
    const targets = { xs: [{ value: 0, id: "tree", kind: "structure", edge: "center", span: [-3.45, -0.55] }], zs: [] };
    expect(snapMoveCircle({ radius: 0.72, center: { x: 0.08, z: -2.03 }, targets })).toEqual({
      x: 0,
      z: -2,
      guides: [{ axis: "x", value: 0, from: -3.75, to: -0.25, id: "tree", edge: "center" }]
    });
    expect(snapMoveCircle({ radius: 0.72, center: { x: 0.3, z: -2.03 }, targets })).toEqual({ x: 0.3, z: -2, guides: [] });
  });

  test("snapPoint：中心吸 0.1（−0.04 → 0，不出 −0）并保留其余字段", () => {
    expect(snapPoint({ x: 1.26, z: -0.04, y: 0.09 })).toEqual({ x: 1.3, z: 0, y: 0.09 });
    expect(Object.is(snapPoint({ x: -0.04, z: 0 }).x, -0)).toBe(false);
    expect(snapPoint({ x: 1.26, z: 0.24 }, 0.5)).toEqual({ x: 1.5, z: 0 });
  });
});

describe("snapAngle / effectiveSnap", () => {
  test("snapAngle(97) = 90，负角与 ≥ 360 归一到 [0, 360)", () => {
    expect(snapAngle(97)).toBe(90);
    expect(snapAngle(-7)).toBe(0);
    expect(snapAngle(356)).toBe(0);
    expect(snapAngle(352)).toBe(345);
    expect(snapAngle(-352)).toBe(15);
    expect(snapAngle(187)).toBe(180);
    expect(snapAngle(97.5, 5)).toBe(100);
    expect(snapAngle(Number.NaN)).toBeNaN();
  });

  test("effectiveSnap：偏好 XOR Alt；缺省偏好视为开", () => {
    expect(effectiveSnap({ enabled: true }, {})).toEqual({ grid: true, edges: true });
    expect(effectiveSnap({ enabled: true }, { alt: true })).toEqual({ grid: false, edges: false });
    expect(effectiveSnap({ enabled: false }, {})).toEqual({ grid: false, edges: false });
    expect(effectiveSnap({ enabled: false }, { alt: true })).toEqual({ grid: true, edges: true });
    expect(effectiveSnap(undefined, undefined)).toEqual({ grid: true, edges: true });
    expect(effectiveSnap({ enabled: true }, { altKey: true })).toEqual({ grid: false, edges: false });
    expect(effectiveSnap({ enabled: true }, { shift: true })).toEqual({ grid: true, edges: true });
  });
});

describe("createSnapper（useDragTool 的 snapper 接缝）", () => {
  function make({ view = "orbit", prefs, template: current = template } = {}) {
    return createSnapper({
      templateRef: { current },
      stateRef: { current: null },
      viewRef: { current: view },
      getPrefs: prefs
    });
  }
  const landingTarget = { kind: "structure", id: "stair-landing" };

  test("移动模板项：吸边 + 引导线写入 interactionStore，同样的引导线不重复 setState，end() 清空", () => {
    const snapper = make({ prefs: () => ({ enabled: true }) });
    const listener = vi.fn();
    const unsubscribe = interactionStore.subscribe(listener);
    // 平台中心 (0.02, 2.75)：中心线吸 x = 0（Δ 0.02），北边 1.85 吸「中央台阶与平台」南边 1.8（Δ 0.05，优于种植带南边 1.7）
    expect(snapper.move(landingTarget, { x: 0.02, z: 2.75, y: 0.5 })).toEqual({ x: 0, z: 2.7, y: 0.5 });
    const guides = selectGuides(interactionStore.getState());
    expect(guides.map((guide) => [guide.axis, guide.value])).toEqual([
      ["x", 0],
      ["z", 1.8]
    ]);
    expect(guides[1]).toMatchObject({ id: "stair-path", edge: "max" });
    expect(listener).toHaveBeenCalledTimes(1);

    snapper.move(landingTarget, { x: 0.02, z: 2.75, y: 0.5 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(selectGuides(interactionStore.getState())).toBe(guides);

    snapper.end();
    expect(interactionStore.getState().guides).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);
    snapper.end();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  test("缺省偏好读 interactionStore.snap（默认开）；Alt 临时反转：开着时 Alt 关掉并原样返回，关着时 Alt 打开", () => {
    const point = { x: 0.02, z: 2.75, y: 0 };
    const fromStore = make();
    expect(fromStore.move(landingTarget, point)).toEqual({ x: 0, z: 2.7, y: 0 });
    expect(selectGuides(interactionStore.getState())).toHaveLength(2);
    expect(fromStore.move(landingTarget, point, { alt: true })).toBe(point);
    expect(selectGuides(interactionStore.getState())).toEqual([]);

    const off = make({ prefs: () => ({ enabled: false }) });
    expect(off.move(landingTarget, point)).toBe(point);
    expect(off.move(landingTarget, point, { alt: true })).toEqual({ x: 0, z: 2.7, y: 0 });
    expect(off.move(landingTarget, point, { alt: true, shift: true })).toEqual({ x: 0, z: 2.7, y: 0 });
  });

  test("旋转 37° 的结构只吸中心到网格、不出引导线；圆形禁植区吸中心线（李子树中心）", () => {
    // 长凳放在东南角草坪上（包围盒 x 3.05..4.95、z 2.7..4.3），不干扰下面圆形禁植区的候选
    const rotated = {
      ...template,
      structures: [...template.structures, { id: "bench", kind: "platform", x: 4, z: 3.5, width: 2, depth: 0.5, rotationDeg: 37 }]
    };
    const snapper = make({ template: rotated, prefs: () => ({ enabled: true }) });
    // 中心 (2.04, 2.96) 离长凳自身的边很近，但旋转结构不吸边：只把中心吸到网格
    expect(snapper.move({ kind: "structure", id: "bench" }, { x: 2.04, z: 2.96, y: 0 })).toEqual({ x: 2, z: 3, y: 0 });
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    // 旋转结构的包围盒仍是别人的候选：平台西边 3.02 吸长凳包围盒西边 3.05（Δ 0.03）
    const benchWest = itemAabb("structure", rotated.structures.find((structure) => structure.id === "bench")).minX;
    expect(benchWest).toBeCloseTo(3.05, 2);
    expect(snapper.move(landingTarget, { x: 3.02 + 1.125, z: 3.03, y: 0 }).x).toBeCloseTo(benchWest + 1.125, 6);
    expect(selectGuides(interactionStore.getState())[0]).toMatchObject({ axis: "x", id: "bench", edge: "min" });
    expect(snapper.move({ kind: "exclusion", id: "plum-root-zone" }, { x: 0.08, z: -2.03, y: 0 })).toEqual({ x: 0, z: -2, y: 0 });
    const guides = selectGuides(interactionStore.getState());
    expect(guides.map((guide) => [guide.axis, guide.value])).toEqual([
      ["x", 0],
      ["z", -2]
    ]);
    expect(guides[1].id).toBe("plum-tree");
  });

  test("植株：环绕模式不吸（原样返回），平面模式中心吸 0.1 网格，不出引导线；未知项原样返回", () => {
    const point = { x: -1.234, z: 0.56, y: 0.09 };
    expect(make({ view: "orbit" }).move({ kind: "plant", id: "rose", index: 0, scope: "single" }, point)).toBe(point);
    expect(make({ view: "front" }).move({ kind: "plant", id: "rose", index: 0, scope: "single" }, point)).toBe(point);
    expect(make({ view: "top" }).move({ kind: "plant", id: "rose", index: null, scope: "cluster" }, point)).toEqual({ x: -1.2, z: 0.6, y: 0.09 });
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    expect(make().move({ kind: "surface", id: "not-yet" }, point)).toBe(point);
    expect(make().move(null, point)).toBe(point);
  });

  test("surface 目标（合并前经兜底查找）按多边形包围盒吸附：中心线吸 x = 0，北边吸李子树南缘 −0.55", () => {
    const withSurfaces = { ...template, exclusionAreas: [], surfaces: [stairPath] };
    const snapper = make({ template: withSurfaces, prefs: () => ({ enabled: true }) });
    // 锚点 (0.02, 0.67)：中心线离 x = 0 只有 0.02；北边 0.67 − 1.15 = −0.48 离李子树包围盒南缘 −0.55 有 0.07，
    // 优于中心线 0.67 → 种植带北缘 0.6（同样 0.07，但北边先比较）与南边 1.82 → 1.7（0.12）
    expect(snapper.move({ kind: "surface", id: "stair-path" }, { x: 0.02, z: 0.67, y: 0 })).toEqual({ x: 0, z: 0.6, y: 0 });
    expect(selectGuides(interactionStore.getState()).map((guide) => [guide.axis, guide.value])).toEqual([
      ["x", 0],
      ["z", -0.55]
    ]);
    // 没有候选时才回到网格：把小径挪到东南角空地，西北角 (3.07, 2.52) → (3.1, 2.5) → 锚点 (4.05, 3.65)
    const lonely = { ...withSurfaces, structures: withSurfaces.structures.filter((structure) => structure.id !== "stair-landing") };
    const alone = make({ template: lonely, prefs: () => ({ enabled: true }) });
    expect(alone.move({ kind: "surface", id: "stair-path" }, { x: 4.02, z: 3.67, y: 0 })).toEqual({ x: 4.05, z: 3.65, y: 0 });
    expect(selectGuides(interactionStore.getState())).toEqual([]);
  });

  test("edge / size / angle：运动边吸候选边（引导线）或网格，尺寸吸 0.1，角度吸 15°，Alt 反转", () => {
    const snapper = make({ prefs: () => ({ enabled: true }) });
    const handle = { kind: "handle", itemKind: "structure", id: "stair-landing", handle: "n" };
    expect(snapper.edge(handle, "z", 1.74)).toBe(1.7);
    expect(selectGuides(interactionStore.getState())).toEqual([
      expect.objectContaining({ axis: "z", value: 1.7, id: "retaining-wall-bed", edge: "max" })
    ]);
    expect(snapper.edge(handle, "z", 2.53)).toBe(2.5);
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    expect(snapper.edge(handle, "x", -1.11)).toBe(-1.1);
    expect(snapper.edge(handle, "z", 1.74, { alt: true })).toBe(1.74);
    expect(snapper.edge(handle, "z", Number.NaN)).toBeNaN();

    expect(snapper.size(1.234)).toBe(1.2);
    expect(snapper.size(1.25)).toBe(1.3);
    expect(snapper.size(1.234, { alt: true })).toBe(1.234);
    expect(snapper.angle(97)).toBe(90);
    expect(snapper.angle(-7)).toBe(0);
    expect(snapper.angle(97, { alt: true })).toBe(97);
  });

  test("角手柄一帧内先后吸 x / z：一轴未命中不清另一轴的引导线（每轴各一条），end() 全清", () => {
    const snapper = make({ prefs: () => ({ enabled: true }) });
    const corner = { kind: "handle", itemKind: "area", id: "sunny-west-bed", handle: "ne" };
    // 东边 −1.11 吸台阶下石板平台西边 −1.125；北边 −0.8 附近没有候选 → 网格，但 x 的引导线要留着
    expect(snapper.edge(corner, "x", -1.11)).toBe(-1.125);
    expect(snapper.edge(corner, "z", -0.8)).toBe(-0.8);
    expect(selectGuides(interactionStore.getState())).toEqual([expect.objectContaining({ axis: "x", value: -1.125, id: "stair-landing", edge: "min" })]);
    // z 也命中（李子树根系保护区南缘 −1.28）→ 两条；x 再未命中只清 x
    expect(snapper.edge(corner, "z", -1.3)).toBe(-1.28);
    expect(selectGuides(interactionStore.getState()).map((guide) => [guide.axis, guide.value, guide.id])).toEqual([
      ["x", -1.125, "stair-landing"],
      ["z", -1.28, "plum-root-zone"]
    ]);
    expect(snapper.edge(corner, "x", 2)).toBe(2);
    expect(selectGuides(interactionStore.getState()).map((guide) => [guide.axis, guide.value])).toEqual([["z", -1.28]]);
    // Alt 只清该轴
    expect(snapper.edge(corner, "z", -1.3, { alt: true })).toBe(-1.3);
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    expect(snapper.edge(corner, "x", -1.11)).toBe(-1.125);
    snapper.end();
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    // 下一次移动手势从零开始：不带上一手势的手柄引导线
    expect(snapper.edge(corner, "x", -1.11)).toBe(-1.125);
    snapper.move({ kind: "structure", id: "stair-landing" }, { x: 4.02, z: 3.67, y: 0 });
    expect(selectGuides(interactionStore.getState()).some((guide) => guide.id === "stair-landing")).toBe(false);
  });

  test("旋转结构的手柄只吸网格，不吸其他项的边", () => {
    const rotated = {
      ...template,
      structures: [...template.structures, { id: "bench", kind: "platform", x: 0, z: 1.2, width: 2, depth: 0.5, rotationDeg: 37 }]
    };
    const snapper = make({ template: rotated, prefs: () => ({ enabled: true }) });
    expect(snapper.edge({ kind: "handle", itemKind: "structure", id: "bench", handle: "e" }, "z", 1.74)).toBe(1.7);
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    expect(snapper.edge({ kind: "handle", itemKind: "structure", id: "bench", handle: "e" }, "z", 1.76)).toBe(1.8);
  });

  test("SNAP_GRID_M 是 0.1（与卡片数字输入的 0.05 步进无关）", () => {
    expect(SNAP_GRID_M).toBe(0.1);
    expect(SNAP_EDGE_TOL_M).toBe(0.15);
  });
});

describe("createSnapper：多边形顶点目标", () => {
  test("顶点按半径 0 的圆吸：0.15m 内吸其他项的边 / 中心线并出引导线，否则吸 0.1 网格；Alt 反转时原样返回", () => {
    const snapper = createSnapper({ templateRef: { current: template }, viewRef: { current: "orbit" } });
    const vertex = { kind: "vertex", areaKind: "surface", id: "stair-path", index: 0 };
    // 西侧向阳花床 x −5.6..−2.2、z −1.5..0.4：西北角附近的顶点吸到它的西边与南边
    const corner = snapper.move(vertex, { x: -5.63, z: 0.43, y: 0 }, { alt: false });
    expect(corner).toEqual({ x: -5.6, z: 0.4, y: 0 });
    const guides = selectGuides(interactionStore.getState());
    expect(guides.map((guide) => [guide.axis, guide.value, guide.id])).toEqual([
      ["x", -5.6, "sunny-west-bed"],
      ["z", 0.4, "sunny-west-bed"]
    ]);
    // 远离所有候选：吸网格、无引导线
    expect(snapper.move(vertex, { x: 3.04, z: 3.42 }, { alt: false })).toEqual({ x: 3, z: 3.4 });
    expect(selectGuides(interactionStore.getState())).toEqual([]);
    // Alt 临时关闭：原样返回同一个对象
    const raw = { x: -5.63, z: 0.43 };
    expect(snapper.move(vertex, raw, { alt: true })).toBe(raw);
    snapper.end();
    expect(selectGuides(interactionStore.getState())).toEqual([]);
  });
});
