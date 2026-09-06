import { Canvas } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { plantCenter, resolveSpecimenPositions } from "./geometry.js";
import { MarqueeOverlay } from "./interaction/MarqueeOverlay.jsx";
import { useCanvasDropZone } from "./interaction/paletteDrag.js";
import { shouldIgnorePointerMissed, useLatestRef } from "./interaction/useDragTool.js";
import { cameraPresetsFor } from "./scene/cameras.jsx";
import { GardenWorld } from "./scene/GardenWorld.jsx";
import { SceneToolbar } from "./scene/SceneToolbar.jsx";

// 指针交互：按在什么上面就拖什么 —— 空白处拖拽旋转视角，滚轮缩放，任何
// 模式下相机都不锁定。editTarget 决定"什么能被点选"：
//   "plants" 种植模式：只有植物可选可拖（单株直接拖，Shift+拖整组）；
//   "build"  建造模式：只有结构/床位/禁植区/台地可选可拖，植物不拦截点击。
// selection: { kind: "plant"|"area"|"exclusion"|"surface"|"structure"|"terrace", id, index? }
//
// view / onViewChange：可选受控视角；不传时退回内部 state。insets 透传给场景相机。
// onDragStart / onDragEnd：拖拽批次回调（Workbench 接 store 的 beginBatch/endBatch/cancelBatch）；
// onResizeTemplateItem(kind, id, patch)：缩放 / 旋转手柄每帧的补丁（Workbench 接 updateTemplateItem）；
// onMoveVertex(areaKind, id, index, x, z) / onInsertVertex(areaKind, id, index, at)：多边形顶点手柄（Workbench 接 moveVertex / insertVertex）；
// onCommitPolygon(spec, points) / onCancelPolygon(spec) / onRejectPolygon(reason)：多边形绘制工具的闭合 / 取消 / 拒绝回调；
// onPlaceFromPalette(payload, x, z)：从库拖入画布的落点回调（无相机桥时 x/z 为 undefined，调用方退回 nextDropPoint）；
// sceneApiRef：场景 API（beginAttach / endDrag / groundHitFromClient…），bridgeRef：相机桥 —— 都可选，
// 不传时场景内部自备 ref。data-view / data-dragging 走 React，data-camera 由 CameraRig 直写 DOM。
// 阶段 1 接缝：SEAM:drop-zone（section 上的 dragenter/dragover/dragleave/drop + .is-drop-target）、
// SEAM:scene-api（Canvas onCreated 里暴露给外部的场景 API）。
// 阶段 2B（多选，F4）：extra（追加选中项）与 selection 一起构成选择集；onToggleSelect(item)（⌘ / Ctrl 点击）、
// onSelectMany(items)（框选）、onMoveItems(group, dx, dz)（群移每帧）透传给 GardenWorld；MarqueeOverlay（.marquee-rect）挂在 section 里。
// 阶段 2B（植物刷，F5）：onBrushStamp(groupId, x, z) —— 刷子每次落株（Workbench 接 editor.brushStamp）。
export function GardenScene({
  state,
  template,
  plantsById = {},
  editTarget = "plants",
  selection,
  extra,
  onSelect = () => {},
  onToggleSelect,
  onSelectMany,
  onMoveItems,
  onBrushStamp,
  conflictSpecimenIds,
  onMovePlant,
  onMoveTemplateItem,
  onResizeTemplateItem,
  onMoveVertex,
  onInsertVertex,
  onCommitPolygon,
  onCancelPolygon,
  onRejectPolygon,
  captureRef,
  view: controlledView,
  onViewChange,
  insets,
  onDragStart,
  onDragEnd,
  onPlaceFromPalette,
  sceneApiRef,
  bridgeRef
}) {
  const sectionRef = useRef(null);
  const localSceneApiRef = useRef(null);
  const sceneApi = sceneApiRef || localSceneApiRef;
  const localBridgeRef = useRef(null);
  const bridge = bridgeRef || localBridgeRef;
  const templateRef = useLatestRef(template);
  // SEAM:drop-zone —— 从库拖入：MIME 门控的 dragover/drop（外部文件拖入不受影响），幽灵落点 rAF 节流更新；
  // 测试桩模式（无 Canvas / 相机桥）下 section 仍是拖入目标，落点退回调用方的 nextDropPoint。
  const { isDropTarget, dropZoneProps } = useCanvasDropZone({ bridgeRef: bridge, templateRef, onDrop: onPlaceFromPalette });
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
    // SEAM:scene-signature —— 区域段只在末尾追加（测试 / 脚本按子串断言旧前缀）：
    //   `${id}:${x}:${z}:${width||radius||0}:${depth||0}` + `:${shape||"rectangle"}:${surface||""}:${points 用 x/z;x/z}`；
    //   surfaces 作为新的一段追加在禁植区之后。
    const areaSignature = (area) =>
      `${area.id}:${area.x}:${area.z}:${area.width || area.radius || 0}:${area.depth || 0}` +
      `:${area.shape || "rectangle"}:${area.surface || ""}:${(area.points || []).map(([px, pz]) => `${px}/${pz}`).join(";")}`;
    const areasPart = [...(template?.plantableAreas || []), ...(template?.exclusionAreas || [])].map(areaSignature).join("|");
    const surfacesPart = (template?.surfaces || []).map(areaSignature).join("|");
    return `${plantsPart}§${structuresPart}§${areasPart}§${surfacesPart}`;
  }, [state, template]);

  return (
    <section
      ref={sectionRef}
      className={`scene-panel${isDropTarget ? " is-drop-target" : ""}`}
      aria-label="交互式 3D 花园场景"
      data-scene-signature={signature}
      data-view={view}
      data-dragging={dragging ? "true" : "false"}
      {...dropZoneProps}
    >{/* SEAM:drop-zone */}
      {import.meta.env.MODE === "test" ? (
        <div className="scene-test-canvas" role="img" aria-label="3D 场景测试渲染器" />
      ) : (
        <Canvas
          shadows={/* SEAM:renderer —— PCFShadowMap（r185 已弃用 PCFSoft；Environment 的太阳光按此调 bias / radius） */ { type: THREE.PCFShadowMap }}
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
            // 拖拽 / attach 进行中（interactionStore.drag 非空）、多边形绘制中（interactionStore.draw 非空）、
            // 拖动超过 3px 松手或 attach 落下后的 click 都不算点空，否则会取消刚放下的对象的选中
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
              extra={extra}
              onSelect={onSelect}
              onToggleSelect={onToggleSelect}
              onSelectMany={onSelectMany}
              onMoveItems={onMoveItems}
              onBrushStamp={onBrushStamp}
              conflictSpecimenIds={conflictSpecimenIds}
              dragging={dragging}
              setDragging={setDragging}
              onMovePlant={onMovePlant}
              onMoveTemplateItem={onMoveTemplateItem}
              onResizeTemplateItem={onResizeTemplateItem}
              onMoveVertex={onMoveVertex}
              onInsertVertex={onInsertVertex}
              onCommitPolygon={onCommitPolygon}
              onCancelPolygon={onCancelPolygon}
              onRejectPolygon={onRejectPolygon}
              controlsRef={controlsRef}
              bridgeRef={bridge}
              sceneElementRef={sectionRef}
              sceneApiRef={sceneApi}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            />
          </Suspense>
        </Canvas>
      )}
      <MarqueeOverlay />
      <SceneToolbar view={view} onView={setView} onFit={fitGarden} onReset={resetView} />
    </section>
  );
}
