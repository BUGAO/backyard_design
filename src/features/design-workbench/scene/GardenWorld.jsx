import { useEffect, useMemo, useRef } from "react";

import { templateSize } from "../geometry.js";
import { CameraBridge } from "../interaction/CameraBridge.jsx";
import { clearCursor, setCursor } from "../interaction/cursor.js";
import { GhostProxy } from "../interaction/GhostProxy.jsx";
import { selectBrush, selectPlanStyle, useInteraction } from "../interaction/interactionStore.js";
import { useSceneApi } from "../interaction/sceneApi.js";
import { createSnapper } from "../interaction/snapping.js";
import { BRUSH_CURSOR, useDragTool, useLatestRef } from "../interaction/useDragTool.js";
import { useMarqueeTool } from "../interaction/useMarqueeTool.js";
import { usePolygonDraw } from "../interaction/usePolygonDraw.js";
import { selectionSetOf } from "../store/selectionSet.js";
import { CameraRig } from "./cameras.jsx";
import { ContactBlobs } from "./ContactBlobs.jsx";
import { DragDimensions } from "./DragDimensions.jsx";
import { Environment } from "./Environment.jsx";
import { PlanSymbols } from "./PlanSymbols.jsx";
import { Planting } from "./Planting.jsx";
import { SnapGuides } from "./SnapGuides.jsx";
import { Structures } from "./Structures.jsx";
import { Terrain } from "./Terrain.jsx";
import { ToneExposure } from "./ToneExposure.jsx";
import { TransformHandles } from "./TransformHandles.jsx";

// 场景组合根：相机桥 + 曝光（按视角）+ 环境 + 地形（含表面 / 多边形顶点手柄 / 绘制预览）+ 硬景观 + 种植 + 幽灵代理体
// + 缩放旋转手柄 + 吸附引导线 + 拖动尺寸标注 + 相机装置 + 平面符号。
// view / insets / fitToken / onCameraChange 从 GardenScene 透传到 CameraRig（正交平面模式与按自由矩形拟合）。
// 拖拽：useDragTool（地形射线 + 抓取偏移 + window 级监听）取代了虚拟接收面；controlsRef 与 CameraRig 共用，
// 按下时同步 controls.enabled=false，拖拽期间 OrbitControls enabled={!dragging} 兜底。
// CameraBridge.get() 每次取当前默认相机（切到正交相机后自动生效）。
// bridgeRef / sceneElementRef / sceneApiRef / onDragStart / onDragEnd 由 GardenScene 透传（均可选）。
//
// 阶段 2A 接线：
//   - 吸附：createSnapper 只建一次（templateRef / stateRef / viewRef 都是稳定 ref，调用时才读），交给 useDragTool 的
//     snapper 接缝（move / edge / size / angle / end）；SnapGuides 画引导线，DragDimensions 画尺寸标注。
//   - 手柄：TransformHandles 只在建造模式为选中的矩形 / 圆形项渲染，按下经 beginDrag({ kind: "handle" }) 进入
//     手柄会话，每帧补丁走 onResizeTemplateItem（Workbench 接 updateTemplateItem）。
//   - 平面符号：planStyle === "symbols" 时隐藏叶片（Planting foliageVisible），只留冠幅圆；仅 plan 视角生效。
//   - 多边形：usePolygonDraw（window 级监听，OrbitControls 保持可用）经场景 API 暴露 beginDraw / cancelDraw / finishDraw /
//     isDrawing，闭合 / 取消 / 拒绝回调透传给 Workbench；顶点手柄（Terrain 的 PolygonHandles）按下经 beginDrag({ kind: "vertex" })
//     进入拖拽会话，每帧 onMoveVertex（插入手柄先 onInsertVertex）。
// 阶段 2B 接线（多选，F4）：
//   - 选择集 = [selection, ...extra]（extra 由 GardenScene 透传）：Terrain / Structures / Planting / PlanSymbols 按集合画足迹 / 光环 / 描边；
//     TransformHandles 与多边形顶点手柄只为单选渲染（集合 > 1 项时不挂）。
//   - useDragTool 的多选接缝：onToggleSelect（⌘ / Ctrl 点击）、getSelectedItems（群移判定）、onMoveItems（群移每帧）。
//   - useMarqueeTool：plan 视角 Shift+左拖空白 / 工具条「框选模式」下左拖空白 → 框选 → onSelectMany。
// 阶段 2B 接线（植物刷，F5）：
//   - interactionStore.brush 非空时挂一块不可见的全园 BrushCatcher 平面（唯一带 onPointerDown 的对象：Planting 此时不交互），
//     按下经 beginDrag({ kind: "brush", id: groupId }) 进入刷子会话，每次落株 onBrushStamp(groupId, x, z)；光标十字（tool 层）。
const BRUSH_CURSOR_OWNER = "brush";
// 刷子命中面比花园大一圈：笔迹划出花园边界时会话不断（落点由命令按床位拒绝）。
export const BRUSH_CATCHER_MARGIN_M = 6;

