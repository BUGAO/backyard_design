import { describe, expect, test } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "./fixtures.js";
import {
  BED_SLAB_HEIGHT,
  EXCLUSION_Y,
  MAX_POLYGON_POINTS,
  MIN_POLYGON_AREA_M2,
  MIN_POLYGON_POINTS,
  POLYGON_DEFAULT_SIZES,
  SURFACE_DEFAULT_SIZES,
  SURFACE_KINDS,
  SURFACE_Y,
  VERTEX_SNAP_M,
  areaContains,
  areaFootprint,
  areaPoints,
  areaTopY,
  circlePolygonPoints,
  clampPolygonPoints,
  defaultPolygonPoints,
  defaultPolygonSize,
  edgeMidpoints,
  findTemplateItem,
  insertPolygonPoint,
  isPolygon,
  isSimplePolygon,
  isSimplePolyline,
  nearestVertex,
  nextTemplateDropPoint,
  normalizePolygonArea,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  polygonCentroid,
  polygonProblem,
  rectPolygonPoints,
  relativePoints,
  removePolygonPoint,
  shapePoints2D,
  snapPoint,
  surfaceYAt,
  templateBounds,
  withNormalizedState
} from "./geometry.js";
import { SURFACE_KIND_LABELS, SURFACE_OPTIONS, surfaceKindLabel } from "./labels.js";

// 多边形几何：与 Go 侧 spatial.PointInPolygon / PolygonArea / IsSimplePolygon 共用同一组夹具。

const presetTemplate = createBuiltinTemplate();
const customTemplate = { id: "custom-1", widthM: 8, depthM: 6, plantableAreas: [], exclusionAreas: [] };

const square = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// U 形（凹多边形）：外框 4×3 减去缺口 x∈[1,3], z∈[1,3]，面积 12 − 4 = 8
const uShape = [[0, 0], [4, 0], [4, 3], [3, 3], [3, 1], [1, 1], [1, 3], [0, 3]];
// L 形：面积 3，质心 (5/6, 5/6)
const lShape = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
const bowTie = [[0, 0], [2, 2], [2, 0], [0, 2]];

describe("pointInPolygon（与 Go 同构）", () => {
  test("正方形：内点 / 边上 / 顶点为 true，边外 1e-4 为 false", () => {
    expect(pointInPolygon(square, 0, 0)).toBe(true);
    expect(pointInPolygon(square, 1, 0)).toBe(true);
    expect(pointInPolygon(square, 0, -1)).toBe(true);
    expect(pointInPolygon(square, 1, 1)).toBe(true);
    expect(pointInPolygon(square, 1.0001, 0)).toBe(false);
    expect(pointInPolygon(square, 2, 2)).toBe(false);
  });

  test("凹 U 形：缺口 false、臂内 / 底部 true、缺口边界 true", () => {
    expect(pointInPolygon(uShape, 2, 2)).toBe(false);
    expect(pointInPolygon(uShape, 0.5, 2)).toBe(true);
    expect(pointInPolygon(uShape, 3.5, 2.5)).toBe(true);
    expect(pointInPolygon(uShape, 2, 0.5)).toBe(true);
    expect(pointInPolygon(uShape, 1, 2)).toBe(true);
    expect(pointInPolygon(uShape, 5, 1)).toBe(false);
  });

  test("少于 3 点永远 false", () => {
    expect(pointInPolygon([[0, 0], [1, 1]], 0.5, 0.5)).toBe(false);
    expect(pointInPolygon([], 0, 0)).toBe(false);
  });
});

