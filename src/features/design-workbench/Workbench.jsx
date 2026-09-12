import { AlertTriangle, Check, ChevronLeft, ChevronRight, CloudUpload, Save } from "lucide-react";
import { useRef, useState } from "react";

import { SelectionCard } from "./cards/SelectionCard.jsx";
import { GardenScene } from "./GardenScene.jsx";
import { useEditorShortcuts } from "./hooks/useEditorShortcuts.js";
import { isDragging, isDrawing, selectBrush, toggleMarqueeMode, useInteraction } from "./interaction/interactionStore.js";
import { useOverlayInsets } from "./layout/useOverlayInsets.js";
import { BuildPanel } from "./panels/BuildPanel.jsx";
import { DesignBar } from "./panels/DesignBar.jsx";
import { HistoryControls } from "./panels/HistoryControls.jsx";
import { PlantEditor } from "./panels/PlantPanel.jsx";
import { RulePanel } from "./panels/ScorePanel.jsx";
import { VersionPanel } from "./panels/VersionPanel.jsx";
import { PlantingPack } from "./PlantingPack.jsx";
import { EditorStoreProvider } from "./store/EditorStoreProvider.jsx";
import { useDesignEditor } from "./store/useDesignEditor.js";
import { VersionReview } from "./VersionReview.jsx";

