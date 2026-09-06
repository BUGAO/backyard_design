import { BoxSelect, LayoutGrid, Magnet, Maximize2, RotateCcw, ScanEye, Shapes, ZoomIn } from "lucide-react";

import {
  selectBrush,
  selectMarquee,
  selectMarqueeMode,
  selectPlanStyle,
  selectSnapEnabled,
  setMarqueeMode,
  setSnapEnabled,
  togglePlanStyle,
  useInteraction
} from "../interaction/interactionStore.js";
import { DRAW_HINT } from "../labels.js";

// 相机操作提示：按视角给出一行文案（工具条同一行左侧，不可点）。
export const VIEW_HINTS = {
  top: "左键拖动平移 · 滚轮缩放 · 拖对象即移动 · Shift 拖框选",
  orbit: "左键拖空白转视角 · 右键 / 双指拖动平移 · 滚轮缩放",
  front: "左键拖空白转视角 · 右键 / 双指拖动平移 · 滚轮缩放"
};
// 点击库按钮后对象吸附在指针上（attach 模式）时替换视角提示：状态栏放不下整句操作说明。
export const ATTACH_HINT = "移动指针定位 · 点击落下 · Esc 取消";
// 多边形绘制中（interactionStore.draw 非空）替换视角提示；文案定义在 labels.js（状态栏也用）。
export { DRAW_HINT };
// 「吸附」开关的悬停提示（须提到 Alt：按住 Alt 临时反转吸附）。
export const SNAP_TITLE = "网格 / 边缘吸附（按住 Alt 临时反转）";
// 「平面符号」开关的悬停提示（仅平面视角）。
export const PLAN_STYLE_TITLE = "平面符号：隐藏叶片，只留冠幅圆与名称标签";
// 「框选模式」开关（M）：开启后左键拖空白框选（任何视角）；平面视角按住 Shift 拖动不用开启也能框选。
export const MARQUEE_TITLE = "框选模式（M）：左键拖空白框选对象；平面视角按住 Shift 拖动也可框选";
export const MARQUEE_HINT = "拖动框选对象 · ⌘ / Ctrl 点击加选 · M 退出框选模式";
// 植物刷装上（interactionStore.brush 非空）时替换视角提示（F5）。
export const BRUSH_HINT = "沿种植床拖动落株 · 松开 B / Esc 结束";

// 视角工具条：aria-label（3D 视角控制 / 环绕视角 / 正面视角 / 俯视视角 / 重置视角）被测试与脚本使用，必须保留。
//   - 俯视视角 = 正交平面模式，显示文案改为「平面」，aria-label 不变；
//   - plan 模式多一个「适应花园」：把整园重新拟合到未被面板遮挡的区域；
//   - 重置视角：回到环绕视角并总是重新施加预设（已在环绕视角时也会归位）。
//   - 「吸附」开关（aria-label 吸附，aria-pressed）直接读写 interactionStore.snap（持久化到 localStorage）；
//     它是 dock 里视角组之外的独立胶囊，「3D 视角控制」组内的按钮数不变（测试与 verify-scene 计数）。
//   - 「平面符号」开关（aria-label 平面符号，aria-pressed）只在平面视角出现，切换 interactionStore.planStyle
//     （symbols = 隐藏叶片只留冠幅圆）；同样是视角组之外的胶囊，与「吸附」并排。
//   - 「框选模式」开关（aria-label 框选模式，aria-pressed，M 键）：切换 interactionStore.marqueeMode；任何视角都显示，
//     同样是视角组之外的胶囊。
//   - 提示行：attach 模式 → ATTACH_HINT；多边形绘制中 → DRAW_HINT（加 is-drawing 高亮）；植物刷 → BRUSH_HINT（is-brushing）；
//     框选模式或正在框选（Shift 拖动的框已出现）→ MARQUEE_HINT；否则按视角。
export function SceneToolbar({ view, onView, onFit, onReset }) {
  const plan = view === "top";
  const attaching = useInteraction((state) => state.drag?.mode === "attach");
  const drawing = useInteraction((state) => Boolean(state.draw));
  const snapEnabled = useInteraction(selectSnapEnabled);
  const planStyle = useInteraction(selectPlanStyle);
  const marqueeMode = useInteraction(selectMarqueeMode);
  const marqueeActive = useInteraction((state) => Boolean(selectMarquee(state)));
  const brushing = useInteraction((state) => Boolean(selectBrush(state)));
  const symbols = planStyle === "symbols";
  const hint = attaching
    ? ATTACH_HINT
    : drawing
      ? DRAW_HINT
      : brushing
        ? BRUSH_HINT
        : marqueeMode || marqueeActive
          ? MARQUEE_HINT
          : VIEW_HINTS[view] || VIEW_HINTS.orbit;
  const hintClass = drawing && !attaching ? " is-drawing" : brushing && !attaching ? " is-brushing" : "";
  return (
    <div className="scene-view-dock">
      <p className={`scene-view-hint${hintClass}`}>{hint}</p>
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
      {plan ? (
        <button
          type="button"
          className={`scene-dock-toggle scene-plan-style-toggle${symbols ? " active" : ""}`}
          onClick={() => togglePlanStyle()}
          aria-label="平面符号"
          aria-pressed={symbols}
          title={PLAN_STYLE_TITLE}
        >
          <Shapes size={15} /> 符号
        </button>
      ) : null}
      <button
        type="button"
        className={`scene-dock-toggle scene-snap-toggle${snapEnabled ? " active" : ""}`}
        onClick={() => setSnapEnabled(!snapEnabled)}
        aria-label="吸附"
        aria-pressed={snapEnabled}
        title={SNAP_TITLE}
      >
        <Magnet size={15} /> 吸附
      </button>
      <button
        type="button"
        className={`scene-dock-toggle scene-marquee-toggle${marqueeMode ? " active" : ""}`}
        onClick={() => setMarqueeMode(!marqueeMode)}
        aria-label="框选模式"
        aria-pressed={marqueeMode}
        title={MARQUEE_TITLE}
      >
        <BoxSelect size={15} /> 框选
      </button>
    </div>
  );
}
