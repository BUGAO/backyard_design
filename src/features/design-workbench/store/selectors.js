import { groupsByPlantId } from "../plantGroups.js";
import { canRedo, canUndo, redoLabel, undoLabel } from "./history.js";

// 编辑器 store 的派生读取。全部是 (storeState) => value 的纯函数，可直接传给 useStore。

export const selectSavedTemplate = (s) =>
  s.catalog.templates.find((candidate) => candidate.id === s.doc.state.templateId)
  || s.catalog.templates.find((candidate) => candidate.builtin)
  || null;

export const selectBuiltinTemplate = (s) => s.catalog.templates.find((candidate) => candidate.builtin) || null;

export const selectTemplate = (s) => s.doc.templateDraft || selectSavedTemplate(s);

// Client-side mirror of domain.CustomPlant.Profile so custom plants render
// and space correctly before the next server round-trip.
export function customPlantProfile(custom) {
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

const NO_CUSTOM_PLANTS = [];
// 单槽缓存：输入引用 (catalog.plants, doc.state.customPlants) 不变就返回同一个对象，
// 否则 useSyncExternalStore 会因 selector 每次返回新对象而无限重渲染。
let plantsByIdCache = { plants: null, customPlants: null, value: null };

export function selectPlantsById(s) {
  const plants = s.catalog.plants;
  const customPlants = s.doc.state.customPlants || NO_CUSTOM_PLANTS;
  if (plantsByIdCache.plants === plants && plantsByIdCache.customPlants === customPlants) return plantsByIdCache.value;
  const merged = Object.fromEntries(plants.map((plant) => [plant.id, plant]));
  for (const custom of customPlants) {
    merged[custom.id] = customPlantProfile(custom);
  }
  plantsByIdCache = { plants, customPlants, value: merged };
  return merged;
}

export const selectCanUndo = (s) => canUndo(s.history);
export const selectCanRedo = (s) => canRedo(s.history);
export const selectUndoLabel = (s) => undoLabel(s.history);
export const selectRedoLabel = (s) => redoLabel(s.history);

// { [plantId]: [group, …] }：同物种的全部组（按创建顺序）。非缓存：给一次性读取（清单 / 面板计数）用，别直接喂 useStore。
export const selectGroupsByPlantId = (s) => groupsByPlantId(s.doc.state);

// 选择集 [selection, ...extra]（多选，F4）。单槽缓存：selection / extra 引用不变就返回同一数组（useStore 需要稳定引用）。
const EMPTY_SELECTION_ITEMS = [];
let selectedItemsCache = { selection: undefined, extra: undefined, value: EMPTY_SELECTION_ITEMS };
export function selectSelectedItems(s) {
  if (selectedItemsCache.selection === s.selection && selectedItemsCache.extra === s.extra) return selectedItemsCache.value;
  const value = s.selection ? [s.selection, ...(s.extra || [])] : EMPTY_SELECTION_ITEMS;
  selectedItemsCache = { selection: s.selection, extra: s.extra, value };
  return value;
}
