import { areaPoints, areaTopY, edgeMidpoints, isPolygon } from "../geometry.js";
import { useHoverable } from "../interaction/HitProxy.jsx";

// 多边形顶点手柄：选中多边形床 / 禁植区 / 表面且处于建造模式时显示。
//   - 每个顶点一个实心小柱：按下 → beginDrag(event, { kind: "vertex", areaKind, id, index })；
//   - 每条边中点一个半透明小柱：按下 → beginDrag(event, { kind: "vertex", areaKind, id, index: i + 1, insert: true, at: { x, z } })，
//     交互层先在该处插入顶点再拖动（插入 + 拖动合成一条历史）。
// 手柄是普通 mesh，走 r3f 射线（与命中代理同机制）；关闭深度测试并抬高 renderOrder，不会被床板 / 表面遮住。
// selectedIndex：选中卡里选中的顶点（selection.vertexIndex），高亮显示。

export const VERTEX_HANDLE_RADIUS = 0.12;
export const MIDPOINT_HANDLE_RADIUS = 0.075;
export const HANDLE_HEIGHT = 0.04;
const HANDLE_COLOR = "#f3c64e";
const HANDLE_ACTIVE_COLOR = "#ffffff";

// 纯函数：手柄布局。midpoints[i].index 是插入后该点成为第几个顶点（= 边起点索引 + 1）。
export function polygonHandleLayout(area) {
  const points = areaPoints(area);
  return {
    vertices: points.map(([x, z], index) => ({ index, x, z })),
    midpoints: edgeMidpoints(points).map(([x, z], index) => ({ index: index + 1, x, z }))
  };
}

export function PolygonHandles({ template, areaKind, area, interactive = true, beginDrag, selectedIndex = null }) {
  if (!interactive || !isPolygon(area) || typeof beginDrag !== "function") return null;
  const y = areaTopY(template, areaKind, area) + 0.02;
  const { vertices, midpoints } = polygonHandleLayout(area);
  return (
    <group>
      {midpoints.map((handle) => (
        <Handle
          key={`m${handle.index}`}
          kind="midpoint"
          areaId={area.id}
          index={handle.index}
          x={handle.x}
          y={y}
          z={handle.z}
          radius={MIDPOINT_HANDLE_RADIUS}
          opacity={0.45}
          onPointerDown={(event) =>
            beginDrag(event, { kind: "vertex", areaKind, id: area.id, index: handle.index, insert: true, at: { x: handle.x, z: handle.z } })
          }
        />
      ))}
      {vertices.map((handle) => (
        <Handle
          key={`v${handle.index}`}
          kind="vertex"
          areaId={area.id}
          index={handle.index}
          x={handle.x}
          y={y}
          z={handle.z}
          radius={VERTEX_HANDLE_RADIUS}
          opacity={0.95}
          active={handle.index === selectedIndex}
          onPointerDown={(event) => beginDrag(event, { kind: "vertex", areaKind, id: area.id, index: handle.index })}
        />
      ))}
    </group>
  );
}

function Handle({ kind, areaId, index, x, y, z, radius, opacity, active = false, onPointerDown }) {
  const { hovered, bind } = useHoverable({ interactive: true, kind, id: areaId, index });
  const highlighted = hovered || active;
  return (
    <mesh position={[x, y + HANDLE_HEIGHT / 2, z]} renderOrder={3} onPointerDown={onPointerDown} {...bind}>
      <cylinderGeometry args={[radius, radius, HANDLE_HEIGHT, 20]} />
      <meshBasicMaterial
        color={highlighted ? HANDLE_ACTIVE_COLOR : HANDLE_COLOR}
        transparent
        opacity={highlighted ? 1 : opacity}
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
