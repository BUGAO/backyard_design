// —— 植物组（PlantSelection）的身份与显示名（纯函数，store / 面板 / 场景共用） ——
//
// 同一物种可以有多组：每个 PlantSelection 带组 id（`id`），物种 id 仍在 `plantId`。
//   - 迁移：旧设计 / 默认状态没有 `id` 时取 `id = plantId`（geometry.withNormalizedState），既有 aria-label、
//     场景签名与脚本选择器全部不变。
//   - 新组（nextPlantGroupId）：该物种在设计里还没有组时 id = plantId（首组与迁移后的旧组同名：单株 id
//     `rose-1`、签名前缀、测试与脚本的选择器都不变）；已有同物种的组时 `${plantId}-${Date.now().toString(36)}`
//     （同一毫秒内撞 id 再加 `-n`）；组内单株 id `${groupId}-${n}`。
//   - 显示名：同物种按创建顺序（state.plants 的数组顺序）第一组不带后缀（「灌木月季」），
//     之后依次「灌木月季 #2」「灌木月季 #3」……第一组被删后剩余组顺延。
// 读取路径一律经 plantGroupId：没经过迁移的裸状态（纯函数测试）退回 plantId。

export function plantGroupId(plant) {
  return plant?.id || plant?.plantId;
}

export function nextPlantGroupId(state, profileId, now = Date.now) {
  const taken = new Set((state?.plants || []).map(plantGroupId));
  if (!taken.has(profileId)) return profileId;
  const stamped = `${profileId}-${now().toString(36)}`;
  let candidate = stamped;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${stamped}-${n}`;
  return candidate;
}

export function findPlantGroup(state, groupId) {
  return (state?.plants || []).find((plant) => plantGroupId(plant) === groupId) || null;
}

// { [plantId]: [group, group, …] }，组按数组（创建）顺序。
export function groupsByPlantId(state) {
  const groups = {};
  for (const plant of state?.plants || []) {
    (groups[plant.plantId] ||= []).push(plant);
  }
  return groups;
}

// 同物种里的序号（0 起）；不在列表里的组按 0。
export function plantGroupOrdinal(state, group) {
  const groupId = plantGroupId(group);
  let ordinal = 0;
  for (const plant of state?.plants || []) {
    if (plant.plantId !== group?.plantId) continue;
    if (plantGroupId(plant) === groupId) return ordinal;
    ordinal += 1;
  }
  return 0;
}

// 组的显示名：物种名（缺档案用 plantId）+ 第 2 组起的 ` #n` 后缀。
export function plantGroupName(state, plantsById, group) {
  if (!group) return "";
  const base = plantsById?.[group.plantId]?.commonName || group.plantId;
  const ordinal = plantGroupOrdinal(state, group);
  return ordinal > 0 ? `${base} #${ordinal + 1}` : base;
}

// 按组 id 取显示名；找不到组时退回 groupId 本身（历史标签兜底）。
export function plantGroupNameById(state, plantsById, groupId) {
  const group = findPlantGroup(state, groupId);
  return group ? plantGroupName(state, plantsById, group) : plantsById?.[groupId]?.commonName || groupId;
}
