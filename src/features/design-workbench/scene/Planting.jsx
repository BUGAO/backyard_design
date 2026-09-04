import { memo } from "react";

import { groundYAt, plantCenter, resolveSpecimenPositions } from "../geometry.js";
import { SpecimenHitProxy } from "../interaction/HitProxy.jsx";
import { ConflictMarker, isSelected } from "./markers.jsx";
import { GardenPlant } from "./plants/GardenPlant.jsx";

// —— 种植渲染 ——
// 每株植物 = 造型体（GardenPlant，不挂任何指针事件）+ 不可见圆柱命中代理（SpecimenHitProxy）。
// 叶卡/花瓣不再参与射线求交，透明矩形误选的根因随之消失。
// 拖拽范围：Shift+拖 或 上下文卡里选了「整组」后拖任一株 → 整组；否则单株。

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
  const proxyRadius = Math.max((profile?.matureSpreadM || 0.5) / 2, 0.25);
  const proxyHeight = Math.max(profile?.matureHeightM || 0.5, 0.4);
  const wholeGroupSelected = selected && selectedSpecimenIndex == null;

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
        const y = groundYAt(template, specimen.x, specimen.z);
        const specimenSelected = selected && selectedSpecimenIndex === index;
        return (
          <group key={specimen.id}>
            <GardenPlant
              profile={profile}
              color={selection.color}
              position={[specimen.x, y, specimen.z]}
              index={index}
              selected={specimenSelected}
            />
            <SpecimenHitProxy
              x={specimen.x}
              y={y}
              z={specimen.z}
              radius={proxyRadius}
              height={proxyHeight}
              selected={specimenSelected}
              id={selection.plantId}
              index={index}
              onPointerDown={
                interactive
                  ? (event) => {
                      const shift = Boolean(event.shiftKey ?? event.nativeEvent?.shiftKey);
                      const cluster = shift || wholeGroupSelected;
                      beginDrag(event, { kind: "plant", id: selection.plantId, index, scope: cluster ? "cluster" : "single" });
                    }
                  : undefined
              }
            />
            {conflict ? (
              <ConflictMarker x={specimen.x} z={specimen.z} y={y + proxyHeight + 0.35} />
            ) : null}
          </group>
        );
      })}
    </group>
  );
});
