import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { BED_SLAB_HEIGHT } from "../geometry.js";
import {
  HANDLE_KINDS,
  HANDLE_PX,
  MIN_SIZES,
  beginHandleDrag,
  findHandleTarget,
  handleAnchors,
  handleTopY,
  isRotatable,
  itemFrame,
  norm360,
  rayPlaneY,
  resizeCursorFor,
  resizeFromPointer,
  toLocal,
  toWorld
} from "./handleMath.js";

const template = createBuiltinTemplate();
const bed = template.plantableAreas[0]; // 西侧向阳花床 (−3.9, −0.55) 3.4 × 1.9，在台地上
const circle = template.exclusionAreas.find((area) => area.shape === "circle"); // 李子树根系保护区 r 0.72
const platform = template.structures.find((structure) => structure.kind === "platform"); // 台阶下石板平台 (0, 2) 2.25 × 1.8
const stairs = template.structures.find((structure) => structure.kind === "stairs");
const wall = template.structures.find((structure) => structure.kind === "retaining-wall"); // 深 0.38
const fence = template.structures.find((structure) => structure.kind === "fence");
const terrace = template.terraces[0];
const rotated = { ...platform, id: "rotated-platform", rotationDeg: 37 };
const rad = (deg) => (deg * Math.PI) / 180;

// 按在手柄锚点上（或给定的水平面点上）的快照。
function press(item, kind, handle, hit) {
  const anchor = handleAnchors(item, kind, 0).find((candidate) => candidate.handle === handle);
  return beginHandleDrag({ item, kind, handle, hit: hit || { x: anchor.x, z: anchor.z }, y: 1 });
}

describe("handleMath：局部坐标系", () => {
  test("toLocal / toWorld 往返（θ = 0 / 90 / 37），局部 +X 在 90° 时转到世界 +Z（与 Structures 的 rotation.y = −θ 一致）", () => {
    for (const rotationDeg of [0, 90, 37]) {
      const frame = itemFrame({ ...platform, rotationDeg });
      const local = toLocal(frame, 1.25, 3.5);
      const world = toWorld(frame, local.lx, local.lz);
      expect(world.x).toBeCloseTo(1.25, 12);
      expect(world.z).toBeCloseTo(3.5, 12);
    }
    const flat = itemFrame(platform);
    expect(toLocal(flat, platform.x + 1, platform.z + 2)).toEqual({ lx: 1, lz: 2 });
    const quarter = itemFrame({ ...platform, rotationDeg: 90 });
    const east = toWorld(quarter, 1, 0);
    expect(east.x).toBeCloseTo(platform.x, 12);
    expect(east.z).toBeCloseTo(platform.z + 1, 12);
    expect(itemFrame(circle)).toMatchObject({ circle: true, r: circle.radius, hw: circle.radius, hd: circle.radius, thetaDeg: 0 });
    expect(norm360(-90)).toBe(270);
    expect(norm360(360)).toBe(0);
    expect(Object.is(norm360(-0), 0)).toBe(true);
  });

  test("handleAnchors：矩形 8 个手柄，结构多一个旋转手柄（局部北边外 28px），台阶 / 床位 / 台地没有；圆形只有半径手柄", () => {
    expect(HANDLE_KINDS).toHaveLength(10);
    const bedAnchors = handleAnchors(bed, "area");
    expect(bedAnchors.map((anchor) => anchor.handle)).toEqual(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);
    const east = bedAnchors.find((anchor) => anchor.handle === "e");
    expect(east.x).toBeCloseTo(bed.x + bed.width / 2, 12);
    expect(east.z).toBeCloseTo(bed.z, 12);
    expect(east.cursor).toBe("ew-resize");
    const nw = bedAnchors.find((anchor) => anchor.handle === "nw");
    expect(nw.x).toBeCloseTo(bed.x - bed.width / 2, 12);
    expect(nw.z).toBeCloseTo(bed.z - bed.depth / 2, 12);
    expect(nw.cursor).toBe("nwse-resize");

    const mPerPx = 0.02;
    const platformAnchors = handleAnchors(platform, "structure", mPerPx);
    expect(platformAnchors).toHaveLength(9);
    const rotate = platformAnchors.find((anchor) => anchor.handle === "rotate");
    expect(rotate.lz).toBeCloseTo(-platform.depth / 2 - HANDLE_PX.rotateOffset * mPerPx, 12);
    expect(rotate.x).toBeCloseTo(platform.x, 12);
    expect(rotate.z).toBeCloseTo(platform.z - platform.depth / 2 - 0.56, 12);
    expect(rotate.cursor).toBe("grab");
    expect(handleAnchors(stairs, "structure", mPerPx).some((anchor) => anchor.handle === "rotate")).toBe(false);
    expect(handleAnchors(terrace, "terrace", mPerPx)).toHaveLength(8);
    expect(isRotatable("structure", platform)).toBe(true);
    expect(isRotatable("structure", stairs)).toBe(false);
    expect(isRotatable("area", bed)).toBe(false);

    // 旋转 90° 的结构：东手柄转到世界南侧，光标跟着变成 ns
    const turned = handleAnchors({ ...platform, rotationDeg: 90 }, "structure").find((anchor) => anchor.handle === "e");
    expect(turned.x).toBeCloseTo(platform.x, 12);
    expect(turned.z).toBeCloseTo(platform.z + platform.width / 2, 12);
    expect(turned.cursor).toBe("ns-resize");

    expect(handleAnchors(circle, "exclusion")).toEqual([
      expect.objectContaining({ handle: "radius", lx: circle.radius, lz: 0, x: circle.x + circle.radius, z: circle.z, cursor: "ew-resize" })
    ]);
  });
});

