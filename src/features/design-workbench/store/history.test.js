import { describe, expect, test } from "vitest";

import {
  beginBatch,
  canRedo,
  canUndo,
  cancelBatch,
  createHistory,
  endBatch,
  inBatch,
  record,
  redo,
  redoLabel,
  seal,
  undo,
  undoLabel
} from "./history.js";

const doc = (n) => ({ state: { n }, templateDraft: null, layoutDirty: false });

describe("history 内核", () => {
  test("record → undo → redo 基本往返；新提交清空 future", () => {
    let history = createHistory();
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);

    history = record(history, doc(0), { label: "第一步", now: 1000 });
    history = record(history, doc(1), { label: "第二步", now: 1100 });
    expect(undoLabel(history)).toBe("第二步");

    const undone = undo(history, doc(2));
    expect(undone.doc).toEqual(doc(1));
    expect(undone.label).toBe("第二步");
    expect(redoLabel(undone.history)).toBe("第二步");
    expect(canRedo(undone.history)).toBe(true);

    const redone = redo(undone.history, undone.doc);
    expect(redone.doc).toEqual(doc(2));
    expect(redone.label).toBe("第二步");
    expect(canRedo(redone.history)).toBe(false);
    expect(undoLabel(redone.history)).toBe("第二步");

    const undoneAgain = undo(redone.history, redone.doc);
    const afterNewCommit = record(undoneAgain.history, undoneAgain.doc, { label: "第三步", now: 1200 });
    expect(canRedo(afterNewCommit)).toBe(false);
    expect(afterNewCommit.past.map((entry) => entry.label)).toEqual(["第一步", "第三步"]);

    expect(undo(createHistory(), doc(0))).toBeNull();
    expect(redo(createHistory(), doc(0))).toBeNull();
  });

  test("上限 100：101 次提交后只剩 100 条且最早一条被丢弃", () => {
    let history = createHistory(100);
    for (let index = 0; index <= 100; index += 1) {
      history = record(history, doc(index), { label: `步骤 ${index}`, now: index });
    }
    expect(history.past).toHaveLength(100);
    expect(history.past[0].label).toBe("步骤 1");
    expect(history.past.at(-1).label).toBe("步骤 100");
  });

  test("同 coalesceKey 在 500ms 内的 3 次提交合并为 1 条，undo 回到第一次之前", () => {
    let history = createHistory();
    history = record(history, doc(0), { label: "改数量", coalesceKey: "plant:rose:count", now: 1000 });
    history = record(history, doc(1), { label: "改数量", coalesceKey: "plant:rose:count", now: 1200 });
    history = record(history, doc(2), { label: "改数量", coalesceKey: "plant:rose:count", now: 1600 });
    expect(history.past).toHaveLength(1);
    expect(undo(history, doc(3)).doc).toEqual(doc(0));
  });

  test("不同 key → 2 条；seal 后同 key → 新条目；超过窗口 → 新条目", () => {
    let history = createHistory();
    history = record(history, doc(0), { label: "改数量", coalesceKey: "plant:rose:count", now: 1000 });
    history = record(history, doc(1), { label: "改颜色", coalesceKey: "plant:rose:color", now: 1100 });
    expect(history.past).toHaveLength(2);

    history = record(history, doc(2), { label: "改颜色", coalesceKey: "plant:rose:color", now: 1200 });
    expect(history.past).toHaveLength(2);

    history = seal(history);
    history = record(history, doc(3), { label: "改颜色", coalesceKey: "plant:rose:color", now: 1300 });
    expect(history.past).toHaveLength(3);

    history = record(history, doc(4), { label: "改颜色", coalesceKey: "plant:rose:color", now: 1900 });
    expect(history.past).toHaveLength(4);

    // 无 key 的提交不参与合并
    history = record(history, doc(5), { label: "移动", now: 1950 });
    history = record(history, doc(6), { label: "移动", now: 1960 });
    expect(history.past).toHaveLength(6);
  });

  test("批次：10 次 record → 1 条；无变化 → 0 条；嵌套只在最外层结算", () => {
    let history = beginBatch(createHistory(), doc(0));
    expect(inBatch(history)).toBe(true);
    for (let index = 1; index <= 10; index += 1) {
      history = record(history, doc(index - 1), { label: "拖动中", now: index });
    }
    expect(history.past).toHaveLength(0);
    history = endBatch(history, doc(10), "拖动月季");
    expect(inBatch(history)).toBe(false);
    expect(history.past).toHaveLength(1);
    expect(undoLabel(history)).toBe("拖动月季");
    expect(undo(history, doc(10)).doc).toEqual(doc(0));

    // 只点不动：文档引用未变 → 零条
    const base = doc(0);
    const untouched = endBatch(beginBatch(createHistory(), base), base, "拖动");
    expect(untouched.past).toHaveLength(0);

    let nested = beginBatch(beginBatch(createHistory(), doc(0)), doc(0));
    nested = endBatch(nested, doc(1), "内层");
    expect(inBatch(nested)).toBe(true);
    expect(nested.past).toHaveLength(0);
    nested = endBatch(nested, doc(2), "外层");
    expect(inBatch(nested)).toBe(false);
    expect(nested.past).toHaveLength(1);
    expect(nested.past[0].doc).toEqual(doc(0));
    expect(undoLabel(nested)).toBe("外层");

    expect(endBatch(createHistory(), doc(0), "无批次")).toEqual(createHistory());
  });

  test("cancelBatch 交回批次起点且不记条目；批次结算清空 future", () => {
    let history = record(createHistory(), doc(0), { label: "先做一步", now: 1 });
    const undone = undo(history, doc(1));
    history = beginBatch(undone.history, undone.doc);
    history = record(history, doc(0), { label: "拖动中", now: 2 });
    const cancelled = cancelBatch(history);
    expect(cancelled.doc).toEqual(doc(0));
    expect(inBatch(cancelled.history)).toBe(false);
    expect(cancelled.history.past).toHaveLength(0);
    expect(canRedo(cancelled.history)).toBe(true);

    expect(cancelBatch(createHistory())).toEqual({ history: createHistory(), doc: null });

    let settled = beginBatch(cancelled.history, doc(0));
    settled = endBatch(settled, doc(5), "拖动");
    expect(canRedo(settled)).toBe(false);
    expect(settled.past).toHaveLength(1);
  });
});
