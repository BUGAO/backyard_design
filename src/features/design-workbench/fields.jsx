// 共享表单字段：选中卡与建造面板共用。

import { useThrottledColor } from "./hooks/useThrottledColor.js";

// 取色器：拖动时按 useThrottledColor 节流提交（首拍立即、尾拍到期），输入框自身跟着草稿走
export function ThrottledColorInput({ value, onCommit, ...rest }) {
  const [draft, onChange] = useThrottledColor(value, onCommit);
  return <input {...rest} type="color" value={draft} onChange={onChange} />;
}

export function NumberField({ label, value, step = 0.1, min, onChange }) {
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
// onChange(value, opts)：步进按钮每次点击独立成一条历史（{ coalesce: false }），键入走默认合并。
// 夹到下限后与当前值相同时不再上报（在最小值上按「降低」不产生幻影历史 / 脏标记）。
export function HeightField({ label, value, step = 0.1, min = 0, onChange }) {
  const current = Number.isFinite(value) ? value : 0;
  const apply = (next, opts) => {
    const clamped = Math.max(Math.round(next * 100) / 100, min);
    if (clamped !== current) onChange(clamped, opts);
  };
  return (
    <div className="height-field">
      <span>{label}</span>
      <div className="height-controls">
        <button type="button" onClick={() => apply(current - step, { coalesce: false })} aria-label={`降低${label}`}>−</button>
        <input
          aria-label={label}
          type="number"
          step={step}
          min={min}
          value={current}
          onChange={(event) => apply(Number(event.target.value))}
        />
        <button type="button" onClick={() => apply(current + step, { coalesce: false })} aria-label={`增加${label}`}>＋</button>
      </div>
    </div>
  );
}
