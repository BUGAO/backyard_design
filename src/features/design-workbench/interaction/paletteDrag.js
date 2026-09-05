import { useEffect, useMemo, useRef, useState } from "react";

import { SURFACE_Y, specimenFootprint } from "../geometry.js";
import { STRUCTURE_KIND_LABELS, SURFACE_KIND_LABELS } from "../labels.js";
import { STRUCTURE_DEFAULTS, SURFACE_DEFAULTS, TEMPLATE_ITEM_DEFAULTS } from "../store/commands.js";
import { groundHitFromClient } from "./cameraRay.js";
import { cancelFrame, requestFrame } from "./frame.js";
import { interactionStore } from "./interactionStore.js";

// 从库拖到画布（HTML5 DnD）：
//   - 库按钮内的 <span draggable>（Firefox 对 <button draggable> 不触发 dragstart，按钮与 aria-label 原样保留）
//     在 dragstart 写入 PALETTE_MIME payload，并在 interactionStore.ghost 放一份足迹（dragover 阶段读不到 getData）；
//   - 画布 section 上的 useCanvasDropZone：只对带 PALETTE_MIME 的拖拽 preventDefault（外部文件拖入照常），
//     dragover 时 rAF 节流地把指针处的地面命中写进 ghost.point（GhostProxy 订阅），drop 时解码 payload
//     并把落点交给调用方（无相机桥时落点为 null，由调用方退回 nextDropPoint）。
//
// payload: { kind: "plant", plantId } | { kind: "structure", structureKind } | { kind: "terrace" }
//        | { kind: "bed" } | { kind: "exclusion", shape: "circle" | "rectangle" }
//        | { kind: "surface", surface: "path" | "paving" | "gravel" | "lawn" | "deck" }

export const PALETTE_MIME = "application/x-garden-palette";

const PAYLOAD_KINDS = new Set(["plant", "structure", "terrace", "bed", "exclusion", "surface"]);

export function encodePalettePayload(payload) {
  return JSON.stringify(payload);
}

// 校验并规整外来 payload（drop 时来自 dataTransfer，内容不可信）；不合法返回 null。
export function normalizePalettePayload(raw) {
  if (!raw || typeof raw !== "object" || !PAYLOAD_KINDS.has(raw.kind)) return null;
  switch (raw.kind) {
    case "plant":
      return typeof raw.plantId === "string" && raw.plantId ? { kind: "plant", plantId: raw.plantId } : null;
    case "structure":
      return Object.hasOwn(STRUCTURE_KIND_LABELS, raw.structureKind) ? { kind: "structure", structureKind: raw.structureKind } : null;
    case "exclusion":
      return { kind: "exclusion", shape: raw.shape === "circle" ? "circle" : "rectangle" };
    case "surface":
      return Object.hasOwn(SURFACE_KIND_LABELS, raw.surface) ? { kind: "surface", surface: raw.surface } : null;
    default:
      return { kind: raw.kind };
  }
}

// dragover 阶段只能读 types（受保护模式），用它做 MIME 门控。
export function hasPalettePayload(dataTransfer) {
  const types = dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes(PALETTE_MIME);
}

export function decodePalettePayload(dataTransfer) {
  if (!hasPalettePayload(dataTransfer) || typeof dataTransfer.getData !== "function") return null;
  try {
    return normalizePalettePayload(JSON.parse(dataTransfer.getData(PALETTE_MIME)));
  } catch {
    return null;
  }
}

// 幽灵代理体的足迹：植物按成熟冠幅 / 高度，模板项与添加命令的默认体量一致。
//   { radius, height } → 圆盘 + 圆柱；{ width, depth, height } → 盒子
export function paletteFootprint(payload, profile) {
  switch (payload?.kind) {
    case "plant":
      return specimenFootprint(profile);
    case "structure": {
      const { width, depth, height } = STRUCTURE_DEFAULTS[payload.structureKind] || STRUCTURE_DEFAULTS.platform;
      return { width, depth, height };
    }
    case "terrace": {
      const { width, depth, elevation } = TEMPLATE_ITEM_DEFAULTS.terrace;
      return { width, depth, height: elevation };
    }
    case "bed":
      return { ...TEMPLATE_ITEM_DEFAULTS.bed, height: 0.09 };
    case "exclusion":
      return payload.shape === "circle"
        ? { ...TEMPLATE_ITEM_DEFAULTS.exclusion.circle, height: 0.02 }
        : { ...TEMPLATE_ITEM_DEFAULTS.exclusion.rectangle, height: 0.02 };
    case "surface":
      // 表面是贴地的薄片（SURFACE_Y 高于地面）：幽灵按种类的默认矩形体量，盒子高度取片的抬升量
      return { ...(SURFACE_DEFAULTS[payload.surface] || SURFACE_DEFAULTS.path), height: SURFACE_Y };
    default:
      return null;
  }
}

