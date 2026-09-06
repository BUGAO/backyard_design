import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { areaPoints } from "../geometry.js";
import { CANVAS_RECT, clientOf, orbitCamera } from "../interaction/cameras.testkit.js";
import { resetCursorLayers } from "../interaction/cursor.js";
import { interactionStore, resetInteraction } from "../interaction/interactionStore.js";
import { useDragTool } from "../interaction/useDragTool.js";
import { selectTemplate } from "./selectors.js";
import { useDesignEditor } from "./useDesignEditor.js";

// 库按钮的 attach 模式与从库拖入的分发都住在 useDesignEditor 里；场景 API / 相机桥用桩注入。

const PLANTS = [
  { id: "rose", commonName: "灌木月季", type: "shrub", spacingM: 1, matureSpreadM: 0.8, matureHeightM: 1 },
  { id: "camellia", commonName: "山茶", type: "shrub", spacingM: 1.2, matureSpreadM: 1.2, matureHeightM: 1.6 }
];

function createApi() {
  const state = createDefaultState();
  return {
    listTemplates: vi.fn().mockResolvedValue([createBuiltinTemplate()]),
    getPlants: vi.fn().mockResolvedValue(PLANTS),
    listDesigns: vi.fn().mockResolvedValue([{ id: "design_1", name: "我的后院设计", state }]),
    createDesign: vi.fn(),
    evaluateState: vi.fn().mockResolvedValue({ overallScore: 80, hardWarnings: [], softSuggestions: [] }),
    listVersions: vi.fn().mockResolvedValue([])
  };
}

