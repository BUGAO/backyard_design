import { useEffect } from "react";

import { textureBudget } from "../foliage.js";
import { plantStats } from "../scene/plants/stats.js";
import { groundHitFromClient, rayFromClient } from "./cameraRay.js";
import { interactionStore } from "./interactionStore.js";

// 把拖拽工具、多边形绘制工具与相机桥组合成场景 API，写入外部 sceneApiRef（Workbench 通过它调用
// beginAttach / beginDraw），dev 模式下同时挂到 window.__garden 供 Playwright 探测脚本读取 groundHitFromClient。
// drawTool（可选）：{ beginDraw, addVertex, undoVertex, finishDraw, cancelDraw, isDrawing }（usePolygonDraw）。
export function useSceneApi({ sceneApiRef, dragTool, drawTool, bridgeRef, templateRef }) {
  useEffect(() => {
    const api = {
      ...dragTool,
      ...(drawTool || {}),
      bridgeRef,
      interactionStore,
      groundHitFromClient: (clientX, clientY, options) =>
        groundHitFromClient(bridgeRef?.current, templateRef?.current, clientX, clientY, options),
      rayFromClient: (clientX, clientY) => rayFromClient(bridgeRef?.current, clientX, clientY),
      getCamera: () => bridgeRef?.current?.get?.()?.camera || null,
      // SEAM:plant-stats —— 植物渲染预算：{ instances, parts, textures: { count, bytes }, programs }
      stats: () => plantStats(bridgeRef?.current?.get?.()?.gl),
      // 贴图预算：{ count, bytes, liveCount, liveBytes, limit, byteBudget, overLimit, overBudget }（活贴图永不被淘汰，数字如实）
      textureBudget: () => textureBudget()
    };
    if (sceneApiRef) sceneApiRef.current = api;
    const debug = import.meta.env?.DEV && typeof window !== "undefined";
    if (debug) window.__garden = api;
    return () => {
      if (sceneApiRef && sceneApiRef.current === api) sceneApiRef.current = null;
      if (debug && window.__garden === api) delete window.__garden;
    };
  }, [sceneApiRef, dragTool, drawTool, bridgeRef, templateRef]);
}
