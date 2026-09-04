import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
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

  test("已在设计中的植物、未知植物 / 结构种类 / payload 被拒绝，文档不变", async () => {
    const { result } = await setup();
    const before = result.current.state;
    let outcomes;
    act(() => {
      outcomes = [
        result.current.placeFromPalette({ kind: "plant", plantId: "rose" }, 1, 1),
        result.current.placeFromPalette({ kind: "plant", plantId: "nope" }, 1, 1),
        result.current.placeFromPalette({ kind: "structure", structureKind: "pool" }, 1, 1),
        result.current.placeFromPalette(null, 1, 1)
      ];
    });
    expect(outcomes).toEqual([false, false, false, false]);
    expect(result.current.status).toBe("灌木月季已在设计中");
    expect(result.current.state).toBe(before);
    expect(result.current.canUndo).toBe(false);
  });
});
