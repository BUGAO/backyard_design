// 植物造型分派器：<PlantBodies profile specimens color selectedIndex foliageVisible plan />
// 一个物种组渲染一次：配方（recipes）→ 部件实例（parts.groupParts）→ 每个部件一个 InstancedMesh（InstancedCards）。
//   - specimens = [{ id, x, y, z }]：y 是植株所站表面的高度（Planting 用 surfaceYAt 算好传入）；
//   - color：组的选色，只染配方 colorTarget 指向的部件（花或叶），其余部件用配方颜色；
//   - selectedIndex：选中株整体提亮（配方集群与 glTF 集群都提亮）；
//   - foliageVisible=false 只隐藏叶 / 花 / 足迹卡，树干与茎照常——这只对直接渲染 PlantBodies 的场地既有乔木
//     （Structures.ExistingTree）生效；种植组的 Planting 把整个 PlantBodies 包在 visible={foliageVisible} 的 group 里，
//     平面符号模式下种植株整株隐藏（只剩平面符号），这是刻意的；
//   - plan：正交平面模式，不投阴影（灯光本来也不投），足迹卡只在这里创建 / 显示——环绕视角下它是一张穿过冠层的
//     水平深色卡（树冠中段一条黑带，阶段 2C 第 4 步截图复审发现），非平面模式连 canopy-top 贴图也不烘焙。
// 有 glTF 资产（PlantModel.hasPlantModel，清单 src/assets/plants/manifest.json）时在局部 Suspense 里渲染
// PlantModelCluster，配方集群做 fallback（模型加载完成后只剩模型，不叠影）。
// 配方带 skeleton（乔木骨架，清单里 role=skeleton 的条目）时 RecipeCluster 在局部 Suspense 里渲染 SkeletonCluster
// （树干 / 分枝用扫描件网格，叶 / 花卡落在扫描件叶位上；skeletonParts.js），程序化集群做 fallback，加载完成后只剩骨架版本。
// 造型体不挂任何指针事件；命中 / 拖拽仍由 Planting 的 SpecimenHitProxy 负责。

import { Suspense, useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";

import { getCardDepthMaterial, getCardMaterial, getSolidMaterial } from "../../foliage.js";
import { InstancedCards, SELECTED_SHADE, STEM_GEOMETRY, cardGeometry } from "./InstancedCards.jsx";
import { noopRaycast } from "./modelParts.js";
import { PlantModelCluster, hasPlantModel } from "./PlantModel.jsx";
import { buildTrunkGeometry, groupParts } from "./parts.js";
import { recipeFor, resolvePartStyle } from "./recipes/index.js";
import { skeletonParts } from "./skeletonParts.js";
import { registerPart } from "./stats.js";
import { resolveSkeleton, useSkeleton } from "./TreeSkeleton.jsx";
import { WindClock } from "./wind.js";

const FOLIAGE_PARTS = new Set(["leaf", "bloom", "disc"]);
// 花卡用三段弯曲几何（花瓣立体感），叶 / 足迹卡用平面
const CURVED_PARTS = new Set(["bloom"]);

// 树干几何按 (物种 × 尺寸) 键缓存：同组各株共用，拖拽每帧重算实例时不重建几何。
// 有界 LRU（结构缩放 / 自定义植物改尺寸每档都会烘一份新几何），超出时释放最久未用的那份。
export const TRUNK_GEOMETRY_LIMIT = 32;
const trunkGeometries = new Map();

export function trunkGeometryFor(part) {
  const key = String(part.key);
  const cached = trunkGeometries.get(key);
  if (cached) {
    trunkGeometries.delete(key);
    trunkGeometries.set(key, cached);
    return cached;
  }
  const geometry = buildTrunkGeometry(part.segments);
  trunkGeometries.set(key, geometry);
  while (trunkGeometries.size > TRUNK_GEOMETRY_LIMIT) {
    const [oldestKey, oldest] = trunkGeometries.entries().next().value;
    trunkGeometries.delete(oldestKey);
    oldest.dispose();
  }
  return geometry;
}

export function trunkGeometryCacheSize() {
  return trunkGeometries.size;
}

export function PlantBodies({ profile, specimens, color, selectedIndex = null, foliageVisible = true, plan = false }) {
  if (!Array.isArray(specimens) || specimens.length === 0) return null;
  const cluster = (
    <RecipeCluster profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} />
  );
  if (hasPlantModel(profile?.id)) {
    return (
      <Suspense fallback={cluster}>
        <PlantModelCluster profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} plan={plan} />
      </Suspense>
    );
  }
  return cluster;
}

export function RecipeCluster({ profile, specimens, color, selectedIndex = null, foliageVisible = true, plan = false }) {
  const recipe = useMemo(() => recipeFor(profile), [profile]);
  const skeleton = recipe.skeleton ? resolveSkeleton(recipe.skeleton) : null;
  const procedural = <ProceduralCluster recipe={recipe} profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} />;
  if (!skeleton) return procedural;
  return (
    <Suspense fallback={procedural}>
      <SkeletonCluster entry={skeleton} recipe={recipe} profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} />
    </Suspense>
  );
}

// 程序化体型（parts.groupParts）
function ProceduralCluster({ recipe, profile, specimens, color, selectedIndex, foliageVisible, plan }) {
  const group = useMemo(() => groupParts(recipe, profile, specimens), [recipe, profile, specimens]);
  return <ClusterParts group={group} recipe={recipe} profile={profile} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} name="plant-bodies" />;
}