describe("handleMath：缩放", () => {
  test("拖东边手柄 +1 m：宽 +1、中心东移 0.5、西边世界坐标不变（1e-9）、不碰深度", () => {
    const state = press(bed, "area", "e");
    const patch = resizeFromPointer(state, { x: bed.x + bed.width / 2 + 1, z: bed.z });
    expect(patch).toEqual({ x: -3.4, z: -0.55, width: 4.4 });
    expect(patch.x - patch.width / 2).toBeCloseTo(bed.x - bed.width / 2, 9);
  });

  test("nw 角手柄同时缩两轴，东南角固定", () => {
    const state = press(bed, "area", "nw");
    const patch = resizeFromPointer(state, { x: bed.x - bed.width / 2 - 0.5, z: bed.z - bed.depth / 2 - 0.3 });
    expect(patch.width).toBeCloseTo(3.9, 9);
    expect(patch.depth).toBeCloseTo(2.2, 9);
    expect(patch.x + patch.width / 2).toBeCloseTo(bed.x + bed.width / 2, 9);
    expect(patch.z + patch.depth / 2).toBeCloseTo(bed.z + bed.depth / 2, 9);
  });

  test("θ = 37° 的结构拖北边手柄：深度沿局部轴增加，南边的世界坐标不变，中心两个坐标都动", () => {
    const frame = itemFrame(rotated);
    const state = press(rotated, "structure", "n");
    const southBefore = toWorld(frame, 0, frame.hd);
    const patch = resizeFromPointer(state, toWorld(frame, 0, -frame.hd - 0.4));
    expect(patch.depth).toBeCloseTo(2.2, 9);
    expect(patch.width).toBeUndefined();
    const southAfter = toWorld(itemFrame({ ...rotated, ...patch }), 0, patch.depth / 2);
    expect(southAfter.x).toBeCloseTo(southBefore.x, 3);
    expect(southAfter.z).toBeCloseTo(southBefore.z, 3);
    expect(patch.x).not.toBe(rotated.x);
    expect(patch.z).not.toBe(rotated.z);
  });

  test("缩到最小尺寸：尺寸夹住、中心停住，继续拖也不变；按下不动不产生变化（0.38 深的墙不被取整成 0.4）", () => {
    const state = press(bed, "area", "e");
    const clamped = resizeFromPointer(state, { x: bed.x - 5, z: bed.z });
    expect(clamped.width).toBe(MIN_SIZES.area.width);
    expect(clamped.x).toBeCloseTo(bed.x - bed.width / 2 + MIN_SIZES.area.width / 2, 9);
    expect(resizeFromPointer(state, { x: bed.x - 8, z: bed.z })).toEqual(clamped);

    const wallState = press(wall, "structure", "n");
    expect(resizeFromPointer(wallState, wallState.press)).toEqual({ x: wall.x, z: wall.z, depth: wall.depth });
    const terraceState = press(terrace, "terrace", "w");
    expect(resizeFromPointer(terraceState, { x: terrace.x + 9, z: terrace.z }).width).toBe(MIN_SIZES.terrace.width);
  });

  test("抓取偏移：按在手柄内侧 0.1 m 处再拖 1 m，宽度精确 +1", () => {
    const hit = { x: bed.x + bed.width / 2 - 0.1, z: bed.z + 0.05 };
    const state = press(bed, "area", "e", hit);
    expect(state.grab.lx).toBeCloseTo(0.1, 9);
    expect(state.grab.lz).toBeCloseTo(-0.05, 9);
    const patch = resizeFromPointer(state, { x: hit.x + 1, z: hit.z });
    expect(patch.width).toBeCloseTo(4.4, 9);
    expect(patch.x).toBeCloseTo(-3.4, 9);
    expect(patch.z).toBeCloseTo(bed.z, 9);
  });

  test("圆形：半径 = 指针到圆心距离 + 抓取偏移，任何方向都行，夹到最小半径", () => {
    const state = press(circle, "exclusion", "radius");
    expect(resizeFromPointer(state, { x: circle.x, z: circle.z + circle.radius + 0.3 })).toEqual({ radius: 1.02 });
    expect(resizeFromPointer(state, { x: circle.x + 0.01, z: circle.z })).toEqual({ radius: MIN_SIZES.exclusion.radius });
    const offset = press(circle, "exclusion", "radius", { x: circle.x + circle.radius - 0.2, z: circle.z });
    expect(offset.grab.r).toBeCloseTo(0.2, 9);
    expect(resizeFromPointer(offset, { x: circle.x + circle.radius - 0.2 + 0.5, z: circle.z }).radius).toBeCloseTo(1.22, 9);
  });

  test("轴对齐项的运动边走 snapEdge（世界坐标），旋转过的结构走 snapSize；吸附值原样采用、不再取整", () => {
    const snapEdge = vi.fn((axis, value) => value + 0.05);
    const snapSize = vi.fn((value) => value);
    const east = resizeFromPointer(press(bed, "area", "e"), { x: -1.2, z: bed.z }, { snapEdge, snapSize });
    expect(snapEdge).toHaveBeenCalledWith("x", expect.closeTo(-1.2, 9));
    expect(snapSize).not.toHaveBeenCalled();
    expect(east.width).toBeCloseTo(4.45, 9);
    expect(east.x).toBeCloseTo(-3.375, 9);

    const north = resizeFromPointer(press(bed, "area", "n"), { x: bed.x, z: bed.z - bed.depth / 2 - 1 }, { snapEdge });
    expect(snapEdge).toHaveBeenLastCalledWith("z", expect.closeTo(-2.5, 9));
    expect(north.depth).toBeCloseTo(2.85, 9);

    // 90°：局部 +X 边是世界的一条水平线（z 轴）
    snapEdge.mockClear();
    const turned = { ...platform, rotationDeg: 90 };
    resizeFromPointer(press(turned, "structure", "e"), { x: platform.x, z: platform.z + platform.width / 2 + 1 }, { snapEdge });
    expect(snapEdge).toHaveBeenCalledWith("z", expect.closeTo(platform.z + platform.width / 2 + 1, 9));

    // 37°：不轴对齐 → snapSize
    snapEdge.mockClear();
    const sized = vi.fn(() => 3);
    const patch = resizeFromPointer(press(rotated, "structure", "e"), toWorld(itemFrame(rotated), rotated.width / 2 + 0.33, 0), { snapEdge, snapSize: sized });
    expect(snapEdge).not.toHaveBeenCalled();
    expect(sized).toHaveBeenCalledWith(expect.closeTo(rotated.width + 0.33, 9));
    expect(patch.width).toBe(3);

    // 圆半径走 snapSize；无效返回值忽略
    const radius = resizeFromPointer(press(circle, "exclusion", "radius"), { x: circle.x + 1, z: circle.z }, { snapSize: () => 0.9 });
    expect(radius).toEqual({ radius: 0.9 });
    expect(resizeFromPointer(press(circle, "exclusion", "radius"), { x: circle.x + 1, z: circle.z }, { snapSize: () => NaN })).toEqual({ radius: 1 });
  });
});

