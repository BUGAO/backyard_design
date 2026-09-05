import { useCallback, useEffect, useRef, useState } from "react";

// <input type="color"> 拖动取色器时每个原生 input 事件都触发 onChange；每次提交都会让植物组烘一张新贴图、
// 重建 InstancedMesh（阶段 2C 复审 perf-2c-02）。这里把提交节流：第一次立刻提交（首拍），之后 intervalMs 内的
// 变化只更新本地草稿、到期后提交最后一个值（尾拍）；卸载时把未提交的草稿冲掉。
// 返回 [draft, onChange]：草稿驱动输入框的 value（外部值变了跟着同步），onChange 直接挂到 <input>。
export const COLOR_COMMIT_INTERVAL_MS = 60;

export function useThrottledColor(value, commit, { intervalMs = COLOR_COMMIT_INTERVAL_MS } = {}) {
  const [draft, setDraft] = useState(value);
  const lastCommit = useRef(0);
  const pending = useRef(null);
  const timer = useRef(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const flush = useCallback(() => {
    timer.current = null;
    if (pending.current == null) return;
    const next = pending.current;
    pending.current = null;
    lastCommit.current = Date.now();
    commitRef.current(next);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      flush();
    },
    [flush]
  );

  const onChange = useCallback(
    (eventOrValue) => {
      const next = typeof eventOrValue === "string" ? eventOrValue : eventOrValue?.target?.value;
      if (typeof next !== "string") return;
      setDraft(next);
      const elapsed = Date.now() - lastCommit.current;
      if (!timer.current && elapsed >= intervalMs) {
        lastCommit.current = Date.now();
        commitRef.current(next);
        return;
      }
      pending.current = next;
      if (!timer.current) timer.current = setTimeout(flush, Math.max(0, intervalMs - elapsed));
    },
    [flush, intervalMs]
  );

  return [draft, onChange];
}
