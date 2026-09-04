import { BED_SLAB_HEIGHT, groundYAt, templateSize } from "../geometry.js";
import { HoverFootprint, useHoverable } from "../interaction/HitProxy.jsx";
import { DRAG_MOVE_THRESHOLD_PX, shouldIgnorePointerMissed } from "../interaction/useDragTool.js";
import { SelectionFootprint, isSelected } from "./markers.jsx";

// —— 数据驱动地形 ——
// 草坪底座 + 台地（terraces）+ 种植床/禁植区（plantable/exclusionAreas），
// 全部来自模板数据，建造模式下可点选、可悬停、可拖拽。
// beginDrag(event, target)：交互层 useDragTool 的入口，target = { kind, id }。

// 草坪底座收到的 click 是否算「点空」（清除选中）。用 click 而不是 pointerdown：plan 模式左键拖空白是平移、
// 环绕模式是旋转，按下时就清选中会让每次导航都丢掉选中。r3f 的 click 带 delta（按下到松开移动的像素）：
//   - 移动超过阈值（平移 / 旋转 / 拖拽）不算；
//   - 刚拖完对象或 attach 落下后的 click（点空守卫）不算；
//   - 草坪必须是指针下最近的可交互对象：r3f 只按「按下时也命中」派发 click，不看前面有没有别的对象，
//     所以按在植株 / 床位上再松开时草坪也会收到 click，不能把刚点选的对象又取消掉。
export function isLawnMiss(event) {
  if ((event?.delta ?? 0) > DRAG_MOVE_THRESHOLD_PX) return false;
  if (shouldIgnorePointerMissed()) return false;
  const nearest = event?.intersections?.[0];
  return !nearest || nearest.eventObject === event.eventObject;
}

export function Terrain({ template, interactive, selection, beginDrag, onSelect }) {
  const { widthM, depthM } = templateSize(template);
  return (
    <group>
      <mesh
        receiveShadow
        position={[0, -0.04, 0]}
        onClick={(event) => {
          if (!isLawnMiss(event)) return;
          event.stopPropagation();
          onSelect(null);
        }}
      >
        <boxGeometry args={[widthM + 0.6, 0.08, depthM + 0.6]} />
        <meshStandardMaterial color="#91aa68" roughness={0.94} />
      </mesh>
      {(template?.terraces || []).map((terrace) => (
        <TerraceBlock
          key={terrace.id}
          terrace={terrace}
          interactive={interactive}
          selected={isSelected(selection, "terrace", terrace.id)}
          beginDrag={beginDrag}
        />
      ))}
      {(template?.plantableAreas || []).map((area) => (
        <BedSlab
          key={area.id}
          area={area}
          y={groundYAt(template, area.x, area.z)}
          interactive={interactive}
          selected={isSelected(selection, "area", area.id)}
          beginDrag={beginDrag}
        />
      ))}
      {(template?.exclusionAreas || []).map((area) => (
        <ExclusionPatch
          key={area.id}
          area={area}
          y={groundYAt(template, area.x, area.z)}
          interactive={interactive}
          selected={isSelected(selection, "exclusion", area.id)}
          beginDrag={beginDrag}
        />
      ))}
    </group>
  );
}

function Footprint({ selected, hovered, ...props }) {
  if (selected) return <SelectionFootprint {...props} />;
  if (hovered) return <HoverFootprint {...props} />;
  return null;
}

function TerraceBlock({ terrace, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "terrace", id: terrace.id });
  const bodyHeight = Math.max(terrace.elevation, 0.02);
  return (
    <group>
      <mesh
        receiveShadow
        castShadow
        position={[terrace.x, bodyHeight / 2 - 0.02, terrace.z]}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "terrace", id: terrace.id }) : undefined}
        {...bind}
      >
        <boxGeometry args={[terrace.width, bodyHeight + 0.02, terrace.depth]} />
        <meshStandardMaterial color="#d2c09c" roughness={0.98} />
      </mesh>
      <mesh receiveShadow position={[terrace.x, terrace.elevation + 0.005, terrace.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[Math.max(terrace.width - 0.1, 0.1), Math.max(terrace.depth - 0.1, 0.1)]} />
        <meshStandardMaterial color="#a3b578" roughness={0.95} />
      </mesh>
      <Footprint
        selected={selected}
        hovered={hovered}
        x={terrace.x}
        z={terrace.z}
        width={terrace.width}
        depth={terrace.depth}
        y={terrace.elevation + 0.03}
      />
    </group>
  );
}

function BedSlab({ area, y, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "area", id: area.id });
  return (
    <group>
      <mesh
        receiveShadow
        castShadow
        position={[area.x, y + BED_SLAB_HEIGHT / 2, area.z]}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "area", id: area.id }) : undefined}
        {...bind}
      >
        {area.shape === "circle" ? (
          <cylinderGeometry args={[area.radius, area.radius, BED_SLAB_HEIGHT, 32]} />
        ) : (
          <boxGeometry args={[area.width, BED_SLAB_HEIGHT, area.depth]} />
        )}
        <meshStandardMaterial color="#8a6f4d" roughness={0.98} />
      </mesh>
      <Footprint
        selected={selected}
        hovered={hovered}
        x={area.x}
        z={area.z}
        width={area.width || area.radius * 2}
        depth={area.depth || area.radius * 2}
        y={y + BED_SLAB_HEIGHT + 0.01}
      />
    </group>
  );
}

function ExclusionPatch({ area, y, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "exclusion", id: area.id });
  return (
    <group>
      <mesh
        position={[area.x, y + 0.065, area.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "exclusion", id: area.id }) : undefined}
        {...bind}
      >
        {area.shape === "circle" ? (
          <circleGeometry args={[area.radius, 48]} />
        ) : (
          <planeGeometry args={[area.width, area.depth]} />
        )}
        <meshBasicMaterial color="#cf6c5a" transparent opacity={0.3} depthWrite={false} />
      </mesh>
      <Footprint
        selected={selected}
        hovered={hovered}
        x={area.x}
        z={area.z}
        width={area.width || area.radius * 2}
        depth={area.depth || area.radius * 2}
        y={y + 0.12}
      />
    </group>
  );
}