// 植物刷的命中面：不可见（three 的 Raycaster / r3f 事件都不过滤 visible），贴地一块比花园大一圈的平面，
// 只带 onPointerDown → beginDrag({ kind: "brush", id: groupId })；地面点由拖拽工具的地形射线求解，不用这块面的交点。
export function BrushCatcher({ template, groupId, beginDrag }) {
  const { widthM, depthM } = templateSize(template);
  return (
    <mesh
      name="brush-catcher"
      visible={false}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.002, 0]}
      onPointerDown={(event) => beginDrag(event, { kind: "brush", id: groupId })}
    >
      <planeGeometry args={[widthM + BRUSH_CATCHER_MARGIN_M * 2, depthM + BRUSH_CATCHER_MARGIN_M * 2]} />
      <meshBasicMaterial />
    </mesh>
  );
}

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
  extra,
  onSelect,
  onToggleSelect,
  onSelectMany,
  onMoveItems,
  onBrushStamp,
  conflictSpecimenIds,
  dragging,
  setDragging,
  onMovePlant,
  onMoveTemplateItem,
  onResizeTemplateItem,
  onMoveVertex,
  onInsertVertex,
  onCommitPolygon,
  onCancelPolygon,
  onRejectPolygon,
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
  const viewRef = useLatestRef(view);
  const editTargetRef = useLatestRef(editTarget);
  const plantsByIdRef = useLatestRef(plantsById);
  const snapper = useMemo(() => createSnapper({ templateRef, stateRef, viewRef }), [templateRef, stateRef, viewRef]);
  // 选择集（多选）：extra 为空时与单选等价；集合 > 1 项时手柄不挂
  const selectionSet = useMemo(() => selectionSetOf(selection, extra), [selection, extra]);
  const singleSelection = selectionSet.length > 1 ? null : selection;
  const selectedItemsRef = useLatestRef(selectionSet);
  const planStyle = useInteraction(selectPlanStyle);
  // 植物刷：装上时 Planting 不再接管按下（否则按在既有株上会变成拖株），BrushCatcher 接全部按下；光标十字
  const brush = useInteraction(selectBrush);
  const brushing = Boolean(brush) && editTarget === "plants";
  useEffect(() => {
    if (!brushing) return undefined;
    setCursor("tool", BRUSH_CURSOR, BRUSH_CURSOR_OWNER);
    return () => clearCursor("tool", BRUSH_CURSOR_OWNER);
  }, [brushing]);
  // 「平面符号」（仅平面视角）：植株与现有乔木都只留冠幅圆 / 描边，叶片与树冠隐藏
  const foliageVisible = view !== "top" || planStyle !== "symbols";
  const build = editTarget === "build";
  const dragTool = useDragTool({
    bridgeRef: bridge,
    controlsRef,
    templateRef,
    stateRef,
    plantsById,
    sceneElementRef,
    snapper,
    onMovePlant,
    onMoveTemplateItem,
    onResizeTemplateItem,
    onMoveVertex,
    onInsertVertex,
    onSelect,
    onToggleSelect,
    getSelectedItems: () => selectedItemsRef.current,
    onMoveItems,
    onBrushStamp,
    onDragStart,
    onDragEnd,
    setDragging
  });
  useMarqueeTool({
    bridgeRef: bridge,
    controlsRef,
    templateRef,
    stateRef,
    plantsByIdRef,
    editTargetRef,
    viewRef,
    sceneElementRef,
    onSelectMany
  });
  const drawTool = usePolygonDraw({
    bridgeRef: bridge,
    templateRef,
    sceneElementRef,
    onCommit: onCommitPolygon,
    onCancel: onCancelPolygon,
    onReject: onRejectPolygon
  });
  useSceneApi({ sceneApiRef, dragTool, drawTool, bridgeRef: bridge, templateRef });

  return (
    <>
      <CameraBridge bridgeRef={bridge} />
      <ToneExposure view={view} />
      <Environment template={template} view={view} />
      <Terrain template={template} interactive={build} selection={singleSelection} selectionSet={selectionSet} beginDrag={dragTool.beginDrag} onSelect={onSelect} />
      <Structures template={template} interactive={build} selectionSet={selectionSet} beginDrag={dragTool.beginDrag} foliageVisible={foliageVisible} plan={view === "top"} />
      <Planting
        state={state}
        template={template}
        plantsById={plantsById}
        interactive={editTarget === "plants" && !brushing}
        selectionSet={selectionSet}
        conflictSpecimenIds={conflictSpecimenIds}
        beginDrag={dragTool.beginDrag}
        foliageVisible={foliageVisible}
        plan={view === "top"} // SEAM:plant-plan —— 平面模式下造型体不投阴影
      />
      {/* SEAM:brush —— 植物刷装上时的全园命中面（无视觉），按下即开刷子会话 */}
      {brushing ? <BrushCatcher template={template} groupId={brush.groupId} beginDrag={dragTool.beginDrag} /> : null}
      {/* SEAM:contact-blobs —— 接触阴影贴片（一个 InstancedMesh），平面模式不挂 */}
      {view === "top" ? null : <ContactBlobs state={state} template={template} plantsById={plantsById} />}
      <TransformHandles template={template} selection={singleSelection} interactive={build} beginDrag={dragTool.beginDrag} />
      <SnapGuides template={template} view={view} />
      <DragDimensions template={template} state={state} plantsById={plantsById} />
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
      {view === "top" ? <PlanSymbols state={state} template={template} plantsById={plantsById} selection={selectionSet} /> : null}
    </>
  );
}
