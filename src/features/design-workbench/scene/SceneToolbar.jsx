import { LayoutGrid, Magnet, Maximize2, RotateCcw, ScanEye, ZoomIn } from "lucide-react";

import { selectSnapEnabled, setSnapEnabled, useInteraction } from "../interaction/interactionStore.js";

// 相机操作提示：按视角给出一行文案（工具条同一行左侧，不可点）。
export const VIEW_HINTS = {
  top: "左键拖动平移 · 滚轮缩放 · 拖对象即移动",
  orbit: "左键拖空白转视角 · 右键 / 双指拖动平移 · 滚轮缩放",
  front: "左键拖空白转视角 · 右键 / 双指拖动平移 · 滚轮缩放"
};
// 点击库按钮后对象吸附在指针上（attach 模式）时替换视角提示：状态栏放不下整句操作说明。
export const ATTACH_HINT = "移动指针定位 · 点击落下 · Esc 取消";
// 「吸附」开关的悬停提示（须提到 Alt：按住 Alt 临时反转吸附）。
export const SNAP_TITLE = "网格 / 边缘吸附（按住 Alt 临时反转）";

// 视角工具条：aria-label（3D 视角控制 / 环绕视角 / 正面视角 / 俯视视角 / 重置视角）被测试与脚本使用，必须保留。
//   - 俯视视角 = 正交平面模式，显示文案改为「平面」，aria-label 不变；
//   - plan 模式多一个「适应花园」：把整园重新拟合到未被面板遮挡的区域；
//   - 重置视角：回到环绕视角并总是重新施加预设（已在环绕视角时也会归位）。
//   - 「吸附」开关（aria-label 吸附，aria-pressed）直接读写 interactionStore.snap（持久化到 localStorage）；
//     它是 dock 里视角组之外的独立胶囊，「3D 视角控制」组内的按钮数不变（测试与 verify-scene 计数）。
export function SceneToolbar({ view, onView, onFit, onReset }) {
  const plan = view === "top";
  const attaching = useInteraction((state) => state.drag?.mode === "attach");
  const snapEnabled = useInteraction(selectSnapEnabled);
  return (
    <div className="scene-view-dock">
      <p className="scene-view-hint">{attaching ? ATTACH_HINT : VIEW_HINTS[view] || VIEW_HINTS.orbit}</p>
      <div className="scene-view-toolbar" aria-label="3D 视角控制">
        <button type="button" className={view === "orbit" ? "active" : ""} onClick={() => onView("orbit")} aria-label="环绕视角">
          <ScanEye size={15} /> 环绕
        </button>
        <button type="button" className={view === "front" ? "active" : ""} onClick={() => onView("front")} aria-label="正面视角">
          <ZoomIn size={15} /> 正面
        </button>
        <button type="button" className={plan ? "active" : ""} onClick={() => onView("top")} aria-label="俯视视角">
          <LayoutGrid size={15} /> 平面
        </button>
        {plan ? (
          <button type="button" onClick={() => onFit?.()} aria-label="适应花园">
            <Maximize2 size={15} /> 适应
          </button>
        ) : null}
        <button type="button" onClick={() => onReset()} aria-label="重置视角" title="重置视角（回到环绕视角）">
          <RotateCcw size={15} />
        </button>
      </div>
      <button
        type="button"
        className={`scene-snap-toggle${snapEnabled ? " active" : ""}`}
        onClick={() => setSnapEnabled(!snapEnabled)}
        aria-label="吸附"
        aria-pressed={snapEnabled}
        title={SNAP_TITLE}
      >
        <Magnet size={15} /> 吸附
      </button>
    </div>
  );
}
