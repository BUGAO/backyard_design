import { groundYAt, templateSize } from "../geometry.js";
import { SelectionFootprint, isSelected } from "./markers.jsx";

// —— 数据驱动地形 ——
// 草坪底座 + 台地（terraces）+ 种植床/禁植区（plantable/exclusionAreas），
// 全部来自模板数据，全部可点选可拖拽。

export function Terrain({ template, interactive, selection, beginDrag, onSelect }) {
  const { widthM, depthM } = templateSize(template);
  return (
    <group>
      <mesh
        receiveShadow
        position={[0, -0.04, 0]}
        onPointerDown={(event) => {
          event.stopPropagation();
          onSelect(null);
        }}
      >
        <boxGeometry args={[widthM + 0.6, 0.08, depthM + 0.6]} />
        <meshStandardMaterial color="#91aa68" roughness={0.94} />
      </mesh>
      {(template?.terraces || []).map((terrace) => (
        <group key={terrace.id}>
          <mesh
            receiveShadow
            castShadow
            position={[terrace.x, Math.max(terrace.elevation, 0.02) / 2 - 0.02, terrace.z]}
            onPointerDown={interactive ? (event) => beginDrag(event, { kind: "terrace", id: terrace.id }, { kind: "terrace", id: terrace.id }) : undefined}
          >
            <boxGeometry args={[terrace.width, Math.max(terrace.elevation, 0.02) + 0.02, terrace.depth]} />
            <meshStandardMaterial color="#d2c09c" roughness={0.98} />
          </mesh>
          <mesh receiveShadow position={[terrace.x, terrace.elevation + 0.005, terrace.z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[Math.max(terrace.width - 0.1, 0.1), Math.max(terrace.depth - 0.1, 0.1)]} />
            <meshStandardMaterial color="#a3b578" roughness={0.95} />
          </mesh>
          {isSelected(selection, "terrace", terrace.id) ? (
            <SelectionFootprint x={terrace.x} z={terrace.z} width={terrace.width} depth={terrace.depth} y={terrace.elevation + 0.03} />
          ) : null}
        </group>
      ))}
      {(template?.plantableAreas || []).map((area) => {
        const y = groundYAt(template, area.x, area.z);
        return (
          <group key={area.id}>
            <mesh
              receiveShadow
              castShadow
              position={[area.x, y + 0.045, area.z]}
              onPointerDown={interactive ? (event) => beginDrag(event, { kind: "area", id: area.id }, { kind: "area", id: area.id }) : undefined}
            >
              {area.shape === "circle" ? (
                <cylinderGeometry args={[area.radius, area.radius, 0.09, 32]} />
              ) : (
                <boxGeometry args={[area.width, 0.09, area.depth]} />
              )}
              <meshStandardMaterial color="#8a6f4d" roughness={0.98} />
            </mesh>
            {isSelected(selection, "area", area.id) ? (
              <SelectionFootprint x={area.x} z={area.z} width={area.width || area.radius * 2} depth={area.depth || area.radius * 2} y={y + 0.1} />
            ) : null}
          </group>
        );
      })}
      {(template?.exclusionAreas || []).map((area) => {
        const y = groundYAt(template, area.x, area.z);
        return (
          <group key={area.id}>
            <mesh
              position={[area.x, y + 0.065, area.z]}
              rotation={[-Math.PI / 2, 0, 0]}
              onPointerDown={interactive ? (event) => beginDrag(event, { kind: "exclusion", id: area.id }, { kind: "exclusion", id: area.id }) : undefined}
            >
              {area.shape === "circle" ? (
                <circleGeometry args={[area.radius, 48]} />
              ) : (
                <planeGeometry args={[area.width, area.depth]} />
              )}
              <meshBasicMaterial color="#cf6c5a" transparent opacity={0.3} depthWrite={false} />
            </mesh>
            {isSelected(selection, "exclusion", area.id) ? (
              <SelectionFootprint x={area.x} z={area.z} width={area.width || area.radius * 2} depth={area.depth || area.radius * 2} y={y + 0.12} />
            ) : null}
          </group>
        );
      })}
    </group>
  );
}
