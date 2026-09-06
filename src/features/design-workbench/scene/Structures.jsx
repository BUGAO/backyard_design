import { useMemo } from "react";

import { shadeColor as shade } from "../foliage.js";
import { structureBaseY } from "../geometry.js";
import { HoverFootprint, useHoverable } from "../interaction/HitProxy.jsx";
import { selectionSetOf } from "../store/selectionSet.js";
import { SelectionFootprint, isInSelectionSet } from "./markers.jsx";
import { PlantBodies } from "./plants/PlantBodies.jsx";

// —— 数据驱动硬景观 ——
// 挡土墙 / 台阶 / 围栏 / 平台 / 现有乔木，全部由 template.structures 参数生成。
// 指针事件挂在每个结构的定位 group 上（结构整体就是合理的命中体），
// 建造模式下悬停显示白色足迹、光标 grab，按下交给交互层 beginDrag(event, target)。
// foliageVisible=false（平面模式「平面符号」开关，与 Planting 同一开关）只隐藏现有乔木的树冠：树干 / 分枝、
// 命中体与足迹照常。

// plan（正交平面模式）只透传给现有乔木的 PlantBodies：足迹卡只在平面模式显示。
// selectionSet（多选，F4）：选择集 [selection, ...extra]，集合里的每个结构都画金色足迹；缺省由 selection 单项构成。

export function Structures({ template, interactive, selection, selectionSet, beginDrag, foliageVisible = true, plan = false }) {
  const set = selectionSet || selectionSetOf(selection, []);
  return (
    <group>
      {(template?.structures || []).map((structure) => (
        <StructureItem
          key={structure.id}
          structure={structure}
          baseY={structureBaseY(template, structure)}
          interactive={interactive}
          selected={isInSelectionSet(set, "structure", structure.id)}
          beginDrag={beginDrag}
          foliageVisible={foliageVisible}
          plan={plan}
        />
      ))}
    </group>
  );
}

function StructureItem({ structure, baseY, interactive, selected, beginDrag, foliageVisible = true, plan = false }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "structure", id: structure.id });
  const rotation = [0, -((structure.rotationDeg || 0) * Math.PI) / 180, 0];
  const footprint = { x: structure.x, z: structure.z, width: structure.width, depth: structure.depth, y: baseY + 0.05 };
  return (
    <group>
      <group
        position={[structure.x, baseY, structure.z]}
        rotation={rotation}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "structure", id: structure.id }) : undefined}
        {...bind}
      >
        <StructureBody structure={structure} foliageVisible={foliageVisible} plan={plan} />
      </group>
      {selected ? <SelectionFootprint {...footprint} /> : hovered ? <HoverFootprint {...footprint} /> : null}
    </group>
  );
}

function StructureBody({ structure, foliageVisible = true, plan = false }) {
  switch (structure.kind) {
    case "retaining-wall":
      return <RetainingWall structure={structure} />;
    case "stairs":
      return <Stairs structure={structure} />;
    case "fence":
      return <Fence structure={structure} />;
    case "platform":
      return <Platform structure={structure} />;
    case "tree":
      return <ExistingTree structure={structure} foliageVisible={foliageVisible} plan={plan} />;
    default:
      return <Platform structure={structure} />;
  }
}

function RetainingWall({ structure }) {
  const { width, depth, height } = structure;
  const color = structure.color || "#8d8f86";
  const capCount = Math.max(Math.round(width / 1.6), 1);
  const capWidth = width / capCount;
  return (
    <group>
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
function Stairs({ structure }) {
  const { width, depth, height } = structure;
  const steps = Math.max(structure.steps || 5, 2);
  const rise = height / steps;
  const run = depth / steps;
  const color = structure.color || "#bdb7a8";
  return (
    <group>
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

function Fence({ structure }) {
  const { width, height } = structure;
  const color = structure.color || "#a86d3e";
  const postCount = Math.max(Math.round(width / 1.15) + 1, 2);
  const posts = Array.from({ length: postCount }, (_, index) => -width / 2 + (width / (postCount - 1)) * index);
  return (
    <group>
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

function Platform({ structure }) {
  const { width, depth, height } = structure;
  return (
    <group>
      <mesh receiveShadow position={[0, Math.max(height, 0.04) / 2, 0]}>
        <boxGeometry args={[width, Math.max(height, 0.04), depth]} />
        <meshStandardMaterial color={structure.color || "#d7c7aa"} roughness={0.92} />
      </mesh>
    </group>
  );
}

// 场地既有乔木（如成年李子树）：走植物配方 tree-round（合并分枝树干 + 实例化叶卡 + 足迹卡），尺寸由数据决定；
// 「平面符号」下 PlantBodies 只隐藏树冠与足迹卡（树干留着）。造型体不挂指针事件，命中仍是外层定位 group。
export const EXISTING_TREE_COLOR = "#728c5a";

export function existingTreeProfile(structure) {
  return {
    id: "existing-tree",
    type: "tree",
    form: "round",
    matureHeightM: Math.max(structure.height || 2.5, 1.2),
    matureSpreadM: Math.max(structure.width || 2.4, 1)
  };
}

function ExistingTree({ structure, foliageVisible = true, plan = false }) {
  const height = Math.max(structure.height || 2.5, 1.2);
  const canopy = Math.max(structure.width || 2.4, 1);
  const profile = useMemo(() => existingTreeProfile({ height, width: canopy }), [height, canopy]);
  const specimens = useMemo(() => [{ id: structure.id, x: 0, y: 0, z: 0 }], [structure.id]);
  return <PlantBodies profile={profile} specimens={specimens} color={structure.color || EXISTING_TREE_COLOR} foliageVisible={foliageVisible} plan={plan} />;
}
