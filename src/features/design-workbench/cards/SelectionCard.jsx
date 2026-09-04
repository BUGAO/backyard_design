import { Trash2 } from "lucide-react";

import { HeightField, NumberField } from "../fields.jsx";
import { findTemplateItem, plantCenter, resolveSpecimenPositions } from "../geometry.js";
import {
  LIGHT_OPTIONS,
  PH_OPTIONS,
  WATER_OPTIONS,
  lightLabel,
  maintenanceLabel,
  phLabel,
  plantTypeLabel,
  structureKindLabel,
  waterLabel
} from "../labels.js";
import { useEditorStore } from "../store/EditorStoreProvider.jsx";

// —— 选中对象的上下文卡：画布左下角浮动，选什么显示什么 ——
// 撤销层的两个辅助动作（失焦封口 sealHistory、床位重命名 renameArea）直接从 store 上下文取，
// 不再多穿一层 props。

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
  updateZone
}) {
  const sealHistory = useEditorStore((s) => s.sealHistory);
  const renameArea = useEditorStore((s) => s.renameArea);
  if (!selection) return null;
  if (selection.kind === "plant") {
    const plant = state.plants.find((candidate) => candidate.plantId === selection.id);
    if (!plant) return null;
    return (
      <PlantCard
        plant={plant}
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
      isBed={isBed}
      zone={zone}
      update={(patch) => updateTemplateItem(selection.kind, item.id, patch)}
      updateZone={(patch) => updateZone(item.zoneId || item.id, patch)}
      rename={(name) => renameArea(item.id, name)}
      remove={() => removeTemplateItem(selection.kind, item.id)}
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

function PlantCard({ plant, profile, template, specimenIndex, onSelect, movePlant, updatePlant, removePlant, sealHistory }) {
  const name = profile?.commonName || plant.plantId;
  const [centerX, centerZ] = plantCenter(plant);
  const specimens = resolveSpecimenPositions(template, plant, profile?.spacingM);
  const single = Number.isInteger(specimenIndex);
  const nudge = single ? 0.2 : 0.35;

  function move(dx, dz) {
    if (single) {
      const specimen = specimens[specimenIndex];
      if (!specimen) return;
      movePlant(plant.plantId, specimen.x + dx, specimen.z + dz, { specimenIndex });
      return;
    }
    movePlant(plant.plantId, centerX + dx, centerZ + dz, { moveSpecimens: true });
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
        <button type="button" className={single ? "" : "selected"} onClick={() => onSelect({ kind: "plant", id: plant.plantId, index: null })} aria-label={`选择${name}整组`}>整组</button>
        {specimens.map((specimen, index) => (
          <button
            type="button"
            key={specimen.id}
            className={specimenIndex === index ? "selected" : ""}
            onClick={() => onSelect({ kind: "plant", id: plant.plantId, index })}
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
            onChange={(event) => updatePlant(plant.plantId, { count: Number(event.target.value) })}
          />
        </label>
        <label>
          <span>颜色</span>
          <input
            aria-label={`选中${name}颜色`}
            type="color"
            value={plant.color}
            onChange={(event) => updatePlant(plant.plantId, { color: event.target.value })}
          />
        </label>
        <button type="button" className="icon-button danger" aria-label={`移除选中${name}`} onClick={() => removePlant(plant.plantId)}>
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

function AreaCard({ area, isBed, zone, update, updateZone, rename, remove, sealHistory }) {
  return (
    <div className="selection-card" aria-label={`已选中${area.name}`} onBlur={() => sealHistory()}>
      <div className="card-head">
        <strong>{area.name}</strong>
        <span className="card-kind">{isBed ? "种植床" : "禁植区"}</span>
      </div>
      <ShortcutHints items={[["↑↓←→", "微调 0.1m（Shift 0.5m）"], ["Delete", "删除"]]} />
      <label>
        <span>名称</span>
        <input aria-label="区域名称" value={area.name || ""} onChange={(event) => rename(event.target.value)} />
      </label>
      <div className="card-grid">
        <NumberField label="中心 X" value={area.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={area.z} onChange={(z) => update({ z })} />
        {area.shape === "circle" ? (
          <NumberField label="半径（米）" value={area.radius} min={0.2} onChange={(radius) => update({ radius: Math.max(radius, 0.2) })} />
        ) : (
          <>
            <NumberField label="宽（米）" value={area.width} min={0.2} onChange={(width) => update({ width: Math.max(width, 0.2) })} />
            <NumberField label="深（米）" value={area.depth} min={0.2} onChange={(depth) => update({ depth: Math.max(depth, 0.2) })} />
          </>
        )}
      </div>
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
        <p className="card-hint">落入禁植区的植物会触发硬性警告（如树根保护、小径净空）。</p>
      )}
      <button type="button" className="icon-button danger" onClick={remove} aria-label={`删除${area.name}`}>
        <Trash2 size={14} /> 删除该区域
      </button>
    </div>
  );
}
