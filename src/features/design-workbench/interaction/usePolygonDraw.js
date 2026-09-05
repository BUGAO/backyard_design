import { useEffect, useMemo, useRef } from "react";

import {
  MAX_POLYGON_POINTS,
  MIN_POLYGON_POINTS,
  SURFACE_KINDS,
  clampTemplateItemPosition,
  isSimplePolyline,
  nearestVertex,
  polygonProblem,
  roundTo,
  snapPoint
} from "../geometry.js";
import { DRAW_HINT } from "../labels.js";
import { groundHitFromClient } from "./cameraRay.js";
import { clearCursor, setCursor } from "./cursor.js";
import { isTypingTarget } from "./dom.js";
import { cancelFrame, requestFrame } from "./frame.js";
import { setDraw } from "./interactionStore.js";
import { armPointerMissedGuard, useLatestRef } from "./useDragTool.js";

// 多边形绘制工具（床位 / 禁植区 / 表面）：
//   beginDraw(spec) 开始一段会话，之后 window 级 pointerdown / pointermove / pointerup / keydown（capture）接管：
//   - OrbitControls 保持可用：按住拖是平移 / 旋转；松手时移动 ≤ 3px 且落在画布内才算「点击」→ 落一个顶点
//     （指针处的地面点吸 0.1m 网格并夹到花园内）；靠近首顶点（正交 12px / zoom，透视 0.3m）时点击即闭合；
//   - Enter 闭合（< 3 点或自交时拒绝并保持会话）、Escape 取消、Backspace / Delete 退掉最后一个顶点；
//     焦点在输入控件里时三个键都放行给浏览器；
//   - 拒绝原因经 onReject(reason) 交给状态栏；闭合经 onCommit(spec, absPoints)，取消经 onCancel(spec, points)；
//   - 会话状态写在 interactionStore.draw（DrawPreview 画折线 / 橡皮筋 / 闭合虚线，SceneToolbar 换提示），
//     光标走 cursor.js 的 "tool" 层（十字），拖拽工具在会话期间拒绝 beginDrag、画布点空不清选中；
//   - 结束会话时布防一次点空守卫：闭合那一下的 click 不能把刚建好的区域取消选中。
// 视角切换不结束会话（相机桥每次取当前相机，正交 / 透视都能求地面点）。

export const DRAW_CLICK_THRESHOLD_PX = 3;
export const CLOSE_RADIUS_PX = 12;
export const CLOSE_RADIUS_M = 0.3;
export const DRAW_CURSOR = "crosshair";
export const DRAW_AREA_KINDS = ["area", "exclusion", "surface"];
// 工具条提示（SceneToolbar 在绘制中替换视角提示）：文案在 labels.js，这里再导出给调用方与测试。
export { DRAW_HINT };
export const DRAW_REJECTIONS = {
  tooFew: `至少需要 ${MIN_POLYGON_POINTS} 个顶点才能闭合`,
  tooMany: `多边形最多 ${MAX_POLYGON_POINTS} 个顶点`,
  duplicate: "顶点与上一个顶点重合，换个位置再点",
  crossing: "新的边不能与已有的边相交",
  offGround: "指针不在地面上，换个位置再点"
};
const CURSOR_OWNER = "polygon-draw";

// 只接受三种区域；表面必须带合法材质。返回规整后的 spec 或 null。
export function normalizeDrawSpec(spec) {
  if (!spec || !DRAW_AREA_KINDS.includes(spec.areaKind)) return null;
  if (spec.areaKind === "surface") return SURFACE_KINDS.includes(spec.surface) ? { areaKind: "surface", surface: spec.surface } : null;
  return { areaKind: spec.areaKind };
}

// 首顶点闭合半径（米）：正交相机 12px / zoom，透视 0.3m。
export function closeRadiusFor(camera) {
  if (camera?.isOrthographicCamera && Number.isFinite(camera.zoom) && camera.zoom > 0) return CLOSE_RADIUS_PX / camera.zoom;
  return CLOSE_RADIUS_M;
}

function samePoint(a, b) {
  if (!a || !b) return a === b;
  return a.x === b.x && a.z === b.z;
}

function swallow(event) {
  event.preventDefault?.();
  event.stopPropagation?.();
  event.stopImmediatePropagation?.();
}

