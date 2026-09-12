import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { SURFACE_KINDS, SURFACE_Y } from "../geometry.js";
import { interactionStore, resetInteraction } from "../interaction/interactionStore.js";
import { DRAG_MOVE_THRESHOLD_PX, armPointerMissedGuard } from "../interaction/useDragTool.js";
import { DRAW_COLORS, drawPreviewColor, drawPreviewFillOpacity, drawPreviewGeometry, drawPreviewStroke } from "./DrawPreview.jsx";
import { isSoftwareRenderer, isSoftwareRendererName } from "./markers.jsx";
import { polygonHandleLayout } from "./PolygonHandles.jsx";
import { SURFACE_COLORS, SURFACE_TILE_METRES, resetSurfaceMaterials, surfaceColor, surfaceMaterialFor } from "./surfaceMaterials.js";
import { GROUND_COLORS } from "./ground.js";
import { AREA_CIRCLE_SEGMENTS, areaOutline, areaOutlineKey, isLawnMiss, selectedPolygonArea } from "./Terrain.jsx";

// 草坪底座的「点空」判定（r3f click 事件：delta = 按下到松开移动的像素，intersections 按距离排序、
// 只含挂了 handler 的对象；eventObject = 收到事件的对象）。

const lawn = { name: "lawn" };
const proxy = { name: "specimen-proxy" };
const click = (delta, intersections = [{ eventObject: lawn }]) => ({ delta, eventObject: lawn, intersections });