describe("handleMath：旋转", () => {
  test("手柄方向指向指针，φ 带按下偏移，自由旋转取整到 1°，吸附回调优先；指针落在中心不出补丁", () => {
    const north = { x: platform.x, z: platform.z - platform.depth / 2 - 0.5 };
    const state = press(platform, "structure", "rotate", north);
    expect(state.phi0).toBeCloseTo(0, 9);
    expect(resizeFromPointer(state, { x: platform.x + 2, z: platform.z })).toEqual({ rotationDeg: 90 });
    expect(resizeFromPointer(state, { x: platform.x - 2, z: platform.z })).toEqual({ rotationDeg: 270 });
    expect(resizeFromPointer(state, { x: platform.x, z: platform.z + 2 })).toEqual({ rotationDeg: 180 });

    // 按下时指针在 30° 方向、结构已转 15°：指针转到 120° → 只加 90°
    const skewed = press({ ...platform, rotationDeg: 15 }, "structure", "rotate", {
      x: platform.x + Math.sin(rad(30)) * 2,
      z: platform.z - Math.cos(rad(30)) * 2
    });
    expect(skewed.phi0).toBeCloseTo(30, 9);
    expect(resizeFromPointer(skewed, { x: platform.x + Math.sin(rad(120)) * 2, z: platform.z - Math.cos(rad(120)) * 2 })).toEqual({ rotationDeg: 105 });

    const at37 = { x: platform.x + Math.sin(rad(37.4)), z: platform.z - Math.cos(rad(37.4)) };
    expect(resizeFromPointer(state, at37)).toEqual({ rotationDeg: 37 });
    const snapAngle = vi.fn(() => 45);
    expect(resizeFromPointer(state, at37, { snapAngle })).toEqual({ rotationDeg: 45 });
    expect(snapAngle).toHaveBeenCalledWith(expect.closeTo(37.4, 6));
    expect(resizeFromPointer(state, { x: platform.x, z: platform.z })).toBeNull();
    expect(resizeFromPointer(null, at37)).toBeNull();
  });
});

