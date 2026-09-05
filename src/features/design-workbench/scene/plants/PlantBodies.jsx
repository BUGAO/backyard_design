// 植物造型分派器：<PlantBodies profile specimens color selectedIndex foliageVisible plan />
// 一个物种组渲染一次：配方（recipes）→ 部件实例（parts.groupParts）→ 每个部件一个 InstancedMesh（InstancedCards）。
//   - specimens = [{ id, x, y, z }]：y 是植株所站表面的高度（Planting 用 surfaceYAt 算好传入）；
//   - color：组的选色，只染配方 colorTarget 指向的部件（花或叶），其余部件用配方颜色；
//   - selectedIndex：选中株整体提亮；foliageVisible=false 只隐藏叶 / 花 / 足迹卡，树干与茎照常（平面符号模式）；
//   - plan：正交平面模式，不投阴影（灯光本来也不投），足迹卡只在这里显示——环绕视角下它是一张穿过冠层的水平深色卡
//     （树冠中段一条黑带，阶段 2C 第 4 步截图复审发现），所以非平面模式一律隐藏。
// 有 glTF 资产（PlantModel.hasPlantModel，清单 src/assets/plants/manifest.json）时在局部 Suspense 里渲染
// PlantModelCluster，配方集群做 fallback（模型加载完成后只剩模型，不叠影）。
// 造型体不挂任何指针事件；命中 / 拖拽仍由 Planting 的 SpecimenHitProxy 负责。

import { Suspense, useMemo } from "react";

import { getCardDepthMaterial, getCardMaterial, getSolidMaterial } from "../../foliage.js";
import { InstancedCards, STEM_GEOMETRY, cardGeometry } from "./InstancedCards.jsx";
import { PlantModelCluster, hasPlantModel } from "./PlantModel.jsx";
import { buildTrunkGeometry, groupParts } from "./parts.js";
import { recipeFor, resolvePartStyle } from "./recipes/index.js";
import { WindClock } from "./wind.js";

const FOLIAGE_PARTS = new Set(["leaf", "bloom", "disc"]);
// 花卡用三段弯曲几何（花瓣立体感），叶 / 足迹卡用平面
const CURVED_PARTS = new Set(["bloom"]);

const trunkGeometries = new Map();

// 树干几何按 (物种 × 尺寸) 键缓存：同组各株共用，拖拽每帧重算实例时不重建几何
export function trunkGeometryFor(part) {
  const key = String(part.key);
  if (!trunkGeometries.has(key)) trunkGeometries.set(key, buildTrunkGeometry(part.segments));
  return trunkGeometries.get(key);
}

export function PlantBodies({ profile, specimens, color, selectedIndex = null, foliageVisible = true, plan = false }) {
  if (!Array.isArray(specimens) || specimens.length === 0) return null;
  const cluster = (
    <RecipeCluster profile={profile} specimens={specimens} color={color} selectedIndex={selectedIndex} foliageVisible={foliageVisible} plan={plan} />
  );
  if (hasPlantModel(profile?.id)) {
    return (
      <Suspense fallback={cluster}>
        <PlantModelCluster profile={profile} specimens={specimens} color={color} plan={plan} />
      </Suspense>
    );
  }
  return cluster;
}

export function RecipeCluster({ profile, specimens, color, selectedIndex = null, foliageVisible = true, plan = false }) {
  const recipe = useMemo(() => recipeFor(profile), [profile]);
  const group = useMemo(() => groupParts(recipe, profile, specimens), [recipe, profile, specimens]);
  return (
    <group name={`plant-bodies:${profile?.id || "plant"}`}>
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

function PartMesh({ part, recipe, color, species, selectedIndex, visible, plan, center }) {
  const style = resolvePartStyle(recipe, part.name, color);
  if (!style) return null;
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
