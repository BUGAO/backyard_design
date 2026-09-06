import { PenTool, Trash2 } from "lucide-react";

import { HeightField, NumberField, ThrottledColorInput } from "../fields.jsx";
import { MIN_POLYGON_POINTS, areaPoints, findTemplateItem, isPolygon, plantCenter, polygonArea, resolveSpecimenPositions, roundTo } from "../geometry.js";
import {
  LIGHT_OPTIONS,
  PH_OPTIONS,
  SURFACE_OPTIONS,
  WATER_OPTIONS,
  lightLabel,
  maintenanceLabel,
  phLabel,
  plantTypeLabel,
  structureKindLabel,
  surfaceKindLabel,
  waterLabel
} from "../labels.js";
import { findPlantGroup, plantGroupId, plantGroupName } from "../plantGroups.js";
import { useEditorStore } from "../store/EditorStoreProvider.jsx";
import { MultiSelectionCard } from "./MultiSelectionCard.jsx";

// —— 选中对象的上下文卡：画布左下角浮动，选什么显示什么 ——
// 撤销层的两个辅助动作（失焦封口 sealHistory、区域重命名 renameArea）直接从 store 上下文取，
// 不再多穿一层 props。
// 床位 / 禁植区 / 表面共用 AreaCard：表面多一个「表面类型」下拉；矩形 / 圆形有「转为多边形」；多边形不给宽深输入，
// 显示顶点数与面积 + 顶点选择行（选中顶点后给 X / Z 输入、「删除顶点」「取消选择顶点」；顶点也可在画布里拖）。
// 多边形动作（moveVertex / removeVertex / convertAreaToPolygon）与 sealHistory / renameArea 一样直接从 store 上下文取。
// 多选（F4）：store 的 extra 非空时改显示 MultiSelectionCard（对齐 / 等距 / 复制 / 删除）；动作优先用 Workbench 传入的门面包装
//（onAlignSelection / onDistributeSelection / onDuplicateSelection / onDeleteSelection，带状态栏提示），缺省退回 store 上下文。

export function SelectionCard({
  selection,
  state,
  template,
  plantsById,
  onSelect,
  movePlant,
  updatePlant,
  removePlant,
  updateTemplateItem,
  removeTemplateItem,
  updateZone,
  onAlignSelection,
  onDistributeSelection,
  onDuplicateSelection,
  onDeleteSelection
}) {
  const sealHistory = useEditorStore((s) => s.sealHistory);
  const renameArea = useEditorStore((s) => s.renameArea);
  const moveVertex = useEditorStore((s) => s.moveVertex);
  const removeVertex = useEditorStore((s) => s.removeVertex);
  const convertAreaToPolygon = useEditorStore((s) => s.convertAreaToPolygon);
  const extra = useEditorStore((s) => s.extra);
  const alignSelection = useEditorStore((s) => s.alignSelection);
  const distributeSelection = useEditorStore((s) => s.distributeSelection);
  const duplicateSelection = useEditorStore((s) => s.duplicateSelection);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);
  const clearExtra = useEditorStore((s) => s.clearExtra);
  if (!selection) return null;
  if (extra.length > 0) {
    return (
      <MultiSelectionCard
        count={extra.length + 1}
        onAlign={onAlignSelection || alignSelection}
        onDistribute={onDistributeSelection || distributeSelection}
        onDuplicate={onDuplicateSelection || duplicateSelection}
        onDelete={onDeleteSelection || deleteSelection}
        onClearExtra={clearExtra}
        onClose={() => onSelect(null)}
      />
    );
  }
  if (selection.kind === "plant") {
    // selection.id 是组 id（迁移后的首组 = plantId）；同物种第二组起显示名带「 #2」
    const plant = findPlantGroup(state, selection.id);
    if (!plant) return null;
    return (
      <PlantCard
        plant={plant}
        name={plantGroupName(state, plantsById, plant)}
        profile={plantsById[plant.plantId]}
        template={template}
        specimenIndex={selection.index}
        onSelect={onSelect}
        movePlant={movePlant}
        updatePlant={updatePlant}
        removePlant={removePlant}
        sealHistory={sealHistory}
      />
    );
  }
  const item = findTemplateItem(template || {}, selection.kind, selection.id);
  if (!item) return null;
  if (selection.kind === "structure") {
    return (
      <StructureCard
        structure={item}
        update={(patch, opts) => updateTemplateItem("structure", item.id, patch, opts)}
        remove={() => removeTemplateItem("structure", item.id)}
        sealHistory={sealHistory}
      />
    );
  }
  if (selection.kind === "terrace") {
    return (
      <TerraceCard
        terrace={item}
        update={(patch, opts) => updateTemplateItem("terrace", item.id, patch, opts)}
        remove={() => removeTemplateItem("terrace", item.id)}
        sealHistory={sealHistory}
      />
    );
  }
  const isBed = selection.kind === "area";
  const zone = isBed ? (template.zones || []).find((candidate) => candidate.id === (item.zoneId || item.id)) : null;
  return (
    <AreaCard
      area={item}
      kind={selection.kind}
      zone={zone}
      vertexIndex={selection.vertexIndex}
      onSelect={onSelect}
      update={(patch) => updateTemplateItem(selection.kind, item.id, patch)}
      updateZone={(patch) => updateZone(item.zoneId || item.id, patch)}
      rename={(name) => renameArea(item.id, name, { kind: selection.kind })}
      remove={() => removeTemplateItem(selection.kind, item.id)}
      moveVertex={(index, x, z) => moveVertex(selection.kind, item.id, index, x, z, { coalesceKey: `vertex:${item.id}:${index}`, snap: false })}
      removeVertex={(index) => removeVertex(selection.kind, item.id, index)}
      convertToPolygon={() => convertAreaToPolygon(selection.kind, item.id)}
      sealHistory={sealHistory}
    />
  );
}