describe("handleMath：平面、光标、高度、查找", () => {
  test("rayPlaneY：向下的射线求交；朝天、平行、平面在背后返回 null", () => {
    expect(rayPlaneY([0, 10, 0], [0, -1, 0], 0.93)).toMatchObject({ x: 0, z: 0, y: 0.93 });
    const slanted = rayPlaneY([1, 5, 2], [0.5, -1, 0.25], 1);
    expect(slanted.x).toBeCloseTo(3, 12);
    expect(slanted.z).toBeCloseTo(3, 12);
    expect(rayPlaneY([0, 1, 0], [0, 1, 0], 0.5)).toBeNull();
    expect(rayPlaneY([0, 1, 0], [1, 0, 0], 0.5)).toBeNull();
    expect(rayPlaneY([0, 0, 0], [0, -1, 0], 1)).toBeNull();
  });

  test("resizeCursorFor：按手柄方向 + 旋转角分四档", () => {
    expect(resizeCursorFor("e")).toBe("ew-resize");
    expect(resizeCursorFor("w", 0)).toBe("ew-resize");
    expect(resizeCursorFor("n")).toBe("ns-resize");
    expect(resizeCursorFor("s")).toBe("ns-resize");
    expect(resizeCursorFor("ne")).toBe("nesw-resize");
    expect(resizeCursorFor("sw")).toBe("nesw-resize");
    expect(resizeCursorFor("nw")).toBe("nwse-resize");
    expect(resizeCursorFor("se")).toBe("nwse-resize");
    expect(resizeCursorFor("e", 90)).toBe("ns-resize");
    expect(resizeCursorFor("n", 90)).toBe("ew-resize");
    expect(resizeCursorFor("e", 45)).toBe("nwse-resize");
    expect(resizeCursorFor("e", -45)).toBe("nesw-resize");
    expect(resizeCursorFor("rotate", 30)).toBe("grab");
    expect(resizeCursorFor("radius")).toBe("ew-resize");
  });

  test("handleTopY：项顶面之上（台地 / 床板 / 禁植区 / 表面 / 结构顶）", () => {
    expect(handleTopY(template, "terrace", terrace)).toBeCloseTo(terrace.elevation + 0.03, 9);
    expect(handleTopY(template, "area", bed)).toBeCloseTo(terrace.elevation + BED_SLAB_HEIGHT + 0.02, 9);
    expect(handleTopY(template, "exclusion", circle)).toBeCloseTo(terrace.elevation + 0.08, 9);
    expect(handleTopY(template, "surface", { id: "s", x: 0, z: 3, width: 1, depth: 1 })).toBeCloseTo(0.05, 9);
    expect(handleTopY(template, "structure", platform)).toBeCloseTo(platform.height + 0.03, 9);
    expect(handleTopY(template, "structure", fence)).toBeCloseTo(terrace.elevation + fence.height + 0.03, 9);
    expect(handleTopY(template, "area", null)).toBe(0);
  });

  test("beginHandleDrag：没有命中点时用手柄锚点（抓取偏移 0），y 缺省取命中点高度", () => {
    const state = beginHandleDrag({ item: bed, kind: "area", handle: "w" });
    expect(state.grab.lx).toBeCloseTo(0, 12);
    expect(state.press.x).toBeCloseTo(bed.x - bed.width / 2, 12);
    expect(state.y).toBe(0);
    expect(beginHandleDrag({ item: bed, kind: "area", handle: "w", hit: { x: -5.6, z: -0.55, y: 0.93 } }).y).toBe(0.93);
    expect(state.min).toBe(MIN_SIZES.area);
  });

  test("findHandleTarget：现有种类走 findTemplateItem，surface 在 template.surfaces 里兜底", () => {
    expect(findHandleTarget(template, "area", bed.id)).toBe(bed);
    const surfaced = { ...template, surfaces: [{ id: "path-1", shape: "rectangle", surface: "path", x: 1, z: 1, width: 2, depth: 1 }] };
    expect(findHandleTarget(surfaced, "surface", "path-1")).toBe(surfaced.surfaces[0]);
    expect(findHandleTarget(template, "surface", "path-1")).toBeNull();
    expect(findHandleTarget(template, "plant", "rose")).toBeNull();
  });
});
