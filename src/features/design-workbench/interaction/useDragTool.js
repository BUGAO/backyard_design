import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { findTemplateItem, isPolygon } from "../geometry.js";
import { dragTargetOfItem, findInSelectionSet, selectionItemOfTarget } from "../store/selectionSet.js";
import { groundHitFromClient, rayFromClient } from "./cameraRay.js";
import { clearCursor, setCursor } from "./cursor.js";
import { applyGrabOffset, computeGrabOffset, dragTargetBaseY, dragTargetCenter, roundTo } from "./dragMath.js";
import { cancelFrame, requestFrame } from "./frame.js";
import { HANDLE_KINDS, beginHandleDrag, findHandleTarget, handleTopY, rayPlaneY, resizeCursorFor, resizeFromPointer } from "./handleMath.js";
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
// 目标种类：
//   { kind: "plant", id, index, scope }、{ kind: "structure" | "area" | "exclusion" | "terrace" | "surface", id }
//     —— 移动：地形射线 + 抓取偏移 → onMovePlant / onMoveTemplateItem
//   { kind: "handle", itemKind, id, handle }
//     —— 缩放 / 旋转（TransformHandles 的手柄按下）：不调用 onSelect（项已选中），指针与手柄所在水平面
//        （handleTopY）求交而不是地形求解，每帧 resizeFromPointer(按下快照, 交点) → onResizeTemplateItem(kind, id, patch)
//   { kind: "vertex", areaKind, id, index, insert?, at? }
//     —— 多边形顶点（PolygonHandles 的顶点 / 边中点手柄按下）：onSelect({ kind: areaKind, id, vertexIndex })，地形射线 +
//        抓取偏移，每帧 snapper.move → onMoveVertex(areaKind, id, index, x, z)；insert 时批次已开后先 onInsertVertex
//        （插入 + 拖动合成一条历史）。
//
// 绘制守卫：多边形绘制进行中（interactionStore.draw 非空）beginDrag / beginAttach 一律返回 false（点击是落顶点，
// OrbitControls 照常；库按钮的门面会先取消绘制再 attach），shouldIgnorePointerMissed() 为真（画布点空不清选中）。
//
// 修饰键：session.modifiers = { alt, shift, meta } 随指针 / 键盘事件更新；变化时用最近一次指针位置重新求解，
// 所以按住 Alt 临时反转吸附不用挪动指针就生效。
// 吸附接缝（F3 的 snapper，可选）：opts().snapper = { move(target, point, modifiers) → { x, z },
//   edge(target, axis, value, modifiers) → value, size(value, modifiers) → value, angle(deg, modifiers) → deg, end() }；
//   没有 snapper 时行为与之前逐字一致。
//
// 多选（F4）：
//   - beginDrag 时 ⌘ / Ctrl 按下 → opts().onToggleSelect(item) 加选 / 取消加选，不开拖拽（仍 stopPropagation）；
//   - 按下的目标在 opts().getSelectedItems() 里且集合 > 1 项 → 群移：session.group = 各项 + 按下时中心（startX / startZ），
//     不再 onSelect（集合保持），每帧 snapper 只作用于被抓的项，其余按同一位移跟随 → opts().onMoveItems(group, dx, dz)；
//     onDragEnd 的第二个参数多一个 group（调用方据此给批次起「移动 N 个对象」标签）。
//
// 植物刷（F5）：
//   { kind: "brush", id: groupId, spacingM? } —— GardenWorld 的 BrushCatcher 平面按下：不 onSelect、光标 crosshair、地形射线求地面点
//   （无抓取偏移），按下点先落一株，之后沿笔迹每累计 spacingM 弧长（session.brush.lastStamp 起算，一帧跨过多段时逐段插值）
//   调 opts().onBrushStamp(groupId, x, z)；spacingM 取 target.spacingM → interactionStore.brush.spacingM → 0.5。不走 snapper。
//   一笔的批次仍由 onDragStart / onDragEnd 收口；松手后总是布防点空守卫（原地点一下落株也不能把选中清掉）。
//
// 回调：onDragStart(target, { mode })（仅 pointer 模式；attach 的批次由调用方在 beginAttach 前开启）、
//      onDragEnd(target, { cancelled, mode, group? })（两种模式都会调用）。

