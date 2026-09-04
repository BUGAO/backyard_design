import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

// 交互层的外部 store（zustand/vanilla）：拖拽 / 悬停 / 幽灵。
//
// 放在 React state 之外的原因：window 级原生监听器与 r3f handler 需要同步读取
// 「是否正在拖拽 / 是否 attach 模式」，不能依赖闭包里的旧 state；每帧的 drag.last /
// ghost.point 更新也不应触发整棵场景树重渲染，只有订阅它的组件会更新。
//
// 形状：
//   drag: null | {
//     target: { kind: "plant", id, index, scope: "single" | "cluster" }
//           | { kind: "structure" | "area" | "exclusion" | "terrace", id },
//     mode: "pointer" | "attach",     // pointer = 按住拖；attach = 点击库按钮后吸在指针上
//     offset: { dx, dz },             // 抓取偏移（物体中心 − 抓取点，水平）
//     grabHeight: number,             // 抓取点离物体基座的高度
//     last: { x, z, y } | null,       // 最近一次有效地面点（无命中时"粘住"）
//     pointerId: number | null
//   }
//   hover: null | { kind, id, index }
//   ghost: null | { payload, footprint, point: { x, z, y } | null }   // 由从库拖入的 agent 使用

const initialState = { drag: null, hover: null, ghost: null };

export const interactionStore = createStore(() => ({ ...initialState }));

export function useInteraction(selector = (state) => state) {
  return useStore(interactionStore, selector);
}

export function resetInteraction() {
  interactionStore.setState({ ...initialState });
}

export function isDragging() {
  return interactionStore.getState().drag !== null;
}

export const selectDrag = (state) => state.drag;
export const selectHover = (state) => state.hover;
export const selectGhost = (state) => state.ghost;
