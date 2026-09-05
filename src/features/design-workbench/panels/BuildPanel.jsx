import { PenTool, Plus, RotateCcw, Save } from "lucide-react";

import { NumberField } from "../fields.jsx";
import { paletteDragProps } from "../interaction/paletteDrag.js";
import { STRUCTURE_KIND_LABELS, SURFACE_OPTIONS, structureKindLabel } from "../labels.js";

// —— 建造面板（建造模式的左侧抽屉）：结构库、种植区域、表面、花园尺寸、恢复默认地形、保存布局 ——
// 结构库 / 矩形与圆形区域按钮：点击 → 添加后吸附到指针（attach 模式，Workbench 负责）；按钮内的 <span> 可直接拖到画布。
// 「多边形种植床 / 多边形禁植区」与表面（小径 / 铺装 / 砾石 / 草坪 / 木平台）按钮：点击 → onDrawPolygon(spec) 进入画布逐点绘制
// （Enter 闭合、Esc 取消）；表面把手拖到画布仍放一块默认矩形。
// 各组标题的说明文字放在 .subtitle-note 里：选中卡停靠进左栏后面板只剩约 2/3 高，样式表隐藏说明段与这些注释，
// 三组入口按钮不用滚动就能看到（plan-layout.css）。

function PaletteHandle({ payload, icon: Icon = Plus, children }) {
  return (
    <span className="palette-handle" {...paletteDragProps(payload)}>
      <Icon size={14} /> {children}
    </span>
  );
}

export function BuildPanel({ template, layoutDirty, onMeta, onAddBed, onAddExclusion, onAddTerrace, onAddStructure, onDrawPolygon, onReset, onSave }) {
  if (!template) return <p className="summary-text">布局加载中…</p>;
  return (
    <section className="panel layout-panel">
      <div className="panel-head">
        <h2>建造</h2>
        <button type="button" onClick={onSave} aria-label={template.builtin ? "另存为自定义布局" : "保存布局"}>
          <Save size={15} /> {template.builtin ? "另存为自定义布局" : "保存布局"}
        </button>
      </div>
      <p className="summary-text">建造模式下植物不会挡点击：点选/拖拽挡土墙、台阶、台地、种植床即可编辑，高度在左下卡片里调。</p>
      {template.builtin ? (
        <p className="summary-text">当前是内置模板。地形/结构修改在保存时会另存为自定义布局，并自动应用到当前设计。</p>
      ) : null}
      {layoutDirty ? <p className="summary-text warning-text">有未保存的布局修改。</p> : null}
      <h3 className="layout-subtitle">结构库<span className="subtitle-note">（点击后跟着指针放置，或直接拖到画布）</span></h3>
      <div className="layout-add-grid">
        {Object.keys(STRUCTURE_KIND_LABELS).map((kind) => (
          <button type="button" key={kind} onClick={() => onAddStructure(kind)} aria-label={`添加${structureKindLabel(kind)}`}>
            <PaletteHandle payload={{ kind: "structure", structureKind: kind }}>{structureKindLabel(kind)}</PaletteHandle>
          </button>
        ))}
        <button type="button" onClick={() => onAddTerrace()} aria-label="添加台地">
          <PaletteHandle payload={{ kind: "terrace" }}>台地</PaletteHandle>
        </button>
      </div>
      <h3 className="layout-subtitle">种植区域<span className="subtitle-note">（多边形：在画布上逐点绘制，Enter 闭合、Esc 取消）</span></h3>
      <div className="layout-add-grid">
        <button type="button" onClick={() => onAddBed()} aria-label="添加种植床">
          <PaletteHandle payload={{ kind: "bed" }}>种植床</PaletteHandle>
        </button>
        <button type="button" className="draw-tool" onClick={() => onDrawPolygon?.({ areaKind: "area" })} aria-label="添加多边形种植床">
          <PenTool size={14} /> 多边形种植床
        </button>
        <button type="button" onClick={() => onAddExclusion("rectangle")} aria-label="添加矩形禁植区">
          <PaletteHandle payload={{ kind: "exclusion", shape: "rectangle" }}>矩形禁植区</PaletteHandle>
        </button>
        <button type="button" onClick={() => onAddExclusion("circle")} aria-label="添加圆形禁植区">
          <PaletteHandle payload={{ kind: "exclusion", shape: "circle" }}>圆形禁植区</PaletteHandle>
        </button>
        <button type="button" className="draw-tool" onClick={() => onDrawPolygon?.({ areaKind: "exclusion" })} aria-label="添加多边形禁植区">
          <PenTool size={14} /> 多边形禁植区
        </button>
      </div>
      <h3 className="layout-subtitle">表面<span className="subtitle-note">（点击后在画布上逐点绘制轮廓，拖到画布则放一块矩形；小径 / 铺装 / 木平台阻挡种植，草坪 / 砾石不阻挡）</span></h3>
      <div className="layout-add-grid">
        {SURFACE_OPTIONS.map(([surface, label]) => (
          <button type="button" key={surface} className="draw-tool" onClick={() => onDrawPolygon?.({ areaKind: "surface", surface })} aria-label={`添加${label}`}>
            <PaletteHandle payload={{ kind: "surface", surface }} icon={PenTool}>{label}</PaletteHandle>
          </button>
        ))}
      </div>
      <label><span>布局名称</span><input aria-label="布局名称" value={template.name || ""} onChange={(event) => onMeta({ name: event.target.value })} /></label>
      <div className="field-row">
        <NumberField label="宽（东西向，米）" value={template.widthM} step={0.5} min={2} onChange={(widthM) => onMeta({ widthM: Math.max(widthM, 2) })} />
        <NumberField label="深（南北向，米）" value={template.depthM} step={0.5} min={2} onChange={(depthM) => onMeta({ depthM: Math.max(depthM, 2) })} />
      </div>
      <button type="button" className="reset-terrain" onClick={onReset} aria-label="恢复默认后院地形">
        <RotateCcw size={14} /> 恢复默认后院地形（挡土墙/台阶/栅栏/台地/中央小径）
      </button>
      <p className="summary-text">「平面」视角最适合整理平面布局；误删了地形随时用上面按钮找回。</p>
    </section>
  );
}
