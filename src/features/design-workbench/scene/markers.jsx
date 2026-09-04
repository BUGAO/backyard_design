// 场景标记：选中判断、选中足迹描边、规则冲突标记。

export function isSelected(selection, kind, id) {
  return selection && selection.kind === kind && selection.id === id;
}

// 选中态：对象足迹四周的金色描边框（悬停态复用同一形状，换成白色）。
export function SelectionFootprint({ x, z, width, depth, y, color = "#f3c64e", opacity = 0.9 }) {
  const w = Math.max(width, 0.4) + 0.24;
  const d = Math.max(depth, 0.4) + 0.24;
  const bar = 0.07;
  return (
    <group position={[x, y, z]}>
      {[
        [0, -d / 2, w, bar],
        [0, d / 2, w, bar],
        [-w / 2, 0, bar, d],
        [w / 2, 0, bar, d]
      ].map(([px, pz, sw, sd], index) => (
        <mesh key={index} position={[px, 0, pz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[sw, sd]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

// 规则冲突标记：悬在植株上方的红色菱形。
export function ConflictMarker({ x, y, z }) {
  return (
    <mesh position={[x, y, z]}>
      <octahedronGeometry args={[0.13]} />
      <meshBasicMaterial color="#d64f3f" />
    </mesh>
  );
}
