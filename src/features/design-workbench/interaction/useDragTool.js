import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { groundHitFromClient, rayFromClient } from "./cameraRay.js";
import { clearCursor, setCursor } from "./cursor.js";
import { applyGrabOffset, computeGrabOffset, dragTargetBaseY, dragTargetCenter, roundTo } from "./dragMath.js";
import { interactionStore } from "./interactionStore.js";
import { groundHitAlongRay } from "./pointerToGround.js";

// 拖拽工具：按下时由 r3f 事件进入，之后 window 级 pointermove / pointerup / pointercancel /
// blur / Escape 接管；每帧最多一次地面求解与一次 setState（rAF 节流）；按下时同步
// 置 controls.enabled = false（three-stdlib OrbitControls 首行检查 enabled，不依赖 React 重渲染）。
//
// 两种模式：
//   pointer  按住已有对象拖动（beginDrag）
//   attach   点击库按钮添加后吸附在指针上跟随，画布内点击落下、画布外按下原地落下、Esc 取消（beginAttach）
//
// 回调：onDragStart(target, { mode })（仅 pointer 模式；attach 的批次由调用方在 beginAttach 前开启）、
//      onDragEnd(target, { cancelled, mode })（两种模式都会调用）。

export const DRAG_MOVE_THRESHOLD_PX = 3;
const CURSOR_OWNER = "drag-tool";

function raf(callback) {
  return typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : setTimeout(callback, 16);
}

function caf(handle) {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
  else clearTimeout(handle);
}

// —— onPointerMissed 守卫 ——
// 拖动超过阈值或 attach 落下后，紧随 pointerup 的 click 不算「点空」，否则会把刚拖完的对象取消选中。
let missGuard = false;
let missGuardTimer = 0;

function disarmMissGuard() {
  missGuard = false;
  if (missGuardTimer) {
    clearTimeout(missGuardTimer);
    missGuardTimer = 0;
  }
  if (typeof window !== "undefined") window.removeEventListener("click", disarmMissGuard);
}

export function armPointerMissedGuard() {
  missGuard = true;
  if (typeof window !== "undefined") {
    window.removeEventListener("click", disarmMissGuard);
    // click 在 canvas 上冒泡到 window 之前已被 r3f 处理，这里再解除；setTimeout(0) 兜底。
    window.addEventListener("click", disarmMissGuard, { once: true });
  }
  if (missGuardTimer) clearTimeout(missGuardTimer);
  missGuardTimer = setTimeout(disarmMissGuard, 0);
}

export function shouldIgnorePointerMissed() {
  return missGuard || interactionStore.getState().drag !== null;
}

// 把最新的 props 装进 ref，供 window 监听器同步读取。
export function useLatestRef(value) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