async function setup({ scene = true } = {}) {
  // api 对象必须稳定：useDesignEditor 的装载 effect 依赖 [api]
  const api = createApi();
  const hook = renderHook(() => useDesignEditor(api));
  await waitFor(() => expect(hook.result.current.status).toBe("就绪"));
  const beginAttach = vi.fn().mockReturnValue(true);
  const endDrag = vi.fn();
  if (scene) {
    hook.result.current.sceneApiRef.current = { beginAttach, endDrag, isActive: () => false };
    hook.result.current.bridgeRef.current = { get: () => ({}) };
  }
  return { ...hook, beginAttach, endDrag };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  resetInteraction();
  resetCursorLayers();
  document.body.innerHTML = "";
  window.dispatchEvent(new Event("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

const camellia = () => PLANTS[1];
const plantIds = (result) => result.current.state.plants.map((plant) => plant.plantId);
const structures = (result) => selectTemplate(result.current.store.getState()).structures;

describe("useDesignEditor：库按钮的 attach 模式", () => {
  test("有相机桥：先添加并选中再 beginAttach；落下时一条「添加并放置」历史，撤销整体消失", async () => {
    const { result, beginAttach } = await setup();
    act(() => {
      result.current.addPlant(camellia());
    });
    expect(result.current.selection).toEqual({ kind: "plant", id: "camellia", index: null });
    expect(plantIds(result)).toContain("camellia");
    expect(beginAttach).toHaveBeenCalledWith({ kind: "plant", id: "camellia", index: null, scope: "cluster" });
    expect(result.current.status).toContain("点击落下");
    // 批次未关：添加与跟随移动都不入历史
    expect(result.current.canUndo).toBe(false);
    act(() => {
      result.current.movePlant("camellia", 2, 3, { moveSpecimens: true });
    });
    expect(result.current.canUndo).toBe(false);

    act(() => {
      result.current.onDragEnd({ kind: "plant", id: "camellia", index: null, scope: "cluster" }, { cancelled: false, mode: "attach" });
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.undoLabel).toBe("添加并放置山茶");
    expect(result.current.status).toBe("已添加并放置山茶");

    act(() => {
      result.current.undo();
    });
    expect(plantIds(result)).not.toContain("camellia");
    expect(result.current.canUndo).toBe(false);
  });

  test("Esc 取消 attach：cancelBatch 连同刚添加的对象一起回滚，不留历史", async () => {
    const { result } = await setup();
    act(() => {
      result.current.addStructure("platform");
    });
    const target = { kind: "structure", id: result.current.selection.id };
    expect(structures(result).some((structure) => structure.id === target.id)).toBe(true);
    expect(result.current.layoutDirty).toBe(true);

    act(() => {
      result.current.onDragEnd(target, { cancelled: true, mode: "attach" });
    });
    expect(structures(result).some((structure) => structure.id === target.id)).toBe(false);
    expect(result.current.selection).toBeNull();
    expect(result.current.canUndo).toBe(false);
    expect(result.current.layoutDirty).toBe(false);
    expect(result.current.status).toBe("已取消添加平台");
  });

  test("无场景 API（测试桩）时直接添加，一条「添加X」历史；显式落点也不吸附", async () => {
    const { result } = await setup({ scene: false });
    act(() => {
      result.current.addPlant(camellia());
    });
    expect(result.current.undoLabel).toBe("添加山茶");

    const beginAttach = vi.fn();
    result.current.sceneApiRef.current = { beginAttach, isActive: () => false };
    result.current.bridgeRef.current = { get: () => ({}) };
    act(() => {
      result.current.addTerrace({ x: 1, z: 2 });
    });
    expect(beginAttach).not.toHaveBeenCalled();
    const terrace = selectTemplate(result.current.store.getState()).terraces.at(-1);
    expect([terrace.x, terrace.z]).toEqual([1, 2]);
    expect(result.current.undoLabel).toBe("添加台地");
  });

  test("上一个 attach 尚未落下时再点库按钮：先 endDrag 结算它，再开新批次", async () => {
    const { result, endDrag, beginAttach } = await setup();
    result.current.sceneApiRef.current.isActive = () => true;
    act(() => {
      result.current.addBed();
    });
    expect(endDrag).toHaveBeenCalledTimes(1);
    expect(beginAttach).toHaveBeenCalledWith({ kind: "area", id: result.current.selection.id });
  });
});

describe("useDesignEditor：拖拽批次接缝", () => {
  test("拖拽中窗口失焦：拖拽工具落地最后一帧并经 onDragEnd 关批次，只产生一条历史", async () => {
    const { result } = await setup({ scene: false });
    // 把真实拖拽工具接到 editor 上（与 GardenWorld 的接线一致）；它的 blur 监听在拖拽开始时才注册，
    // 比 editor 装载晚——editor 自己不能再挂一个先关批次的 blur 监听。
    const template = selectTemplate(result.current.store.getState());
    const camera = orbitCamera(template, "front");
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ ...CANVAS_RECT, right: CANVAS_RECT.width, bottom: CANVAS_RECT.height });
    document.body.appendChild(canvas);
    const bridgeRef = { current: { get: () => ({ camera, gl: { domElement: canvas }, size: { width: 1440, height: 900 } }) } };
    const frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const tool = renderHook(() =>
      useDragTool({
        bridgeRef,
        controlsRef: { current: { enabled: true } },
        templateRef: { current: template },
        stateRef: { current: result.current.state },
        plantsById: result.current.plantsById,
        sceneElementRef: { current: canvas },
        onMovePlant: result.current.movePlant,
        onMoveTemplateItem: result.current.moveTemplateItem,
        onSelect: result.current.setSelection,
        onDragStart: result.current.onDragStart,
        onDragEnd: result.current.onDragEnd,
        setDragging: vi.fn()
      })
    );
    const rose = result.current.state.plants.find((plant) => plant.plantId === "rose");
    const start = [rose.specimens[0].x, template.terraces[0].elevation, rose.specimens[0].z];
    const move = (point) => {
      const event = new Event("pointermove", { bubbles: true });
      Object.assign(event, { pointerId: 7, ...clientOf(camera, point) });
      window.dispatchEvent(event);
    };
    act(() => {
      tool.result.current.beginDrag(
        { button: 0, pointerId: 7, ...clientOf(camera, start), point: { x: start[0], y: start[1], z: start[2] }, stopPropagation() {} },
        { kind: "plant", id: "rose", index: 0, scope: "single" }
      );
    });
    expect(result.current.store.getState().history.batchDepth).toBe(1);
    act(() => {
      move([2, 0, 3]);
      frames.splice(0).forEach((callback) => callback());
      move([2.5, 0, 3]); // 未落地的一帧
    });
    act(() => window.dispatchEvent(new Event("blur")));

    const { history, doc } = result.current.store.getState();
    expect(history.batchDepth).toBe(0);
    expect(history.past.map((entry) => entry.label)).toEqual(["拖动灌木月季第1株"]);
    expect(doc.state.plants.find((plant) => plant.plantId === "rose").specimens[0]).toMatchObject({ x: 2.5, z: 3 });
    act(() => {
      result.current.undo();
    });
    expect(result.current.state.plants.find((plant) => plant.plantId === "rose").specimens[0]).toMatchObject({ x: rose.specimens[0].x, z: rose.specimens[0].z });
    expect(result.current.canUndo).toBe(false);
    tool.unmount();
  });
});

describe("useDesignEditor：表面按钮与手柄批次标签", () => {
  test("addSurface 走 attach：添加「小径 1」并吸附到指针；无场景 API 时直接添加一条「添加小径」历史", async () => {
    const { result, beginAttach } = await setup();
    act(() => {
      result.current.addSurface("path");
    });
    const path = selectTemplate(result.current.store.getState()).surfaces.at(-1);
    expect(path).toMatchObject({ name: "小径 1", surface: "path", width: 3, depth: 0.9 });
    expect(beginAttach).toHaveBeenCalledWith({ kind: "surface", id: path.id });
    expect(result.current.status).toBe("已添加小径 1：移动指针定位，点击落下，Esc 取消");
    act(() => {
      result.current.onDragEnd({ kind: "surface", id: path.id }, { cancelled: false, mode: "attach" });
    });
    expect(result.current.undoLabel).toBe("添加并放置小径 1");

    const headless = await setup({ scene: false });
    act(() => {
      headless.result.current.addSurface("lawn");
    });
    expect(headless.result.current.undoLabel).toBe("添加草坪");
    expect(selectTemplate(headless.result.current.store.getState()).surfaces.at(-1)).toMatchObject({ name: "草坪 1", surface: "lawn" });
  });

  test("手柄会话的批次标签：缩放 → 「调整X尺寸」，旋转 → 「旋转X」，表面按材质名兜底", async () => {
    const { result } = await setup();
    act(() => {
      result.current.onDragStart();
      result.current.updateTemplateItem("area", "sunny-west-bed", { x: -3.4, width: 4.4 });
      result.current.onDragEnd({ kind: "handle", itemKind: "area", id: "sunny-west-bed", handle: "e" }, { cancelled: false, mode: "pointer" });
    });
    expect(result.current.undoLabel).toBe("调整西侧向阳花床尺寸");
    expect(selectTemplate(result.current.store.getState()).plantableAreas[0]).toMatchObject({ x: -3.4, width: 4.4 });

    act(() => {
      result.current.onDragStart();
      result.current.updateTemplateItem("structure", "stair-landing", { rotationDeg: 90 });
      result.current.onDragEnd({ kind: "handle", itemKind: "structure", id: "stair-landing", handle: "rotate" }, { cancelled: false, mode: "pointer" });
    });
    expect(result.current.undoLabel).toBe("旋转台阶下石板平台");

    // 取消（Esc）回滚整个手柄批次
    act(() => {
      result.current.onDragStart();
      result.current.updateTemplateItem("structure", "stair-landing", { rotationDeg: 180 });
      result.current.onDragEnd({ kind: "handle", itemKind: "structure", id: "stair-landing", handle: "rotate" }, { cancelled: true, mode: "pointer" });
    });
    expect(selectTemplate(result.current.store.getState()).structures.find((structure) => structure.id === "stair-landing").rotationDeg).toBe(90);
    expect(result.current.undoLabel).toBe("旋转台阶下石板平台");

    // 表面（无名时）按材质名兜底
    act(() => {
      result.current.onDragStart();
      result.current.updateTemplateItem("surface", "stair-path", { x: 0.1 });
      result.current.onDragEnd({ kind: "surface", id: "stair-path" }, { cancelled: false, mode: "pointer" });
    });
    expect(result.current.undoLabel).toBe("拖动中央台阶与平台");
  });
});

describe("useDesignEditor：placeFromPalette（从库拖入）", () => {
  test("植物 / 结构 / 台地 / 床位 / 禁植区按落点分发（夹紧 + 取整）；无落点退回默认落点", async () => {
    const { result, beginAttach } = await setup();

    act(() => {
      result.current.placeFromPalette({ kind: "plant", plantId: "camellia" }, 2.004, 3.006);
    });
    const added = result.current.state.plants.find((plant) => plant.plantId === "camellia");
    expect([added.x, added.z]).toEqual([2, 3.01]);
    expect(result.current.undoLabel).toBe("添加山茶");
    expect(result.current.status).toBe("已把山茶放到画布上");
    expect(beginAttach).not.toHaveBeenCalled();

    act(() => {
      result.current.placeFromPalette({ kind: "structure", structureKind: "fence" }, 1.02, -2.51);
    });
    const fence = structures(result).at(-1);
    expect(fence.kind).toBe("fence");
    expect([fence.x, fence.z]).toEqual([1, -2.5]);

    act(() => {
      result.current.placeFromPalette({ kind: "terrace" }, 99, 99);
    });
    const terrace = selectTemplate(result.current.store.getState()).terraces.at(-1);
    expect(terrace.x).toBeCloseTo(6.4, 6);
    expect(terrace.z).toBeCloseTo(4.3, 6);

    act(() => {
      result.current.placeFromPalette({ kind: "bed" });
    });
    const bed = selectTemplate(result.current.store.getState()).plantableAreas.at(-1);
    expect(bed).toMatchObject({ width: 2.4, depth: 1.4 });
    expect(Number.isFinite(bed.x) && Number.isFinite(bed.z)).toBe(true);

    act(() => {
      result.current.placeFromPalette({ kind: "exclusion", shape: "circle" }, 0.5, 0.5);
    });
    const exclusion = selectTemplate(result.current.store.getState()).exclusionAreas.at(-1);
    expect(exclusion).toMatchObject({ shape: "circle", radius: 0.8, x: 0.5, z: 0.5 });
    expect(result.current.selection).toEqual({ kind: "exclusion", id: exclusion.id });
  });

  test("表面 payload：按落点添加默认矩形并选中；未知种类被拒绝", async () => {
    const { result, beginAttach } = await setup();
    let changed;
    act(() => {
      changed = result.current.placeFromPalette({ kind: "surface", surface: "gravel" }, 2.02, 1.01);
    });
    expect(changed).toBe(true);
    const gravel = selectTemplate(result.current.store.getState()).surfaces.at(-1);
    expect(gravel).toMatchObject({ name: "砾石 1", shape: "rectangle", surface: "gravel", x: 2, z: 1, width: 2.4, depth: 1.8 });
    expect(result.current.selection).toEqual({ kind: "surface", id: gravel.id });
    expect(result.current.undoLabel).toBe("添加砾石");
    expect(result.current.status).toBe("已把砾石 1放到画布上");
    expect(beginAttach).not.toHaveBeenCalled();

    const before = result.current.state;
    const surfacesBefore = selectTemplate(result.current.store.getState()).surfaces;
    act(() => {
      changed = result.current.placeFromPalette({ kind: "surface", surface: "marble" }, 1, 1);
    });
    expect(changed).toBe(false);
    expect(result.current.state).toBe(before);
    expect(selectTemplate(result.current.store.getState()).surfaces).toBe(surfacesBefore);
  });

  test("同物种再拖入生成第二组：id 带时间戳、单株 id 以组 id 为前缀、选中新组、状态栏「灌木月季 #2」", async () => {
    const { result } = await setup();
    const first = result.current.state.plants.find((plant) => plant.plantId === "rose");
    expect(first.id).toBe("rose");

    let changed;
    act(() => {
      changed = result.current.placeFromPalette({ kind: "plant", plantId: "rose" }, 1, 1);
    });
    expect(changed).toBe(true);
    const groups = result.current.state.plants.filter((plant) => plant.plantId === "rose");
    expect(groups).toHaveLength(2);
    const second = groups[1];
    expect(second.id).toMatch(/^rose-[0-9a-z]+$/);
    expect(second.id).not.toBe("rose");
    expect([second.x, second.z]).toEqual([1, 1]);
    expect(second.specimens.map((specimen) => specimen.id)).toEqual([`${second.id}-1`, `${second.id}-2`, `${second.id}-3`]);
    // 第一组原封不动
    expect(result.current.state.plants.find((plant) => plant.id === "rose")).toBe(first);
    expect(result.current.selection).toEqual({ kind: "plant", id: second.id, index: null });
    expect(result.current.status).toBe("已把灌木月季 #2放到画布上");
    expect(result.current.undoLabel).toBe("添加灌木月季");

    // 规则条目按单株 id 找到第二组；只有物种 id 时退回第一组
    act(() => {
      result.current.selectRule({ relatedPlantIds: ["rose"], relatedSpecimenIds: [`${second.id}-2`] });
    });
    expect(result.current.selection).toEqual({ kind: "plant", id: second.id, index: null });
    act(() => {
      result.current.selectRule({ relatedPlantIds: ["rose"] });
    });
    expect(result.current.selection).toEqual({ kind: "plant", id: "rose", index: null });

    act(() => {
      result.current.undo();
    });
    expect(result.current.state.plants.filter((plant) => plant.plantId === "rose")).toHaveLength(1);
  });

  test("未知植物 / 结构种类 / payload 被拒绝，文档不变", async () => {
    const { result } = await setup();
    const before = result.current.state;
    let outcomes;
    act(() => {
      outcomes = [
        result.current.placeFromPalette({ kind: "plant", plantId: "nope" }, 1, 1),
        result.current.placeFromPalette({ kind: "structure", structureKind: "pool" }, 1, 1),
        result.current.placeFromPalette(null, 1, 1)
      ];
    });
    expect(outcomes).toEqual([false, false, false]);
    expect(result.current.state).toBe(before);
    expect(result.current.canUndo).toBe(false);
  });
});

describe("useDesignEditor：绘制会话与其他工具互斥", () => {
  test("switchEditTarget：绘制中切换种植 / 建造先 cancelDraw 再改 editTarget；没在绘制时不调", async () => {
    const { result } = await setup();
    const cancelDraw = vi.fn();
    let drawing = true;
    result.current.sceneApiRef.current.isDrawing = () => drawing;
    result.current.sceneApiRef.current.cancelDraw = cancelDraw;
    act(() => result.current.switchEditTarget("plants"));
    expect(cancelDraw).toHaveBeenCalledTimes(1);
    expect(result.current.editTarget).toBe("plants");
    drawing = false;
    act(() => result.current.switchEditTarget("build"));
    expect(cancelDraw).toHaveBeenCalledTimes(1);
    expect(result.current.editTarget).toBe("build");
    // 旧桩（没有 isDrawing）也能切换
    result.current.sceneApiRef.current = { beginAttach: vi.fn(), isActive: () => false };
    act(() => result.current.switchEditTarget("plants"));
    expect(result.current.editTarget).toBe("plants");
  });

  test("库按钮（attach）与拖入画布在绘制中先 cancelDraw：addStructure 取消后才 beginAttach，placeFromPalette 落下前取消", async () => {
    const { result, beginAttach } = await setup();
    const order = [];
    result.current.sceneApiRef.current.isDrawing = () => true;
    result.current.sceneApiRef.current.cancelDraw = vi.fn(() => order.push("cancelDraw"));
    beginAttach.mockImplementation(() => {
      order.push("beginAttach");
      return true;
    });
    act(() => {
      result.current.addStructure("platform");
    });
    expect(order).toEqual(["cancelDraw", "beginAttach"]);
    expect(result.current.selection?.kind).toBe("structure");

    act(() => {
      result.current.placeFromPalette({ kind: "terrace" }, 1, 2);
    });
    expect(order).toEqual(["cancelDraw", "beginAttach", "cancelDraw"]);
    expect(selectTemplate(result.current.store.getState()).terraces.at(-1)).toMatchObject({ x: 1, z: 2 });
    // 无效 payload 不动绘制会话
    act(() => {
      result.current.placeFromPalette(null, 1, 2);
    });
    expect(order).toHaveLength(3);
  });

  test("dragVertex（GardenScene 的 onMoveVertex）：吸附器给出的点原样入命令，不再吸 0.1 网格", async () => {
    const { result } = await setup({ scene: false });
    act(() => {
      result.current.onDragStart();
      result.current.dragVertex("surface", "stair-path", 0, -0.95, 0.34);
      result.current.onDragEnd({ kind: "vertex", areaKind: "surface", id: "stair-path", index: 0 }, { cancelled: false, mode: "pointer" });
    });
    const path = selectTemplate(result.current.store.getState()).surfaces.find((surface) => surface.id === "stair-path");
    const [x, z] = areaPoints(path)[0];
    expect(x).toBeCloseTo(-0.95, 6);
    expect(z).toBeCloseTo(0.34, 6);
    expect(result.current.undoLabel).toBe("拖动中央台阶与平台顶点");
  });
});

describe("useDesignEditor：多边形绘制门面", () => {
  test("有场景 API（beginDraw）时进入绘制并提示；commitPolygon 一条「添加X」历史并选中；非法轮廓只提示；取消 / 拒绝写状态栏", async () => {
    const { result } = await setup();
    const beginDraw = vi.fn().mockReturnValue(true);
    result.current.sceneApiRef.current.beginDraw = beginDraw;
    let outcome;
    act(() => {
      outcome = result.current.drawPolygonArea({ areaKind: "surface", surface: "path" });
    });
    expect(outcome).toBe(true);
    expect(beginDraw).toHaveBeenCalledWith({ areaKind: "surface", surface: "path" });
    expect(result.current.status).toContain("正在绘制小径");
    expect(result.current.status).toContain("Enter 闭合");
    expect(result.current.canUndo).toBe(false);

    act(() => {
      outcome = result.current.commitPolygon({ areaKind: "surface", surface: "path" }, [[1.6, 1.9], [3.6, 1.9], [3.6, 2.9], [1.6, 2.9]]);
    });
    expect(outcome).toBe(true);
    const path = selectTemplate(result.current.store.getState()).surfaces.at(-1);
    expect(path).toMatchObject({ name: "小径 1", shape: "polygon", surface: "path", x: 2.6, z: 2.4 });
    expect(result.current.selection).toEqual({ kind: "surface", id: path.id });
    expect(result.current.undoLabel).toBe("添加小径");
    expect(result.current.status).toBe("已添加小径 1");
    expect(result.current.layoutDirty).toBe(true);

    act(() => {
      outcome = result.current.commitPolygon({ areaKind: "area" }, [[0, 0], [2, 2], [2, 0], [0, 2]]);
    });
    expect(outcome).toBe(false);
    expect(result.current.status).toMatch(/无法添加种植床：.*相交/);
    expect(result.current.undoLabel).toBe("添加小径");

    act(() => result.current.cancelPolygon({ areaKind: "exclusion" }));
    expect(result.current.status).toBe("已取消绘制禁植区");
    act(() => result.current.rejectPolygon("新的边不能与已有的边相交"));
    expect(result.current.status).toBe("新的边不能与已有的边相交");
    act(() => result.current.rejectPolygon());
    expect(result.current.status).toBe("无法落下顶点");
  });

  test("上一个 attach 未落下时先 endDrag 再进入绘制；beginDraw 拒绝（非法规格）时床位退回默认多边形", async () => {
    const { result, endDrag } = await setup();
    result.current.sceneApiRef.current.isActive = () => true;
    result.current.sceneApiRef.current.beginDraw = vi.fn().mockReturnValue(false);
    act(() => {
      result.current.drawPolygonArea({ areaKind: "area" });
    });
    expect(endDrag).toHaveBeenCalledTimes(1);
    const bed = selectTemplate(result.current.store.getState()).plantableAreas.at(-1);
    expect(bed).toMatchObject({ shape: "polygon", name: "种植床 3" });
    expect(bed.points).toHaveLength(4);
    expect(result.current.undoLabel).toBe("添加多边形种植床");
    expect(result.current.selection).toEqual({ kind: "area", id: bed.id });
  });

  test("无场景 API（测试桩）：床位 / 禁植区放默认多边形，表面放默认矩形（与拖入画布一致）", async () => {
    const { result } = await setup({ scene: false });
    act(() => {
      result.current.drawPolygonArea({ areaKind: "exclusion" });
    });
    const exclusion = selectTemplate(result.current.store.getState()).exclusionAreas.at(-1);
    expect(exclusion).toMatchObject({ shape: "polygon", name: "禁植区 1" });
    expect(exclusion.points).toHaveLength(4);
    expect(result.current.undoLabel).toBe("添加多边形禁植区");
    expect(result.current.status).toBe("已添加禁植区 1");

    act(() => {
      result.current.drawPolygonArea({ areaKind: "surface", surface: "deck" });
    });
    const deck = selectTemplate(result.current.store.getState()).surfaces.at(-1);
    expect(deck).toMatchObject({ shape: "rectangle", name: "木平台 1", surface: "deck", width: 3, depth: 2.4 });
    expect(result.current.undoLabel).toBe("添加木平台");

    // 有相机桥但场景 API 没有 beginDraw（旧桩）：表面走 attach
    const beginAttach = vi.fn().mockReturnValue(true);
    result.current.sceneApiRef.current = { beginAttach, isActive: () => false };
    result.current.bridgeRef.current = { get: () => ({}) };
    act(() => {
      result.current.drawPolygonArea({ areaKind: "surface", surface: "path" });
    });
    expect(beginAttach).toHaveBeenCalledWith({ kind: "surface", id: selectTemplate(result.current.store.getState()).surfaces.at(-1).id });
  });

  test("拖顶点的批次标签「拖动X顶点」；deleteSelection 在三角形顶点上拒绝并提示，四边形上删点", async () => {
    const { result } = await setup({ scene: false });
    act(() => {
      result.current.onDragStart();
      result.current.moveVertex("surface", "stair-path", 0, -1.3, -0.5);
      result.current.onDragEnd({ kind: "vertex", areaKind: "surface", id: "stair-path", index: 0 }, { cancelled: false, mode: "pointer" });
    });
    expect(result.current.undoLabel).toBe("拖动中央台阶与平台顶点");

    act(() => {
      result.current.convertAreaToPolygon("area", "sunny-west-bed");
      result.current.setSelection({ kind: "area", id: "sunny-west-bed", vertexIndex: 0 });
    });
    let handled;
    act(() => {
      handled = result.current.deleteSelection();
    });
    expect(handled).toBe(true);
    const bed = () => selectTemplate(result.current.store.getState()).plantableAreas.find((area) => area.id === "sunny-west-bed");
    expect(bed().points).toHaveLength(3);
    expect(result.current.selection).toEqual({ kind: "area", id: "sunny-west-bed" });

    act(() => {
      result.current.setSelection({ kind: "area", id: "sunny-west-bed", vertexIndex: 1 });
    });
    act(() => {
      handled = result.current.deleteSelection();
    });
    expect(handled).toBe(true);
    expect(bed().points).toHaveLength(3);
    expect(result.current.status).toMatch(/至少保留 3 个顶点/);
    expect(result.current.selection).toEqual({ kind: "area", id: "sunny-west-bed", vertexIndex: 1 });
  });
});

describe("useDesignEditor：植物刷（F5）", () => {
  const roseCount = (result) => result.current.state.plants.find((plant) => plant.plantId === "rose").count;

  test("armBrush 只在种植模式选中植物组时装刷（株距取档案）；一笔经 onDragStart / brushStamp / onDragEnd 合成「刷种X（N 株）」；松开 B 收刷", async () => {
    const { result } = await setup({ scene: false });
    expect(result.current.armBrush()).toBe(false);
    expect(interactionStore.getState().brush ?? null).toBeNull();

    act(() => result.current.setSelection({ kind: "plant", id: "rose", index: null }));
    let armed;
    act(() => {
      armed = result.current.armBrush();
    });
    expect(armed).toBe(true);
    expect(interactionStore.getState().brush).toEqual({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: false });
    expect(result.current.status).toContain("植物刷");

    const target = { kind: "brush", id: "rose" };
    act(() => result.current.onDragStart(target, { mode: "pointer" }));
    expect(result.current.store.getState().history.batchDepth).toBe(1);
    let first;
    let outside;
    let second;
    act(() => {
      first = result.current.brushStamp("rose", -4.3, -0.7);
      outside = result.current.brushStamp("rose", 0, 3.2);
      second = result.current.brushStamp("rose", -2.8, -0.7);
    });
    expect([first, outside, second]).toEqual([true, false, true]);
    act(() => result.current.onDragEnd(target, { cancelled: false, mode: "pointer" }));
    const { history } = result.current.store.getState();
    expect(history.batchDepth).toBe(0);
    expect(history.past.map((entry) => entry.label)).toEqual(["刷种灌木月季（2 株）"]);
    expect(roseCount(result)).toBe(6);
    expect(result.current.status).toBe("已刷种灌木月季 2 株（共 6 株）");

    // 空笔（全部被拒）：不入历史、状态栏说明原因
    act(() => result.current.onDragStart(target, { mode: "pointer" }));
    act(() => {
      result.current.brushStamp("rose", 0, 3.2);
    });
    act(() => result.current.onDragEnd(target, { cancelled: false, mode: "pointer" }));
    expect(result.current.store.getState().history.past).toHaveLength(1);
    expect(result.current.status).toContain("没有落株");

    // Esc 取消一笔：回滚
    act(() => result.current.onDragStart(target, { mode: "pointer" }));
    act(() => {
      result.current.brushStamp("rose", -2.6, 0.2);
    });
    expect(roseCount(result)).toBe(7);
    act(() => result.current.onDragEnd(target, { cancelled: true, mode: "pointer" }));
    expect(roseCount(result)).toBe(6);
    expect(result.current.store.getState().history.past).toHaveLength(1);

    expect(result.current.disarmBrush()).toBe(true);
    expect(interactionStore.getState().brush).toBeNull();
    expect(result.current.disarmBrush()).toBe(false);
    act(() => {
      result.current.undo();
    });
    expect(roseCount(result)).toBe(4);
  });

  test("toggleStickyBrush：选中该组并装粘性刷（松开 B 不收、再点 / exitBrush 退出）；选中换成别的对象 / 切到建造模式自动收刷", async () => {
    const { result } = await setup({ scene: false });
    let toggled;
    act(() => {
      toggled = result.current.toggleStickyBrush("rose");
    });
    expect(toggled).toBe(true);
    expect(result.current.selection).toEqual({ kind: "plant", id: "rose", index: null });
    expect(interactionStore.getState().brush).toMatchObject({ groupId: "rose", sticky: true });
    expect(result.current.disarmBrush()).toBe(false);
    expect(interactionStore.getState().brush).toMatchObject({ groupId: "rose", sticky: true });
    // 按住 B 不会把粘性刷降级
    expect(result.current.armBrush()).toBe(true);
    expect(interactionStore.getState().brush.sticky).toBe(true);
    // 再点一次 → 退出
    act(() => {
      toggled = result.current.toggleStickyBrush("rose");
    });
    expect(toggled).toBe(true);
    expect(interactionStore.getState().brush).toBeNull();
    expect(result.current.exitBrush()).toBe(false);

    act(() => {
      result.current.toggleStickyBrush("rose");
    });
    act(() => result.current.setSelection({ kind: "plant", id: "hydrangea", index: null }));
    expect(interactionStore.getState().brush).toBeNull();

    act(() => {
      result.current.toggleStickyBrush("hydrangea");
    });
    expect(interactionStore.getState().brush).toMatchObject({ groupId: "hydrangea", plantId: "hydrangea", sticky: true });
    act(() => result.current.switchEditTarget("build"));
    expect(interactionStore.getState().brush).toBeNull();
    // 建造模式装不上
    expect(result.current.armBrush()).toBe(false);
  });
});

describe("useDesignEditor：2B 审阅修正", () => {
  test("未选中植物组时按 B 给出提示；建造模式下不提示", async () => {
    const { result } = await setup({ scene: false });
    let armed;
    act(() => {
      armed = result.current.armBrush();
    });
    expect(armed).toBe(false);
    expect(interactionStore.getState().brush ?? null).toBeNull();
    expect(result.current.status).toContain("先选中一个植物组");

    act(() => result.current.setSelection({ kind: "structure", id: "stair-landing" }));
    act(() => result.current.switchEditTarget("build"));
    const before = result.current.status;
    act(() => {
      armed = result.current.armBrush();
    });
    expect(armed).toBe(false);
    expect(result.current.status).toBe(before);
  });

  test("装刷 / 空笔的状态栏文案足够短（≤ 40 字），并保留「植物刷」「没有落株」关键字", async () => {
    const { result } = await setup({ scene: false });
    act(() => result.current.setSelection({ kind: "plant", id: "rose", index: null }));
    act(() => {
      result.current.armBrush();
    });
    expect(result.current.status).toContain("植物刷");
    expect(result.current.status.length).toBeLessThanOrEqual(40);
    const target = { kind: "brush", id: "rose" };
    act(() => result.current.onDragStart(target, { mode: "pointer" }));
    act(() => result.current.onDragEnd(target, { cancelled: false, mode: "pointer" }));
    expect(result.current.status).toContain("没有落株");
    expect(result.current.status.length).toBeLessThanOrEqual(40);
  });

  test("规则条目的单株 id 前缀匹配选中最长的组 id", async () => {
    const { result } = await setup();
    act(() => {
      result.current.placeFromPalette({ kind: "plant", plantId: "rose" }, 1, 1);
    });
    const second = result.current.state.plants.filter((plant) => plant.plantId === "rose")[1];
    expect(second.id).toMatch(/^rose-/);
    // `${groupId}-cluster` 不是任何单株 id（规则端对无单株的组的兜底）：只按前缀找组
    act(() => {
      result.current.selectRule({ relatedPlantIds: ["rose"], relatedSpecimenIds: ["rose-cluster"] });
    });
    expect(result.current.selection).toEqual({ kind: "plant", id: "rose", index: null });
    // 第二组的前缀同时满足 `rose-`：要选最长的组 id，而不是数组里排前面的首组
    act(() => {
      result.current.selectRule({ relatedPlantIds: ["rose"], relatedSpecimenIds: [`${second.id}-cluster`] });
    });
    expect(result.current.selection).toEqual({ kind: "plant", id: second.id, index: null });
  });
});
