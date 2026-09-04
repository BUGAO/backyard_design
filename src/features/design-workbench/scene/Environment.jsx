import { Sky } from "@react-three/drei";

import { templateSize } from "../geometry.js";

// 场景环境：背景色、雾、天空与灯光。
export function Environment({ template }) {
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  return (
    <>
      <color attach="background" args={["#e8eef0"]} />
      <fog attach="fog" args={["#e8eef0", maxDistance * 0.55, maxDistance * 1.5]} />
      {/* 不用 drei SoftShadows：其 PCSS 着色器补丁在部分 GL 环境（软渲染）
          编译失败会导致所有标准材质整体消失，普通 PCF 阴影足够。 */}
      <Sky sunPosition={[2, 4, 2]} turbidity={4} rayleigh={1.3} mieCoefficient={0.02} />
      <ambientLight intensity={0.72} />
      <directionalLight castShadow position={[4.5, 8, 5]} intensity={2.4} shadow-mapSize={[2048, 2048]} />
    </>
  );
}