describe("面积 / 质心 / 包围盒 / 简单性", () => {
  test("polygonArea：U 形 = 8、正方形 = 4、退化 = 0", () => {
    expect(polygonArea(uShape)).toBeCloseTo(8);
    expect(polygonArea(square)).toBeCloseTo(4);
    expect(polygonArea([[0, 0], [1, 1]])).toBe(0);
  });

  test("polygonCentroid：正方形取中心、L 形取面积加权质心、共线点退化为顶点均值", () => {
    expect(polygonCentroid([[0, 0], [2, 0], [2, 2], [0, 2]])).toEqual([1, 1]);
    const [cx, cz] = polygonCentroid(lShape);
    expect(cx).toBeCloseTo(5 / 6);
    expect(cz).toBeCloseTo(5 / 6);
    expect(polygonCentroid([[0, 0], [1, 0], [2, 0]])).toEqual([1, 0]);
    expect(polygonCentroid([])).toEqual([0, 0]);
  });

  test("polygonBounds", () => {
    expect(polygonBounds(lShape)).toEqual({ minX: 0, minZ: 0, maxX: 2, maxZ: 2 });
    expect(polygonBounds(square)).toEqual({ minX: -1, minZ: -1, maxX: 1, maxZ: 1 });
    expect(polygonBounds([])).toEqual({ minX: 0, minZ: 0, maxX: 0, maxZ: 0 });
  });

  test("isSimplePolygon：凸 / 凹多边形 true，蝴蝶结 false，零长边 false，少于 3 点 false", () => {
    expect(isSimplePolygon(square)).toBe(true);
    expect(isSimplePolygon(uShape)).toBe(true);
    expect(isSimplePolygon(bowTie)).toBe(false);
    expect(isSimplePolygon([[0, 0], [1, 0], [1, 0], [0, 1]])).toBe(false);
    expect(isSimplePolygon([[0, 0], [1, 0]])).toBe(false);
  });

  test("polygonProblem：合法返回 null；点数 / 自交 / 面积 / 坐标问题各给中文原因（与 Go 校验同规则）", () => {
    expect(polygonProblem(square)).toBeNull();
    expect(polygonProblem(uShape)).toBeNull();
    expect(polygonProblem([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }])).toBeNull();
    expect(polygonProblem([[0, 0], [1, 1]])).toMatch(/至少需要 3 个顶点/);
    expect(polygonProblem(circlePolygonPoints(1, MAX_POLYGON_POINTS + 1))).toMatch(/最多 64 个顶点/);
    expect(polygonProblem(bowTie)).toMatch(/边不能相交/);
    expect(polygonProblem([[0, 0], [0.05, 0], [0.05, 0.05]])).toMatch(/面积太小/);
    expect(polygonProblem([[0, 0], [Number.NaN, 0], [1, 1]])).toMatch(/坐标无效/);
    expect(polygonProblem(null)).toMatch(/至少需要/);
    expect(MIN_POLYGON_AREA_M2).toBe(0.01);
  });

  test("isSimplePolyline：绘制中新边不得碰到既有非相邻边；闭合边只与首尾边相邻；重复末点拒绝", () => {
    const chain = [[0, 0], [2, 0], [2, 2]];
    expect(isSimplePolyline(chain, [0, 2])).toBe(true);
    expect(isSimplePolyline(chain, { x: 1, z: -1 })).toBe(false);
    expect(isSimplePolyline(chain, [2, 0])).toBe(false);
    expect(isSimplePolyline(chain, [2, 2])).toBe(false);
    expect(isSimplePolyline([[0, 0], [2, 2], [2, 0]], [0, 2])).toBe(false);
    expect(isSimplePolyline([[0, 0], [2, 0], [2, 2], [0, 2]], [0, 0])).toBe(true);
    expect(isSimplePolyline([], [1, 1])).toBe(true);
  });
});

