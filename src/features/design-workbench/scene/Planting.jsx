import { memo } from "react";

import { groundYAt, plantCenter, resolveSpecimenPositions } from "../geometry.js";
import { ConflictMarker, isSelected } from "./markers.jsx";
import { GardenPlant } from "./plants/GardenPlant.jsx";

// —— 种植渲染 ——

export function Planting({ state, template, plantsById, interactive, selection, conflictSpecimenIds, beginDrag }) {
  return (
    <group>
      {state.plants.map((plantSelection) => (
        <PlantCluster
          key={plantSelection.plantId}
          selection={plantSelection}
          template={template}
          profile={plantsById[plantSelection.plantId]}
          interactive={interactive}
          selected={isSelected(selection, "plant", plantSelection.plantId)}
          selectedSpecimenIndex={isSelected(selection, "plant", plantSelection.plantId) ? selection.index : null}
          conflictSpecimenIds={conflictSpecimenIds}
          beginDrag={beginDrag}
        />
      ))}
    </group>
  );
}

// React.memo：拖拽时只有被移动的植物组重渲染，其余组跳过
const PlantCluster = memo(function PlantCluster({
  selection,
  template,
  profile,
  interactive,
  selected,
  selectedSpecimenIndex,
  conflictSpecimenIds,
  beginDrag
}) {
  if (!selection.enabled || selection.count <= 0) return null;
  const positions = resolveSpecimenPositions(template, selection, profile?.spacingM);
  const [centerX, centerZ] = plantCenter(selection);

  return (
    <group>
      {selected ? (
        <mesh position={[centerX, groundYAt(template, centerX, centerZ) + 0.03, centerZ]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.72, 0.86, 48]} />
          <meshBasicMaterial color="#f3c64e" transparent opacity={0.78} />
        </mesh>
      ) : null}
      {positions.map((specimen, index) => {
        const conflict = conflictSpecimenIds?.has?.(specimen.id);
        return (
          <group key={specimen.id}>
            <GardenPlant
              profile={profile}
              color={selection.color}
              position={[specimen.x, groundYAt(template, specimen.x, specimen.z), specimen.z]}
              index={index}
              selected={selected && selectedSpecimenIndex === index}
              onPointerDown={interactive ? (event) => {
                const cluster = event.nativeEvent?.shiftKey;
                beginDrag(
                  event,
                  { kind: "plant", id: selection.plantId, index, scope: cluster ? "cluster" : "single" },
                  { kind: "plant", id: selection.plantId, index }
                );
              } : undefined}
            />
            {conflict ? (
              <ConflictMarker
                x={specimen.x}
                z={specimen.z}
                y={groundYAt(template, specimen.x, specimen.z) + Math.max(profile?.matureHeightM || 0.5, 0.4) + 0.35}
              />
            ) : null}
          </group>
        );
      })}
    </group>
  );
});