export function useDragTool(options) {
  const optionsRef = useLatestRef(options);
  const sessionRef = useRef(null);

  const tool = useMemo(() => {
    const opts = () => optionsRef.current || {};

    // 同步禁用 / 恢复 OrbitControls。controlsRef 是 CameraRig 上的 ref；默认相机切换后 drei 会重建
    // controls，ref 在下一次 commit 前可能短暂指向旧实例，所以同时写 r3f 状态里的默认 controls
    //（相机桥暴露；通常与 ref 是同一对象）。
    function setControlsEnabled(enabled) {
      const fromRef = opts().controlsRef?.current;
      const fromBridge = opts().bridgeRef?.current?.get?.()?.controls;
      if (fromRef) fromRef.enabled = enabled;
      if (fromBridge && fromBridge !== fromRef) fromBridge.enabled = enabled;
    }

    function canvasElement() {
      return opts().bridgeRef?.current?.get?.()?.gl?.domElement || null;
    }

    function isCanvasTarget(event) {
      const target = event?.target;
      if (!target) return false;
      const canvas = canvasElement();
      if (canvas) return canvas === target || (typeof canvas.contains === "function" && canvas.contains(target));
      const scene = opts().sceneElementRef?.current;
      return Boolean(scene && typeof scene.contains === "function" && scene.contains(target));
    }

    function dispatch(next) {
      const session = sessionRef.current;
      if (!session) return;
      const { target } = session;
      if (target.kind === "plant") {
        const moveOptions = target.scope === "cluster" ? { moveSpecimens: true } : { specimenIndex: target.index };
        opts().onMovePlant?.(target.id, next.x, next.z, moveOptions);
      } else {
        opts().onMoveTemplateItem?.(target.kind, target.id, roundTo(next.x), roundTo(next.z));
      }
    }

    function flush() {
      const session = sessionRef.current;
      if (!session) return;
      session.raf = 0;
      const pending = session.pending;
      if (!pending) return;
      session.pending = null;
      const hit = groundHitFromClient(opts().bridgeRef?.current, opts().templateRef?.current, pending.clientX, pending.clientY, {
        excludeTerraceId: session.excludeTerraceId,
        grabHeight: session.grabHeight
      });
      // 无命中（射线朝天 / 近水平）：粘住上一有效点，不飞到边界。
      if (!hit) return;
      session.last = { x: hit.x, z: hit.z, y: hit.y };
      const drag = interactionStore.getState().drag;
      if (drag) interactionStore.setState({ drag: { ...drag, last: session.last } });
      dispatch(applyGrabOffset(hit, session.offset));
    }

    function schedule(clientX, clientY) {
      const session = sessionRef.current;
      if (!session) return;
      session.pending = { clientX, clientY };
      if (session.raf) return;
      // -1 = 正在申请帧；若 rAF 同步回调（测试桩）flush 已把它清零，就不要再记录句柄。
      session.raf = -1;
      const handle = raf(flush);
      if (session.raf === -1) session.raf = handle;
    }

    function trackMovement(session, event) {
      const dx = (event.clientX ?? 0) - session.startX;
      const dy = (event.clientY ?? 0) - session.startY;
      session.movedPx = Math.max(session.movedPx, Math.hypot(dx, dy));
    }

    function finish({ cancelled }) {
      const session = sessionRef.current;
      if (!session) return;
      if (session.raf) {
        caf(session.raf);
        session.raf = 0;
      }
      // 松手前先同步落地最后一步（3 步快拖的最后一步不丢）；取消时不再移动。
      if (!cancelled && session.pending) flush();
      session.pending = null;
      sessionRef.current = null;
      session.removeListeners?.();
      setControlsEnabled(true);
      interactionStore.setState({ drag: null });
      clearCursor("drag", CURSOR_OWNER);
      opts().setDragging?.(null);
      if (session.mode === "attach" || session.movedPx > DRAG_MOVE_THRESHOLD_PX) armPointerMissedGuard();
      if (cancelled && session.mode === "pointer" && typeof window !== "undefined") {
        // Esc 时指针通常还按着：同一指针随后的 pointerup + click 也不算点空。
        const { pointerId } = session;
        const armOnUp = (event) => {
          window.removeEventListener("pointerup", armOnUp);
          if (pointerId == null || event.pointerId === pointerId) armPointerMissedGuard();
        };
        window.addEventListener("pointerup", armOnUp);
        setTimeout(() => window.removeEventListener("pointerup", armOnUp), 1500);
      }
      opts().onDragEnd?.(session.target, { cancelled, mode: session.mode });
    }

    function start(config) {
      const session = { ...config, movedPx: 0, pending: null, raf: 0, press: null, removeListeners: null };
      sessionRef.current = session;

      const onMove = (event) => {
        if (session.pointerId != null && event.pointerId !== session.pointerId) return;
        trackMovement(session, event);
        if (session.mode === "attach" && !isCanvasTarget(event)) return;
        schedule(event.clientX, event.clientY);
      };
      const onUp = (event) => {
        if (session.mode === "pointer") {
          if (session.pointerId != null && event.pointerId != null && event.pointerId !== session.pointerId) return;
          trackMovement(session, event);
          finish({ cancelled: false });
          return;
        }
        // attach：画布内按下后松开 → 落在指针处
        const press = session.press;
        session.press = null;
        if (!press) return;
        if (isCanvasTarget(event)) schedule(event.clientX, event.clientY);
        finish({ cancelled: false });
      };
      const onCancel = (event) => {
        if (session.mode === "attach") return;
        if (session.pointerId != null && event.pointerId !== session.pointerId) return;
        finish({ cancelled: false });
      };
      const onBlur = () => finish({ cancelled: false });
      const onKeyDown = (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        finish({ cancelled: true });
      };
      // attach 模式：画布内按下 → 记录并吞掉（r3f 基座的取消选中 / OrbitControls 都看不到）；
      // 画布外按下 → 原地放下，事件照常传递给面板按钮。
      const onDown = (event) => {
        if (event.button != null && event.button !== 0) return;
        if (!isCanvasTarget(event)) {
          finish({ cancelled: false });
          return;
        }
        session.press = { x: event.clientX, y: event.clientY };
        event.stopPropagation();
        schedule(event.clientX, event.clientY);
      };

      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onBlur);
      window.addEventListener("keydown", onKeyDown, true);
      if (session.mode === "attach") window.addEventListener("pointerdown", onDown, true);
      session.removeListeners = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("pointerdown", onDown, true);
      };

      interactionStore.setState({
        drag: {
          target: session.target,
          mode: session.mode,
          offset: session.offset,
          grabHeight: session.grabHeight,
          last: session.last,
          pointerId: session.pointerId
        }
      });
      opts().setDragging?.(session.target);
      setCursor("drag", "grabbing", CURSOR_OWNER);
      if (session.mode === "pointer") opts().onDragStart?.(session.target, { mode: "pointer" });
    }

    // r3f onPointerDown → 选中并开始拖拽。返回是否真的开始了。
    function beginDrag(event, target) {
      if (!target) return false;
      if (sessionRef.current) {
        // attach 模式下按在别的对象上：交给 window 级监听处理落下，不开新的拖拽。
        event?.stopPropagation?.();
        return false;
      }
      if (event?.button != null && event.button !== 0) return false;
      event?.stopPropagation?.();
      setControlsEnabled(false);

      const template = opts().templateRef?.current;
      const state = opts().stateRef?.current;
      const excludeTerraceId = target.kind === "terrace" ? target.id : undefined;
      const center = dragTargetCenter(state, template, target, opts().plantsById);
      const baseY = dragTargetBaseY(template, target, center);
      const pointY = event?.point?.y;
      const grabHeight = Number.isFinite(pointY) ? Math.max(pointY - baseY, 0) : 0;

      let ray = rayFromClient(opts().bridgeRef?.current, event?.clientX, event?.clientY);
      if (!ray && event?.ray?.origin && event?.ray?.direction) {
        // event.ray 是 r3f 共享的引用，必须拷贝
        const { origin, direction } = event.ray;
        ray = { origin: [origin.x, origin.y, origin.z], direction: [direction.x, direction.y, direction.z] };
      }
      let hit0 = ray ? groundHitAlongRay(template, ray.origin, ray.direction, { excludeTerraceId, grabHeight }) : null;
      if (!hit0 && event?.point) hit0 = { x: event.point.x, z: event.point.z, y: event.point.y };
      const offset = center && hit0 ? computeGrabOffset(center, hit0) : { dx: 0, dz: 0 };

      const selection =
        target.kind === "plant"
          ? { kind: "plant", id: target.id, index: target.scope === "cluster" ? null : target.index }
          : { kind: target.kind, id: target.id };
      opts().onSelect?.(selection);

      start({
        target,
        mode: "pointer",
        pointerId: Number.isFinite(event?.pointerId) ? event.pointerId : null,
        offset,
        grabHeight,
        excludeTerraceId,
        last: hit0 ? { x: hit0.x, z: hit0.z, y: hit0.y } : null,
        startX: event?.clientX ?? 0,
        startY: event?.clientY ?? 0
      });
      return true;
    }

    // 点击库按钮添加后调用：对象吸附在指针上跟随（offset = 0），画布内点击落下。
    function beginAttach(target) {
      if (!target) return false;
      if (sessionRef.current) finish({ cancelled: false });
      setControlsEnabled(false);
      start({
        target,
        mode: "attach",
        pointerId: null,
        offset: { dx: 0, dz: 0 },
        grabHeight: 0,
        excludeTerraceId: target.kind === "terrace" ? target.id : undefined,
        last: null,
        startX: 0,
        startY: 0
      });
      return true;
    }

    function endDrag() {
      finish({ cancelled: false });
    }

    function cancelDrag() {
      finish({ cancelled: true });
    }

    function isActive() {
      return sessionRef.current !== null;
    }

    return { beginDrag, beginAttach, endDrag, cancelDrag, isActive };
  }, [optionsRef]);

  useEffect(() => () => tool.endDrag(), [tool]);

  return tool;
}