afterEach(async () => {
  resetInteraction();
  vi.restoreAllMocks();
  resetSurfaceMaterials();
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("isLawnMiss", () => {
  test("原地点击空白草坪清选中；平移 / 旋转（移动超过阈值）不清", () => {
    expect(isLawnMiss(click(0))).toBe(true);
    expect(isLawnMiss(click(DRAG_MOVE_THRESHOLD_PX))).toBe(true);
    expect(isLawnMiss(click(DRAG_MOVE_THRESHOLD_PX + 1))).toBe(false);
    expect(isLawnMiss(click(200))).toBe(false);
  });

  test("按在植株 / 床位上再松开（草坪不是最近命中）不清；没有 intersections 信息时按点空处理", () => {
    expect(isLawnMiss(click(0, [{ eventObject: proxy }, { eventObject: lawn }]))).toBe(false);
    expect(isLawnMiss({ delta: 0, eventObject: lawn })).toBe(true);
  });

  test("拖拽 / attach 进行中，以及刚拖完对象后紧随的 click 都不清", () => {
    interactionStore.setState({
      drag: { target: { kind: "plant", id: "rose", index: null, scope: "cluster" }, mode: "attach", offset: { dx: 0, dz: 0 }, grabHeight: 0, last: null, pointerId: null }
    });
    expect(isLawnMiss(click(0))).toBe(false);
    interactionStore.setState({ drag: null });
    expect(isLawnMiss(click(0))).toBe(true);

    armPointerMissedGuard();
    expect(isLawnMiss(click(0))).toBe(false);
    window.dispatchEvent(new Event("click", { bubbles: true }));
    expect(isLawnMiss(click(0))).toBe(true);
  });
});

describe("区域轮廓（Terrain 的 Shape 输入）", () => {
  const polygon = { id: "p", shape: "polygon", x: 1, z: 1, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]] };

  test("areaOutline：矩形 4 角、圆 48 段、多边形取 points 的副本", () => {
    expect(areaOutline({ shape: "rectangle", width: 2, depth: 1 })).toEqual([[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]);
    const circle = areaOutline({ shape: "circle", radius: 0.5 });
    expect(circle).toHaveLength(AREA_CIRCLE_SEGMENTS);
    for (const [x, z] of circle) expect(Math.hypot(x, z)).toBeCloseTo(0.5);
    const outline = areaOutline(polygon);
    expect(outline).toEqual(polygon.points);
    expect(outline).not.toBe(polygon.points);
    expect(areaOutline({ shape: "circle", radius: 1 }, 8)).toHaveLength(8);
  });

  test("areaOutlineKey 按值比较：克隆后的同一多边形同键，形状不同则键不同", () => {
    const clone = JSON.parse(JSON.stringify(polygon));
    expect(areaOutlineKey(clone)).toBe(areaOutlineKey(polygon));
    expect(areaOutlineKey({ ...polygon, points: [[-1, -1], [1, -1], [1, 2], [-1, 1]] })).not.toBe(areaOutlineKey(polygon));
    expect(areaOutlineKey({ shape: "rectangle", width: 2, depth: 1 })).not.toBe(areaOutlineKey({ shape: "rectangle", width: 2, depth: 1.5 }));
    expect(areaOutlineKey({ shape: "circle", radius: 1 })).not.toBe(areaOutlineKey({ shape: "rectangle", width: 2, depth: 2 }));
  });

  test("selectedPolygonArea：只对选中的多边形床 / 禁植区 / 表面返回；矩形与植物返回 null", () => {
    const template = createBuiltinTemplate();
    expect(selectedPolygonArea(template, { kind: "surface", id: "stair-path" })).toEqual({ kind: "surface", area: template.surfaces[0] });
    expect(selectedPolygonArea(template, { kind: "area", id: "retaining-wall-bed" })).toBeNull();
    expect(selectedPolygonArea(template, { kind: "plant", id: "rose" })).toBeNull();
    expect(selectedPolygonArea(template, { kind: "surface", id: "missing" })).toBeNull();
    expect(selectedPolygonArea(template, null)).toBeNull();
  });
});

describe("多边形描线的软渲染退化判定", () => {
  const fakeGl = (renderer) => ({
    getContext: () => ({
      getExtension: (name) => (name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 37446 } : null),
      getParameter: (param) => (param === 37446 ? renderer : "")
    })
  });

  test("按渲染器名判定：SwiftShader / llvmpipe 是软渲染，ANGLE Metal 不是", () => {
    expect(isSoftwareRendererName("Google SwiftShader")).toBe(true);
    expect(isSoftwareRendererName("Mesa/X.org llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRendererName("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toBe(false);
    expect(isSoftwareRendererName(undefined)).toBe(false);
  });

  test("isSoftwareRenderer 读 WEBGL_debug_renderer_info 并按 gl 实例缓存；异常与缺省按硬件处理", () => {
    const software = fakeGl("Google SwiftShader");
    const context = vi.spyOn(software, "getContext");
    expect(isSoftwareRenderer(software)).toBe(true);
    expect(isSoftwareRenderer(software)).toBe(true);
    expect(context).toHaveBeenCalledTimes(1);
    expect(isSoftwareRenderer(fakeGl("ANGLE (NVIDIA)"))).toBe(false);
    expect(isSoftwareRenderer({ getContext: () => { throw new Error("lost"); } })).toBe(false);
    expect(isSoftwareRenderer({ getContext: () => ({ getExtension: () => null }) })).toBe(false);
    expect(isSoftwareRenderer(null)).toBe(false);
  });
});

describe("顶点手柄布局", () => {
  test("顶点取绝对坐标；边中点的 index 是插入后的顶点序号（边起点 + 1）", () => {
    const area = { id: "p", shape: "polygon", x: 1, z: 1, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]] };
    const { vertices, midpoints } = polygonHandleLayout(area);
    expect(vertices).toEqual([
      { index: 0, x: 0, z: 0 },
      { index: 1, x: 2, z: 0 },
      { index: 2, x: 2, z: 2 },
      { index: 3, x: 0, z: 2 }
    ]);
    expect(midpoints).toEqual([
      { index: 1, x: 1, z: 0 },
      { index: 2, x: 2, z: 1 },
      { index: 3, x: 1, z: 2 },
      { index: 4, x: 0, z: 1 }
    ]);
  });
});

