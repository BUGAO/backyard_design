// glTF 模型接缝（C 线替换本文件）：PlantBodies 只在 hasPlantModel(profile.id) 为真时才在局部 Suspense 里渲染
// PlantModelCluster（fallback 为配方集群）。本桩：没有任何模型。
// 契约：hasPlantModel(speciesId) → boolean；preloadPlantModels(ids) → void；
//       <PlantModelCluster profile specimens color /> —— specimens = [{ id, x, y, z }]，模型不挂指针事件。

export function hasPlantModel() {
  return false;
}

export function preloadPlantModels() {}

export function PlantModelCluster() {
  return null;
}