// 展开到库按钮内的 <span> 上：draggable + dragstart 写 payload / 开幽灵，dragend 清幽灵（拖到画布外松手或 Esc）。
export function paletteDragProps(payload, footprint = paletteFootprint(payload)) {
  return {
    draggable: true,
    onDragStart(event) {
      const dataTransfer = event.dataTransfer;
      if (!dataTransfer) return;
      dataTransfer.setData(PALETTE_MIME, encodePalettePayload(payload));
      dataTransfer.effectAllowed = "copy";
      interactionStore.setState({ ghost: { payload, footprint, point: null } });
    },
    onDragEnd() {
      interactionStore.setState({ ghost: null });
    }
  };
}

function samePoint(a, b) {
  if (!a || !b) return a === b;
  return a.x === b.x && a.z === b.z && a.y === b.y;
}

function setGhostPoint(point) {
  const { ghost } = interactionStore.getState();
  if (!ghost || samePoint(ghost.point, point)) return;
  interactionStore.setState({ ghost: { ...ghost, point } });
}

// 画布 section 的拖入区。返回 { isDropTarget, dropZoneProps }：
//   isDropTarget 用来加 .is-drop-target 高亮；dropZoneProps 展开到 section 上。
// 进入 / 离开用计数（子元素之间的 dragenter/dragleave 成对出现，不闪烁）；drop 与拖拽源 dragend 时复位。
export function useCanvasDropZone({ bridgeRef, templateRef, onDrop }) {
  const [isDropTarget, setIsDropTarget] = useState(false);
  const latestRef = useRef({ bridgeRef, templateRef, onDrop });
  latestRef.current = { bridgeRef, templateRef, onDrop };

  const zone = useMemo(() => {
    let depth = 0;
    let pending = null;
    let frame = 0;

    function groundPoint(clientX, clientY) {
      const { bridgeRef: bridge, templateRef: template } = latestRef.current;
      const hit = groundHitFromClient(bridge?.current, template?.current, clientX, clientY);
      return hit ? { x: hit.x, z: hit.z, y: hit.y } : null;
    }

    function flush() {
      frame = 0;
      if (!pending) return;
      const { clientX, clientY } = pending;
      pending = null;
      setGhostPoint(groundPoint(clientX, clientY));
    }

    function schedule(clientX, clientY) {
      pending = { clientX, clientY };
      if (frame) return;
      // -1 = 正在申请帧；若 rAF 同步回调（测试桩）flush 已把它清零，就不要再记录句柄。
      frame = -1;
      const handle = requestFrame(flush);
      if (frame === -1) frame = handle;
    }

    function dispose() {
      depth = 0;
      pending = null;
      if (frame > 0) cancelFrame(frame);
      frame = 0;
    }

    function reset() {
      dispose();
      setIsDropTarget(false);
    }

    const handlers = {
      onDragEnter(event) {
        if (!hasPalettePayload(event.dataTransfer)) return;
        event.preventDefault();
        depth += 1;
        setIsDropTarget(true);
      },
      onDragOver(event) {
        if (!hasPalettePayload(event.dataTransfer)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        // 漏掉 dragenter（例如拖拽从画布内开始）时兜底
        if (depth === 0) {
          depth = 1;
          setIsDropTarget(true);
        }
        schedule(event.clientX, event.clientY);
      },
      onDragLeave(event) {
        if (!hasPalettePayload(event.dataTransfer)) return;
        depth = Math.max(depth - 1, 0);
        if (depth > 0) return;
        reset();
        setGhostPoint(null);
      },
      onDrop(event) {
        if (!hasPalettePayload(event.dataTransfer)) return;
        event.preventDefault();
        const payload = decodePalettePayload(event.dataTransfer);
        const point = payload ? groundPoint(event.clientX, event.clientY) : null;
        reset();
        interactionStore.setState({ ghost: null });
        if (payload) latestRef.current.onDrop?.(payload, point?.x, point?.z);
      }
    };

    return { handlers, reset, dispose };
  }, []);

  // 拖拽源 dragend（拖到画布外松手 / Esc）清掉幽灵后，本区的进入计数与高亮也复位。
  useEffect(
    () =>
      interactionStore.subscribe((state, previous) => {
        if (previous.ghost && !state.ghost) zone.reset();
      }),
    [zone]
  );
  useEffect(() => () => zone.dispose(), [zone]);

  return { isDropTarget, dropZoneProps: zone.handlers };
}