describe("轮廓生成与编辑", () => {
  test("rectPolygonPoints / circlePolygonPoints", () => {
    expect(rectPolygonPoints(2, 1)).toEqual([[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]);
    const circle = circlePolygonPoints(1, 16);
    expect(circle).toHaveLength(16);
    expect(circle[0][0]).toBeCloseTo(1);
    expect(circle[0][1]).toBeCloseTo(0);
    expect(circle[4][0]).toBeCloseTo(0);
    expect(circle[4][1]).toBeCloseTo(1);
    for (const [x, z] of circle) expect(Math.hypot(x, z)).toBeCloseTo(1);
    expect(circlePolygonPoints(2)).toHaveLength(16);
  });

  test("areaPoints：多边形 = 锚点 + 偏移；矩形 4 角；圆 32 段；relativePoints 反向", () => {
    const polygon = { shape: "polygon", x: 10, z: 5, points: square };
    expect(areaPoints(polygon)).toEqual([[9, 4], [11, 4], [11, 6], [9, 6]]);
    expect(areaPoints({ shape: "rectangle", x: 1, z: 1, width: 2, depth: 2 })).toEqual([[0, 0], [2, 0], [2, 2], [0, 2]]);
    const circle = areaPoints({ shape: "circle", x: 1, z: -1, radius: 0.5 });
    expect(circle).toHaveLength(32);
    for (const [x, z] of circle) expect(Math.hypot(x - 1, z + 1)).toBeCloseTo(0.5);
    expect(relativePoints([[2, 1], [4, 3]], 3, 2)).toEqual([[-1, -1], [1, 1]]);
    expect(areaPoints(null)).toEqual([]);
  });

  test("isPolygon 只认 shape=polygon 且 ≥3 点", () => {
    expect(isPolygon({ shape: "polygon", points: square })).toBe(true);
    expect(isPolygon({ shape: "polygon", points: [[0, 0], [1, 1]] })).toBe(false);
    expect(isPolygon({ shape: "rectangle", width: 1, depth: 1 })).toBe(false);
    expect(isPolygon(null)).toBe(false);
    expect(MIN_POLYGON_POINTS).toBe(3);
    expect(MAX_POLYGON_POINTS).toBe(64);
  });

  test("insertPolygonPoint：按索引插入（越界夹到两端，接受 {x,z}），64 点封顶返回原数组", () => {
    const triangle = [[0, 0], [1, 0], [1, 1]];
    expect(insertPolygonPoint(triangle, 1, [0.5, 0])).toEqual([[0, 0], [0.5, 0], [1, 0], [1, 1]]);
    expect(insertPolygonPoint(triangle, 99, { x: 0, z: 1 })).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
    expect(insertPolygonPoint(triangle, -5, [9, 9])[0]).toEqual([9, 9]);
    const full = circlePolygonPoints(1, MAX_POLYGON_POINTS);
    expect(insertPolygonPoint(full, 1, [0, 0])).toBe(full);
  });

  test("removePolygonPoint：三角形不能再删（原引用），非法索引原引用", () => {
    const triangle = [[0, 0], [1, 0], [1, 1]];
    expect(removePolygonPoint(triangle, 0)).toBe(triangle);
    expect(removePolygonPoint(square, 1)).toEqual([[-1, -1], [1, 1], [-1, 1]]);
    expect(removePolygonPoint(square, -1)).toBe(square);
    expect(removePolygonPoint(square, 4)).toBe(square);
  });

  test("edgeMidpoints / nearestVertex", () => {
    expect(edgeMidpoints([[0, 0], [2, 0], [2, 2], [0, 2]])).toEqual([[1, 0], [2, 1], [1, 2], [0, 1]]);
    const nearest = nearestVertex([[0, 0], [2, 0], [2, 2], [0, 2]], 1.9, 0.2);
    expect(nearest.index).toBe(1);
    expect(nearest.distance).toBeCloseTo(Math.hypot(0.1, 0.2));
    expect(nearestVertex([[0, 0], [2, 0]], 1.9, 0.2, 0.1)).toBeNull();
    expect(nearestVertex([], 0, 0)).toBeNull();
  });

  test("snapPoint 吸 0.1m 网格（-0.04 → 0，不是 -0）", () => {
    expect(VERTEX_SNAP_M).toBe(0.1);
    const snapped = snapPoint(1.26, -0.04);
    expect(snapped).toEqual([1.3, 0]);
    expect(Object.is(snapped[1], 0)).toBe(true);
    expect(snapPoint(0.123, 0.456, 0.05)).toEqual([0.1, 0.45]);
  });

  test("shapePoints2D：THREE.Shape 的 2D 坐标是 (x, −z)", () => {
    expect(shapePoints2D([[1, 2]])).toEqual([[1, -2]]);
    expect(shapePoints2D([[0, -0.5], { x: -1, z: 1 }])).toEqual([[0, 0.5], [-1, -1]]);
  });

  test("normalizePolygonArea：锚点归为质心、偏移取整 0.01、删除 width/depth/radius，且幂等", () => {
    const area = { id: "bed-1", name: "床", shape: "rectangle", x: 0, z: 0, width: 2, depth: 1, zoneId: "bed-1" };
    const normalized = normalizePolygonArea(area, [[2, 1], [4, 1], [4, 3], [2, 3]]);
    expect(normalized).toEqual({ id: "bed-1", name: "床", zoneId: "bed-1", shape: "polygon", x: 3, z: 2, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]] });
    expect(normalized).not.toHaveProperty("width");
    expect(normalized).not.toHaveProperty("radius");
    expect(normalizePolygonArea(normalized, areaPoints(normalized))).toEqual(normalized);
    // 非对称多边形：锚点是面积质心而不是顶点均值
    const l = normalizePolygonArea({ id: "l" }, lShape);
    expect(l.x).toBeCloseTo(0.83);
    expect(l.z).toBeCloseTo(0.83);
    expect(areaContains(l, 0.5, 0.5)).toBe(true);
    expect(areaContains(l, 1.5, 1.5)).toBe(false);
  });

  test("clampPolygonPoints：顶点夹到花园边界 +0.2m，0.01 取整", () => {
    const bounds = templateBounds(customTemplate);
    expect(clampPolygonPoints(customTemplate, [[10, -10], [1.234, 0]])).toEqual([[bounds.maxX + 0.2, bounds.minZ - 0.2], [1.23, 0]]);
    expect(clampPolygonPoints(customTemplate, [{ x: 0.005, z: -99 }])).toEqual([[0.01, bounds.minZ - 0.2]]);
  });
});