export function usePolygonDraw(options) {
  const optionsRef = useLatestRef(options);
  const sessionRef = useRef(null);

  const tool = useMemo(() => {
    const opts = () => optionsRef.current || {};
    const bridge = () => opts().bridgeRef?.current;
    const template = () => opts().templateRef?.current;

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

    function groundPoint(clientX, clientY) {
      const hit = groundHitFromClient(bridge(), template(), clientX, clientY);
      return hit ? { x: hit.x, z: hit.z } : null;
    }

    // 顶点落点：吸 0.1m 网格 → 夹到花园（+0.2m）→ 0.01 取整（与命令层同一规则，预览即最终位置）。
    function snapped(x, z) {
      const [sx, sz] = snapPoint(x, z);
      const clamped = clampTemplateItemPosition(template(), sx, sz);
      return [roundTo(clamped.x, 0.01), roundTo(clamped.z, 0.01)];
    }

    function publish() {
      const session = sessionRef.current;
      if (!session) return;
      setDraw({
        spec: session.spec,
        points: session.points.map((point) => [point[0], point[1]]),
        cursor: session.cursor ? { ...session.cursor } : null,
        closable: session.closable
      });
    }

    function reject(reason) {
      opts().onReject?.(reason);
    }

    // 指针（原始地面点）是否靠近首顶点：≥3 点时再点一下即闭合。
    function isClosable(session, raw) {
      if (!raw || session.points.length < MIN_POLYGON_POINTS) return false;
      return nearestVertex([session.points[0]], raw.x, raw.z, closeRadiusFor(bridge()?.get?.()?.camera)) !== null;
    }

    function updateCursor(clientX, clientY) {
      const session = sessionRef.current;
      if (!session) return;
      const raw = groundPoint(clientX, clientY);
      let cursor = null;
      if (raw) {
        const [x, z] = snapped(raw.x, raw.z);
        cursor = { x, z };
      }
      const closable = isClosable(session, raw);
      const changed = !samePoint(session.cursor, cursor) || session.closable !== closable;
      session.raw = raw;
      session.cursor = cursor;
      session.closable = closable;
      if (changed) publish();
    }

    function flush() {
      const session = sessionRef.current;
      if (!session) return;
      session.raf = 0;
      const pending = session.pending;
      if (!pending) return;
      session.pending = null;
      updateCursor(pending.clientX, pending.clientY);
    }

    function schedule(clientX, clientY) {
      const session = sessionRef.current;
      if (!session) return;
      session.pending = { clientX, clientY };
      if (session.raf) return;
      // -1 = 正在申请帧；若 rAF 同步回调（测试桩）flush 已把它清零，就不要再记录句柄。
      session.raf = -1;
      const handle = requestFrame(flush);
      if (session.raf === -1) session.raf = handle;
    }

    // 结束会话（闭合 / 取消共用）：清监听、清 store、清光标，并布防点空守卫。返回结束前的会话。
    function end() {
      const session = sessionRef.current;
      if (!session) return null;
      sessionRef.current = null;
      if (session.raf) cancelFrame(session.raf);
      session.raf = 0;
      session.pending = null;
      session.removeListeners?.();
      setDraw(null);
      clearCursor("tool", CURSOR_OWNER);
      armPointerMissedGuard();
      return session;
    }

    function addVertex(x, z) {
      const session = sessionRef.current;
      if (!session || !Number.isFinite(x) || !Number.isFinite(z)) return false;
      if (session.points.length >= MAX_POLYGON_POINTS) {
        reject(DRAW_REJECTIONS.tooMany);
        return false;
      }
      const point = snapped(x, z);
      const last = session.points.at(-1);
      if (last && last[0] === point[0] && last[1] === point[1]) {
        reject(DRAW_REJECTIONS.duplicate);
        return false;
      }
      // 只有 2 个顶点时点回首顶点：还闭合不了（isClosable 要 ≥ 3 点），也不能当第三个顶点落下——
      // 它会与首顶点重合，之后 Enter 只会报「边不能相交」误导用户；按「顶点不足」拒绝，等第三个点。
      const first = session.points[0];
      if (first && session.points.length < MIN_POLYGON_POINTS && first[0] === point[0] && first[1] === point[1]) {
        reject(DRAW_REJECTIONS.tooFew);
        return false;
      }
      if (!isSimplePolyline(session.points, point)) {
        reject(DRAW_REJECTIONS.crossing);
        return false;
      }
      session.points.push(point);
      session.closable = isClosable(session, session.raw);
      publish();
      return true;
    }

    function undoVertex() {
      const session = sessionRef.current;
      if (!session || session.points.length === 0) return false;
      session.points.pop();
      session.closable = isClosable(session, session.raw);
      publish();
      return true;
    }

    function finishDraw() {
      const session = sessionRef.current;
      if (!session) return false;
      const problem = session.points.length < MIN_POLYGON_POINTS ? DRAW_REJECTIONS.tooFew : polygonProblem(session.points);
      if (problem) {
        reject(problem);
        return false;
      }
      const points = session.points.map((point) => [point[0], point[1]]);
      end();
      opts().onCommit?.(session.spec, points);
      return true;
    }

    function cancelDraw() {
      const session = end();
      if (!session) return false;
      opts().onCancel?.(session.spec, session.points.map((point) => [point[0], point[1]]));
      return true;
    }

    function beginDraw(rawSpec) {
      const spec = normalizeDrawSpec(rawSpec);
      if (!spec) return false;
      if (sessionRef.current) cancelDraw();
      const session = { spec, points: [], raw: null, cursor: null, closable: false, press: null, pending: null, raf: 0, removeListeners: null };
      sessionRef.current = session;

      const onDown = (event) => {
        if (event.button != null && event.button !== 0) return;
        session.press = {
          x: event.clientX ?? 0,
          y: event.clientY ?? 0,
          pointerId: event.pointerId ?? null,
          inside: isCanvasTarget(event),
          movedPx: 0
        };
      };
      const onMove = (event) => {
        const press = session.press;
        if (press && (press.pointerId == null || event.pointerId == null || event.pointerId === press.pointerId)) {
          press.movedPx = Math.max(press.movedPx, Math.hypot((event.clientX ?? 0) - press.x, (event.clientY ?? 0) - press.y));
        }
        if (isCanvasTarget(event)) {
          schedule(event.clientX, event.clientY);
        } else if (session.cursor || session.closable) {
          session.pending = null;
          session.raw = null;
          session.cursor = null;
          session.closable = false;
          publish();
        }
      };
      const onUp = (event) => {
        const press = session.press;
        session.press = null;
        if (!press || (event.button != null && event.button !== 0)) return;
        if (press.pointerId != null && event.pointerId != null && event.pointerId !== press.pointerId) return;
        const moved = Math.max(press.movedPx, Math.hypot((event.clientX ?? 0) - press.x, (event.clientY ?? 0) - press.y));
        // 平移 / 旋转（移动超过阈值）或按下 / 松开不在画布内：不是点击
        if (moved > DRAW_CLICK_THRESHOLD_PX || !press.inside || !isCanvasTarget(event)) return;
        const raw = groundPoint(event.clientX, event.clientY);
        if (!raw) {
          reject(DRAW_REJECTIONS.offGround);
          return;
        }
        if (isClosable(session, raw)) {
          finishDraw();
          return;
        }
        addVertex(raw.x, raw.z);
      };
      const onBlur = () => {
        session.press = null;
      };
      const onKeyDown = (event) => {
        if (isTypingTarget(event.target)) return;
        if (event.key === "Enter") {
          swallow(event);
          finishDraw();
        } else if (event.key === "Escape") {
          swallow(event);
          cancelDraw();
        } else if (event.key === "Backspace" || event.key === "Delete") {
          swallow(event);
          undoVertex();
        }
      };

      window.addEventListener("pointerdown", onDown, true);
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("blur", onBlur);
      window.addEventListener("keydown", onKeyDown, true);
      session.removeListeners = () => {
        window.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("keydown", onKeyDown, true);
      };

      setDraw({ spec, points: [], cursor: null, closable: false });
      setCursor("tool", DRAW_CURSOR, CURSOR_OWNER);
      return true;
    }

    function isDrawing() {
      return sessionRef.current !== null;
    }

    return { beginDraw, addVertex, undoVertex, finishDraw, cancelDraw, isDrawing };
  }, [optionsRef]);

  useEffect(() => () => tool.cancelDraw(), [tool]);

  return tool;
}
