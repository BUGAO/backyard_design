// 撤销/重做内核：纯函数、与 React 和 zustand 无关。
//
// Doc   = { state, templateDraft, layoutDirty } —— 三者作为一个不可变整体入栈
// Entry = { doc, label, key, at }               —— doc 是"变更前"快照，label 描述该变更
//
// 三种把多次变更合成一条历史的机制：
//   1. 批次（beginBatch/endBatch）：拖拽期间每帧提交都不入栈，松手时只按批次起点记一条；
//      cancelBatch 把批次起点交回给调用方回滚（Esc 取消拖拽）。
//   2. 合并键（coalesceKey）：同一个键在 coalesceMs 滑动窗口内的连续提交只保留第一条的"变更前"快照
//      （连续键入数量/名称/颜色）；seal() 强制下一次同键提交另起一条（输入框失焦）。
//   3. 上限（limit）：past 超过上限时丢最旧。

export function createHistory(limit = 100) {
  return { past: [], future: [], limit, batchDepth: 0, batchBase: null, lastCommit: null };
}

export function record(history, prevDoc, { label, coalesceKey = null, coalesceMs = 500, now = Date.now() } = {}) {
  if (history.batchDepth > 0) return history;
  const { lastCommit } = history;
  if (coalesceKey && lastCommit && lastCommit.key === coalesceKey && now - lastCommit.at <= coalesceMs) {
    return { ...history, lastCommit: { key: coalesceKey, at: now } };
  }
  const entry = { doc: prevDoc, label, key: coalesceKey, at: now };
  return {
    ...history,
    past: [...history.past, entry].slice(-history.limit),
    future: [],
    lastCommit: coalesceKey ? { key: coalesceKey, at: now } : null
  };
}

export function undo(history, presentDoc) {
  const entry = history.past.at(-1);
  if (!entry) return null;
  return {
    history: {
      ...history,
      past: history.past.slice(0, -1),
      future: [{ doc: presentDoc, label: entry.label, key: null, at: entry.at }, ...history.future],
      lastCommit: null
    },
    doc: entry.doc,
    label: entry.label
  };
}

export function redo(history, presentDoc) {
  const entry = history.future[0];
  if (!entry) return null;
  return {
    history: {
      ...history,
      past: [...history.past, { doc: presentDoc, label: entry.label, key: null, at: entry.at }].slice(-history.limit),
      future: history.future.slice(1),
      lastCommit: null
    },
    doc: entry.doc,
    label: entry.label
  };
}

export function beginBatch(history, presentDoc) {
  if (history.batchDepth > 0) return { ...history, batchDepth: history.batchDepth + 1 };
  return { ...history, batchDepth: 1, batchBase: presentDoc, lastCommit: null };
}

// 深度归零且文档相对批次起点确有变化时才记一条；只点不动零条。
export function endBatch(history, presentDoc, label) {
  if (history.batchDepth === 0) return history;
  if (history.batchDepth > 1) return { ...history, batchDepth: history.batchDepth - 1 };
  const changed = presentDoc !== history.batchBase;
  return {
    ...history,
    batchDepth: 0,
    batchBase: null,
    past: changed ? [...history.past, { doc: history.batchBase, label, key: null, at: Date.now() }].slice(-history.limit) : history.past,
    future: changed ? [] : history.future,
    lastCommit: null
  };
}

// 取消批次：深度直接归零，返回批次起点让调用方回滚文档；无批次时 doc 为 null。
export function cancelBatch(history) {
  if (history.batchDepth === 0) return { history, doc: null };
  return { history: { ...history, batchDepth: 0, batchBase: null, lastCommit: null }, doc: history.batchBase };
}

export function seal(history) {
  return history.lastCommit ? { ...history, lastCommit: null } : history;
}

export const inBatch = (history) => history.batchDepth > 0;
export const canUndo = (history) => history.past.length > 0;
export const canRedo = (history) => history.future.length > 0;
export const undoLabel = (history) => history.past.at(-1)?.label ?? null;
export const redoLabel = (history) => history.future[0]?.label ?? null;