describe("区域判定与标高", () => {
  test("areaContains 三种形状边界包含；surfaceYAt 在多边形床内抬到板面、缺口处不抬", () => {
    const lBed = { id: "l-bed", shape: "polygon", x: 0, z: 0, points: lShape };
    expect(areaContains(lBed, 0.5, 0.5)).toBe(true);
    expect(areaContains(lBed, 1.5, 1.5)).toBe(false);
    expect(areaContains({ shape: "circle", x: 1, z: 1, radius: 0.5 }, 1.5, 1)).toBe(true);
    expect(areaContains({ shape: "rectangle", x: 0, z: 0, width: 2, depth: 1 }, 1, 0.5)).toBe(true);
    expect(areaContains({ shape: "rectangle", x: 0, z: 0, width: 2, depth: 1 }, 1.01, 0)).toBe(false);
    expect(areaContains(null, 0, 0)).toBe(false);

    const template = { ...customTemplate, plantableAreas: [lBed] };
    expect(surfaceYAt(template, 0.5, 0.5)).toBeCloseTo(BED_SLAB_HEIGHT);
    expect(surfaceYAt(template, 1.5, 1.5)).toBe(0);
    expect(surfaceYAt(template, -1, -1)).toBe(0);
    // 台地上的多边形床：标高 + 板厚
    const terrace = presetTemplate.terraces[0];
    const onTerrace = { ...presetTemplate, plantableAreas: [{ id: "poly", shape: "polygon", x: 3, z: -1.5, points: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] }] };
    expect(surfaceYAt(onTerrace, 3, -1.5)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(surfaceYAt(onTerrace, 3, -0.3)).toBeCloseTo(terrace.elevation);
  });

  test("areaFootprint：矩形原样、圆取直径、多边形取包围盒", () => {
    expect(areaFootprint({ shape: "rectangle", x: 1, z: 2, width: 3, depth: 1 })).toEqual({ x: 1, z: 2, width: 3, depth: 1 });
    expect(areaFootprint({ shape: "circle", x: 1, z: 2, radius: 0.5 })).toEqual({ x: 1, z: 2, width: 1, depth: 1 });
    expect(areaFootprint({ shape: "polygon", x: 1, z: 1, points: lShape })).toEqual({ x: 2, z: 2, width: 2, depth: 2 });
    expect(areaFootprint(null)).toEqual({ x: 0, z: 0, width: 0, depth: 0 });
  });

  test("areaTopY：床 = 地面 + 板厚，表面 + SURFACE_Y，禁植区 + EXCLUSION_Y，跟随锚点处的台地标高", () => {
    const terrace = presetTemplate.terraces[0];
    const path = findTemplateItem(presetTemplate, "surface", "stair-path");
    expect(areaTopY(presetTemplate, "surface", path)).toBeCloseTo(SURFACE_Y);
    const upper = { x: 0, z: -2 };
    expect(areaTopY(presetTemplate, "area", upper)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT);
    expect(areaTopY(presetTemplate, "exclusion", upper)).toBeCloseTo(terrace.elevation + EXCLUSION_Y);
    expect(areaTopY(presetTemplate, "surface", upper)).toBeCloseTo(terrace.elevation + SURFACE_Y);
    expect(areaTopY(presetTemplate, "other", upper)).toBeCloseTo(terrace.elevation);
    expect(SURFACE_Y).toBeGreaterThan(0.02);
    expect(EXCLUSION_Y).toBeGreaterThan(SURFACE_Y);
  });

  test("findTemplateItem 认识 surface；nextTemplateDropPoint 把表面锚点视为占位", () => {
    expect(findTemplateItem(presetTemplate, "surface", "stair-path")?.surface).toBe("path");
    expect(findTemplateItem(presetTemplate, "surface", "nope")).toBeFalsy();
    expect(findTemplateItem(presetTemplate, "bogus", "stair-path")).toBeNull();
    expect(findTemplateItem(null, "surface", "stair-path")).toBeNull();

    const footprint = { width: 2, depth: 2 };
    expect(nextTemplateDropPoint(customTemplate, { x: 0, z: 0 }, footprint)).toEqual({ x: 0, z: 0 });
    const withSurface = { ...customTemplate, surfaces: [{ id: "s", shape: "rectangle", x: 0, z: 0, width: 2, depth: 2, surface: "lawn" }] };
    const point = nextTemplateDropPoint(withSurface, { x: 0, z: 0 }, footprint);
    expect(Math.hypot(point.x, point.z)).toBeGreaterThanOrEqual(1 - 1e-6);
  });
});

