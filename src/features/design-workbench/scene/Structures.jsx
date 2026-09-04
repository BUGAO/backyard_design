import { shadeColor as shade } from "../foliage.js";
import { structureBaseY } from "../geometry.js";
import { SelectionFootprint, isSelected } from "./markers.jsx";
import { FoliageCards } from "./plants/FoliageCards.jsx";

// —— 数据驱动硬景观 ——
// 挡土墙 / 台阶 / 围栏 / 平台 / 现有乔木，全部由 template.structures 参数生成。

export function Structures({ template, interactive, selection, beginDrag }) {
  return (
    <group>
      {(template?.structures || []).map((structure) => {
        const baseY = structureBaseY(template, structure);
        const rotation = [0, -((structure.rotationDeg || 0) * Math.PI) / 180, 0];
        const handler = interactive
          ? (event) => beginDrag(event, { kind: "structure", id: structure.id }, { kind: "structure", id: structure.id })
          : undefined;
        return (
          <group key={structure.id}>
            <group position={[structure.x, baseY, structure.z]} rotation={rotation}>
              <StructureBody structure={structure} onPointerDown={handler} />
            </group>
            {isSelected(selection, "structure", structure.id) ? (
              <SelectionFootprint
                x={structure.x}
                z={structure.z}
                width={structure.width}
                depth={structure.depth}
                y={baseY + 0.05}
              />
            ) : null}
          </group>
        );
      })}
    </group>
  );
}

function StructureBody({ structure, onPointerDown }) {
  switch (structure.kind) {
    case "retaining-wall":
      return <RetainingWall structure={structure} onPointerDown={onPointerDown} />;
    case "stairs":
      return <Stairs structure={structure} onPointerDown={onPointerDown} />;
    case "fence":
      return <Fence structure={structure} onPointerDown={onPointerDown} />;
    case "platform":
      return <Platform structure={structure} onPointerDown={onPointerDown} />;
    case "tree":
      return <ExistingTree structure={structure} onPointerDown={onPointerDown} />;
    default:
      return <Platform structure={structure} onPointerDown={onPointerDown} />;
  }
}

function RetainingWall({ structure, onPointerDown }) {
  const { width, depth, height } = structure;
  const color = structure.color || "#8d8f86";
  const capCount = Math.max(Math.round(width / 1.6), 1);
  const capWidth = width / capCount;
  return (
    <group onPointerDown={onPointerDown}>
      <mesh receiveShadow castShadow position={[0, height / 2, 0]}>
        <boxGeometry args={[width, height, depth]} />
        <meshStandardMaterial color={color} roughness={0.82} />
      </mesh>
      {Array.from({ length: capCount }, (_, index) => (
        <mesh key={index} position={[-width / 2 + capWidth * (index + 0.5), height + 0.02, 0]}>
          <boxGeometry args={[capWidth - 0.04, 0.04, depth + 0.06]} />
          <meshStandardMaterial color={index % 2 === 0 ? shade(color, 1.12) : shade(color, 0.85)} roughness={0.86} />
        </mesh>
      ))}
    </group>
  );
}

// 台阶：从南（+Z，低）向北（-Z，高）逐级爬升 height 米，实心块不悬空。
function Stairs({ structure, onPointerDown }) {
  const { width, depth, height } = structure;
  const steps = Math.max(structure.steps || 5, 2);
  const rise = height / steps;
  const run = depth / steps;
  const color = structure.color || "#bdb7a8";
  return (
    <group onPointerDown={onPointerDown}>
      {Array.from({ length: steps }, (_, index) => {
        const stepHeight = rise * (index + 1);
        return (
          <mesh
            key={index}
            castShadow
            receiveShadow
            position={[0, stepHeight / 2, depth / 2 - run * (index + 0.5)]}
          >
            <boxGeometry args={[width, stepHeight, run]} />
            <meshStandardMaterial color={index % 2 === 0 ? color : shade(color, 0.94)} roughness={0.86} />
          </mesh>
        );
      })}
    </group>
  );
}

function Fence({ structure, onPointerDown }) {
  const { width, height } = structure;
  const color = structure.color || "#a86d3e";
  const postCount = Math.max(Math.round(width / 1.15) + 1, 2);
  const posts = Array.from({ length: postCount }, (_, index) => -width / 2 + (width / (postCount - 1)) * index);
  return (
    <group onPointerDown={onPointerDown}>
      {posts.map((x, index) => (
        <mesh castShadow key={index} position={[x, height / 2, 0]}>
          <boxGeometry args={[0.12, height, 0.16]} />
          <meshStandardMaterial color={color} roughness={0.78} />
        </mesh>
      ))}
      {[height * 0.85, height * 0.42].map((y) => (
        <mesh castShadow key={y} position={[0, y, -0.05]}>
          <boxGeometry args={[width, 0.16, 0.12]} />
          <meshStandardMaterial color={shade(color, 1.18)} roughness={0.72} />
        </mesh>
      ))}
    </group>
  );
}

function Platform({ structure, onPointerDown }) {
  const { width, depth, height } = structure;
  return (
    <group onPointerDown={onPointerDown}>
      <mesh receiveShadow position={[0, Math.max(height, 0.04) / 2, 0]}>
        <boxGeometry args={[width, Math.max(height, 0.04), depth]} />
        <meshStandardMaterial color={structure.color || "#d7c7aa"} roughness={0.92} />
      </mesh>
    </group>
  );
}

// 场地既有乔木（如成年李子树）：树干 + 分枝 + 贴图树冠，尺寸由数据决定。
function ExistingTree({ structure, onPointerDown }) {
  const height = Math.max(structure.height || 2.5, 1.2);
  const canopy = Math.max(structure.width || 2.4, 1);
  const trunkHeight = height * 0.55;
  return (
    <group onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, trunkHeight / 2, 0]}>
        <cylinderGeometry args={[0.17, 0.24, trunkHeight, 10]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.9} />
      </mesh>
      <mesh castShadow position={[-0.45, trunkHeight * 0.8, 0.1]} rotation={[0, 0, 0.7]}>
        <cylinderGeometry args={[0.06, 0.1, trunkHeight * 0.55, 8]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.9} />
      </mesh>
      <mesh castShadow position={[0.5, trunkHeight * 0.82, -0.05]} rotation={[0, 0, -0.6]}>
        <cylinderGeometry args={[0.06, 0.1, trunkHeight * 0.58, 8]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.9} />
      </mesh>
      <FoliageCards color={structure.color || "#728c5a"} width={canopy} height={height * 0.62} y={height * 0.68} seed={0.4} cards={5} />
    </group>
  );
}
