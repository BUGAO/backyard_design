import { Brush } from "lucide-react";
import { useState } from "react";

import { ThrottledColorInput } from "../fields.jsx";
import { specimenFootprint } from "../geometry.js";
import { paletteDragProps } from "../interaction/paletteDrag.js";
import { plantGroupId, plantGroupName } from "../plantGroups.js";
import { isInSelectionSet, selectionSetOf } from "../store/selectionSet.js";
import {
  LIGHT_OPTIONS,
  MAINTENANCE_OPTIONS,
  PH_OPTIONS,
  PLANT_TYPE_OPTIONS,
  WATER_OPTIONS,
  lightLabel,
  plantTypeLabel,
  waterLabel
} from "../labels.js";

// —— 植物面板（种植模式的左侧抽屉）：已选植物列表、植物库、自定义植物表单 ——
// 植物库按钮：点击 → 添加后吸附到指针（attach 模式，Workbench 负责）；按钮内的 <span> 可直接拖到画布。
// 同一物种可以加多组：植物库始终列出全部物种；列表按组 id 分行，首组名字不带后缀（aria-label 与以前一致），
// 第二组起「灌木月季 #2」（选择 / 数量 / 颜色 / 移除的 aria-label 都带后缀）。
// 「选择X」按钮把点击事件一并交给 onSelectPlant(groupId, event)：⌘ / Ctrl + 点击加选（多选，F4）。
// 行高亮：主选中的组 .active；只在选择集（extra）里的组 .in-set（较轻的描边），加选后每一行都有反馈。
// 「用X刷种」按钮（植物刷，F5）：aria-pressed = 该组是否为粘性刷（brushGroupId），点击 onBrushPlant(groupId) 进入 / 退出。