describe("默认多边形（无画布时的兜底）", () => {
  test("defaultPolygonSize：表面按种类，床 / 禁植区按默认体量", () => {
    expect(defaultPolygonSize({ areaKind: "surface", surface: "deck" })).toEqual(SURFACE_DEFAULT_SIZES.deck);
    expect(defaultPolygonSize({ areaKind: "surface", surface: "unknown" })).toEqual(SURFACE_DEFAULT_SIZES.path);
    expect(defaultPolygonSize({ areaKind: "exclusion" })).toEqual(POLYGON_DEFAULT_SIZES.exclusion);
    expect(defaultPolygonSize({ areaKind: "area" })).toEqual(POLYGON_DEFAULT_SIZES.area);
    expect(defaultPolygonSize(undefined)).toEqual(POLYGON_DEFAULT_SIZES.area);
    expect(Object.keys(SURFACE_DEFAULT_SIZES)).toEqual(SURFACE_KINDS);
  });

  test("有落点：默认体量的矩形围绕落点；表面按种类尺寸", () => {
    expect(defaultPolygonPoints(customTemplate, { areaKind: "area" }, { x: 1, z: 1 })).toEqual([[-0.2, 0.3], [2.2, 0.3], [2.2, 1.7], [-0.2, 1.7]]);
    expect(defaultPolygonPoints(customTemplate, { areaKind: "surface", surface: "path" }, { x: 0, z: 0 })).toEqual([[-1.5, -0.45], [1.5, -0.45], [1.5, 0.45], [-1.5, 0.45]]);
    expect(defaultPolygonPoints(customTemplate, { areaKind: "exclusion" }, { x: 0, z: 0 }, { width: 1, depth: 1 })).toEqual([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]);
  });

  test("无落点：围绕下一个空闲落点，全部顶点在花园（+0.2m）内", () => {
    const points = defaultPolygonPoints(presetTemplate, { areaKind: "area" });
    expect(points).toHaveLength(4);
    const bounds = templateBounds(presetTemplate);
    for (const [x, z] of points) {
      expect(x).toBeGreaterThanOrEqual(bounds.minX - 0.2);
      expect(x).toBeLessThanOrEqual(bounds.maxX + 0.2);
      expect(z).toBeGreaterThanOrEqual(bounds.minZ - 0.2);
      expect(z).toBeLessThanOrEqual(bounds.maxZ + 0.2);
    }
    expect(isSimplePolygon(points)).toBe(true);
    // 中心避开既有模板项锚点（含表面）
    const [cx, cz] = polygonCentroid(points);
    const occupied = [...presetTemplate.structures, ...presetTemplate.terraces, ...presetTemplate.plantableAreas, ...presetTemplate.exclusionAreas, ...presetTemplate.surfaces];
    for (const item of occupied) expect(Math.hypot(item.x - cx, item.z - cz)).toBeGreaterThanOrEqual(1.2 - 0.02);
  });
});