function ShortcutHints({ items }) {
  return (
    <p className="card-hint card-shortcuts" aria-label="快捷键提示">
      {items.map(([keys, action]) => (
        <span key={keys}><kbd>{keys}</kbd> {action}</span>
      ))}
    </p>
  );
}

function PlantCard({ plant, name, profile, template, specimenIndex, onSelect, movePlant, updatePlant, removePlant, sealHistory }) {
  const groupId = plantGroupId(plant);
  const [centerX, centerZ] = plantCenter(plant);
  const specimens = resolveSpecimenPositions(template, plant, profile?.spacingM);
  const single = Number.isInteger(specimenIndex);
  const nudge = single ? 0.2 : 0.35;

  function move(dx, dz) {
    if (single) {
      const specimen = specimens[specimenIndex];
      if (!specimen) return;
      movePlant(groupId, specimen.x + dx, specimen.z + dz, { specimenIndex });
      return;
    }
    movePlant(groupId, centerX + dx, centerZ + dz, { moveSpecimens: true });
  }

  const scopeLabel = single ? "单株" : "整组";
  return (
    <div className="selection-card" aria-label={`已选中${name}`} onBlur={() => sealHistory()}>
      <div className="card-head">
        <strong>{name}</strong>
        <span className="card-kind">植物 · {plantTypeLabel(profile?.type || "perennial")}</span>
        <button type="button" className="icon-button" onClick={() => onSelect(null)} aria-label="关闭选中卡">✕</button>
      </div>
      <p className="card-hint">画布中直接拖动单株；按住 Shift 拖动整组。</p>
      <ShortcutHints items={[["↑↓←→", "微调 0.1m（Shift 0.5m）"], ["Delete", single ? "移除本株" : "移除整组"], ["Esc", "取消选中"]]} />
      <div className="card-row specimen-chips" aria-label="单株选择">
        <button type="button" className={single ? "" : "selected"} onClick={() => onSelect({ kind: "plant", id: groupId, index: null })} aria-label={`选择${name}整组`}>整组</button>
        {specimens.map((specimen, index) => (
          <button
            type="button"
            key={specimen.id}
            className={specimenIndex === index ? "selected" : ""}
            onClick={() => onSelect({ kind: "plant", id: groupId, index })}
            aria-label={`选择${name}第${index + 1}株`}
          >
            {index + 1}
          </button>
        ))}
      </div>
      <div className="card-row nudge-row" aria-label={`${scopeLabel}移动`}>
        <button type="button" onClick={() => move(0, -nudge)} aria-label={`${scopeLabel}向北移动`}>北</button>
        <button type="button" onClick={() => move(0, nudge)} aria-label={`${scopeLabel}向南移动`}>南</button>
        <button type="button" onClick={() => move(-nudge, 0)} aria-label={`${scopeLabel}向西移动`}>西</button>
        <button type="button" onClick={() => move(nudge, 0)} aria-label={`${scopeLabel}向东移动`}>东</button>
      </div>
      <div className="card-row">
        <label>
          <span>数量</span>
          <input
            aria-label={`选中${name}数量`}
            type="number"
            min="0"
            max="48"
            value={plant.count}
            onChange={(event) => updatePlant(groupId, { count: Number(event.target.value) })}
          />
        </label>
        <label>
          <span>颜色</span>
          <ThrottledColorInput
            aria-label={`选中${name}颜色`}
            value={plant.color}
            onCommit={(color) => updatePlant(groupId, { color })}
          />
        </label>
        <button type="button" className="icon-button danger" aria-label={`移除选中${name}`} onClick={() => removePlant(groupId)}>
          <Trash2 size={14} /> 移除
        </button>
      </div>
      {profile ? (
        <p className="card-habits">{lightLabel(profile.light)} · {waterLabel(profile.water)} · {phLabel(profile.ph)} · {maintenanceLabel(profile.maintenance)}{profile.evergreen ? " · 常绿" : ""}</p>
      ) : null}
    </div>
  );
}

