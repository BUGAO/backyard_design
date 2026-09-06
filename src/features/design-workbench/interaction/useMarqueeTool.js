import { useEffect, useMemo, useRef } from "react";

import { areaTopY, resolveSpecimenPositions, structureBaseY, surfaceYAt } from "../geometry.js";
import { plantGroupId } from "../plantGroups.js";
import { TEMPLATE_LISTS } from "../store/commands.js";
import { projectPointsToClient } from "./cameraRay.js";
import { clearCursor, setCursor } from "./cursor.js";
import { interactionStore, setMarquee } from "./interactionStore.js";
import { armPointerMissedGuard, useLatestRef } from "./useDragTool.js";

// 框选工具（F4）：
//   触发：平面视角按住 Shift 左键拖空白（three-stdlib OrbitControls 在 plan 模式对 Shift+左键直接 return，是空闲手势），
//   或工具条「框选模式」（interactionStore.marqueeMode，M 键）开启后任何视角左键拖空白（按下时同步禁用 OrbitControls）。
//   「空白」的判定：window 捕获阶段记下按下点；拖过 3px 时若拖拽工具没有开会话（interactionStore.drag 仍为空）且不在绘制中，
//   说明按在了空处（或非交互对象上）→ 开始框选；对象上的按下由 r3f handler → useDragTool 先接管，这里就让路。
//   矩形写入 interactionStore.marquee（画布像素，相对画布左上角；MarqueeOverlay 画框）；松手时把候选投影到屏幕
//   （cameraRay.projectToClient）：种植模式 —— 组内全部单株都在框内 → 整组项，否则框内的单株各成一项；建造模式 —— 模板项中心在框内。
//   → onSelectMany(items)（空框 = 清空选中）；随后布防一次点空守卫（松手后的 click 不算点空）。Esc 取消。
//
// 返回 { isActive, cancel }。

export const MARQUEE_THRESHOLD_PX = 3;
export const MARQUEE_CURSOR = "crosshair";
const CURSOR_OWNER = "marquee-tool";

// 框选是否应在此次按下时候选：plan 视角 Shift+左键，或框选模式开启。
export function marqueeArmed({ view, shiftKey, marqueeMode }) {
  if (marqueeMode) return true;
  return view === "top" && Boolean(shiftKey);
}