// 骨架乔木（skeletonParts）：useSkeleton 挂起时由 RecipeCluster 的 Suspense 显示程序化集群
export function SkeletonCluster({ entry, recipe, profile, specimens, color, selectedIndex, foliageVisible, plan }) {
  const skeleton = useSkeleton(entry);
  const group = useMemo(() => skeletonParts(recipe, profile, specimens, skeleton), [recipe, profile, specimens, skeleton]);
  return <ClusterParts group={group} recipe={recipe} profile={profile} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} name="plant-skeleton" />;
}

function ClusterParts({ group, recipe, profile, color, selectedIndex, foliageVisible, plan, name }) {
  return (
    <group name={`${name}:${profile?.id || "plant"}`}>
      <WindClock />
      {group.parts.map((part) => (
        <PartMesh
          key={part.name}
          part={part}
          recipe={recipe}
          color={color}
          species={profile?.id}
          selectedIndex={selectedIndex}
          visible={part.name === "disc" ? plan && foliageVisible : foliageVisible || !FOLIAGE_PARTS.has(part.name)}
          plan={plan}
          center={group.center}
        />
      ))}
    </group>
  );
}

// 骨架树干 / 分枝：每株一个普通 Mesh 而不是 InstancedMesh——带贴图的实例化 StandardMaterial 会多编译一份 program
// （默认设计已有 19 个、预算 < 20），而带贴图的普通 StandardMaterial 与场地结构共用同一 program；乔木每个设计只有几株，
// 多出的 draw call 可忽略。几何 / 材质按骨架共享；选中株换成提亮一档的材质副本（贴图共享、同一 program）。
// 不挂指针事件、raycast 置空（命中走 SpecimenHitProxy）；登记进 stats 以便 window.__garden.stats() 计数。
function ModelPieces({ piece, instances, castShadow, visible, selectedSpecimen, name }) {
  return instances.map((item) => (
    <ModelPiece
      key={item.specimen}
      geometry={piece.geometry}
      material={selectedSpecimen != null && item.specimen === selectedSpecimen ? selectedMaterialFor(piece) : piece.material}
      item={item}
      castShadow={castShadow}
      visible={visible}
      name={name}
    />
  ));
}

function ModelPiece({ geometry, material, item, castShadow, visible, name }) {
  const mesh = useMemo(() => {
    const object = new THREE.Mesh(geometry, material);
    object.raycast = noopRaycast;
    object.receiveShadow = false;
    // stats.registerPart 按 count 累计实例数：普通 Mesh 记 1
    object.count = 1;
    return object;
  }, [geometry, material]);
  useEffect(() => registerPart(mesh), [mesh]);
  useLayoutEffect(() => {
    mesh.position.set(item.position[0], item.position[1], item.position[2]);
    mesh.rotation.set(item.rotation[0], item.rotation[1], item.rotation[2], "YXZ");
    mesh.scale.set(item.scale[0], item.scale[1], item.scale[2]);
    mesh.castShadow = castShadow;
    mesh.visible = visible;
    mesh.name = name;
  }, [mesh, item, castShadow, visible, name]);
  return <primitive object={mesh} />;
}

const selectedMaterials = new WeakMap();

function selectedMaterialFor(piece) {
  let material = selectedMaterials.get(piece);
  if (!material) {
    material = piece.material.clone();
    material.color.multiplyScalar(SELECTED_SHADE);
    selectedMaterials.set(piece, material);
  }
  return material;
}

function PartMesh({ part, recipe, color, species, selectedIndex, visible, plan, center }) {
  // 足迹卡只在平面模式存在：环绕视角不创建网格、不烘焙 canopy-top 贴图
  if (part.name === "disc" && !plan) return null;
  const style = resolvePartStyle(recipe, part.name, color);
  if (!style) return null;
  // 骨架网格（kind "model"）：model.parts 每个 (几何, 材质) 按株各一个普通 Mesh（几何 / 材质共享，不染色、不风摆）
  if (part.kind === "model") {
    return part.model.parts.map((piece) => (
      <ModelPieces key={piece.name} piece={piece} instances={part.instances} castShadow={!plan} visible={visible} selectedSpecimen={selectedIndex} name={`${species || "plant"}:${part.name}:${piece.name}`} />
    ));
  }
  let geometry;
  let material;
  let depthMaterial = null;
  if (part.kind === "card") {
    geometry = cardGeometry(style.anchor, CURVED_PARTS.has(part.name));
    material = getCardMaterial(style.painter, style.color, { species, wind: style.wind, bend: style.bend });
    depthMaterial = getCardDepthMaterial(style.painter, style.color, { species, wind: style.wind });
  } else if (part.kind === "stem") {
    geometry = STEM_GEOMETRY;
    material = getSolidMaterial(style.color, { roughness: style.roughness });
  } else {
    geometry = trunkGeometryFor(part);
    material = getSolidMaterial(style.color, { roughness: style.roughness });
  }
  return (
    <InstancedCards
      geometry={geometry}
      material={material}
      depthMaterial={depthMaterial}
      instances={part.instances}
      castShadow={!plan && part.name !== "disc"}
      visible={visible}
      selectedSpecimen={selectedIndex}
      center={center}
      lod={part.kind === "card" && part.name !== "disc" ? recipe.lod : null}
      name={`${species || "plant"}:${part.name}`}
    />
  );
}