// 工作台容器：编辑器状态来自 useDesignEditor，这里只保留面板开合等 UI 状态与布局 JSX。
//
// 阶段 1 接线（按标记）：
//   SEAM:shortcuts            useEditorShortcuts：⌘Z/⇧⌘Z、Delete、Esc、方向键、R；拖拽进行中全部放行
//   SEAM:history-controls     顶栏撤销 / 重做 / 快捷键说明按钮
//   SEAM:plan-layout          俯视 = 正交平面模式：<main> 的 plan-mode class 与 data-view、右栏自动收起、浮层 insets
//   SEAM:selection-card-dock  左栏打开时选中卡停靠进左栏
//   SEAM:drag-batch           GardenScene 的 onDragStart / onDragEnd ↔ store 的 beginBatch / endBatch / cancelBatch
//                             （一次拖拽一条历史；Esc 取消拖拽回滚到批次起点）
//   SEAM:drop-zone            从库拖入画布：GardenScene 的 onPlaceFromPalette ↔ editor.placeFromPalette；
//                             点击库按钮走 attach 模式（editor 内部经 sceneApiRef.beginAttach 吸附到指针）
// 阶段 2A 接线：
//   SEAM:resize               缩放 / 旋转手柄：GardenScene 的 onResizeTemplateItem ↔ editor.updateTemplateItem
//                             （每帧一个补丁，批次仍由 onDragStart / onDragEnd 收口成一条「调整X尺寸」/「旋转X」历史）
//   SEAM:surfaces             表面与床位 / 禁植区共用 AreaCard（表面类型下拉）；拖入画布的表面 payload 走 editor.placeFromPalette
//   SEAM:polygon              多边形绘制与顶点编辑：建造面板的多边形 / 表面按钮 ↔ editor.drawPolygonArea；GardenScene 的
//                             onCommitPolygon / onCancelPolygon / onRejectPolygon ↔ editor.commitPolygon / cancelPolygon / rejectPolygon，
//                             onMoveVertex / onInsertVertex ↔ editor.dragVertex（吸附后的点不再吸网格）/ insertVertex；
//                             绘制中快捷键放行（isDrawing）；种植 / 建造切换（switchEditTarget）先取消绘制
// 阶段 2B 接线（多选，F4）：
//   SEAM:multi-select         GardenScene 的 extra / onToggleSelect / onSelectMany / onMoveItems ↔ editor 的 extra / toggleSelect /
//                             selectMany / moveItems；植物列表行 ⌘ / Ctrl + 点击加选；快捷键 ⌘D 复制、⌘A 全选、M 框选模式、
//                             Esc 先取消加选（clearExtra）；SelectionCard 在 extra 非空时显示多选卡
// 阶段 2B 接线（植物刷，F5）：
//   SEAM:brush                快捷键 B 按住 / 松开 ↔ editor.armBrush / disarmBrush，Esc 退出（exitBrush，在取消加选之前）；
//                             植物列表行「用X刷种」↔ editor.toggleStickyBrush；GardenScene 的 onBrushStamp ↔ editor.brushStamp
// 阶段 3 接线（单文档 + 自动保存）：
//   SEAM:autosave             布局住在设计里（state.layout），不再有「保存布局」按钮与"未保存布局"提示；顶栏 SaveState 显示
//                             editor.saveState（已自动保存 / 有改动 / 保存中 / 失败重试），「保存设计」与 ⌘S 走 editor.saveDesign 立即写回
export function Workbench({ api, editorOptions }) {
  const editor = useDesignEditor(api, editorOptions);
  const brush = useInteraction(selectBrush); // SEAM:brush
  // SEAM:shortcuts
  const [legendOpen, setLegendOpen] = useState(false);
  useEditorShortcuts({
    // 拖拽进行中（interactionStore.drag 非空）不处理任何键：Esc 交给拖拽工具取消，其余键不改文档；
    // 多边形绘制中（interactionStore.draw 非空）同样放行：Enter / Esc / ⌫ 交给绘制工具
    isDragging,
    isDrawing,
    undo: editor.undo,
    redo: editor.redo,
    clearSelection: () => editor.setSelection(null),
    deleteSelection: editor.deleteSelection,
    nudgeSelection: editor.nudgeSelection,
    rotateSelection: editor.rotateSelection,
    cancelPlacement: editor.cancelPlacement,
    // SEAM:autosave
    save: () => editor.saveDesign().catch((saveError) => editor.setError(saveError.message)),
    // SEAM:multi-select
    duplicateSelection: editor.duplicateSelection,
    selectAll: editor.selectAll,
    clearExtra: editor.clearExtra,
    toggleMarquee: () => {
      toggleMarqueeMode();
      return true;
    },
    // SEAM:brush
    armBrush: () => editor.armBrush(),
    disarmBrush: editor.disarmBrush,
    exitBrush: editor.exitBrush,
    toggleLegend: () => setLegendOpen((current) => !current),
    closeLegend: () => {
      if (!legendOpen) return false;
      setLegendOpen(false);
      return true;
    }
  });
  const {
    templates,
    plants,
    designs,
    design,
    state,
    template,
    saveState,
    evaluation,
    versions,
    selectedVersion,
    versionNotes,
    selection,
    extra,
    editTarget,
    comparisonVersionId,
    status,
    error,
    plantsById,
    conflictSpecimenIds,
    setSelection,
    toggleSelect,
    selectMany,
    moveItems,
    setSelectedVersion,
    setVersionNotes,
    setComparisonVersionId,
    setStatus,
    setError,
    openDesign,
    updatePlant,
    movePlant,
    removePlant,
    addPlant,
    addCustomPlant,
    setTemplateMeta,
    moveTemplateItem,
    updateTemplateItem,
    removeTemplateItem,
    updateZone,
    addBed,
    addExclusion,
    addTerrace,
    addStructure,
    drawPolygonArea,
    commitPolygon,
    cancelPolygon,
    rejectPolygon,
    dragVertex,
    insertVertex,
    resetTerrain,
    switchEditTarget,
    saveDesign,
    saveVersion,
    restoreVersion,
    updateVersion,
    createNewDesign,
    deleteCurrentDesign,
    selectRule,
    onDragStart,
    onDragEnd,
    placeFromPalette,
    sceneApiRef,
    bridgeRef
  } = editor;
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightTab, setRightTab] = useState("score");
  const [rightOpen, setRightOpen] = useState(true);
  const captureRef = useRef(null);
  // SEAM:plan-layout —— 视角提升到这里：plan（俯视=正交平面）模式自动收起右栏（离开时恢复）、
  // 左栏变窄，并把各浮层量出的 insets 交给场景相机做"按自由矩形拟合"。
  const [view, setView] = useState("orbit");
  const planRestoreRef = useRef(null);
  const shellRef = useRef(null);
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const topbarRef = useRef(null);
  const modeRef = useRef(null);
  const planMode = view === "top";
  function changeView(next) {
    if (next === view) return;
    if (next === "top") {
      planRestoreRef.current = { rightOpen };
      setRightOpen(false);
    } else if (planMode) {
      setRightOpen(planRestoreRef.current?.rightOpen ?? true);
      planRestoreRef.current = null;
    }
    setView(next);
  }
  // 保存状态（saveState）不参与测量：文档编辑不能改变插入量，否则建造模式拖拽的第一帧就会重设相机。
  const insets = useOverlayInsets(
    shellRef,
    { leftRef, rightRef, topbarRef, modeRef },
    [leftOpen, rightOpen, editTarget, view, Boolean(error)]
  );
  // SEAM:selection-card-dock —— 左栏打开时选中卡停靠进左栏（面板之后），收起时仍浮在左下。
  const selectionCard = (
    <SelectionCard
      selection={selection}
      state={state}
      template={template}
      plantsById={plantsById}
      onSelect={setSelection}
      movePlant={movePlant}
      updatePlant={updatePlant}
      removePlant={removePlant}
      updateTemplateItem={updateTemplateItem}
      removeTemplateItem={removeTemplateItem}
      updateZone={updateZone}
      onAlignSelection={editor.alignSelection}
      onDistributeSelection={editor.distributeSelection}
      onDuplicateSelection={editor.duplicateSelection}
      onDeleteSelection={editor.deleteSelection}
    />
  );

  return (
    <EditorStoreProvider store={editor.store}>
      <main ref={shellRef} className={`studio-shell${planMode ? " plan-mode" : ""}`} data-view={view}>{/* SEAM:plan-layout */}
        <div className="studio-canvas">
          <GardenScene
            state={state}
            template={template}
            plantsById={plantsById}
            editTarget={editTarget}
            selection={selection}
            extra={extra}
            onSelect={setSelection}
            onToggleSelect={toggleSelect}
            onSelectMany={selectMany}
            onMoveItems={moveItems}
            onBrushStamp={editor.brushStamp} // SEAM:brush
            conflictSpecimenIds={conflictSpecimenIds}
            onMovePlant={movePlant}
            onMoveTemplateItem={moveTemplateItem}
            onResizeTemplateItem={updateTemplateItem}
            onMoveVertex={dragVertex}
            onInsertVertex={insertVertex}
            onCommitPolygon={commitPolygon}
            onCancelPolygon={cancelPolygon}
            onRejectPolygon={rejectPolygon}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onPlaceFromPalette={placeFromPalette}
            sceneApiRef={sceneApiRef}
            bridgeRef={bridgeRef}
            captureRef={captureRef}
            view={view}
            onViewChange={changeView}
            insets={insets}
          />
        </div>

        <div ref={modeRef} className="mode-toggle" role="tablist" aria-label="编辑目标切换">
          <button
            type="button"
            className={editTarget === "plants" ? "active" : ""}
            onClick={() => switchEditTarget("plants")}
            aria-label="种植模式"
          >
            🌱 种植
          </button>
          <button
            type="button"
            className={editTarget === "build" ? "active" : ""}
            onClick={() => switchEditTarget("build")}
            aria-label="建造模式"
          >
            🧱 建造
          </button>
        </div>

        <header ref={topbarRef} className="studio-topbar">
          <h1>花境设计工作台</h1>
          <DesignBar
            designs={designs}
            design={design}
            templates={templates}
            onSelect={(id) => {
              const target = designs.find((candidate) => candidate.id === id);
              if (target) openDesign(target).catch((openError) => setError(openError.message));
            }}
            onCreate={(payload) => createNewDesign(payload).catch((createError) => setError(createError.message))}
            onDelete={() => deleteCurrentDesign().catch((deleteError) => setError(deleteError.message))}
          />
          <div className="topbar-actions">
            {/* SEAM:history-controls */}
            <HistoryControls
              canUndo={editor.canUndo}
              canRedo={editor.canRedo}
              undoLabel={editor.undoLabel}
              redoLabel={editor.redoLabel}
              onUndo={editor.undo}
              onRedo={editor.redo}
              legendOpen={legendOpen}
              setLegendOpen={setLegendOpen}
            />
            {/* SEAM:autosave */}
            <SaveStateBadge saveState={saveState} />
            <button type="button" onClick={() => saveDesign().catch((saveError) => setError(saveError.message))} aria-label="保存设计" title="立即保存（⌘S）；每次改动后也会自动保存">
              <Save size={15} /> 保存设计
            </button>
            <button
              type="button"
              className={`score-pill${(evaluation?.overallScore ?? 100) < 70 ? " low" : ""}`}
              onClick={() => {
                setRightTab("score");
                setRightOpen(true);
              }}
              aria-label="查看规则评分"
            >
              评分 {evaluation?.overallScore ?? "--"}
            </button>
            <span className="status-pill" title={status}>{status}</span>
          </div>
        </header>

        {error ? <p className="error-banner studio-error">{error}</p> : null}

        <aside ref={leftRef} className={`studio-panel studio-left${leftOpen ? "" : " collapsed"}`}>
          <button type="button" className="panel-collapse" onClick={() => setLeftOpen((current) => !current)} aria-label={leftOpen ? "收起左侧面板" : "展开左侧面板"}>
            {leftOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            {leftOpen ? "" : editTarget === "build" ? "建造" : "植物"}
          </button>
          {leftOpen && editTarget === "plants" ? (
            <PlantEditor
              state={state}
              plants={plants}
              plantsById={plantsById}
              selection={selection}
              extra={extra} // SEAM:multi-select（加选的行也要高亮）
              onSelectPlant={(groupId, event) => {
                const item = { kind: "plant", id: groupId, index: null };
                if (event?.metaKey || event?.ctrlKey) toggleSelect(item); // SEAM:multi-select
                else setSelection(item);
              }}
              updatePlant={updatePlant}
              removePlant={removePlant}
              addPlant={addPlant}
              addCustomPlant={addCustomPlant}
              brushGroupId={brush?.sticky ? brush.groupId : null} // SEAM:brush
              onBrushPlant={editor.toggleStickyBrush}
            />
          ) : null}
          {leftOpen && editTarget === "build" ? (
            <BuildPanel
              template={template}
              onMeta={setTemplateMeta}
              onAddBed={addBed}
              onAddExclusion={addExclusion}
              onAddTerrace={addTerrace}
              onAddStructure={addStructure}
              onDrawPolygon={drawPolygonArea}
              onReset={resetTerrain}
            />
          ) : null}
          {leftOpen ? selectionCard : null}{/* SEAM:selection-card-dock */}
        </aside>

        <aside ref={rightRef} className={`studio-panel studio-right${rightOpen ? "" : " collapsed"}`}>
          <div className="right-tabs" role="tablist" aria-label="工作台面板切换">
            {[["score", "评分"], ["versions", "版本"], ["render", "效果图"], ["pack", "清单"]].map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={rightTab === key && rightOpen ? "active" : ""}
                onClick={() => {
                  if (rightTab === key && rightOpen) {
                    setRightOpen(false);
                  } else {
                    setRightTab(key);
                    setRightOpen(true);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {rightOpen ? (
            <div className="right-body">
              {rightTab === "score" ? (
                <RulePanel evaluation={evaluation} onSelectRule={selectRule} />
              ) : null}
              {rightTab === "versions" ? (
                <VersionPanel
                  versions={versions}
                  selectedVersion={selectedVersion}
                  versionNotes={versionNotes}
                  setVersionNotes={setVersionNotes}
                  saveVersion={() => saveVersion().catch((saveError) => setError(saveError.message))}
                  restoreVersion={restoreVersion}
                  selectVersion={setSelectedVersion}
                  comparisonVersionId={comparisonVersionId}
                  setComparisonVersionId={setComparisonVersionId}
                />
              ) : null}
              {rightTab === "render" ? (
                <VersionReview api={api} version={selectedVersion} onVersionUpdate={updateVersion} onStatus={setStatus} captureRef={captureRef} />
              ) : null}
              {rightTab === "pack" ? <PlantingPack api={api} versionId={selectedVersion?.id} /> : null}
            </div>
          ) : null}
        </aside>

        {/* SEAM:selection-card-dock */}
        {leftOpen ? null : selectionCard}
      </main>
    </EditorStoreProvider>
  );
}

// 顶栏保存状态（SEAM:autosave）：文案与 data-status 供验收脚本读取。
export function saveStateLabel(saveState) {
  switch (saveState?.status) {
    case "saving":
      return "保存中…";
    case "dirty":
      return "有改动，稍后自动保存";
    case "error":
      return `保存失败，将自动重试${saveState.error ? `：${saveState.error}` : ""}`;
    case "saved": {
      const at = saveState.savedAt ? new Date(saveState.savedAt) : null;
      const time = at && !Number.isNaN(at.getTime()) ? ` ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : "";
      return `已自动保存${time}`;
    }
    default:
      return "";
  }
}

function SaveStateBadge({ saveState }) {
  const label = saveStateLabel(saveState);
  if (!label) return null;
  const Icon = saveState.status === "error" ? AlertTriangle : saveState.status === "saved" ? Check : CloudUpload;
  return (
    <span className="save-state" data-status={saveState.status} role="status" aria-label="保存状态" title={label}>
      <Icon size={13} /> {label}
    </span>
  );
}