function StructureCard({ structure, update, remove, sealHistory }) {
  const rotatable = structure.kind !== "stairs";
  return (
    <div className="selection-card" aria-label={`已选中${structure.name || structureKindLabel(structure.kind)}`} onBlur={() => sealHistory()}>
      <div className="card-head">
        <strong>{structure.name || structureKindLabel(structure.kind)}</strong>
        <span className="card-kind">硬景观 · {structureKindLabel(structure.kind)}</span>
      </div>
      <p className="card-hint">画布中拖动可移动位置；下方参数直接改尺寸。</p>
      <ShortcutHints items={[["↑↓←→", "微调 0.1m（Shift 0.5m）"], ...(rotatable ? [["R", "旋转 15°（Shift 反向）"]] : []), ["Delete", "删除"]]} />
      <div className="card-grid">
        <NumberField label="中心 X" value={structure.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={structure.z} onChange={(z) => update({ z })} />
        <NumberField label="宽（米）" value={structure.width} min={0.2} onChange={(width) => update({ width: Math.max(width, 0.2) })} />
        <NumberField label="深（米）" value={structure.depth} min={0.1} onChange={(depth) => update({ depth: Math.max(depth, 0.1) })} />
        <HeightField label="高（米）" value={structure.height} min={0.02} onChange={(height, opts) => update({ height }, opts)} />
        {structure.kind === "stairs" ? (
          <NumberField label="台阶数" value={structure.steps || 5} step={1} min={2} onChange={(steps) => update({ steps: Math.max(Math.round(steps), 2) })} />
        ) : (
          <NumberField label="旋转（度）" value={structure.rotationDeg || 0} step={15} onChange={(rotationDeg) => update({ rotationDeg })} />
        )}
      </div>
      <button type="button" className="icon-button danger" onClick={remove} aria-label={`删除${structure.name || structureKindLabel(structure.kind)}`}>
        <Trash2 size={14} /> 删除该结构
      </button>
    </div>
  );
}

function TerraceCard({ terrace, update, remove, sealHistory }) {
  return (
    <div className="selection-card" aria-label={`已选中${terrace.name || "台地"}`} onBlur={() => sealHistory()}>
      <div className="card-head">
        <strong>{terrace.name || "台地"}</strong>
        <span className="card-kind">地形 · 台地</span>
      </div>
      <p className="card-hint">台地把范围内的地面抬升到指定标高，植物与结构会自动落在其上。</p>
      <ShortcutHints items={[["↑↓←→", "微调 0.1m（Shift 0.5m）"], ["Delete", "删除"]]} />
      <div className="card-grid">
        <NumberField label="中心 X" value={terrace.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={terrace.z} onChange={(z) => update({ z })} />
        <NumberField label="宽（米）" value={terrace.width} min={0.5} onChange={(width) => update({ width: Math.max(width, 0.5) })} />
        <NumberField label="深（米）" value={terrace.depth} min={0.5} onChange={(depth) => update({ depth: Math.max(depth, 0.5) })} />
        <HeightField label="标高（米）" value={terrace.elevation} step={0.05} min={0} onChange={(elevation, opts) => update({ elevation }, opts)} />
      </div>
      <button type="button" className="icon-button danger" onClick={remove} aria-label={`删除${terrace.name || "台地"}`}>
        <Trash2 size={14} /> 删除台地
      </button>
    </div>
  );
}

const SURFACE_HINT = "落在小径 / 铺装 / 木平台上的植物会触发硬性警告（通行净空 / 表面冲突）；草坪与砾石不阻挡种植。";

function AreaCard({ area, kind, zone, vertexIndex, onSelect, update, updateZone, rename, remove, moveVertex, removeVertex, convertToPolygon, sealHistory }) {
  const isBed = kind === "area";
  const isSurface = kind === "surface";
  const polygon = isPolygon(area);
  // 绝对顶点 = 锚点 + 偏移，会带浮点尾巴（0.2000000000000001）：显示与输入都按 0.01 取整
  const vertices = polygon ? areaPoints(area).map(([x, z]) => [roundTo(x, 0.01), roundTo(z, 0.01)]) : [];
  const vertexSelected = polygon && Number.isInteger(vertexIndex) && vertexIndex >= 0 && vertexIndex < vertices.length;
  const canRemoveVertex = vertices.length > MIN_POLYGON_POINTS;
  const kindLabel = isBed ? "种植床" : isSurface ? `表面 · ${surfaceKindLabel(area.surface)}` : "禁植区";
  return (
    <div className="selection-card" aria-label={`已选中${area.name}`} onBlur={() => sealHistory()}>
      <div className="card-head">
        <strong>{area.name}</strong>
        <span className="card-kind">{kindLabel}{vertexSelected ? ` · 顶点 ${vertexIndex + 1}` : ""}</span>
      </div>
      <ShortcutHints
        items={
          vertexSelected
            ? [["↑↓←→", "微调顶点 0.1m（Shift 0.5m）"], ["Delete", "删除顶点"], ["Esc", "取消选中"]]
            : [["↑↓←→", "微调 0.1m（Shift 0.5m）"], ["Delete", "删除"]]
        }
      />
      <label>
        <span>名称</span>
        <input aria-label="区域名称" value={area.name || ""} onChange={(event) => rename(event.target.value)} />
      </label>
      <div className="card-grid">
        <NumberField label="中心 X" value={area.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={area.z} onChange={(z) => update({ z })} />
        {polygon ? null : area.shape === "circle" ? (
          <NumberField label="半径（米）" value={area.radius} min={0.2} onChange={(radius) => update({ radius: Math.max(radius, 0.2) })} />
        ) : (
          <>
            <NumberField label="宽（米）" value={area.width} min={0.2} onChange={(width) => update({ width: Math.max(width, 0.2) })} />
            <NumberField label="深（米）" value={area.depth} min={0.2} onChange={(depth) => update({ depth: Math.max(depth, 0.2) })} />
          </>
        )}
      </div>
      {polygon ? (
        <>
          <p className="card-hint" aria-label="多边形信息">
            顶点 {area.points.length} 个 · 面积 {polygonArea(vertices).toFixed(2)} m²（画布中拖动顶点调整轮廓，拖边中点插入顶点）
          </p>
          <div className="card-row vertex-chips" aria-label="顶点选择">
            <button type="button" className={vertexSelected ? "" : "selected"} onClick={() => onSelect({ kind, id: area.id })} aria-label="取消选择顶点">
              整体
            </button>
            {vertices.map((vertex, index) => (
              <button
                type="button"
                key={index}
                className={vertexSelected && vertexIndex === index ? "selected" : ""}
                onClick={() => onSelect({ kind, id: area.id, vertexIndex: index })}
                aria-label={`选择顶点 ${index + 1}`}
              >
                {index + 1}
              </button>
            ))}
          </div>
          {vertexSelected ? (
            <div className="card-row vertex-row" aria-label={`顶点 ${vertexIndex + 1}`}>
              <NumberField label="顶点 X" value={vertices[vertexIndex][0]} onChange={(x) => moveVertex(vertexIndex, x, vertices[vertexIndex][1])} />
              <NumberField label="顶点 Z" value={vertices[vertexIndex][1]} onChange={(z) => moveVertex(vertexIndex, vertices[vertexIndex][0], z)} />
              <button
                type="button"
                className="icon-button danger"
                onClick={() => removeVertex(vertexIndex)}
                disabled={!canRemoveVertex}
                title={canRemoveVertex ? "删除这个顶点" : `多边形至少保留 ${MIN_POLYGON_POINTS} 个顶点`}
                aria-label="删除顶点"
              >
                <Trash2 size={14} /> 删除顶点
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <button type="button" className="icon-button convert-polygon" onClick={convertToPolygon} aria-label="转为多边形" title="把矩形 / 圆形轮廓换成可逐点编辑的多边形">
          <PenTool size={14} /> 转为多边形
        </button>
      )}
      {isSurface ? (
        <label>
          <span>表面类型</span>
          <select aria-label="表面类型" value={area.surface || "path"} onChange={(event) => update({ surface: event.target.value })}>
            {SURFACE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      ) : null}
      {isBed ? (
        <div className="card-grid">
          <label><span>光照条件</span>
            <select aria-label="种植床光照" value={zone?.light || "full-sun"} onChange={(event) => updateZone({ light: event.target.value })}>
              {LIGHT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label><span>水分条件</span>
            <select aria-label="种植床水分" value={zone?.water || "medium"} onChange={(event) => updateZone({ water: event.target.value })}>
              {WATER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label><span>土壤 pH</span>
            <select aria-label="种植床土壤" value={zone?.ph || "neutral"} onChange={(event) => updateZone({ ph: event.target.value })}>
              {PH_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
      ) : (
        <p className="card-hint">{isSurface ? SURFACE_HINT : "落入禁植区的植物会触发硬性警告（如树根保护）；小径 / 铺装请用「表面」。"}</p>
      )}
      <button type="button" className="icon-button danger" onClick={remove} aria-label={`删除${area.name}`}>
        <Trash2 size={14} /> 删除该区域
      </button>
    </div>
  );
}
