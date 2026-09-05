import { memo } from "react";

import { plantCenter, resolveSpecimenPositions, specimenFootprint, surfaceYAt } from "../geometry.js";
import { SpecimenHitProxy } from "../interaction/HitProxy.jsx";
import { ConflictMarker, isSelected } from "./markers.jsx";
import { GardenPlant } from "./plants/GardenPlant.jsx";

// —— 种植渲染 ——
// 每株植物 = 造型体（GardenPlant，不挂任何指针事件）+ 不可见圆柱命中代理（SpecimenHitProxy）。
// 叶卡/花瓣不再参与射线求交，透明矩形误选的根因随之消失。
// 拖拽范围：Shift+拖 或 上下文卡里选了「整组」后拖任一株 → 整组；否则单株。
// 基座高度用 surfaceYAt：床里的植株站在种植床板面上（板是 9cm 厚的实心盒，站在地面上的
// 植株根部、悬停环与选中环都会被板顶面遮住）。
// foliageVisible=false（平面模式「平面符号」开关）只隐藏造型体：命中代理、选中环、冲突标记照常，
// 植株仍可点选拖拽（three 的 Raycaster 与 r3f 事件都不过滤 visible，且代理在隐藏 group 之外）。

export function Planting({ state, template, plantsById, interactive, selection, conflictSpecimenIds, beginDrag, foliageVisible = true }) {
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
          foliageVisible={foliageVisible}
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
  beginDrag,
  foliageVisible = true
}) {
  if (!selection.enabled || selection.count <= 0) return null;
  const positions = resolveSpecimenPositions(template, selection, profile?.spacingM);
  const [centerX, centerZ] = plantCenter(selection);
  const { radius: proxyRadius, height: proxyHeight } = specimenFootprint(profile);
  const wholeGroupSelected = selected && selectedSpecimenIndex == null;

  return (
    <group>
      {selected ? (
        <mesh position={[centerX, surfaceYAt(template, centerX, centerZ) + 0.03, centerZ]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.72, 0.86, 48]} />
          <meshBasicMaterial color="#f3c64e" transparent opacity={0.78} />
        </mesh>
      ) : null}
      {positions.map((specimen, index) => {
        const conflict = conflictSpecimenIds?.has?.(specimen.id);
        const y = surfaceYAt(template, specimen.x, specimen.z);
        const specimenSelected = selected && selectedSpecimenIndex === index;
        return (
          <group key={specimen.id}>
            <group visible={foliageVisible}>
              <GardenPlant
                profile={profile}
                color={selection.color}
                position={[specimen.x, y, specimen.z]}
                index={index}
                selected={specimenSelected}
              />
            </group>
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
