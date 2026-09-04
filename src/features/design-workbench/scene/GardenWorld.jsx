import { useRef } from "react";

import { CameraBridge } from "../interaction/CameraBridge.jsx";
import { GhostProxy } from "../interaction/GhostProxy.jsx";
import { useSceneApi } from "../interaction/sceneApi.js";
import { useDragTool, useLatestRef } from "../interaction/useDragTool.js";
import { CameraRig } from "./cameras.jsx";
import { Environment } from "./Environment.jsx";
import { PlanSymbols } from "./PlanSymbols.jsx";
import { Planting } from "./Planting.jsx";
import { Structures } from "./Structures.jsx";
import { Terrain } from "./Terrain.jsx";

// 场景组合根：相机桥 + 环境 + 地形 + 硬景观 + 种植 + 幽灵代理体 + 相机装置 + 平面符号槽。
// view / insets / fitToken / onCameraChange 从 GardenScene 透传到 CameraRig（正交平面模式与按自由矩形拟合）。
// 拖拽：useDragTool（地形射线 + 抓取偏移 + window 级监听）取代了虚拟接收面；controlsRef 与 CameraRig 共用，
// 按下时同步 controls.enabled=false，拖拽期间 OrbitControls enabled={!dragging} 兜底。
// CameraBridge.get() 每次取当前默认相机（切到正交相机后自动生效）。
// bridgeRef / sceneElementRef / sceneApiRef / onDragStart / onDragEnd 由 GardenScene 透传（均可选）。
export function GardenWorld({
  state,
  template,
  plantsById,
  editTarget,
  view,
  insets,
  fitToken,
  onCameraChange,
  cameraPresets,
  selection,
  onSelect,
  conflictSpecimenIds,
  dragging,
  setDragging,
  onMovePlant,
  onMoveTemplateItem,
  controlsRef,
  bridgeRef,
  sceneElementRef,
  sceneApiRef,
  onDragStart,
  onDragEnd
}) {
  const localBridgeRef = useRef(null);
  const bridge = bridgeRef || localBridgeRef;
  const templateRef = useLatestRef(template);
  const stateRef = useLatestRef(state);
  const dragTool = useDragTool({
    bridgeRef: bridge,
    controlsRef,
    templateRef,
    stateRef,
    plantsById,
    sceneElementRef,
    onMovePlant,
    onMoveTemplateItem,
    onSelect,
    onDragStart,
    onDragEnd,
    setDragging
  });
  useSceneApi({ sceneApiRef, dragTool, bridgeRef: bridge, templateRef });

  return (
    <>
      <CameraBridge bridgeRef={bridge} />
      <Environment template={template} view={view} />
      <Terrain template={template} interactive={editTarget === "build"} selection={selection} beginDrag={dragTool.beginDrag} onSelect={onSelect} />
      <Structures template={template} interactive={editTarget === "build"} selection={selection} beginDrag={dragTool.beginDrag} />
      <Planting
        state={state}
        template={template}
        plantsById={plantsById}
        interactive={editTarget === "plants"}
        selection={selection}
        conflictSpecimenIds={conflictSpecimenIds}
        beginDrag={dragTool.beginDrag}
      />
      <GhostProxy template={template} />
      <CameraRig
        view={view}
        template={template}
        presets={cameraPresets}
        dragging={dragging}
        insets={insets}
        fitToken={fitToken}
        onCameraChange={onCameraChange}
        controlsRef={controlsRef}
      />
      {view === "top" ? <PlanSymbols state={state} template={template} plantsById={plantsById} selection={selection} /> : null}
    </>
  );
}