function rectOf(a, b) {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

// 框内候选：种植模式按植物组 / 单株，建造模式按模板项中心。纯函数，测试可直接调用。
// 候选点先收集再一次投影（projectPointsToClient：rect / 相机矩阵只读一次）。
export function collectMarqueeItems({ bridge, template, state, plantsById, editTarget, rect }) {
  const insideAll = (points) =>
    projectPointsToClient(bridge, points).map(
      (client) => Boolean(client) && client.clientX >= rect.x0 && client.clientX <= rect.x1 && client.clientY >= rect.y0 && client.clientY <= rect.y1
    );
  const items = [];
  if (editTarget === "build") {
    const candidates = [];
    for (const [kind, list] of Object.entries(TEMPLATE_LISTS)) {
      for (const item of template?.[list] || []) {
        let y = 0;
        if (kind === "terrace") y = item.elevation || 0;
        else if (kind === "structure") y = structureBaseY(template, item);
        else y = areaTopY(template, kind, item);
        candidates.push({ kind, id: item.id, point: [item.x || 0, y, item.z || 0] });
      }
    }
    insideAll(candidates.map((candidate) => candidate.point)).forEach((flag, index) => {
      if (flag) items.push({ kind: candidates[index].kind, id: candidates[index].id });
    });
    return items;
  }
  for (const plant of state?.plants || []) {
    if (!plant.enabled || !(plant.count > 0)) continue;
    const groupId = plantGroupId(plant);
    const specimens = resolveSpecimenPositions(template, plant, plantsById?.[plant.plantId]?.spacingM);
    if (specimens.length === 0) continue;
    const flags = insideAll(specimens.map((specimen) => [specimen.x, surfaceYAt(template, specimen.x, specimen.z), specimen.z]));
    if (flags.every(Boolean)) {
      items.push({ kind: "plant", id: groupId, index: null });
    } else {
      flags.forEach((flag, index) => {
        if (flag) items.push({ kind: "plant", id: groupId, index });
      });
    }
  }
  return items;
}

export function useMarqueeTool(options) {
  const optionsRef = useLatestRef(options);
  const sessionRef = useRef(null);

  const tool = useMemo(() => {
    const opts = () => optionsRef.current || {};
    const bridge = () => opts().bridgeRef?.current;

    function canvasElement() {
      return bridge()?.get?.()?.gl?.domElement || null;
    }

    function isCanvasTarget(event) {
      const target = event?.target;
      if (!target) return false;
      const canvas = canvasElement();
      if (canvas) return canvas === target || (typeof canvas.contains === "function" && canvas.contains(target));
      const scene = opts().sceneElementRef?.current;
      return Boolean(scene && typeof scene.contains === "function" && scene.contains(target));
    }

    function canvasRect() {
      const element = canvasElement() || opts().sceneElementRef?.current;
      return element?.getBoundingClientRect?.() || { left: 0, top: 0 };
    }

    function setControlsEnabled(enabled) {
      const fromRef = opts().controlsRef?.current;
      const fromBridge = bridge()?.get?.()?.controls;
      if (fromRef) fromRef.enabled = enabled;
      if (fromBridge && fromBridge !== fromRef) fromBridge.enabled = enabled;
    }

    // 画布 rect 在按下时读一次（session.rect）：每次 pointermove 不再 getBoundingClientRect。
    function publish(session) {
      const rect = session.rect || (session.rect = canvasRect());
      const box = rectOf(session.origin, session.current);
      setMarquee({ left: box.x0 - rect.left, top: box.y0 - rect.top, width: box.x1 - box.x0, height: box.y1 - box.y0 });
    }

    function end(session) {
      if (sessionRef.current === session) sessionRef.current = null;
      // 拖拽工具接管了这次按下时由它在松手时恢复 controls，这里不抢先打开
      if (session.controlsDisabled && !interactionStore.getState().drag) setControlsEnabled(true);
      if (session.active) {
        setMarquee(null);
        clearCursor("tool", CURSOR_OWNER);
      }
    }

    function finish(session, event) {
      const cancelled = session.cancelled;
      const box = rectOf(session.origin, session.current);
      end(session);
      if (!session.active) return;
      armPointerMissedGuard();
      if (cancelled) return;
      const items = collectMarqueeItems({
        bridge: bridge(),
        template: opts().templateRef?.current,
        state: opts().stateRef?.current,
        plantsById: opts().plantsByIdRef?.current || opts().plantsById || {},
        editTarget: opts().editTargetRef?.current || "plants",
        rect: box
      });
      opts().onSelectMany?.(items, { event });
    }

    function onDown(event) {
      if (event.button != null && event.button !== 0) return;
      if (sessionRef.current) return;
      if (!isCanvasTarget(event)) return;
      const interaction = interactionStore.getState();
      if (interaction.drag || interaction.draw) return;
      const marqueeMode = Boolean(interaction.marqueeMode);
      if (!marqueeArmed({ view: opts().viewRef?.current, shiftKey: event.shiftKey, marqueeMode })) return;
      const session = {
        pointerId: event.pointerId ?? null,
        origin: { x: event.clientX ?? 0, y: event.clientY ?? 0 },
        current: { x: event.clientX ?? 0, y: event.clientY ?? 0 },
        rect: canvasRect(),
        active: false,
        cancelled: false,
        controlsDisabled: false
      };
      // 框选模式：OrbitControls 不能同时平移 / 旋转（捕获阶段先于 canvas 上的 controls 监听器，同步关掉）
      if (marqueeMode) {
        setControlsEnabled(false);
        session.controlsDisabled = true;
      }
      sessionRef.current = session;
    }

    function onMove(event) {
      const session = sessionRef.current;
      if (!session) return;
      if (session.pointerId != null && event.pointerId != null && event.pointerId !== session.pointerId) return;
      session.current = { x: event.clientX ?? 0, y: event.clientY ?? 0 };
      if (!session.active) {
        // 拖拽工具已在这次按下时接管（按在对象上）：让路
        if (interactionStore.getState().drag) {
          end(session);
          return;
        }
        if (Math.hypot(session.current.x - session.origin.x, session.current.y - session.origin.y) <= MARQUEE_THRESHOLD_PX) return;
        session.active = true;
        setCursor("tool", MARQUEE_CURSOR, CURSOR_OWNER);
      }
      publish(session);
    }

    function onUp(event) {
      const session = sessionRef.current;
      if (!session) return;
      if (session.pointerId != null && event.pointerId != null && event.pointerId !== session.pointerId) return;
      if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) session.current = { x: event.clientX, y: event.clientY };
      finish(session, event);
    }

    function onCancel(event) {
      const session = sessionRef.current;
      if (!session) return;
      if (session.pointerId != null && event.pointerId != null && event.pointerId !== session.pointerId) return;
      session.cancelled = true;
      finish(session, event);
    }

    function onBlur() {
      const session = sessionRef.current;
      if (!session) return;
      session.cancelled = true;
      finish(session);
    }

    function onKeyDown(event) {
      const session = sessionRef.current;
      if (!session || !session.active || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      session.cancelled = true;
      // 指针通常还按着：立刻收掉框，松手时再布防点空守卫
      setMarquee(null);
      clearCursor("tool", CURSOR_OWNER);
    }

    function listen() {
      window.addEventListener("pointerdown", onDown, true);
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onBlur);
      window.addEventListener("keydown", onKeyDown, true);
      return () => {
        window.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("keydown", onKeyDown, true);
      };
    }

    function cancel() {
      const session = sessionRef.current;
      if (!session) return false;
      session.cancelled = true;
      finish(session);
      return true;
    }

    function isActive() {
      return Boolean(sessionRef.current?.active);
    }

    return { listen, cancel, isActive };
  }, [optionsRef]);

  useEffect(() => {
    const unlisten = tool.listen();
    return () => {
      tool.cancel();
      unlisten();
    };
  }, [tool]);

  return tool;
}
