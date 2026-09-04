import { Canvas } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { plantCenter, resolveSpecimenPositions } from "./geometry.js";
import { shouldIgnorePointerMissed } from "./interaction/useDragTool.js";
import { cameraPresetsFor } from "./scene/cameras.jsx";
import { GardenWorld } from "./scene/GardenWorld.jsx";
import { SceneToolbar } from "./scene/SceneToolbar.jsx";

// 指针交互：按在什么上面就拖什么 —— 空白处拖拽旋转视角，滚轮缩放，任何
// 模式下相机都不锁定。editTarget 决定"什么能被点选"：
//   "plants" 种植模式：只有植物可选可拖（单株直接拖，Shift+拖整组）；
//   "build"  建造模式：只有结构/床位/禁植区/台地可选可拖，植物不拦截点击。
// selection: { kind: "plant"|"area"|"exclusion"|"structure"|"terrace", id, index? }
//
// view / onViewChange：可选受控视角；不传时退回内部 state。insets 透传给场景相机。
// onDragStart / onDragEnd：拖拽批次回调（Workbench 接 store 的 beginBatch/endBatch/cancelBatch）；
// sceneApiRef：场景 API（beginAttach / endDrag / groundHitFromClient…），bridgeRef：相机桥 —— 都可选，
// 不传时场景内部自备 ref。data-view / data-dragging 走 React，data-camera 由 CameraRig 直写 DOM。
// 阶段 1 接缝：SEAM:drop-zone（section 上的 onDragOver/onDrop）、SEAM:scene-api（Canvas onCreated 里暴露给外部的场景 API）。
export function GardenScene({
  state,
  template,
  plantsById = {},
  editTarget = "plants",
  selection,
  onSelect = () => {},
  conflictSpecimenIds,
  onMovePlant,
  onMoveTemplateItem,
  captureRef,
  view: controlledView,
  onViewChange,
  insets,
  onDragStart,
  onDragEnd,
  sceneApiRef,
  bridgeRef
}) {
  const sectionRef = useRef(null);
  const localSceneApiRef = useRef(null);
  const sceneApi = sceneApiRef || localSceneApiRef;
  const [internalView, setInternalView] = useState("orbit");
  const view = controlledView === undefined ? internalView : controlledView;
  function setView(next) {
    if (controlledView === undefined) setInternalView(next);
    onViewChange?.(next);
  }
  const [dragging, setDragging] = useState(null);
  const controlsRef = useRef(null);
  const cameraPresets = useMemo(() => cameraPresetsFor(template), [template]);
  // SEAM:plan-mode —— 平面模式：fitToken 递增让 CameraRig 重新施加预设/拟合；
  // data-camera 直写 DOM（不走 React state），供 Playwright 读取相机快照。
  const [fitToken, setFitToken] = useState(0);
  const handleCameraChange = useCallback((snapshot) => {
    if (sectionRef.current) sectionRef.current.dataset.camera = JSON.stringify(snapshot);
  }, []);
  // 视图切换中途的拖拽一律结束（相机换了，射线不再成立）：先让拖拽工具收尾
  // （结算撤销批次、恢复 controls、清光标），再兜底清掉 data-dragging。
  useEffect(() => {
    sceneApi.current?.endDrag?.();
    setDragging(null);
  }, [view]);
  function fitGarden() {
    setFitToken((current) => current + 1);
  }
  function resetView() {
    setView("orbit");
    setFitToken((current) => current + 1);
  }
  const signature = useMemo(() => {
    const plantsPart = state.plants.map((plant) => {
      const [x, z] = plantCenter(plant);
      const specimens = resolveSpecimenPositions(template, plant).map((specimen) => `${specimen.id}:${specimen.x}:${specimen.z}`).join(",");
      return `${plant.plantId}:${plant.color}:${plant.count}:${plant.enabled}:${x}:${z}:${specimens}|${plant.plantId}:${x}:${z}`;
    }).join("|");
    const structuresPart = (template?.structures || []).map((structure) =>
      `${structure.id}:${structure.kind}:${structure.x}:${structure.z}:${structure.width}:${structure.depth}:${structure.height}`
    ).join("|");
    const areasPart = [...(template?.plantableAreas || []), ...(template?.exclusionAreas || [])].map((area) =>
      `${area.id}:${area.x}:${area.z}:${area.width || area.radius || 0}:${area.depth || 0}`
    ).join("|");
    return `${plantsPart}§${structuresPart}§${areasPart}`;
  }, [state, template]);

  return (
    <section
      ref={sectionRef}
      className="scene-panel"
      aria-label="交互式 3D 花园场景"
      data-scene-signature={signature}
      data-view={view}
      data-dragging={dragging ? "true" : "false"}
    >{/* SEAM:drop-zone */}
      {import.meta.env.MODE === "test" ? (
        <div className="scene-test-canvas" role="img" aria-label="3D 场景测试渲染器" />
      ) : (
        <Canvas
          shadows
          camera={{ position: cameraPresets[view].position, fov: 45 }}
          dpr={[1, 2]}
          gl={{ preserveDrawingBuffer: true }}
          onCreated={({ gl }) => {
            // SEAM:scene-api
            if (captureRef) {
              captureRef.current = () => gl.domElement.toDataURL("image/png");
            }
          }}
          onPointerMissed={() => {
            // 拖动超过 3px 松手 / attach 落下后的 click 不算点空，否则会取消刚拖完的选中
            if (shouldIgnorePointerMissed()) return;
            onSelect(null);
          }}
        >
          <Suspense fallback={null}>
            <GardenWorld
              state={state}
              template={template}
              plantsById={plantsById}
              editTarget={editTarget}
              view={view}
              insets={insets}
              fitToken={fitToken}
              onCameraChange={handleCameraChange}
              cameraPresets={cameraPresets}
              selection={selection}
              onSelect={onSelect}
              conflictSpecimenIds={conflictSpecimenIds}
              dragging={dragging}
              setDragging={setDragging}
              onMovePlant={onMovePlant}
              onMoveTemplateItem={onMoveTemplateItem}
              controlsRef={controlsRef}
              bridgeRef={bridgeRef}
              sceneElementRef={sectionRef}
              sceneApiRef={sceneApi}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            />
          </Suspense>
        </Canvas>
      )}
      <SceneToolbar view={view} onView={setView} onFit={fitGarden} onReset={resetView} />
    </section>
  );
}
