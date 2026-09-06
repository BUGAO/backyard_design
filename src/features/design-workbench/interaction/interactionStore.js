import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

// 交互层的外部 store（zustand/vanilla）：拖拽 / 悬停 / 幽灵 / 吸附偏好 / 吸附引导线。
//
// 放在 React state 之外的原因：window 级原生监听器与 r3f handler 需要同步读取
// 「是否正在拖拽 / 是否 attach 模式」，不能依赖闭包里的旧 state；每帧的 drag.last /
// ghost.point 更新也不应触发整棵场景树重渲染，只有订阅它的组件会更新。
//
// 形状：
//   drag: null | {
//     target: { kind: "plant", id, index, scope: "single" | "cluster" }
//           | { kind: "structure" | "area" | "exclusion" | "terrace" | "surface", id }
//           | { kind: "handle", itemKind, id, handle },
//     mode: "pointer" | "attach",     // pointer = 按住拖；attach = 点击库按钮后吸在指针上
//     offset: { dx, dz },             // 抓取偏移（物体中心 − 抓取点，水平）
//     grabHeight: number,             // 抓取点离物体基座的高度
//     last: { x, z, y } | null,       // 最近一次有效地面点（无命中时"粘住"）
//     pointerId: number | null,
//     handle?: string                 // 手柄会话（F2）
//   }
//   hover: null | { kind, id, index }
//   ghost: null | { payload, footprint, point: { x, z, y } | null }   // 由从库拖入的 agent 使用
//   planStyle: "overlay" | "symbols"   // 平面模式画法（F1）：overlay = 叶片保留、符号叠在上面；symbols = 隐藏叶片只留冠幅圆
//                                       //（工具条「平面符号」开关；PlanSymbols 与 GardenWorld 的 Planting foliageVisible 订阅）
//   snap: { enabled } | undefined      // 吸附偏好（F3）：首次写入前为 undefined，读取走 selectSnap
//                                      // （缺省从 localStorage "garden.snap" 读，默认开）
//   guides: [] | undefined             // 吸附引导线（F3）：{ axis: "x" | "z", value, from, to, id, edge }，只在拖拽中非空
//   draw: null | undefined | {         // 多边形绘制会话（C，usePolygonDraw 写入；DrawPreview / SceneToolbar 订阅）
//     spec: { areaKind: "area" | "exclusion" | "surface", surface? },
//     points: [[x, z], …],             // 已落顶点（绝对坐标，已吸 0.1m 网格）
//     cursor: { x, z } | null,         // 指针处的地面点（橡皮筋终点）
//     closable: boolean                // 指针已靠近首顶点：再点一下即闭合
//   }
//   marquee: null | undefined | { left, top, width, height }   // 框选矩形（F4，useMarqueeTool 写入；画布像素，相对画布左上角；MarqueeOverlay 订阅）
//   marqueeMode: boolean | undefined                          // 工具条「框选模式」（M）：开启后任何视角左键拖空白都是框选（OrbitControls 期间禁用）
//   brush: null | undefined | { groupId, plantId, spacingM, sticky }   // 植物刷（F5）：按住 B（sticky=false，松开即停）或面板「用X刷种」
//                                                                     //（sticky=true，再点 / Esc 退出）；GardenWorld 据此挂 BrushCatcher，
//                                                                     // SceneToolbar 换提示；写入走 setBrush，读取走 selectBrush / isBrushArmed
//
// snap / guides / draw 初始为 undefined 而不是默认值：初始形状测试断言 toEqual({ drag, hover, ghost, planStyle })（toEqual 忽略
// 值为 undefined 的键）。所有读取都经 selectSnap / selectGuides / selectDraw 拿到默认值，写入走 setSnapEnabled / setGuides / setDraw；
// 拖拽中第一次 setGuides 之后 getState().guides 就总是数组（Playwright 读 guides.length）。

export const PLAN_STYLES = ["overlay", "symbols"];
export const SNAP_STORAGE_KEY = "garden.snap";
const DEFAULT_SNAP = Object.freeze({ enabled: true });
const EMPTY_GUIDES = Object.freeze([]);

const initialState = {
  drag: null,
  hover: null,
  ghost: null,
  planStyle: "overlay",
  snap: undefined,
  guides: undefined,
  draw: undefined,
  marquee: undefined,
  marqueeMode: undefined,
  brush: undefined
};

export const interactionStore = createStore(() => ({ ...initialState }));

export function useInteraction(selector = (state) => state) {
  return useStore(interactionStore, selector);
}

// 缓存的吸附偏好：selector 必须返回稳定引用（useSyncExternalStore），也不必每次都读 localStorage。
let cachedSnapPrefs = null;

// 偏好的存储区。访问本身可能抛错（隐私模式 / 策略禁用、jsdom 的 opaque origin 抛 SecurityError）或拿到
// undefined（Node ≥ 22 的实验性 localStorage 没给 --localstorage-file 时如此，并打一次 ExperimentalWarning），
// 所以读写都放在 try/catch + 可选链里，退回默认值。
function storageArea() {
  return globalThis.localStorage || null;
}

