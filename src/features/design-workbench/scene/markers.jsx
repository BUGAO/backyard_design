import { Line } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { isInSelectionSet } from "../store/selectionSet.js";

// 场景标记：选中判断、选中足迹描边、多边形描线、规则冲突标记。

export function isSelected(selection, kind, id) {
  return selection && selection.kind === kind && selection.id === id;
}

// 多选（F4）：选择集 [selection, ...extra] 里是否含该 kind / id（index 省略 = 整组或任一单株；给定 index 精确匹配）。
export { isInSelectionSet };

// 选中态：对象足迹四周的金色描边框（悬停态复用同一形状，换成白色）。
export function SelectionFootprint({ x, z, width, depth, y, color = "#f3c64e", opacity = 0.9 }) {
  const w = Math.max(width, 0.4) + 0.24;
  const d = Math.max(depth, 0.4) + 0.24;
  const bar = 0.07;
  return (
    <group position={[x, y, z]}>
      {[
        [0, -d / 2, w, bar],
        [0, d / 2, w, bar],
        [-w / 2, 0, bar, d],
        [w / 2, 0, bar, d]
      ].map(([px, pz, sw, sd], index) => (
        <mesh key={index} position={[px, 0, pz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[sw, sd]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

// —— 多边形描线 ——
// 默认用 drei Line（three-stdlib Line2：像素宽度，任何视角下粗细一致）；软渲染（SwiftShader / llvmpipe，
// 无头浏览器的常见情况）下 LineMaterial 的着色器不可靠，退化成原生 lineLoop / line（1px）。

const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|softpipe|software|mesa offscreen/i;

export function isSoftwareRendererName(name) {
  return SOFTWARE_RENDERER_PATTERN.test(String(name || ""));
}

const rendererKindCache = new WeakMap();

// 按 WebGLRenderer 实例缓存的软渲染判定（只查询一次 WEBGL_debug_renderer_info；查不到按硬件渲染处理）。
export function isSoftwareRenderer(gl) {
  if (!gl || typeof gl !== "object") return false;
  if (rendererKindCache.has(gl)) return rendererKindCache.get(gl);
  let software = false;
  try {
    const context = typeof gl.getContext === "function" ? gl.getContext() : null;
    const info = context?.getExtension?.("WEBGL_debug_renderer_info");
    if (info) software = isSoftwareRendererName(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
  } catch {
    software = false;
  }
  rendererKindCache.set(gl, software);
  return software;
}

// points: [[x, z], …]（绝对坐标），全部画在高度 y；closed 时首尾相连。
export function PolygonOutline({
  points,
  y = 0,
  color = "#f3c64e",
  opacity = 0.9,
  lineWidth = 2,
  closed = true,
  dashed = false,
  depthTest = true,
  renderOrder = 0
}) {
  const gl = useThree((state) => state.gl);
  const vertices = useMemo(() => (points || []).map(([x, z]) => [x, y, z]), [points, y]);
  const strip = useMemo(() => (closed && vertices.length > 1 ? [...vertices, vertices[0]] : vertices), [vertices, closed]);
  if (vertices.length < 2) return null;
  if (isSoftwareRenderer(gl)) {
    return <NativeOutline vertices={vertices} closed={closed} color={color} opacity={opacity} depthTest={depthTest} renderOrder={renderOrder} />;
  }
  return (
    <Line
      points={strip}
      color={color}
      lineWidth={lineWidth}
      dashed={dashed}
      dashSize={0.24}
      gapSize={0.14}
      transparent
      opacity={opacity}
      depthWrite={false}
      depthTest={depthTest}
      renderOrder={renderOrder}
    />
  );
}

function NativeOutline({ vertices, closed, color, opacity, depthTest, renderOrder }) {
  const geometry = useMemo(
    () => new THREE.BufferGeometry().setFromPoints(vertices.map(([x, y, z]) => new THREE.Vector3(x, y, z))),
    [vertices]
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const Tag = closed ? "lineLoop" : "line";
  return (
    <Tag geometry={geometry} renderOrder={renderOrder}>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} depthTest={depthTest} />
    </Tag>
  );
}

// 规则冲突标记：悬在植株上方的红色菱形。
export function ConflictMarker({ x, y, z }) {
  return (
    <mesh position={[x, y, z]}>
      <octahedronGeometry args={[0.13]} />
      <meshBasicMaterial color="#d64f3f" />
    </mesh>
  );
}
