// —— 选择集（多选）的纯函数：单选 `selection` + 追加选中 `extra[]` 共同构成「选择集」 ——
//
// 选择项（item）的形状与单选一致：{ kind: "plant", id, index: null | n } | { kind: "structure" | "terrace" | "area" | "exclusion" | "surface", id }
// 进入选择集的项不带 vertexIndex（顶点只属于单选）。plant 的 index 缺省 / undefined 与 null 同义（整组）。

export function normalizeSelectionItem(item) {
  if (!item || !item.kind || item.id == null) return null;
  if (item.kind === "plant") return { kind: "plant", id: item.id, index: Number.isInteger(item.index) ? item.index : null };
  return { kind: item.kind, id: item.id };
}

export function sameSelectionItem(a, b) {
  if (!a || !b) return false;
  if (a.kind !== b.kind || a.id !== b.id) return false;
  if (a.kind !== "plant") return true;
  return (Number.isInteger(a.index) ? a.index : null) === (Number.isInteger(b.index) ? b.index : null);
}

// 选择集 = [selection, ...extra]（selection 为空时为空集）。
export function selectionSetOf(selection, extra) {
  return selection ? [selection, ...(extra || [])] : [];
}

// index 省略（undefined）：该 kind / id 的任一项（整组或任一单株）在集合里即为真；给定 index（含 null）时精确匹配。
export function isInSelectionSet(set, kind, id, index) {
  if (!Array.isArray(set) || set.length === 0) return false;
  for (const item of set) {
    if (!item || item.kind !== kind || item.id !== id) continue;
    if (index === undefined) return true;
    if (sameSelectionItem(item, { kind, id, index })) return true;
  }
  return false;
}

export function findInSelectionSet(set, item) {
  const target = normalizeSelectionItem(item);
  if (!target) return null;
  return (set || []).find((candidate) => sameSelectionItem(candidate, target)) || null;
}

// 拖拽目标 → 选择项（整组拖 = 组项；单株拖 = 该株）。
export function selectionItemOfTarget(target) {
  if (!target) return null;
  if (target.kind === "plant") return { kind: "plant", id: target.id, index: target.scope === "cluster" ? null : Number.isInteger(target.index) ? target.index : null };
  if (target.kind === "handle") return { kind: target.itemKind, id: target.id };
  if (target.kind === "vertex") return { kind: target.areaKind, id: target.id };
  return { kind: target.kind, id: target.id };
}

// 选择项 → 拖拽目标（群移时按项求中心）。
export function dragTargetOfItem(item) {
  if (!item) return null;
  if (item.kind === "plant") {
    return Number.isInteger(item.index)
      ? { kind: "plant", id: item.id, index: item.index, scope: "single" }
      : { kind: "plant", id: item.id, index: null, scope: "cluster" };
  }
  return { kind: item.kind, id: item.id };
}

// 去重（保持顺序）。
export function dedupeSelectionItems(items) {
  const result = [];
  for (const raw of items || []) {
    const item = normalizeSelectionItem(raw);
    if (item && !result.some((existing) => sameSelectionItem(existing, item))) result.push(item);
  }
  return result;
}