// 读 localStorage("garden.snap")；隐私模式 / 禁用存储 / 损坏的 JSON 一律退回默认开。
export function readSnapPrefs() {
  try {
    const raw = storageArea()?.getItem(SNAP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return { enabled: parsed.enabled !== false };
    }
  } catch {
    // 退回默认
  }
  return { ...DEFAULT_SNAP };
}

function writeSnapPrefs(snap) {
  try {
    storageArea()?.setItem(SNAP_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // 存不了就只在本次会话生效
  }
}

export function resetInteraction() {
  cachedSnapPrefs = null;
  interactionStore.setState({ ...initialState });
}

export function isDragging() {
  return interactionStore.getState().drag !== null;
}

// 多边形绘制会话是否进行中（快捷键守卫 / 拖拽工具的绘制守卫同步读取）。
export function isDrawing() {
  return Boolean(interactionStore.getState().draw);
}

// 绘制会话写入口（usePolygonDraw）：null 结束会话。
export function setDraw(draw) {
  interactionStore.setState({ draw: draw || null });
}

// 框选矩形写入口（useMarqueeTool）：null 结束。
export function setMarquee(rect) {
  interactionStore.setState({ marquee: rect || null });
}

// 工具条「框选模式」开关（M）。
export function setMarqueeMode(enabled) {
  const next = Boolean(enabled);
  if (Boolean(interactionStore.getState().marqueeMode) === next) return;
  interactionStore.setState({ marqueeMode: next });
}

export function toggleMarqueeMode() {
  setMarqueeMode(!interactionStore.getState().marqueeMode);
}

export function isMarqueeMode() {
  return Boolean(interactionStore.getState().marqueeMode);
}

// 植物刷（F5）写入口：null 结束；形状 { groupId, plantId, spacingM, sticky }。同值（同组同粘性）不通知订阅者。
export function setBrush(brush) {
  const next = brush ? { groupId: brush.groupId, plantId: brush.plantId, spacingM: brush.spacingM, sticky: Boolean(brush.sticky) } : null;
  const current = interactionStore.getState().brush ?? null;
  if (current === next) return;
  if (
    current &&
    next &&
    current.groupId === next.groupId &&
    current.plantId === next.plantId &&
    current.spacingM === next.spacingM &&
    current.sticky === next.sticky
  ) {
    return;
  }
  interactionStore.setState({ brush: next });
}

export function isBrushArmed() {
  return Boolean(interactionStore.getState().brush);
}

// 平面画法开关：非法值忽略，同值不通知订阅者。
export function setPlanStyle(style) {
  if (!PLAN_STYLES.includes(style)) return;
  if (interactionStore.getState().planStyle === style) return;
  interactionStore.setState({ planStyle: style });
}

export function togglePlanStyle() {
  setPlanStyle(interactionStore.getState().planStyle === "symbols" ? "overlay" : "symbols");
}

export const selectDrag = (state) => state.drag;
export const selectHover = (state) => state.hover;
export const selectGhost = (state) => state.ghost;
export const selectPlanStyle = (state) => state.planStyle;
export const selectDraw = (state) => state.draw ?? null;
export const selectMarquee = (state) => state.marquee ?? null;
export const selectMarqueeMode = (state) => Boolean(state.marqueeMode);
export const selectBrush = (state) => state.brush ?? null;
export const selectSnap = (state) => {
  if (state.snap) return state.snap;
  if (!cachedSnapPrefs) cachedSnapPrefs = readSnapPrefs();
  return cachedSnapPrefs;
};
export const selectSnapEnabled = (state) => selectSnap(state).enabled;
export const selectGuides = (state) => state.guides ?? EMPTY_GUIDES;

export function isSnapEnabled() {
  return selectSnapEnabled(interactionStore.getState());
}

// 工具条「吸附」开关：写 store 并持久化到 localStorage。
export function setSnapEnabled(enabled) {
  const snap = { enabled: Boolean(enabled) };
  cachedSnapPrefs = snap;
  interactionStore.setState({ snap });
  writeSnapPrefs(snap);
}

export function toggleSnap() {
  setSnapEnabled(!isSnapEnabled());
}

function guideEquals(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.axis === b.axis && a.value === b.value && a.from === b.from && a.to === b.to && a.id === b.id && a.edge === b.edge;
}

export function guidesEqual(a, b) {
  const left = a || EMPTY_GUIDES;
  const right = b || EMPTY_GUIDES;
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((guide, index) => guideEquals(guide, right[index]));
}

// 只在内容变化时写入（拖拽每帧都会调用，浅比较避免无谓的 setState / 重渲染）；空数组统一用同一个冻结实例。
export function setGuides(next) {
  const guides = Array.isArray(next) && next.length > 0 ? next : EMPTY_GUIDES;
  const current = interactionStore.getState().guides;
  if (current !== undefined && guidesEqual(current, guides)) return;
  interactionStore.setState({ guides });
}