describe("绘制预览几何", () => {
  test("空 / 无效输入不产生几何", () => {
    expect(drawPreviewGeometry(null)).toEqual({ points: [], cursor: null, rubberBand: null, closing: null, fill: null });
    expect(drawPreviewGeometry({ points: [[0, 0], ["x", 1], [1, NaN]], cursor: { x: NaN, z: 0 } }).points).toEqual([[0, 0]]);
  });

  test("两点 + 指针：橡皮筋、回到首点的闭合线、含指针的三角形填充", () => {
    const geometry = drawPreviewGeometry({ points: [[0, 0], [2, 0]], cursor: { x: 2, z: 2 }, closable: false });
    expect(geometry.rubberBand).toEqual([[2, 0], [2, 2]]);
    expect(geometry.closing).toEqual([[2, 2], [0, 0]]);
    expect(geometry.fill).toEqual([[0, 0], [2, 0], [2, 2]]);
  });

  test("可闭合时填充只用已落顶点；无指针时闭合线从末点出发、无橡皮筋", () => {
    expect(drawPreviewGeometry({ points: [[0, 0], [2, 0]], cursor: { x: 0.05, z: 0 }, closable: true }).fill).toBeNull();
    const three = drawPreviewGeometry({ points: [[0, 0], [2, 0], [2, 2]], cursor: null });
    expect(three.rubberBand).toBeNull();
    expect(three.closing).toEqual([[2, 2], [0, 0]]);
    expect(three.fill).toEqual([[0, 0], [2, 0], [2, 2]]);
    expect(drawPreviewGeometry({ points: [[0, 0]], cursor: { x: 1, z: 1 } }).closing).toBeNull();
  });

  test("预览颜色：床金色、禁植区红色、表面按材质底色", () => {
    expect(drawPreviewColor({ areaKind: "area" })).toBe(DRAW_COLORS.area);
    expect(drawPreviewColor({ areaKind: "exclusion" })).toBe(DRAW_COLORS.exclusion);
    expect(drawPreviewColor({ areaKind: "surface", surface: "deck" })).toBe(SURFACE_COLORS.deck);
    expect(drawPreviewColor(undefined)).toBe(DRAW_COLORS.area);
  });

  test("描边色与填充色分开：草坪描边压暗到离草坪地面（GROUND_COLORS.lawn）足够远，床 / 禁植区描边与填充同色；草坪 / 砾石填充更实", () => {
    const rgb = (hex) => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
    const distance = (a, b) => Math.hypot(...rgb(a).map((channel, index) => channel - rgb(b)[index]));
    const lawn = { areaKind: "surface", surface: "lawn" };
    expect(drawPreviewColor(lawn)).toBe(SURFACE_COLORS.lawn);
    expect(distance(drawPreviewColor(lawn), GROUND_COLORS.lawn)).toBeLessThan(25);
    expect(drawPreviewStroke(lawn)).not.toBe(drawPreviewColor(lawn));
    expect(distance(drawPreviewStroke(lawn), GROUND_COLORS.lawn)).toBeGreaterThan(60);
    expect(drawPreviewStroke({ areaKind: "area" })).toBe(DRAW_COLORS.area);
    expect(drawPreviewStroke({ areaKind: "exclusion" })).toBe(DRAW_COLORS.exclusion);
    expect(drawPreviewStroke(undefined)).toBe(DRAW_COLORS.area);
    expect(drawPreviewFillOpacity(lawn)).toBeGreaterThan(drawPreviewFillOpacity({ areaKind: "surface", surface: "path" }));
    expect(drawPreviewFillOpacity({ areaKind: "surface", surface: "gravel" })).toBe(drawPreviewFillOpacity(lawn));
    expect(drawPreviewFillOpacity({ areaKind: "area" })).toBe(drawPreviewFillOpacity({ areaKind: "surface", surface: "deck" }));
  });
});

describe("表面材质", () => {
  test("五种表面各有底色与米制贴图尺寸；未知种类退回小径", () => {
    expect(Object.keys(SURFACE_COLORS)).toEqual(SURFACE_KINDS);
    expect(Object.keys(SURFACE_TILE_METRES)).toEqual(SURFACE_KINDS);
    expect(surfaceColor("lawn")).toBe("#80a055");
    expect(surfaceColor("nope")).toBe(SURFACE_COLORS.path);
    expect(SURFACE_Y).toBeGreaterThan(0);
  });

  test("没有 Canvas 2D 时退回纯色材质，按种类缓存，未知种类共用小径材质", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    const path = surfaceMaterialFor("path");
    expect(path.map).toBeNull();
    expect(path.color.getHexString()).toBe("c9b99a");
    expect(surfaceMaterialFor("path")).toBe(path);
    expect(surfaceMaterialFor("unknown")).toBe(path);
    const deck = surfaceMaterialFor("deck");
    expect(deck).not.toBe(path);
    expect(deck.color.getHexString()).toBe("a87c4f");
    resetSurfaceMaterials();
    expect(surfaceMaterialFor("path")).not.toBe(path);
  });
});
