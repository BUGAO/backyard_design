import { memo, useMemo } from "react";

import { plantCenter, resolveSpecimenPositions, specimenFootprint, surfaceYAt } from "../geometry.js";
import { SpecimenHitProxy } from "../interaction/HitProxy.jsx";
import { plantGroupId } from "../plantGroups.js";
import { ConflictMarker, isSelected } from "./markers.jsx";
import { PlantBodies } from "./plants/PlantBodies.jsx";

// —— 种植渲染 ——
// 每个物种组 = 一次 <PlantBodies>（按部件实例化的造型体，不挂任何指针事件）+ 每株一个不可见圆柱命中代理
// （SpecimenHitProxy）+ 选中环 / 冲突标记。叶卡 / 花瓣不参与射线求交，透明矩形误选的根因随之消失。
// 拖拽范围：Shift+拖 或 上下文卡里选了「整组」后拖任一株 → 整组；否则单株。
// 基座高度用 surfaceYAt：床里的植株站在种植床板面上（板是 9cm 厚的实心盒，站在地面上的
// 植株根部、悬停环与选中环都会被板顶面遮住）。
// foliageVisible=false（平面模式「平面符号」开关）只隐藏造型体：命中代理、选中环、冲突标记照常，
// 植株仍可点选拖拽（three 的 Raycaster 与 r3f 事件都不过滤 visible，且代理在隐藏 group 之外）。
// plan：正交平面模式（GardenWorld 传 view === "top"），造型体不投阴影、足迹卡照常。

export function Planting({ state, template, plantsById, interactive, selection, conflictSpecimenIds, beginDrag, foliageVisible = true, plan = false }) {
  return (
    <group>
      {state.plants.map((plantSelection) => (
        <PlantCluster
          key={plantGroupId(plantSelection)}
          selection={plantSelection}
          template={template}
          profile={plantsById[plantSelection.plantId]}
          interactive={interactive}
          selected={isSelected(selection, "plant", plantGroupId(plantSelection))}
          selectedSpecimenIndex={isSelected(selection, "plant", plantGroupId(plantSelection)) ? selection.index : null}
          conflictSpecimenIds={conflictSpecimenIds}
          beginDrag={beginDrag}
          foliageVisible={foliageVisible}
          plan={plan}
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
  foliageVisible = true,
  plan = false
}) {
  const enabled = Boolean(selection.enabled) && selection.count > 0;
  const spacingM = profile?.spacingM;
  // 造型体的 specimens（含所站表面高度）：只在模板 / 株位（plantId、x、z、count、specimens）/ 间距变化时重算，
  // 换色 / 改 zoneId 不重算（resolveSpecimenPositions 只读这几个字段），PlantBodies 按引用记忆化部件实例
  const { plantId, x: centerXRaw, z: centerZRaw, count, specimens: rawSpecimens } = selection;
  const groupId = plantGroupId(selection);
  const placed = useMemo(() => {
    if (!enabled) return [];
    return resolveSpecimenPositions(template, { id: groupId, plantId, x: centerXRaw, z: centerZRaw, count, specimens: rawSpecimens }, spacingM).map((specimen) => ({
      id: specimen.id,
      x: specimen.x,
      z: specimen.z,
      y: surfaceYAt(template, specimen.x, specimen.z)
    }));
  }, [enabled, template, groupId, plantId, centerXRaw, centerZRaw, count, rawSpecimens, spacingM]);
  if (!enabled) return null;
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
      <group visible={foliageVisible}>
        <PlantBodies
          profile={profile}
          specimens={placed}
          color={selection.color}
          selectedIndex={selected ? selectedSpecimenIndex : null}
          foliageVisible={foliageVisible}
          plan={plan}
        />
      </group>
      {placed.map((specimen, index) => {
        const conflict = conflictSpecimenIds?.has?.(specimen.id);
        const y = specimen.y;
        const specimenSelected = selected && selectedSpecimenIndex === index;
        return (
          <group key={specimen.id}>
            {specimenSelected ? (
              <mesh position={[specimen.x, y + 0.04, specimen.z]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.28, 0.38, 32]} />
                <meshBasicMaterial color="#ffe16a" transparent opacity={0.86} />
              </mesh>
            ) : null}
            <SpecimenHitProxy
              x={specimen.x}
              y={y}
              z={specimen.z}
              radius={proxyRadius}
              height={proxyHeight}
              selected={specimenSelected}
              id={groupId}
              index={index}
              onPointerDown={
                interactive
                  ? (event) => {
                      const shift = Boolean(event.shiftKey ?? event.nativeEvent?.shiftKey);
                      const cluster = shift || wholeGroupSelected;
                      beginDrag(event, { kind: "plant", id: groupId, index, scope: cluster ? "cluster" : "single" });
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
