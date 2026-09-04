import { DragPlane } from "../interaction/DragPlane.jsx";
import { useDragSession } from "../interaction/useDragSession.js";
import { CameraRig } from "./cameras.jsx";
import { Environment } from "./Environment.jsx";
import { PlanSymbols } from "./PlanSymbols.jsx";
import { Planting } from "./Planting.jsx";
import { Structures } from "./Structures.jsx";
import { Terrain } from "./Terrain.jsx";

// 场景组合根：环境 + 地形 + 硬景观 + 种植 + 拖拽接收面 + 相机装置 + 平面符号槽。
// view / insets 从 GardenScene 透传到 CameraRig（plan 模式与布局拟合在阶段 1 接线）。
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
  controlsRef
}) {
  const { beginDrag, endDrag } = useDragSession({ dragging, setDragging, onSelect });

  return (
    <>
      <Environment template={template} view={view} />
      <Terrain template={template} interactive={editTarget === "build"} selection={selection} beginDrag={beginDrag} onSelect={onSelect} />
      <Structures template={template} interactive={editTarget === "build"} selection={selection} beginDrag={beginDrag} />
      <Planting
        state={state}
        template={template}
        plantsById={plantsById}
        interactive={editTarget === "plants"}
        selection={selection}
        conflictSpecimenIds={conflictSpecimenIds}
        beginDrag={beginDrag}
      />
      {dragging ? (
        <DragPlane
          template={template}
          state={state}
          dragging={dragging}
          endDrag={endDrag}
          onMovePlant={onMovePlant}
          onMoveTemplateItem={onMoveTemplateItem}
        />
      ) : null}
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
