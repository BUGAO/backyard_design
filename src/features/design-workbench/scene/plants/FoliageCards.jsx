import { getCardDepthMaterial, getCardMaterial, getPlaneGeometry } from "../../foliage.js";

// 贴图植被卡：交叉的 alpha 裁剪面片（游戏植被技术），纹理/材质/几何
// 均来自 foliage.js 的全局缓存，同种同色植物共享 GPU 资源。
export function FoliageCards({ kind = "leaf", color, width, height, y, seed = 0, cards = 3, horizontal = true }) {
  const material = getCardMaterial(kind, color);
  const depthMaterial = getCardDepthMaterial(kind, color);
  const geometry = getPlaneGeometry();
  return (
    <group position={[0, y, 0]}>
      {Array.from({ length: cards }, (_, cardIndex) => (
        <mesh
          castShadow
          key={cardIndex}
          geometry={geometry}
          material={material}
          customDepthMaterial={depthMaterial}
          rotation={[0, (cardIndex / cards) * Math.PI + seed, 0]}
          scale={[width, height, 1]}
        />
      ))}
      {horizontal ? (
        <mesh
          geometry={geometry}
          material={material}
          customDepthMaterial={depthMaterial}
          rotation={[-Math.PI / 2, 0, seed]}
          position={[0, height * 0.22, 0]}
          scale={[width * 0.92, width * 0.92, 1]}
        />
      ) : null}
    </group>
  );
}