export const DRAG_MOVE_THRESHOLD_PX = 3;
export const BRUSH_CURSOR = "crosshair";
export const DEFAULT_BRUSH_SPACING_M = 0.5;
const CURSOR_OWNER = "drag-tool";
const NO_MODIFIERS = Object.freeze({ alt: false, shift: false, meta: false });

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
  const { drag, draw } = interactionStore.getState();
  return missGuard || drag !== null || Boolean(draw);
}

// 把最新的 props 装进 ref，供 window 监听器同步读取。
export function useLatestRef(value) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

// 修饰键快照：r3f 事件把原生属性展开在自身上，nativeEvent 兜底；meta 同时覆盖 ⌘ 与 Ctrl。
export function modifiersOf(event) {
  const native = event?.nativeEvent;
  const read = (key) => Boolean(event?.[key] ?? native?.[key]);
  return { alt: read("altKey"), shift: read("shiftKey"), meta: read("metaKey") || read("ctrlKey") };
}

function sameModifiers(a, b) {
  return a.alt === b.alt && a.shift === b.shift && a.meta === b.meta;
}

function clientPointOf(event) {
  return Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY) ? { x: event.clientX, y: event.clientY } : null;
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

    // 刷子：从上一落点沿本段笔迹每 spacingM 落一株（一帧跨过 3m 时也落 3 株）；不足一个株距的余量累计到下一段。
    function brushDispatch(session, next) {
      const brush = session.brush;
      const { target } = session;
      if (!brush.lastStamp) {
        brush.lastStamp = { x: next.x, z: next.z };
        brush.travelled = 0;
        opts().onBrushStamp?.(target.id, next.x, next.z);
        return;
      }
      const previous = brush.cursor || brush.lastStamp;
      let fromX = previous.x;
      let fromZ = previous.z;
      const segment = Math.hypot(next.x - fromX, next.z - fromZ);
      if (!(segment > 0)) return;
      let remaining = segment;
      const ux = (next.x - fromX) / segment;
      const uz = (next.z - fromZ) / segment;
      let needed = brush.spacingM - brush.travelled;
      while (remaining >= needed - 1e-9) {
        fromX += ux * needed;
        fromZ += uz * needed;
        remaining -= needed;
        brush.lastStamp = { x: fromX, z: fromZ };
        brush.travelled = 0;
        needed = brush.spacingM;
        opts().onBrushStamp?.(target.id, fromX, fromZ);
      }
      brush.travelled += remaining;
      brush.cursor = { x: next.x, z: next.z };
    }

    function dispatch(next) {
      const session = sessionRef.current;
      if (!session) return;
      const { target } = session;
      if (session.brush) {
        brushDispatch(session, next);
        return;
      }
      const snapper = opts().snapper;
      if (target.kind === "handle") {
        const patch = resizeFromPointer(
          session.handleState,
          next,
          snapper
            ? {
                snapEdge: (axis, value) => snapper.edge?.(target, axis, value, session.modifiers),
                snapSize: (value) => snapper.size?.(value, session.modifiers),
                snapAngle: (deg) => snapper.angle?.(deg, session.modifiers)
              }
            : undefined
        );
        if (patch) opts().onResizeTemplateItem?.(target.itemKind, target.id, patch);
        return;
      }
      // 移动：吸附接缝给出吸附后的中心；没有 snapper、吸附关闭（返回同一个点）或返回无效值时原样使用。
      const snapped = snapper?.move?.(target, next, session.modifiers);
      const didSnap = Boolean(snapped) && snapped !== next && Number.isFinite(snapped.x) && Number.isFinite(snapped.z);
      const point = didSnap ? { x: snapped.x, z: snapped.z, y: next.y } : next;
      if (target.kind === "vertex") {
        // 顶点：吸附后的点原样交给命令（吸附器已做过边优先 / 网格 / Alt 反转，门面以 snap:false 调命令；命令只夹紧并归心锚点）
        opts().onMoveVertex?.(target.areaKind, target.id, target.index, point.x, point.z);
        return;
      }
      if (session.group) {
        // 群移：被抓的项的（吸附后）中心相对按下时中心的位移，整组一起走
        opts().onMoveItems?.(session.group, point.x - session.groupOrigin.x, point.z - session.groupOrigin.z);
        return;
      }
      if (target.kind === "plant") {
        const moveOptions = target.scope === "cluster" ? { moveSpecimens: true } : { specimenIndex: target.index };
        opts().onMovePlant?.(target.id, point.x, point.z, moveOptions);
      } else if (didSnap) {
        // 吸附后的中心 = 网格 / 候选边 + 半宽，已经是干净的精确值：再按 0.05 取整会把半宽不是 0.05 倍数的项
        // （如 2.25 m 宽的平台）推离吸附边，所以原样提交。
        opts().onMoveTemplateItem?.(target.kind, target.id, point.x, point.z);
      } else {
        opts().onMoveTemplateItem?.(target.kind, target.id, roundTo(point.x), roundTo(point.z));
      }
    }

    // 手柄会话：指针射线 ∩ 手柄所在水平面（不走地形求解，跨台地不会不连续）。
    function handlePlaneHit(session, clientX, clientY) {
      const ray = rayFromClient(opts().bridgeRef?.current, clientX, clientY);
      return ray ? rayPlaneY(ray.origin, ray.direction, session.handleState.y) : null;
    }

    function flush() {
      const session = sessionRef.current;
      if (!session) return;
      session.raf = 0;
      const pending = session.pending;
      if (!pending) return;
      session.pending = null;
      const hit = session.handleState
        ? handlePlaneHit(session, pending.clientX, pending.clientY)
        : groundHitFromClient(opts().bridgeRef?.current, opts().templateRef?.current, pending.clientX, pending.clientY, {
            excludeTerraceId: session.excludeTerraceId,
            grabHeight: session.grabHeight
          });
      // 无命中（射线朝天 / 近水平）：粘住上一有效点，不飞到边界。
      if (!hit) return;
      session.last = { x: hit.x, z: hit.z, y: hit.y };
      const drag = interactionStore.getState().drag;
      if (drag) interactionStore.setState({ drag: { ...drag, last: session.last } });
      dispatch(session.handleState ? session.last : applyGrabOffset(hit, session.offset));
    }

    function schedule(clientX, clientY) {
      const session = sessionRef.current;
      if (!session) return;
      session.pending = { clientX, clientY };
      session.lastClient = { x: clientX, y: clientY };
      if (session.raf) return;
      // -1 = 正在申请帧；若 rAF 同步回调（测试桩）flush 已把它清零，就不要再记录句柄。
      session.raf = -1;
      const handle = requestFrame(flush);
      if (session.raf === -1) session.raf = handle;
    }

    function trackMovement(session, event) {
      const dx = (event.clientX ?? 0) - session.startX;
      const dy = (event.clientY ?? 0) - session.startY;
      session.movedPx = Math.max(session.movedPx, Math.hypot(dx, dy));
    }

    // 修饰键变化 → 记录，并用最近一次指针位置重新求解（Alt 反转吸附不用挪指针就生效）。返回是否变化。
    function syncModifiers(session, event) {
      const next = modifiersOf(event);
      if (sameModifiers(session.modifiers, next)) return false;
      session.modifiers = next;
      if (session.lastClient) schedule(session.lastClient.x, session.lastClient.y);
      return true;
    }

    function finish({ cancelled }) {
      const session = sessionRef.current;
      if (!session) return;
      if (session.raf) {
        cancelFrame(session.raf);
        session.raf = 0;
      }
      // 松手前先同步落地最后一步（3 步快拖的最后一步不丢）；取消时不再移动。
      if (!cancelled && session.pending) flush();
      session.pending = null;
      sessionRef.current = null;
      session.removeListeners?.();
      setControlsEnabled(true);
      interactionStore.setState({ drag: null });
      opts().snapper?.end?.();
      clearCursor("drag", CURSOR_OWNER);
      opts().setDragging?.(null);
      if (session.mode === "attach" || session.brush || session.movedPx > DRAG_MOVE_THRESHOLD_PX) armPointerMissedGuard();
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
      opts().onDragEnd?.(session.target, { cancelled, mode: session.mode, ...(session.group ? { group: session.group } : {}) });
    }

    function start(config) {
      const session = {
        ...config,
        modifiers: config.modifiers || { ...NO_MODIFIERS },
        lastClient: config.lastClient || null,
        movedPx: 0,
        pending: null,
        raf: 0,
        press: null,
        removeListeners: null
      };
      sessionRef.current = session;

      const onMove = (event) => {
        if (session.pointerId != null && event.pointerId !== session.pointerId) return;
        trackMovement(session, event);
        session.modifiers = modifiersOf(event);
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
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation?.();
          finish({ cancelled: true });
          return;
        }
        // 拖拽中的 Alt 只用来反转吸附：阻止浏览器把它当成菜单栏快捷键。
        if (event.key === "Alt") event.preventDefault?.();
        syncModifiers(session, event);
      };
      const onKeyUp = (event) => {
        if (event.key === "Alt") event.preventDefault?.();
        syncModifiers(session, event);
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
      window.addEventListener("keyup", onKeyUp, true);
      if (session.mode === "attach") window.addEventListener("pointerdown", onDown, true);
      session.removeListeners = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("keyup", onKeyUp, true);
        window.removeEventListener("pointerdown", onDown, true);
      };

      interactionStore.setState({
        drag: {
          target: session.target,
          mode: session.mode,
          offset: session.offset,
          grabHeight: session.grabHeight,
          last: session.last,
          pointerId: session.pointerId,
          ...(session.handleState ? { handle: session.target.handle } : {})
        }
      });
      opts().setDragging?.(session.target);
      setCursor("drag", session.cursor || "grabbing", CURSOR_OWNER);
      if (session.mode === "pointer") opts().onDragStart?.(session.target, { mode: "pointer" });
    }

    // 指针射线（相机桥缺席时退回 r3f 事件里的共享射线，必须拷贝）。
    function pressRay(event) {
      const ray = rayFromClient(opts().bridgeRef?.current, event?.clientX, event?.clientY);
      if (ray) return ray;
      if (event?.ray?.origin && event?.ray?.direction) {
        const { origin, direction } = event.ray;
        return { origin: [origin.x, origin.y, origin.z], direction: [direction.x, direction.y, direction.z] };
      }
      return null;
    }

    // 手柄按下：项已选中（手柄只为选中项渲染），不调 onSelect；按下点取射线与手柄水平面的交点
    //（与后续每帧同一路径，第一帧不会跳），缺省用 r3f 的 event.point。
    function beginHandle(event, target) {
      if (!HANDLE_KINDS.includes(target.handle)) return false;
      const template = opts().templateRef?.current;
      const item = findHandleTarget(template, target.itemKind, target.id);
      if (!item) return false;
      const y = handleTopY(template, target.itemKind, item);
      const ray = pressRay(event);
      let hit0 = ray ? rayPlaneY(ray.origin, ray.direction, y) : null;
      if (!hit0 && event?.point) hit0 = { x: event.point.x, z: event.point.z, y };
      const handleState = beginHandleDrag({ item, kind: target.itemKind, handle: target.handle, hit: hit0, y });
      setControlsEnabled(false);
      start({
        target,
        mode: "pointer",
        pointerId: Number.isFinite(event?.pointerId) ? event.pointerId : null,
        offset: { dx: 0, dz: 0 },
        grabHeight: 0,
        excludeTerraceId: undefined,
        last: { x: handleState.press.x, z: handleState.press.z, y },
        startX: event?.clientX ?? 0,
        startY: event?.clientY ?? 0,
        modifiers: modifiersOf(event),
        lastClient: clientPointOf(event),
        handleState,
        cursor: target.handle === "rotate" ? "grabbing" : resizeCursorFor(target.handle, item.rotationDeg)
      });
      return true;
    }

    // 顶点手柄按下：选中该顶点（卡片显示顶点行），地形射线 + 抓取偏移（与普通对象同一路径，基座 = 区域顶面）；
    // 边中点手柄（insert）在批次开启后先插入顶点，随后的每帧移动都作用在新顶点上。
    function beginVertex(event, target) {
      const template = opts().templateRef?.current;
      const area = findTemplateItem(template, target.areaKind, target.id);
      if (!isPolygon(area) || !Number.isInteger(target.index)) return false;
      const center = dragTargetCenter(null, template, target);
      if (!center) return false;
      const baseY = dragTargetBaseY(template, target, center);
      const pointY = event?.point?.y;
      const grabHeight = Number.isFinite(pointY) ? Math.max(pointY - baseY, 0) : 0;
      const ray = pressRay(event);
      let hit0 = ray ? groundHitAlongRay(template, ray.origin, ray.direction, { grabHeight }) : null;
      if (!hit0 && event?.point) hit0 = { x: event.point.x, z: event.point.z, y: event.point.y };
      const offset = hit0 ? computeGrabOffset(center, hit0) : { dx: 0, dz: 0 };
      setControlsEnabled(false);
      opts().onSelect?.({ kind: target.areaKind, id: target.id, vertexIndex: target.index });
      start({
        target,
        mode: "pointer",
        pointerId: Number.isFinite(event?.pointerId) ? event.pointerId : null,
        offset,
        grabHeight,
        excludeTerraceId: undefined,
        last: hit0 ? { x: hit0.x, z: hit0.z, y: hit0.y } : null,
        startX: event?.clientX ?? 0,
        startY: event?.clientY ?? 0,
        modifiers: modifiersOf(event),
        lastClient: clientPointOf(event)
      });
      // start() 已经过 onDragStart 开了批次：插入与随后的拖动合成一条历史
      if (target.insert) {
        opts().onInsertVertex?.(target.areaKind, target.id, target.index, { x: center.x, z: center.z });
        // 插入之后 store 里的目标只剩顶点本身（不带 insert / at）：尺寸标注等订阅者按活的顶点坐标显示，
        // 不再钉在边中点上；session.target 保持原样（onDragEnd / snapper 仍拿到插入目标）。
        const drag = interactionStore.getState().drag;
        if (drag) {
          interactionStore.setState({ drag: { ...drag, target: { kind: "vertex", areaKind: target.areaKind, id: target.id, index: target.index } } });
        }
      }
      return true;
    }

    // 刷子按下（BrushCatcher）：不选中（组已选中），地形射线求地面点，按下点先落一株；每帧 brushDispatch。
    function beginBrush(event, target) {
      const template = opts().templateRef?.current;
      const ray = pressRay(event);
      let hit0 = ray ? groundHitAlongRay(template, ray.origin, ray.direction, { grabHeight: 0 }) : null;
      if (!hit0 && event?.point) hit0 = { x: event.point.x, z: event.point.z, y: event.point.y };
      const storeSpacing = interactionStore.getState().brush?.spacingM;
      const spacingM =
        Number.isFinite(target.spacingM) && target.spacingM > 0
          ? target.spacingM
          : Number.isFinite(storeSpacing) && storeSpacing > 0
            ? storeSpacing
            : DEFAULT_BRUSH_SPACING_M;
      setControlsEnabled(false);
      start({
        target,
        mode: "pointer",
        pointerId: Number.isFinite(event?.pointerId) ? event.pointerId : null,
        offset: { dx: 0, dz: 0 },
        grabHeight: 0,
        excludeTerraceId: undefined,
        last: hit0 ? { x: hit0.x, z: hit0.z, y: hit0.y } : null,
        startX: event?.clientX ?? 0,
        startY: event?.clientY ?? 0,
        modifiers: modifiersOf(event),
        lastClient: clientPointOf(event),
        brush: { spacingM, lastStamp: null, cursor: null, travelled: 0 },
        cursor: BRUSH_CURSOR
      });
      // start() 已经过 onDragStart 开了批次：按下点的第一株也在这一笔里
      if (hit0) dispatch({ x: hit0.x, z: hit0.z, y: hit0.y });
      return true;
    }

    // r3f onPointerDown → 选中并开始拖拽。返回是否真的开始了。
    function beginDrag(event, target) {
      if (!target) return false;
      // 多边形绘制中：点击是落顶点，任何对象都不能拖（也不吞事件，OrbitControls 的平移 / 旋转照常）
      if (interactionStore.getState().draw) return false;
      if (sessionRef.current) {
        // attach 模式下按在别的对象上：交给 window 级监听处理落下，不开新的拖拽。
        event?.stopPropagation?.();
        return false;
      }
      if (event?.button != null && event.button !== 0) return false;
      event?.stopPropagation?.();
      if (target.kind === "handle") return beginHandle(event, target);
      if (target.kind === "vertex") return beginVertex(event, target);
      if (target.kind === "brush") return beginBrush(event, target);
      // ⌘ / Ctrl + 按下：加选 / 取消加选，不开拖拽
      if (modifiersOf(event).meta) {
        opts().onToggleSelect?.(selectionItemOfTarget(target));
        return false;
      }
      setControlsEnabled(false);

      const template = opts().templateRef?.current;
      const state = opts().stateRef?.current;
      const excludeTerraceId = target.kind === "terrace" ? target.id : undefined;
      const center = dragTargetCenter(state, template, target, opts().plantsById);
      // 群移：按下的目标在选择集里（单株按下时整组在集合里也算）且集合不止一项
      const group = groupOf(target, center, state, template);
      const baseY = dragTargetBaseY(template, target, center);
      const pointY = event?.point?.y;
      const grabHeight = Number.isFinite(pointY) ? Math.max(pointY - baseY, 0) : 0;

      const ray = pressRay(event);
      let hit0 = ray ? groundHitAlongRay(template, ray.origin, ray.direction, { excludeTerraceId, grabHeight }) : null;
      if (!hit0 && event?.point) hit0 = { x: event.point.x, z: event.point.z, y: event.point.y };
      const offset = center && hit0 ? computeGrabOffset(center, hit0) : { dx: 0, dz: 0 };

      if (!group) {
        const selection =
          target.kind === "plant"
            ? { kind: "plant", id: target.id, index: target.scope === "cluster" ? null : target.index }
            : { kind: target.kind, id: target.id };
        opts().onSelect?.(selection);
      }

      start({
        target,
        mode: "pointer",
        pointerId: Number.isFinite(event?.pointerId) ? event.pointerId : null,
        offset,
        grabHeight,
        excludeTerraceId,
        last: hit0 ? { x: hit0.x, z: hit0.z, y: hit0.y } : null,
        startX: event?.clientX ?? 0,
        startY: event?.clientY ?? 0,
        modifiers: modifiersOf(event),
        lastClient: clientPointOf(event),
        ...(group ? { group: group.items, groupOrigin: group.origin } : {})
      });
      return true;
    }

    // 选择集里与按下目标对应的项：精确匹配；单株按下时整组在集合里也算（抓整组）。集合 ≤ 1 项或目标不在其中 → null。
    // 返回 { items: [{ ...item, startX, startZ }], origin: 被抓项按下时的中心 }。
    function groupOf(target, center, state, template) {
      const set = opts().getSelectedItems?.();
      if (!Array.isArray(set) || set.length < 2 || !center) return null;
      const item = selectionItemOfTarget(target);
      let grabbed = findInSelectionSet(set, item);
      if (!grabbed && item?.kind === "plant") grabbed = findInSelectionSet(set, { kind: "plant", id: item.id, index: null });
      if (!grabbed) return null;
      const items = [];
      for (const member of set) {
        const memberCenter = dragTargetCenter(state, template, dragTargetOfItem(member), opts().plantsById);
        if (!memberCenter) continue;
        items.push({ ...member, startX: memberCenter.x, startZ: memberCenter.z });
      }
      // 位移基准 = 按下目标自身的中心（每帧 point 就是它的新中心）：整组的位移 = 指针位移
      return { items, origin: center };
    }

    // 点击库按钮添加后调用：对象吸附在指针上跟随（offset = 0），画布内点击落下。
    function beginAttach(target) {
      if (!target) return false;
      // 多边形绘制中不能叠一个 attach 会话（两套 window 监听会同时吃同一次点击）：门面先 cancelDraw 再来
      if (interactionStore.getState().draw) return false;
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
