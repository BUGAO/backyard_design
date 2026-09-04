import { ChevronLeft, ChevronRight, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { GardenScene } from "./GardenScene.jsx";
import { createDefaultState } from "./fixtures.js";
import {
  clampPlantPosition,
  defaultDropPoint,
  normalizePlantSpecimens,
  plantCenter,
  resolveSpecimenPositions,
  templateBounds,
  withNormalizedState
} from "./geometry.js";
import { PlantingPack } from "./PlantingPack.jsx";
import { VersionReview } from "./VersionReview.jsx";
import {
  CATEGORY_LABELS,
  LIGHT_OPTIONS,
  MAINTENANCE_OPTIONS,
  PH_OPTIONS,
  PLANT_TYPE_OPTIONS,
  STRUCTURE_KIND_LABELS,
  WATER_OPTIONS,
  lightLabel,
  maintenanceLabel,
  phLabel,
  plantTypeLabel,
  structureKindLabel,
  waterLabel
} from "./labels.js";

// Client-side mirror of domain.CustomPlant.Profile so custom plants render
// and space correctly before the next server round-trip.
function customPlantProfile(custom) {
  return {
    id: custom.id,
    commonName: custom.name,
    label: custom.name,
    type: custom.type || "shrub",
    light: custom.light,
    water: custom.water,
    ph: custom.ph,
    maintenance: custom.maintenance || "medium",
    evergreen: !!custom.evergreen,
    matureHeightM: custom.matureHeightM || 0.6,
    matureSpreadM: custom.matureSpreadM || 0.6,
    spacingM: custom.spacingM || custom.matureSpreadM || 0.6,
    custom: true,
    notes: "自定义植物：习性数据由用户提供。"
  };
}

function cloneTemplate(template) {
  return JSON.parse(JSON.stringify(template));
}

// 新结构的默认参数，按种类给一个能直接看见、方便再拖拽调整的起始体量。
const STRUCTURE_DEFAULTS = {
  "retaining-wall": { width: 4, depth: 0.4, height: 0.8 },
  stairs: { width: 1.5, depth: 1.8, height: 0.8, steps: 5 },
  fence: { width: 4, depth: 0.15, height: 1.6 },
  platform: { width: 2.4, depth: 1.8, height: 0.08 },
  tree: { width: 2.4, depth: 2.4, height: 2.8 }
};

export function Workbench({ api }) {
  const [templates, setTemplates] = useState([]);
  const [plants, setPlants] = useState([]);
  const [designs, setDesigns] = useState([]);
  const [design, setDesign] = useState(null);
  const [state, setState] = useState(createDefaultState());
  const [templateDraft, setTemplateDraft] = useState(null);
  const [layoutDirty, setLayoutDirty] = useState(false);
  const [evaluation, setEvaluation] = useState(null);
  const [versions, setVersions] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [versionNotes, setVersionNotes] = useState("");
  const [selection, setSelection] = useState(null);
  // 编辑目标二分：种植模式只能动植物，建造模式只能动地形/结构（相机两种模式下都自由）
  const [editTarget, setEditTarget] = useState("plants");
  const [comparisonVersionId, setComparisonVersionId] = useState("");
  const [status, setStatus] = useState("正在加载工作台…");
  const [error, setError] = useState("");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightTab, setRightTab] = useState("score");
  const [rightOpen, setRightOpen] = useState(true);
  const captureRef = useRef(null);

  const savedTemplate = useMemo(
    () => templates.find((candidate) => candidate.id === state.templateId) || templates.find((candidate) => candidate.builtin) || null,
    [templates, state.templateId]
  );
  const template = templateDraft || savedTemplate;

  const plantsById = useMemo(() => {
    const merged = Object.fromEntries(plants.map((plant) => [plant.id, plant]));
    for (const custom of state.customPlants || []) {
      merged[custom.id] = customPlantProfile(custom);
    }
    return merged;
  }, [plants, state.customPlants]);

  const conflictSpecimenIds = useMemo(() => {
    const ids = new Set();
    for (const warning of evaluation?.hardWarnings || []) {
      for (const id of warning.relatedSpecimenIds || []) ids.add(id);
    }
    return ids;
  }, [evaluation]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const [nextTemplates, nextPlants, existingDesigns] = await Promise.all([
          api.listTemplates(),
          api.getPlants(),
          api.listDesigns()
        ]);
        if (!mounted) return;
        setTemplates(nextTemplates);
        setPlants(nextPlants);
        setDesigns(existingDesigns);
        const nextDesign = existingDesigns[0] || (await api.createDesign({ name: "我的后院设计" }));
        if (!mounted) return;
        if (!existingDesigns[0]) setDesigns([nextDesign]);
        await openDesign(nextDesign, nextTemplates, mounted);
        if (mounted) setStatus("就绪");
      } catch (loadError) {
        if (mounted) {
          setError(loadError.message);
          setStatus("离线");
        }
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [api]);

  async function openDesign(nextDesign, templateList = templates, mounted = true) {
    const designTemplate = templateList.find((candidate) => candidate.id === nextDesign.state?.templateId)
      || templateList.find((candidate) => candidate.builtin)
      || null;
    const nextState = withNormalizedState(designTemplate, nextDesign.state || createDefaultState());
    if (!mounted) return;
    setDesign(nextDesign);
    setState(nextState);
    setTemplateDraft(null);
    setLayoutDirty(false);
    setSelection(null);
    const [nextEvaluation, nextVersions] = await Promise.all([
      api.evaluateState(nextState),
      api.listVersions(nextDesign.id)
    ]);
    if (!mounted) return;
    setEvaluation(nextEvaluation);
    setVersions(nextVersions);
    setSelectedVersion(nextVersions[0] || null);
  }

  useEffect(() => {
    if (!design || !api.evaluateState) return undefined;
    const timeout = window.setTimeout(async () => {
      try {
        const nextEvaluation = await api.evaluateState(state);
        setEvaluation(nextEvaluation);
      } catch (evaluateError) {
        setError(evaluateError.message);
      }
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [api, design, state]);

  // —— 植物编辑 ——

  function updatePlant(plantId, patch) {
    setState((current) => ({
      ...current,
      plants: current.plants.map((plant) => {
        if (plant.plantId !== plantId) return plant;
        const next = { ...plant, ...patch };
        if (Object.hasOwn(patch, "count")) {
          return { ...next, specimens: normalizePlantSpecimens(template, next, next.count, plantsById[plantId]?.spacingM) };
        }
        return next;
      })
    }));
  }

  function movePlant(plantId, x, z, options = {}) {
    setState((current) => ({
      ...current,
      plants: current.plants.map((plant) => {
        if (plant.plantId !== plantId) return plant;
        if (Number.isInteger(options.specimenIndex)) {
          const specimens = resolveSpecimenPositions(template, plant, plantsById[plantId]?.spacingM);
          const clamped = clampPlantPosition(template, x, z);
          specimens[options.specimenIndex] = {
            ...(specimens[options.specimenIndex] || { id: `${plant.plantId}-${options.specimenIndex + 1}` }),
            x: clamped.x,
            z: clamped.z
          };
          return { ...plant, specimens };
        }
        const next = clampPlantPosition(template, x, z);
        const currentX = Number.isFinite(plant.x) ? plant.x : next.x;
        const currentZ = Number.isFinite(plant.z) ? plant.z : next.z;
        const dx = next.x - currentX;
        const dz = next.z - currentZ;
        const specimens = resolveSpecimenPositions(template, plant, plantsById[plantId]?.spacingM).map((specimen) => {
          const moved = clampPlantPosition(template, specimen.x + dx, specimen.z + dz);
          return { ...specimen, x: moved.x, z: moved.z };
        });
        return { ...plant, x: next.x, z: next.z, specimens };
      })
    }));
  }

  function removePlant(plantId) {
    setState((current) => ({
      ...current,
      plants: current.plants.filter((plant) => plant.plantId !== plantId),
      customPlants: (current.customPlants || []).filter((custom) => custom.id !== plantId)
    }));
    setSelection((current) => (current?.kind === "plant" && current.id === plantId ? null : current));
  }

  function addPlant(profile) {
    const drop = defaultDropPoint(template);
    setState((current) => {
      const selectionSeed = {
        plantId: profile.id,
        zoneId: "",
        x: drop.x,
        z: drop.z,
        count: 3,
        color: defaultColorFor(profile),
        enabled: true
      };
      return {
        ...current,
        plants: [...current.plants, { ...selectionSeed, specimens: normalizePlantSpecimens(template, selectionSeed, selectionSeed.count, profile.spacingM) }]
      };
    });
    setSelection({ kind: "plant", id: profile.id, index: null });
  }

  function addCustomPlant(custom) {
    const drop = defaultDropPoint(template);
    setState((current) => {
      const selectionSeed = {
        plantId: custom.id,
        zoneId: "",
        x: drop.x,
        z: drop.z,
        count: custom.count,
        color: custom.color,
        enabled: true
      };
      return {
        ...current,
        customPlants: [...(current.customPlants || []), custom],
        plants: [...current.plants, { ...selectionSeed, specimens: normalizePlantSpecimens(template, selectionSeed, custom.count, custom.spacingM) }]
      };
    });
    setSelection({ kind: "plant", id: custom.id, index: null });
    setStatus(`已添加自定义植物「${custom.name}」，其习性将参与规则评估`);
  }

  // —— 布局（模板）编辑 ——

  function editTemplate(mutate) {
    if (!template) return;
    setTemplateDraft((current) => {
      const next = cloneTemplate(current || savedTemplate);
      mutate(next);
      return next;
    });
    setLayoutDirty(true);
  }

  function moveTemplateItem(kind, id, x, z) {
    const bounds = templateBounds(template);
    const clampedX = Math.min(bounds.maxX + 0.2, Math.max(bounds.minX - 0.2, x));
    const clampedZ = Math.min(bounds.maxZ + 0.2, Math.max(bounds.minZ - 0.2, z));
    editTemplate((next) => {
      const item = findItem(next, kind, id);
      if (item) {
        item.x = clampedX;
        item.z = clampedZ;
      }
    });
  }

  function updateTemplateItem(kind, id, patch) {
    editTemplate((next) => {
      const item = findItem(next, kind, id);
      if (item) Object.assign(item, patch);
    });
  }

  function removeTemplateItem(kind, id) {
    editTemplate((next) => {
      if (kind === "terrace") next.terraces = (next.terraces || []).filter((item) => item.id !== id);
      if (kind === "structure") next.structures = (next.structures || []).filter((item) => item.id !== id);
      if (kind === "exclusion") next.exclusionAreas = (next.exclusionAreas || []).filter((item) => item.id !== id);
      if (kind === "area") {
        next.plantableAreas = (next.plantableAreas || []).filter((item) => item.id !== id);
        next.zones = (next.zones || []).filter((zone) => zone.id !== id || (next.plantableAreas || []).some((area) => area.zoneId === zone.id));
      }
    });
    setSelection(null);
  }

  function updateZone(zoneId, patch) {
    editTemplate((next) => {
      let zone = (next.zones || []).find((candidate) => candidate.id === zoneId);
      if (!zone) {
        zone = { id: zoneId, name: "种植床", light: "full-sun", water: "medium", ph: "neutral", constraints: [] };
        next.zones = [...(next.zones || []), zone];
      }
      Object.assign(zone, patch);
    });
  }

  function addBed() {
    const id = `bed-${Date.now()}`;
    editTemplate((next) => {
      next.plantableAreas = next.plantableAreas || [];
      next.zones = next.zones || [];
      next.plantableAreas.push({ id, zoneId: id, name: `种植床 ${next.plantableAreas.length + 1}`, shape: "rectangle", x: 0, z: 0, width: 2.4, depth: 1.4 });
      next.zones.push({ id, name: `种植床 ${next.plantableAreas.length}`, light: "full-sun", water: "medium", ph: "neutral", constraints: [] });
    });
    setSelection({ kind: "area", id });
  }

  function addExclusion(shape) {
    const id = `exclusion-${Date.now()}`;
    editTemplate((next) => {
      next.exclusionAreas = next.exclusionAreas || [];
      const base = { id, name: shape === "circle" ? "禁植圆区（如树根）" : "禁植区（如小径）", shape, x: 0, z: 0 };
      next.exclusionAreas.push(shape === "circle" ? { ...base, radius: 0.8 } : { ...base, width: 1.6, depth: 1.0 });
    });
    setSelection({ kind: "exclusion", id });
  }

  function addTerrace() {
    const id = `terrace-${Date.now()}`;
    editTemplate((next) => {
      next.terraces = next.terraces || [];
      next.terraces.push({ id, name: `台地 ${next.terraces.length + 1}`, x: 0, z: -1.5, width: 4, depth: 2.5, elevation: 0.5 });
    });
    setSelection({ kind: "terrace", id });
  }

  function addStructure(kind) {
    const id = `${kind}-${Date.now()}`;
    editTemplate((next) => {
      next.structures = next.structures || [];
      next.structures.push({ id, kind, name: structureKindLabel(kind), x: 0, z: 0, ...STRUCTURE_DEFAULTS[kind] });
    });
    setSelection({ kind: "structure", id });
  }

  // 把内置后院的地形与硬景观拷回当前布局草稿（挡土墙/台阶/栅栏/台地一键找回）
  function resetTerrain() {
    const builtin = templates.find((candidate) => candidate.builtin);
    if (!builtin) return;
    editTemplate((next) => {
      next.terraces = cloneTemplate(builtin.terraces || []);
      next.structures = cloneTemplate(builtin.structures || []);
      next.widthM = builtin.widthM;
      next.depthM = builtin.depthM;
    });
    setSelection(null);
    setStatus("已恢复默认后院地形（记得保存布局）");
  }

  function switchEditTarget(target) {
    setEditTarget(target);
    setSelection(null);
  }

  async function saveLayout() {
    if (!template) return;
    setError("");
    try {
      const payload = cloneTemplate(template);
      let saved;
      if (template.builtin || !payload.id) {
        delete payload.id;
        payload.builtin = false;
        if (savedTemplate?.builtin && payload.name === savedTemplate.name) {
          payload.name = `${savedTemplate.name}（自定义副本）`;
        }
        saved = await api.createTemplate(payload);
        const nextState = { ...state, templateId: saved.id };
        setState(nextState);
        if (design) {
          const updated = await api.updateDesign(design.id, { name: design.name, state: nextState });
          setDesign(updated);
          setDesigns((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
        }
      } else {
        saved = await api.updateTemplate(payload.id, payload);
      }
      const nextTemplates = await api.listTemplates();
      setTemplates(nextTemplates);
      setTemplateDraft(null);
      setLayoutDirty(false);
      setStatus(`花园布局「${saved.name}」已保存`);
    } catch (saveError) {
      setError(saveError.message);
    }
  }

  // —— 设计 / 版本 ——

  async function saveDesign() {
    if (!design) return;
    setError("");
    const updated = await api.updateDesign(design.id, { name: design.name, state });
    const nextEvaluation = await api.evaluateDesign(design.id);
    setDesign(updated);
    setDesigns((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
    setEvaluation(nextEvaluation);
    setStatus("设计已保存");
  }

  async function saveVersion() {
    if (!design) return;
    await saveDesign();
    const version = await api.createVersion(design.id, {
      name: `版本 ${versions.length + 1}`,
      notes: versionNotes
    });
    setVersions((current) => [version, ...current.filter((candidate) => candidate.id !== version.id)]);
    setSelectedVersion(version);
    setStatus("版本已保存");
  }

  function restoreVersion(version) {
    setSelectedVersion(version);
    setState(withNormalizedState(template, version.snapshot));
    setEvaluation(version.evaluation);
    setStatus("已恢复到该版本");
  }

  function updateVersion(updatedVersion) {
    setVersions((current) => current.map((version) => version.id === updatedVersion.id ? updatedVersion : version));
    setSelectedVersion(updatedVersion);
  }

  async function createNewDesign({ name, templateId }) {
    const created = await api.createDesign({ name, templateId });
    setDesigns((current) => [created, ...current]);
    await openDesign(created);
    setStatus(`已创建设计「${created.name}」`);
  }

  async function deleteCurrentDesign() {
    if (!design) return;
    if (!window.confirm(`确认删除设计「${design.name}」及其所有版本？此操作不可恢复。`)) return;
    await api.deleteDesign(design.id);
    const remaining = designs.filter((candidate) => candidate.id !== design.id);
    setDesigns(remaining);
    if (remaining[0]) {
      await openDesign(remaining[0]);
    } else {
      const created = await api.createDesign({ name: "我的后院设计" });
      setDesigns([created]);
      await openDesign(created);
    }
    setStatus("设计已删除");
  }

  function selectRule(rule) {
    const plantId = rule?.relatedPlantIds?.[0];
    if (plantId && state.plants.some((plant) => plant.plantId === plantId)) {
      setSelection({ kind: "plant", id: plantId, index: null });
    }
  }

  return (
    <main className="studio-shell">
      <div className="studio-canvas">
        <GardenScene
          state={state}
          template={template}
          plantsById={plantsById}
          editTarget={editTarget}
          selection={selection}
          onSelect={setSelection}
          conflictSpecimenIds={conflictSpecimenIds}
          onMovePlant={movePlant}
          onMoveTemplateItem={moveTemplateItem}
          captureRef={captureRef}
        />
      </div>

      <div className="mode-toggle" role="tablist" aria-label="编辑目标切换">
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

      <header className="studio-topbar">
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
          <button type="button" onClick={() => saveDesign().catch((saveError) => setError(saveError.message))}>
            <Save size={15} /> 保存设计
          </button>
          {layoutDirty ? (
            <button type="button" className="accent" onClick={saveLayout} aria-label="保存布局">
              <Save size={15} /> 保存布局
            </button>
          ) : null}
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
          <span className="status-pill">{status}</span>
        </div>
      </header>

      {error ? <p className="error-banner studio-error">{error}</p> : null}
      {layoutDirty ? <p className="layout-dirty-hint">布局已修改但尚未保存 —— 评分仍基于已保存布局。</p> : null}

      <aside className={`studio-panel studio-left${leftOpen ? "" : " collapsed"}`}>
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
            onSelectPlant={(plantId) => setSelection({ kind: "plant", id: plantId, index: null })}
            updatePlant={updatePlant}
            removePlant={removePlant}
            addPlant={addPlant}
            addCustomPlant={addCustomPlant}
          />
        ) : null}
        {leftOpen && editTarget === "build" ? (
          <BuildPanel
            template={template}
            layoutDirty={layoutDirty}
            onMeta={(patch) => editTemplate((next) => Object.assign(next, patch))}
            onAddBed={addBed}
            onAddExclusion={addExclusion}
            onAddTerrace={addTerrace}
            onAddStructure={addStructure}
            onReset={resetTerrain}
            onSave={saveLayout}
          />
        ) : null}
      </aside>

      <aside className={`studio-panel studio-right${rightOpen ? "" : " collapsed"}`}>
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
      />
    </main>
  );
}

function findItem(template, kind, id) {
  if (kind === "terrace") return (template.terraces || []).find((item) => item.id === id);
  if (kind === "structure") return (template.structures || []).find((item) => item.id === id);
  if (kind === "area") return (template.plantableAreas || []).find((item) => item.id === id);
  if (kind === "exclusion") return (template.exclusionAreas || []).find((item) => item.id === id);
  return null;
}

// —— 选中对象的上下文卡：画布左下角浮动，选什么显示什么 ——

function SelectionCard({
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
      />
    );
  }
  const item = findItem(template || {}, selection.kind, selection.id);
  if (!item) return null;
  if (selection.kind === "structure") {
    return <StructureCard structure={item} update={(patch) => updateTemplateItem("structure", item.id, patch)} remove={() => removeTemplateItem("structure", item.id)} />;
  }
  if (selection.kind === "terrace") {
    return <TerraceCard terrace={item} update={(patch) => updateTemplateItem("terrace", item.id, patch)} remove={() => removeTemplateItem("terrace", item.id)} />;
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
      remove={() => removeTemplateItem(selection.kind, item.id)}
    />
  );
}

function NumberField({ label, value, step = 0.1, min, onChange }) {
  return (
    <label>
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        step={step}
        min={min}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

// 带 +/− 步进按钮的高度控件：解决"数字输入不好发现、拖拽改不了高度"的问题。
function HeightField({ label, value, step = 0.1, min = 0, onChange }) {
  const current = Number.isFinite(value) ? value : 0;
  const apply = (next) => onChange(Math.max(Math.round(next * 100) / 100, min));
  return (
    <div className="height-field">
      <span>{label}</span>
      <div className="height-controls">
        <button type="button" onClick={() => apply(current - step)} aria-label={`降低${label}`}>−</button>
        <input
          aria-label={label}
          type="number"
          step={step}
          min={min}
          value={current}
          onChange={(event) => apply(Number(event.target.value))}
        />
        <button type="button" onClick={() => apply(current + step)} aria-label={`增加${label}`}>＋</button>
      </div>
    </div>
  );
}

function PlantCard({ plant, profile, template, specimenIndex, onSelect, movePlant, updatePlant, removePlant }) {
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
    <div className="selection-card" aria-label={`已选中${name}`}>
      <div className="card-head">
        <strong>{name}</strong>
        <span className="card-kind">植物 · {plantTypeLabel(profile?.type || "perennial")}</span>
        <button type="button" className="icon-button" onClick={() => onSelect(null)} aria-label="关闭选中卡">✕</button>
      </div>
      <p className="card-hint">画布中直接拖动单株；按住 Shift 拖动整组。</p>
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

function StructureCard({ structure, update, remove }) {
  return (
    <div className="selection-card" aria-label={`已选中${structure.name || structureKindLabel(structure.kind)}`}>
      <div className="card-head">
        <strong>{structure.name || structureKindLabel(structure.kind)}</strong>
        <span className="card-kind">硬景观 · {structureKindLabel(structure.kind)}</span>
      </div>
      <p className="card-hint">画布中拖动可移动位置；下方参数直接改尺寸。</p>
      <div className="card-grid">
        <NumberField label="中心 X" value={structure.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={structure.z} onChange={(z) => update({ z })} />
        <NumberField label="宽（米）" value={structure.width} min={0.2} onChange={(width) => update({ width: Math.max(width, 0.2) })} />
        <NumberField label="深（米）" value={structure.depth} min={0.1} onChange={(depth) => update({ depth: Math.max(depth, 0.1) })} />
        <HeightField label="高（米）" value={structure.height} min={0.02} onChange={(height) => update({ height })} />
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

function TerraceCard({ terrace, update, remove }) {
  return (
    <div className="selection-card" aria-label={`已选中${terrace.name || "台地"}`}>
      <div className="card-head">
        <strong>{terrace.name || "台地"}</strong>
        <span className="card-kind">地形 · 台地</span>
      </div>
      <p className="card-hint">台地把范围内的地面抬升到指定标高，植物与结构会自动落在其上。</p>
      <div className="card-grid">
        <NumberField label="中心 X" value={terrace.x} onChange={(x) => update({ x })} />
        <NumberField label="中心 Z" value={terrace.z} onChange={(z) => update({ z })} />
        <NumberField label="宽（米）" value={terrace.width} min={0.5} onChange={(width) => update({ width: Math.max(width, 0.5) })} />
        <NumberField label="深（米）" value={terrace.depth} min={0.5} onChange={(depth) => update({ depth: Math.max(depth, 0.5) })} />
        <HeightField label="标高（米）" value={terrace.elevation} step={0.05} min={0} onChange={(elevation) => update({ elevation })} />
      </div>
      <button type="button" className="icon-button danger" onClick={remove} aria-label={`删除${terrace.name || "台地"}`}>
        <Trash2 size={14} /> 删除台地
      </button>
    </div>
  );
}

function AreaCard({ area, isBed, zone, update, updateZone, remove }) {
  return (
    <div className="selection-card" aria-label={`已选中${area.name}`}>
      <div className="card-head">
        <strong>{area.name}</strong>
        <span className="card-kind">{isBed ? "种植床" : "禁植区"}</span>
      </div>
      <label>
        <span>名称</span>
        <input aria-label="区域名称" value={area.name || ""} onChange={(event) => { update({ name: event.target.value }); if (isBed) updateZone({ name: event.target.value }); }} />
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

// —— 建造面板（建造模式的左侧抽屉）：结构库、花园尺寸、恢复默认地形、保存布局 ——

function BuildPanel({ template, layoutDirty, onMeta, onAddBed, onAddExclusion, onAddTerrace, onAddStructure, onReset, onSave }) {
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
      <h3 className="layout-subtitle">结构库（添加后在画布中拖到位置）</h3>
      <div className="layout-add-grid">
        {Object.keys(STRUCTURE_KIND_LABELS).map((kind) => (
          <button type="button" key={kind} onClick={() => onAddStructure(kind)} aria-label={`添加${structureKindLabel(kind)}`}>
            <Plus size={14} /> {structureKindLabel(kind)}
          </button>
        ))}
        <button type="button" onClick={onAddTerrace} aria-label="添加台地"><Plus size={14} /> 台地</button>
      </div>
      <h3 className="layout-subtitle">种植区域</h3>
      <div className="layout-add-grid">
        <button type="button" onClick={onAddBed} aria-label="添加种植床"><Plus size={14} /> 种植床</button>
        <button type="button" onClick={() => onAddExclusion("rectangle")} aria-label="添加矩形禁植区"><Plus size={14} /> 矩形禁植区</button>
        <button type="button" onClick={() => onAddExclusion("circle")} aria-label="添加圆形禁植区"><Plus size={14} /> 圆形禁植区</button>
      </div>
      <label><span>布局名称</span><input aria-label="布局名称" value={template.name || ""} onChange={(event) => onMeta({ name: event.target.value })} /></label>
      <div className="field-row">
        <NumberField label="宽（东西向，米）" value={template.widthM} step={0.5} min={2} onChange={(widthM) => onMeta({ widthM: Math.max(widthM, 2) })} />
        <NumberField label="深（南北向，米）" value={template.depthM} step={0.5} min={2} onChange={(depthM) => onMeta({ depthM: Math.max(depthM, 2) })} />
      </div>
      <button type="button" className="reset-terrain" onClick={onReset} aria-label="恢复默认后院地形">
        <RotateCcw size={14} /> 恢复默认后院地形（挡土墙/台阶/栅栏/台地）
      </button>
      <p className="summary-text">俯视视角最适合整理平面布局；误删了地形随时用上面按钮找回。</p>
    </section>
  );
}

function DesignBar({ designs, design, templates, onSelect, onCreate, onDelete }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");

  return (
    <div className="design-bar" aria-label="设计管理">
      <select aria-label="选择设计" value={design?.id || ""} onChange={(event) => onSelect(event.target.value)}>
        {designs.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
        ))}
      </select>
      {creating ? (
        <div className="design-create-form">
          <input aria-label="新设计名称" placeholder="设计名称" value={name} onChange={(event) => setName(event.target.value)} />
          <select aria-label="选择花园模板" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            <option value="">默认后院模板</option>
            {templates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.builtin ? "（内置）" : ""}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              onCreate({ name: name || "未命名设计", templateId });
              setCreating(false);
              setName("");
            }}
          >
            创建
          </button>
          <button type="button" onClick={() => setCreating(false)}>取消</button>
        </div>
      ) : (
        <button type="button" onClick={() => setCreating(true)} aria-label="新建设计"><Plus size={15} /> 新建设计</button>
      )}
      <button type="button" className="icon-button danger" onClick={onDelete} aria-label="删除当前设计"><Trash2 size={15} /> 删除设计</button>
    </div>
  );
}

function defaultColorFor(profile) {
  if (profile.displayColor) return profile.displayColor;
  const byType = {
    tree: "#b34f5c",
    shrub: "#e8b9c8",
    perennial: "#8f7bb7",
    grass: "#c5a36b",
    bulb: "#e3a23c",
    climber: "#d96f85",
    groundcover: "#6f9c61"
  };
  if (profile.evergreen) return "#31543a";
  return byType[profile.type] || "#6f9c61";
}

function PlantEditor({ state, plants, plantsById, selection, onSelectPlant, updatePlant, removePlant, addPlant, addCustomPlant }) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [showCustomForm, setShowCustomForm] = useState(false);

  const available = plants.filter((profile) => {
    if (state.plants.some((candidate) => candidate.plantId === profile.id)) return false;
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
          const name = profile?.commonName || plantSelection.plantId;
          const active = selection?.kind === "plant" && selection.id === plantSelection.plantId;
          return (
            <div className={`plant-row${active ? " active" : ""}`} key={plantSelection.plantId}>
              <label className="toggle-line">
                <input
                  aria-label={`启用${name}`}
                  type="checkbox"
                  checked={plantSelection.enabled}
                  onChange={(event) => updatePlant(plantSelection.plantId, { enabled: event.target.checked })}
                />
              </label>
              <button type="button" className="plant-select" onClick={() => onSelectPlant(plantSelection.plantId)} aria-label={`选择${name}`}>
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
                  onChange={(event) => updatePlant(plantSelection.plantId, { count: Number(event.target.value) })}
                />
              </label>
              <label className="count-inline">
                <span>颜色</span>
                <input
                  aria-label={`${name}颜色`}
                  type="color"
                  value={plantSelection.color}
                  onChange={(event) => updatePlant(plantSelection.plantId, { color: event.target.value })}
                />
              </label>
              <button type="button" className="icon-button danger" aria-label={`移除${name}`} title={`移除${name}`} onClick={() => removePlant(plantSelection.plantId)}>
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
      <div className="plant-palette" aria-label="植物库">
        {available.map((profile) => (
          <button type="button" key={profile.id} onClick={() => addPlant(profile)} aria-label={`添加${profile.commonName}`} title={`${profile.label} · ${lightLabel(profile.light)} · ${waterLabel(profile.water)} · ¥${profile.costLow}-${profile.costHigh}/株`}>
            + {profile.commonName}
            <small>{plantTypeLabel(profile.type)}</small>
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

function RulePanel({ evaluation, onSelectRule }) {
  const categories = evaluation?.categoryScores || {};
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>规则评分 {evaluation?.overallScore ?? "--"}</h2>
      </div>
      <p className="summary-text">{evaluation?.summary || "正在评估设计…"}</p>
      <div className="score-grid">
        {Object.entries(categories).map(([key, value]) => (
          <span key={key} className={value < 70 ? "low-score" : ""}>
            <strong>{CATEGORY_LABELS[key] || key}</strong>
            {value}
          </span>
        ))}
      </div>
      <div className="rules-list">
        {(evaluation?.hardWarnings || []).map((warning) => (
          <button type="button" className="hard" key={`${warning.code}-${warning.relatedSpecimenIds?.join("-") || "general"}`} onClick={() => onSelectRule(warning)}>{warning.message}</button>
        ))}
        {(evaluation?.softSuggestions || []).map((suggestion) => (
          <button type="button" key={`${suggestion.code}-${suggestion.relatedSpecimenIds?.join("-") || "general"}`} onClick={() => onSelectRule(suggestion)}>{suggestion.message}</button>
        ))}
      </div>
      <p className="summary-text">点击警告会在画布中选中相关植物；冲突植株头顶有红色标记。</p>
    </section>
  );
}

function VersionPanel({
  versions,
  selectedVersion,
  versionNotes,
  setVersionNotes,
  saveVersion,
  restoreVersion,
  selectVersion,
  comparisonVersionId,
  setComparisonVersionId
}) {
  const comparisonVersion = versions.find((version) => version.id === comparisonVersionId);
  return (
    <section className="panel version-panel">
      <div className="panel-head">
        <h2>版本</h2>
        <button type="button" onClick={saveVersion}>
          <Save size={16} /> 保存版本
        </button>
      </div>
      <label>
        <span>版本备注</span>
        <input value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} aria-label="版本备注" />
      </label>
      <div className="version-list">
        {versions.map((version) => (
          <div className={version.id === selectedVersion?.id ? "selected version-item" : "version-item"} key={version.id}>
            <button type="button" className="version-select" onClick={() => selectVersion(version)}><span>{version.name}</span><small>{version.evaluation?.overallScore ?? "--"}</small></button>
            <button type="button" className="version-action" aria-label={`恢复${version.name}`} title={`恢复${version.name}`} onClick={() => restoreVersion(version)}><RotateCcw size={15} /></button>
            <button type="button" className={comparisonVersionId === version.id ? "version-action selected" : "version-action"} aria-label={`对比${version.name}`} title={`对比${version.name}`} onClick={() => setComparisonVersionId(comparisonVersionId === version.id ? "" : version.id)}>对比</button>
          </div>
        ))}
      </div>
      {comparisonVersion && selectedVersion ? <VersionComparison current={selectedVersion} baseline={comparisonVersion} /> : null}
    </section>
  );
}

function VersionComparison({ current, baseline }) {
  const scoreDelta = (current.evaluation?.overallScore || 0) - (baseline.evaluation?.overallScore || 0);
  const count = (version) => version.snapshot?.plants?.filter((plant) => plant.enabled).reduce((total, plant) => total + plant.count, 0) || 0;
  const countDelta = count(current) - count(baseline);
  return (
    <div className="version-comparison">
      <strong>与「{baseline.name}」对比</strong>
      <span>评分 {scoreDelta >= 0 ? "+" : ""}{scoreDelta}</span>
      <span>株数 {countDelta >= 0 ? "+" : ""}{countDelta}</span>
    </div>
  );
}
