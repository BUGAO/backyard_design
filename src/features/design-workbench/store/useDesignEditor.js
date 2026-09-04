import { useEffect, useMemo, useState } from "react";

import { createDefaultState } from "../fixtures.js";
import {
  clampPlantPosition,
  defaultDropPoint,
  findTemplateItem,
  normalizePlantSpecimens,
  resolveSpecimenPositions,
  templateBounds,
  withNormalizedState
} from "../geometry.js";
import { structureKindLabel } from "../labels.js";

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

// 可选落点：只有形如 { x, z } 的有限坐标才生效，其他参数（如点击事件）一律忽略，
// 走原来的默认落点。阶段 1 拖入源 agent 用它把库中对象放到指针处。
function dropPointOr(at, fallback) {
  return at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: at.x, z: at.z } : fallback;
}

// 设计编辑器状态：设计/模板/版本数据、评估防抖、全部变更与生命周期动作。
// Workbench 只负责把这里返回的对象接到面板与场景上。
export function useDesignEditor(api) {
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

  function addPlant(profile, at) {
    const drop = dropPointOr(at, defaultDropPoint(template));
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

  function addCustomPlant(custom, at) {
    const drop = dropPointOr(at, defaultDropPoint(template));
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
      const item = findTemplateItem(next, kind, id);
      if (item) {
        item.x = clampedX;
        item.z = clampedZ;
      }
    });
  }

  function updateTemplateItem(kind, id, patch) {
    editTemplate((next) => {
      const item = findTemplateItem(next, kind, id);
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

  function addBed(at) {
    const id = `bed-${Date.now()}`;
    const drop = dropPointOr(at, { x: 0, z: 0 });
    editTemplate((next) => {
      next.plantableAreas = next.plantableAreas || [];
      next.zones = next.zones || [];
      next.plantableAreas.push({ id, zoneId: id, name: `种植床 ${next.plantableAreas.length + 1}`, shape: "rectangle", x: drop.x, z: drop.z, width: 2.4, depth: 1.4 });
      next.zones.push({ id, name: `种植床 ${next.plantableAreas.length}`, light: "full-sun", water: "medium", ph: "neutral", constraints: [] });
    });
    setSelection({ kind: "area", id });
  }

  function addExclusion(shape, at) {
    const id = `exclusion-${Date.now()}`;
    const drop = dropPointOr(at, { x: 0, z: 0 });
    editTemplate((next) => {
      next.exclusionAreas = next.exclusionAreas || [];
      const base = { id, name: shape === "circle" ? "禁植圆区（如树根）" : "禁植区（如小径）", shape, x: drop.x, z: drop.z };
      next.exclusionAreas.push(shape === "circle" ? { ...base, radius: 0.8 } : { ...base, width: 1.6, depth: 1.0 });
    });
    setSelection({ kind: "exclusion", id });
  }

  function addTerrace(at) {
    const id = `terrace-${Date.now()}`;
    const drop = dropPointOr(at, { x: 0, z: -1.5 });
    editTemplate((next) => {
      next.terraces = next.terraces || [];
      next.terraces.push({ id, name: `台地 ${next.terraces.length + 1}`, x: drop.x, z: drop.z, width: 4, depth: 2.5, elevation: 0.5 });
    });
    setSelection({ kind: "terrace", id });
  }

  function addStructure(kind, at) {
    const id = `${kind}-${Date.now()}`;
    const drop = dropPointOr(at, { x: 0, z: 0 });
    editTemplate((next) => {
      next.structures = next.structures || [];
      next.structures.push({ id, kind, name: structureKindLabel(kind), x: drop.x, z: drop.z, ...STRUCTURE_DEFAULTS[kind] });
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

  return {
    // 数据
    templates,
    plants,
    designs,
    design,
    state,
    template,
    layoutDirty,
    evaluation,
    versions,
    selectedVersion,
    versionNotes,
    selection,
    editTarget,
    comparisonVersionId,
    status,
    error,
    plantsById,
    conflictSpecimenIds,
    // 直接暴露给面板的 setter
    setSelection,
    setSelectedVersion,
    setVersionNotes,
    setComparisonVersionId,
    setStatus,
    setError,
    // 动作（名字与参数与拆分前的 Workbench 函数一致）
    openDesign,
    updatePlant,
    movePlant,
    removePlant,
    addPlant,
    addCustomPlant,
    editTemplate,
    moveTemplateItem,
    updateTemplateItem,
    removeTemplateItem,
    updateZone,
    addBed,
    addExclusion,
    addTerrace,
    addStructure,
    resetTerrain,
    switchEditTarget,
    saveLayout,
    saveDesign,
    saveVersion,
    restoreVersion,
    updateVersion,
    createNewDesign,
    deleteCurrentDesign,
    selectRule
  };
}
