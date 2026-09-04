import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { SelectionFootprint } from "../scene/markers.jsx";
import { clearCursor, setCursor } from "./cursor.js";
import { interactionStore } from "./interactionStore.js";

// 命中代理与悬停反馈。
//
// three 0.185 的 Raycaster 与 r3f 9 的事件系统都不过滤 visible，所以 visible={false} 的
// 圆柱可以作命中体：零 draw call，也不会像 alpha 裁剪叶卡那样把透明矩形算成命中。
// 全部代理共享一份 CylinderGeometry，按株 scale。

const proxyGeometry = new THREE.CylinderGeometry(1, 1, 1, 10);

// 悬停状态：局部 useState，只有这一个小组件重渲染。
// r3f 的 over 事件按距离顺序派发，stopPropagation 后更远的对象不会 hover——重叠植株只高亮最近一株。
// 拖拽期间忽略 over（out 仍处理，避免光标卡在 grab）；触摸不做 hover。
export function useHoverable({ interactive = true, kind = "object", id = null, index = null } = {}) {
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const identityRef = useRef({ kind, id, index });
  identityRef.current = { kind, id, index };
  const owner = useRef({}).current;

  const leave = useMemo(
    () => () => {
      if (!hoveredRef.current) return;
      hoveredRef.current = false;
      setHovered(false);
      clearCursor("hover", owner);
      const current = interactionStore.getState().hover;
      const identity = identityRef.current;
      if (current && current.kind === identity.kind && current.id === identity.id && current.index === identity.index) {
        interactionStore.setState({ hover: null });
      }
    },
    [owner]
  );

  useEffect(() => leave, [leave]);
  useEffect(() => {
    if (!interactive) leave();
  }, [interactive, leave]);

  const bind = useMemo(() => {
    if (!interactive) return {};
    return {
      onPointerOver(event) {
        if (interactionStore.getState().drag) return;
        if (event.pointerType === "touch") return;
        event.stopPropagation();
        if (hoveredRef.current) return;
        hoveredRef.current = true;
        setHovered(true);
        setCursor("hover", "grab", owner);
        interactionStore.setState({ hover: { ...identityRef.current } });
      },
      onPointerOut() {
        leave();
      }
    };
  }, [interactive, leave, owner]);

  return { hovered: interactive && hovered, bind };
}

// 每株一个：不可见圆柱命中体 + 悬停白色地环。仅传入 onPointerDown 时才挂事件（建造模式不拦截点击）。
export function SpecimenHitProxy({ x, y = 0, z, radius, height, selected = false, onPointerDown, id = null, index = null }) {
  const interactive = typeof onPointerDown === "function";
  const { hovered, bind } = useHoverable({ interactive, kind: "plant", id, index });
  const r = Math.max(Number.isFinite(radius) ? radius : 0.25, 0.25);
  const h = Math.max(Number.isFinite(height) ? height : 0.4, 0.4);
  return (
    <>
      <mesh
        geometry={proxyGeometry}
        position={[x, y + h / 2, z]}
        scale={[r, h, r]}
        visible={false}
        onPointerDown={interactive ? onPointerDown : undefined}
        {...bind}
      />
      {hovered ? <HoverRing x={x} y={y} z={z} radius={r} selected={selected} /> : null}
    </>
  );
}

// 悬停：地面上的白色细环（与金色选中环区分），不碰任何 foliage.js 缓存材质。
export function HoverRing({ x, y = 0, z, radius, selected = false }) {
  return (
    <mesh position={[x, y + 0.025, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius, radius + 0.05, 40]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={selected ? 0.35 : 0.6} depthWrite={false} />
    </mesh>
  );
}

// 结构 / 床位 / 台地的悬停：白色足迹描边。
export function HoverFootprint(props) {
  return <SelectionFootprint {...props} color="#ffffff" opacity={0.6} />;
}
