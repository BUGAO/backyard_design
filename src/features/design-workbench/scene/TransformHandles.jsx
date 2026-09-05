import { calculateScaleFactor } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { clearCursor, setCursor } from "../interaction/cursor.js";
import { HANDLE_PX, findHandleTarget, handleAnchors, handleTopY, itemFrame, toWorld } from "../interaction/handleMath.js";
import { interactionStore } from "../interaction/interactionStore.js";

// 缩放 / 旋转手柄（Canvas 内）。
//
// 建造模式下选中床位 / 禁植区 / 表面 / 台地 / 结构（矩形或圆形；多边形项由 PolygonHandles 给顶点手柄）时渲染：
// 矩形 8 个缩放手柄（圆形一个半径手柄）+ 可旋转结构（非台阶）的旋转手柄，旋转手柄永远在局部北边外 28px，
// 与北边中点之间一条虚线。
//
// 手柄是 mesh（走 r3f 的 raycast，与命中代理同一机制）：可见的白底金边小球 + 一个 visible={false} 的 12px 命中球，
// 每帧用 drei 的 calculateScaleFactor 把手柄组缩放到常量像素大小；材质 depthTest:false + renderOrder 画在项之上。
// 按下 → beginDrag(event, { kind: "handle", itemKind, id, handle }) 并 stopPropagation（项自身的 onPointerDown 不再触发）；
// 悬停 → cursor.js 的 hover 层写入缩放光标（拖拽中不改、触摸不做）。

const HANDLE_ITEM_KINDS = new Set(["area", "exclusion", "surface", "terrace", "structure"]);
const RIM_COLOR = "#f3c64e"; // 与 SelectionFootprint 同色
const FILL_COLOR = "#ffffff";
const RENDER_ORDER = 20;
const RIM_PX = 1.5;

const sphereGeometry = new THREE.SphereGeometry(1, 16, 12);
const materialOf = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false });
const MATERIALS = {
  resize: { rim: materialOf(RIM_COLOR), fill: materialOf(FILL_COLOR) },
  rotate: { rim: materialOf(FILL_COLOR), fill: materialOf(RIM_COLOR) }
};

export function TransformHandles({ template, selection, interactive, beginDrag }) {
  if (!interactive || !selection || !HANDLE_ITEM_KINDS.has(selection.kind)) return null;
  const item = findHandleTarget(template, selection.kind, selection.id);
  if (!item || item.shape === "polygon") return null;
  return <HandleSet key={`${selection.kind}:${selection.id}`} template={template} kind={selection.kind} item={item} beginDrag={beginDrag} />;
}

function HandleSet({ template, kind, item, beginDrag }) {
  const y = handleTopY(template, kind, item);
  const frame = itemFrame(item);
  const anchors = handleAnchors(item, kind, 0);
  const rotate = anchors.find((anchor) => anchor.handle === "rotate");
  // useFrame 的闭包只绑定一次：最新的坐标系 / 高度放进 ref。
  const latest = useRef({ frame, y });
  latest.current = { frame, y };
  const groups = useRef(new Map());
  const rotateRef = useRef(null);
  const lineRef = useRef(null);
  const center = useMemo(() => new THREE.Vector3(), []);
  const lineGeometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    return geometry;
  }, []);
  const lineMaterial = useMemo(
    () => new THREE.LineDashedMaterial({ color: RIM_COLOR, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, dashSize: 0.08, gapSize: 0.06 }),
    []
  );
  useEffect(
    () => () => {
      lineGeometry.dispose();
      lineMaterial.dispose();
    },
    [lineGeometry, lineMaterial]
  );

  // 每帧：sf = 项中心处 1 像素对应的米数 → 手柄组按 sf 缩放（常量像素大小）；旋转手柄与虚线随 sf 重新定位。
  useFrame(({ camera, size }) => {
    const { frame: current, y: planeY } = latest.current;
    center.set(current.cx, planeY, current.cz);
    const sf = calculateScaleFactor(center, 1, camera, size);
    if (!Number.isFinite(sf) || !(sf > 0)) return;
    for (const group of groups.current.values()) group.scale.setScalar(sf);
    const rotateGroup = rotateRef.current;
    if (!rotateGroup) return;
    const tip = toWorld(current, 0, -current.hd - HANDLE_PX.rotateOffset * sf);
    rotateGroup.position.set(tip.x, planeY, tip.z);
    rotateGroup.scale.setScalar(sf);
    const line = lineRef.current;
    if (!line) return;
    const north = toWorld(current, 0, -current.hd);
    const position = line.geometry.attributes.position;
    position.setXYZ(0, north.x, planeY, north.z);
    position.setXYZ(1, tip.x, planeY, tip.z);
    position.needsUpdate = true;
    line.computeLineDistances();
    line.material.dashSize = 4 * sf;
    line.material.gapSize = 3 * sf;
  });

  const register = (handle) => (element) => {
    if (element) groups.current.set(handle, element);
    else groups.current.delete(handle);
  };
  const press = (handle) => (event) => beginDrag?.(event, { kind: "handle", itemKind: kind, id: item.id, handle });

  return (
    <group name="transform-handles">
      {anchors
        .filter((anchor) => anchor.handle !== "rotate")
        .map((anchor) => (
          <HandleDot
            key={anchor.handle}
            groupRef={register(anchor.handle)}
            name={`handle-${anchor.handle}`}
            x={anchor.x}
            y={y}
            z={anchor.z}
            radiusPx={anchor.handle.length === 2 ? HANDLE_PX.corner : HANDLE_PX.edge}
            cursor={anchor.cursor}
            onPress={press(anchor.handle)}
          />
        ))}
      {rotate ? (
        <>
          <line ref={lineRef} geometry={lineGeometry} material={lineMaterial} renderOrder={RENDER_ORDER - 1} frustumCulled={false} />
          <HandleDot
            groupRef={(element) => {
              rotateRef.current = element;
            }}
            name="handle-rotate"
            variant="rotate"
            x={rotate.x}
            y={y}
            z={rotate.z}
            radiusPx={HANDLE_PX.rotate}
            cursor={rotate.cursor}
            onPress={press("rotate")}
          />
        </>
      ) : null}
    </group>
  );
}

// 一个手柄：金边（外球）+ 白底（内球）+ 不可见命中球。组的 scale 由 HandleSet 每帧写成 mPerPx，
// 所以这里的尺寸全部用像素。
function HandleDot({ groupRef, name, x, y, z, radiusPx, variant = "resize", cursor, onPress }) {
  const owner = useRef({}).current;
  const materials = MATERIALS[variant] || MATERIALS.resize;
  // 手柄在悬停中消失（Esc 取消选中、切模式）时清掉自己写的光标。
  useEffect(() => () => clearCursor("hover", owner), [owner]);
  return (
    <group ref={groupRef} position={[x, y, z]}>
      <mesh geometry={sphereGeometry} material={materials.rim} scale={radiusPx + RIM_PX} renderOrder={RENDER_ORDER} />
      <mesh geometry={sphereGeometry} material={materials.fill} scale={radiusPx} renderOrder={RENDER_ORDER + 1} />
      <mesh
        name={name}
        geometry={sphereGeometry}
        scale={HANDLE_PX.hit}
        visible={false}
        onPointerDown={(event) => {
          event.stopPropagation();
          onPress(event);
        }}
        onPointerOver={(event) => {
          if (interactionStore.getState().drag || event.pointerType === "touch") return;
          event.stopPropagation();
          setCursor("hover", cursor, owner);
        }}
        onPointerOut={() => clearCursor("hover", owner)}
      />
    </group>
  );
}