export function PlantEditor({
  state,
  plants,
  plantsById,
  selection,
  extra = [],
  onSelectPlant,
  updatePlant,
  removePlant,
  addPlant,
  addCustomPlant,
  brushGroupId = null,
  onBrushPlant
}) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [showCustomForm, setShowCustomForm] = useState(false);
  const selectionSet = selectionSetOf(selection, extra);

  const available = plants.filter((profile) => {
    if (typeFilter && profile.type !== typeFilter) return false;
    if (search && !`${profile.commonName}${profile.label}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <section className="panel plant-panel">
      <div className="panel-head">
        <h2>植物</h2>
      </div>
      <div className="plant-list">
        {state.plants.map((plantSelection) => {
          const profile = plantsById[plantSelection.plantId];
          const groupId = plantGroupId(plantSelection);
          const name = plantGroupName(state, plantsById, plantSelection);
          const active = selection?.kind === "plant" && selection.id === groupId;
          const inSet = !active && isInSelectionSet(selectionSet, "plant", groupId);
          const brushing = brushGroupId === groupId;
          return (
            <div className={`plant-row${active ? " active" : inSet ? " in-set" : ""}${brushing ? " brushing" : ""}`} key={groupId}>
              <label className="toggle-line">
                <input
                  aria-label={`启用${name}`}
                  type="checkbox"
                  checked={plantSelection.enabled}
                  onChange={(event) => updatePlant(groupId, { enabled: event.target.checked })}
                />
              </label>
              <button type="button" className="plant-select" onClick={(event) => onSelectPlant(groupId, event)} aria-label={`选择${name}`}>
                <i className="swatch" style={{ background: plantSelection.color }} />
                <span>{name}{profile?.custom ? <em className="custom-mark">自定义</em> : null}</span>
                <small>× {plantSelection.count}</small>
              </button>
              <label className="count-inline">
                <span>数量</span>
                <input
                  aria-label={`${name}数量`}
                  type="number"
                  min="0"
                  max="48"
                  value={plantSelection.count}
                  onChange={(event) => updatePlant(groupId, { count: Number(event.target.value) })}
                />
              </label>
              <label className="count-inline">
                <span>颜色</span>
                <ThrottledColorInput
                  aria-label={`${name}颜色`}
                  value={plantSelection.color}
                  onCommit={(color) => updatePlant(groupId, { color })}
                />
              </label>
              <button
                type="button"
                className={`icon-button plant-brush${brushing ? " active" : ""}`}
                aria-label={`用${name}刷种`}
                aria-pressed={brushing}
                title={brushing ? "退出植物刷（Esc）" : `用${name}刷种：沿种植床拖动按株距落株（按住 B 也可）`}
                onClick={() => onBrushPlant?.(groupId)}
              >
                <Brush size={13} /> {brushing ? "刷种中" : "刷种"}
              </button>
              <button type="button" className="icon-button danger" aria-label={`移除${name}`} title={`移除${name}`} onClick={() => removePlant(groupId)}>
                移除
              </button>
            </div>
          );
        })}
      </div>
      <div className="palette-controls">
        <input aria-label="搜索植物" placeholder="搜索植物库…" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="按类型筛选" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
          <option value="">全部类型</option>
          {PLANT_TYPE_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      <p className="summary-text">点击加入设计后对象会跟着指针走，在画布上点击落下（Esc 取消）；也可以直接拖到画布。</p>
      <div className="plant-palette" aria-label="植物库">
        {available.map((profile) => (
          <button type="button" key={profile.id} onClick={() => addPlant(profile)} aria-label={`添加${profile.commonName}`} title={`${profile.label} · ${lightLabel(profile.light)} · ${waterLabel(profile.water)} · ¥${profile.costLow}-${profile.costHigh}/株`}>
            <span className="palette-handle" {...paletteDragProps({ kind: "plant", plantId: profile.id }, specimenFootprint(profile))}>
              + {profile.commonName}
              <small>{plantTypeLabel(profile.type)}</small>
            </span>
          </button>
        ))}
        {available.length === 0 ? <p className="summary-text">没有匹配的植物。</p> : null}
      </div>
      <div className="custom-plant-block">
        <button type="button" onClick={() => setShowCustomForm((current) => !current)} aria-label="添加自定义植物">
          {showCustomForm ? "收起自定义植物表单" : "＋ 添加自定义植物（参与规则评估）"}
        </button>
        {showCustomForm ? (
          <CustomPlantForm
            onSubmit={(custom) => {
              addCustomPlant(custom);
              setShowCustomForm(false);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

function CustomPlantForm({ onSubmit }) {
  const [form, setForm] = useState({
    name: "",
    type: "shrub",
    light: "full-sun",
    water: "medium",
    ph: "neutral",
    maintenance: "medium",
    evergreen: false,
    matureHeightM: 0.8,
    matureSpreadM: 0.6,
    spacingM: 0.6,
    count: 3,
    color: "#6f9c61"
  });

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="custom-plant-form" aria-label="自定义植物表单">
      <label><span>名称</span><input aria-label="自定义植物名称" value={form.name} onChange={(event) => set("name", event.target.value)} /></label>
      <label><span>类型</span>
        <select aria-label="自定义植物类型" value={form.type} onChange={(event) => set("type", event.target.value)}>
          {PLANT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><span>光照</span>
        <select aria-label="自定义植物光照" value={form.light} onChange={(event) => set("light", event.target.value)}>
          {LIGHT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><span>水分</span>
        <select aria-label="自定义植物水分" value={form.water} onChange={(event) => set("water", event.target.value)}>
          {WATER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><span>土壤 pH</span>
        <select aria-label="自定义植物土壤" value={form.ph} onChange={(event) => set("ph", event.target.value)}>
          {PH_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><span>维护</span>
        <select aria-label="自定义植物维护" value={form.maintenance} onChange={(event) => set("maintenance", event.target.value)}>
          {MAINTENANCE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="toggle-line"><input aria-label="自定义植物常绿" type="checkbox" checked={form.evergreen} onChange={(event) => set("evergreen", event.target.checked)} /><span>常绿</span></label>
      <label><span>成熟高度 (米)</span><input aria-label="自定义植物高度" type="number" min="0.1" step="0.1" value={form.matureHeightM} onChange={(event) => set("matureHeightM", Number(event.target.value))} /></label>
      <label><span>成熟冠幅 (米)</span><input aria-label="自定义植物冠幅" type="number" min="0.1" step="0.1" value={form.matureSpreadM} onChange={(event) => set("matureSpreadM", Number(event.target.value))} /></label>
      <label><span>建议间距 (米)</span><input aria-label="自定义植物间距" type="number" min="0.1" step="0.1" value={form.spacingM} onChange={(event) => set("spacingM", Number(event.target.value))} /></label>
      <label><span>数量</span><input aria-label="自定义植物数量" type="number" min="1" max="48" value={form.count} onChange={(event) => set("count", Number(event.target.value))} /></label>
      <label><span>颜色</span><input aria-label="自定义植物颜色" type="color" value={form.color} onChange={(event) => set("color", event.target.value)} /></label>
      <button
        type="button"
        aria-label="确认添加自定义植物"
        onClick={() => {
          if (!form.name.trim()) return;
          onSubmit({ ...form, id: `custom-${Date.now()}`, name: form.name.trim(), zoneId: "" });
        }}
      >
        添加到设计
      </button>
    </div>
  );
}
