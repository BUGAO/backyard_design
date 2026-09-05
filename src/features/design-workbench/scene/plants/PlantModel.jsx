import { useGLTF } from "@react-three/drei";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { SELECTED_SHADE } from "./InstancedCards.jsx";
import { resolvePlantModel } from "./modelManifest.js";
import {
  assignVariants,
  collectModelParts,
  depthMaterialFor,
  instancePlacement,
  noopRaycast,
  tintedMaterial,
  writeInstances
} from "./modelParts.js";

// —— glTF 植物模型（可选资产管线，设计文档 03 §4 / 计划裁决 10）——
// 对外三件套：
//   hasPlantModel(speciesId)                 清单里有合法条目且 .glb 已打包 → true
//   preloadPlantModels(speciesIds)           预热 useGLTF 缓存（返回预热的 URL 列表；测试模式不发请求）
//   <PlantModelCluster profile specimens color selectedIndex plan />   一组同物种的全部植株：每个 (变体 × mesh part) 一个 InstancedMesh
// 约定：
//   - 只能放在局部 <Suspense fallback={<RecipeCluster/>}> 里（useGLTF 会挂起），整场不会因加载而消失；
//   - 解码：drei 内置 meshopt（three-stdlib 内联 wasm），不装 Draco（useDraco=false），无任何网络请求；
//   - 不挂任何指针事件，raycast 置空——命中永远走 SpecimenHitProxy；
//   - specimens: [{ id, x, z, y? }]，y 由调用方（Planting → surfaceYAt）给出，缺省 0；
//   - 染色：清单 tint 里标 "selection" 的材质用该组选色；材质按组克隆、卸载时 dispose，贴图共享不动；
//   - selectedIndex：选中株的 instanceColor 乘 SELECTED_SHADE（与配方集群同样提亮）；
//   - plan=true（正交平面模式）只关阴影，模型本身从上方仍是可见色块。

export { resolvePlantModel } from "./modelManifest.js";

export function hasPlantModel(speciesId) {
  return resolvePlantModel(speciesId) != null;
}

export function preloadPlantModels(speciesIds = []) {
  const urls = [];
  for (const id of speciesIds || []) {
    const entry = resolvePlantModel(id);
    if (!entry || urls.includes(entry.url)) continue;
    urls.push(entry.url);
    if (import.meta.env.MODE === "test") continue;
    try {
      useGLTF.preload(entry.url, false, true);
    } catch {
      // 预热失败不影响渲染：PlantModelCluster 自己还会走 useGLTF
    }
  }
  return urls;
}

export function PlantModelCluster({ profile, specimens = [], color, selectedIndex = null, plan = false }) {
  const entry = resolvePlantModel(profile?.id);
  if (!entry || specimens.length === 0) return null;
  return <LoadedModelCluster entry={entry} profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} plan={plan} />;
}

// 解析结果按 gltf 场景 × 清单条目缓存：同物种多组共用一份烘焙几何
const partsCache = new WeakMap();

function cachedVariants(scene, entry) {
  let byEntry = partsCache.get(scene);
  if (!byEntry) {
    byEntry = new Map();
    partsCache.set(scene, byEntry);
  }
  const key = JSON.stringify([entry.variants || null, entry.pivot, entry.fit, entry.yaw]);
  if (!byEntry.has(key)) byEntry.set(key, collectModelParts(scene, entry));
  return byEntry.get(key);
}

function LoadedModelCluster({ entry, profile, specimens, color, selectedIndex, plan }) {
  const gltf = useGLTF(entry.url, false, true);
  const variants = useMemo(() => cachedVariants(gltf.scene, entry), [gltf.scene, entry]);
  // 该组专属材质：按变体 / part 克隆一次（受 tint 与选色影响），卸载或换色时 dispose
  const materials = useMemo(
    () =>
      variants.map((variant) =>
        variant.parts.map((part) => {
          const material = tintedMaterial(part.sourceMaterial, entry, color, { materialName: part.materialName });
          return { material, depthMaterial: depthMaterialFor(material) };
        })
      ),
    [variants, entry, color]
  );
  useEffect(
    () => () => {
      materials.forEach((list) =>
        list.forEach(({ material, depthMaterial }) => {
          material.dispose();
          depthMaterial.dispose();
        })
      );
    },
    [materials]
  );
  const buckets = useMemo(() => assignVariants(specimens, variants.length), [specimens, variants.length]);
  const placements = useMemo(
    () => buckets.map((bucket) => bucket.map(({ specimen, index }) => instancePlacement(specimen, index, entry, profile, { selectedIndex, selectedShade: SELECTED_SHADE }))),
    [buckets, entry, profile, selectedIndex]
  );

  return (
    <group name={`plant-model:${entry.id}`}>
      {variants.map((variant, variantIndex) =>
        placements[variantIndex].length === 0
          ? null
          : variant.parts.map((part, partIndex) => (
              <ModelPart
                key={`${variant.name}:${part.name}:${partIndex}`}
                geometry={part.geometry}
                material={materials[variantIndex][partIndex].material}
                depthMaterial={materials[variantIndex][partIndex].depthMaterial}
                placements={placements[variantIndex]}
                castShadow={entry.castShadow && !plan}
                receiveShadow={entry.receiveShadow && !plan}
              />
            ))
      )}
    </group>
  );
}

// 一个 (变体, part) = 一个原生 InstancedMesh；株数 / 材质（换色）变化时 args 变化，r3f 会重建对象，
// 所以实例矩阵要在 geometry / material / count 任一变化后重写，不能只盯 placements。
function ModelPart({ geometry, material, depthMaterial, placements, castShadow, receiveShadow }) {
  const ref = useRef(null);
  const count = placements.length;
  useLayoutEffect(() => {
    if (ref.current) writeInstances(ref.current, placements);
  }, [placements, geometry, material, count]);
  return (
    <instancedMesh
      key={`n${count}`}
      ref={ref}
      args={[geometry, material, count]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={false}
      customDepthMaterial={depthMaterial}
      raycast={noopRaycast}
    />
  );
}
