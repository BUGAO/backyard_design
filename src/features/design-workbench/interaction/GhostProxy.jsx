import { surfaceYAt } from "../geometry.js";
import { selectGhost, useInteraction } from "./interactionStore.js";

// 从库拖入时跟随指针的幽灵代理体（Canvas 内）：
//   植物 / 圆形禁植区 → 地面圆盘（+ 半透明圆柱表示株高）；结构 / 台地 / 床位 / 矩形禁植区 → 盒子。
// 材质是本组件自建的（不碰 foliage.js 的缓存材质），不挂任何事件 handler，r3f 不会对它做射线求交。
// 只订阅 interactionStore.ghost：每帧的 point 更新只重渲染这一个组件；point 为 null（指针不在
// 画布内 / 射线未命中地面）时不渲染。

const GHOST_COLOR = "#f3c64e";

function GhostMaterial() {
  return <meshBasicMaterial color={GHOST_COLOR} transparent opacity={0.35} depthWrite={false} />;
}

export function GhostProxy({ template }) {
  const ghost = useInteraction(selectGhost);
  if (!ghost?.point || !ghost.footprint) return null;
  const { footprint, point } = ghost;
  // 站在可站立表面上（床里是板面）：圆盘 / 盒底不会被种植床板遮住。
  const y = Math.max(Number.isFinite(point.y) ? point.y : 0, surfaceYAt(template, point.x, point.z));

  if (Number.isFinite(footprint.radius)) {
    const radius = Math.max(footprint.radius, 0.1);
    const height = footprint.height || 0;
    return (
      <group position={[point.x, y, point.z]}>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[radius, 40]} />
          <GhostMaterial />
        </mesh>
        {height > 0.05 ? (
          <mesh position={[0, height / 2, 0]}>
            <cylinderGeometry args={[radius * 0.6, radius * 0.6, height, 16]} />
            <GhostMaterial />
          </mesh>
        ) : null}
      </group>
    );
  }

  const height = Math.max(footprint.height || 0, 0.04);
  return (
    <mesh position={[point.x, y + height / 2, point.z]}>
      <boxGeometry args={[Math.max(footprint.width || 0.4, 0.1), height, Math.max(footprint.depth || 0.4, 0.1)]} />
      <GhostMaterial />
    </mesh>
  );
}