describe("内置模板：中央台阶是小径表面", () => {
  test("stair-path 从禁植区移到 surfaces，六边形是旧矩形（1.9×2.3）的子集，(0, 0.8) 仍在小径内", () => {
    const path = presetTemplate.surfaces.find((surface) => surface.id === "stair-path");
    expect(path).toMatchObject({ name: "中央台阶与平台", shape: "polygon", surface: "path", x: 0, z: 0.65 });
    expect(path.points).toEqual([[-0.95, -1.15], [0.95, -1.15], [0.95, 0.85], [0.75, 1.15], [-0.75, 1.15], [-0.95, 0.85]]);
    expect(presetTemplate.exclusionAreas.some((area) => area.id === "stair-path")).toBe(false);
    for (const [x, z] of areaPoints(path)) {
      expect(Math.abs(x)).toBeLessThanOrEqual(0.95);
      expect(z).toBeGreaterThanOrEqual(-0.5);
      expect(z).toBeLessThanOrEqual(1.8);
    }
    expect(areaContains(path, 0, 0.8)).toBe(true);
    expect(areaContains(path, 0.9, 1.7)).toBe(false);
    expect(isSimplePolygon(areaPoints(path))).toBe(true);
    expect(polygonArea(areaPoints(path))).toBeGreaterThan(0.01);
  });

  test("默认设计的每一株都在小径外（Go 侧「默认设计零硬警告」的前端镜像）", () => {
    const path = findTemplateItem(presetTemplate, "surface", "stair-path");
    const state = withNormalizedState(presetTemplate, createDefaultState());
    for (const plant of state.plants) {
      for (const specimen of plant.specimens) expect(areaContains(path, specimen.x, specimen.z)).toBe(false);
    }
  });
});

describe("表面标签", () => {
  test("SURFACE_KIND_LABELS 与 SURFACE_KINDS 键序一致；未知值原样返回", () => {
    expect(Object.keys(SURFACE_KIND_LABELS)).toEqual(SURFACE_KINDS);
    expect(SURFACE_OPTIONS[0]).toEqual(["path", "小径"]);
    expect(surfaceKindLabel("deck")).toBe("木平台");
    expect(surfaceKindLabel("gravel")).toBe("砾石");
    expect(surfaceKindLabel("mystery")).toBe("mystery");
  });
});
