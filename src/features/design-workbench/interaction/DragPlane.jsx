import { clampPlantPosition, findTemplateItem, groundYAt, plantCenter, templateSize } from "../geometry.js";

// 拖拽期间铺在被拖对象地面高度上的隐形接收面：把指针位置换算成场景坐标。
export function DragPlane({ template, state, dragging, endDrag, onMovePlant, onMoveTemplateItem }) {
  const { widthM, depthM } = templateSize(template);

  function planeY() {
    if (dragging.kind === "plant") {
      const plant = state.plants.find((candidate) => candidate.plantId === dragging.id);
      if (!plant) return 0;
      const [, z] = plantCenter(plant);
      return groundYAt(template, plantCenter(plant)[0], z);
    }
    if (dragging.kind === "terrace") return 0;
    const item = findTemplateItem(template, dragging.kind, dragging.id);
    return item ? groundYAt(template, item.x, item.z) : 0;
  }

  function handleMove(event) {
    const point = event.point;
    if (dragging.kind === "plant") {
      const next = clampPlantPosition(template, point.x, point.z);
      if (dragging.scope === "cluster") {
        onMovePlant?.(dragging.id, next.x, next.z, { moveSpecimens: true });
      } else {
        onMovePlant?.(dragging.id, next.x, next.z, { specimenIndex: dragging.index });
      }
      return;
    }
    const x = Math.round(point.x * 20) / 20;
    const z = Math.round(point.z * 20) / 20;
    onMoveTemplateItem?.(dragging.kind, dragging.id, x, z);
  }

  return (
    <mesh
      position={[0, planeY() + 0.01, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      onPointerMove={handleMove}
      onPointerUp={endDrag}
    >
      <planeGeometry args={[widthM * 3, depthM * 3]} />
      <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
    </mesh>
  );
}
