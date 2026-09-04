import { OrbitControls, Sky } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { RotateCcw, ScanEye, ZoomIn } from "lucide-react";
import { Suspense, memo, useEffect, useMemo, useRef, useState } from "react";

import {
  getCardDepthMaterial,
  getCardMaterial,
  getFillMaterial,
  getPlaneGeometry,
  getSurfaceMaterial,
  luminanceOf as luminance,
  shadeColor as shade
} from "./foliage.js";
import {
  clampPlantPosition,
  groundYAt,
  plantCenter,
  resolveSpecimenPositions,
  structureBaseY,
  templateSize
} from "./geometry.js";

function cameraPresetsFor(template) {
  const { widthM, depthM } = templateSize(template);
  const size = Math.max(widthM, depthM, 8);
  return {
    orbit: { position: [size * 0.6, size * 0.5, size * 0.75], target: [0, 0.55, 0] },
    front: { position: [0, size * 0.27, size * 0.85], target: [0, 0.6, -size * 0.12] },
    // 俯视：几乎正上方（z 微偏使屏幕上方=北），高度足以容纳整个花园
    top: { position: [0, size * 1.25, 0.02], target: [0, 0, 0] }
  };
}

// 指针交互：按在什么上面就拖什么 —— 空白处拖拽旋转视角，滚轮缩放，任何
// 模式下相机都不锁定。editTarget 决定"什么能被点选"：
//   "plants" 种植模式：只有植物可选可拖（单株直接拖，Shift+拖整组）；
//   "build"  建造模式：只有结构/床位/禁植区/台地可选可拖，植物不拦截点击。
// selection: { kind: "plant"|"area"|"exclusion"|"structure"|"terrace", id, index? }
export function GardenScene({
  state,
  template,
  plantsById = {},
  editTarget = "plants",
  selection,
  onSelect = () => {},
  conflictSpecimenIds,
  onMovePlant,
  onMoveTemplateItem,
  captureRef
}) {
  const [view, setView] = useState("orbit");
  const [dragging, setDragging] = useState(null);
  const cameraPresets = useMemo(() => cameraPresetsFor(template), [template]);
  const signature = useMemo(() => {
    const plantsPart = state.plants.map((plant) => {
      const [x, z] = plantCenter(plant);
      const specimens = resolveSpecimenPositions(template, plant).map((specimen) => `${specimen.id}:${specimen.x}:${specimen.z}`).join(",");
      return `${plant.plantId}:${plant.color}:${plant.count}:${plant.enabled}:${x}:${z}:${specimens}|${plant.plantId}:${x}:${z}`;
    }).join("|");
    const structuresPart = (template?.structures || []).map((structure) =>
      `${structure.id}:${structure.kind}:${structure.x}:${structure.z}:${structure.width}:${structure.depth}:${structure.height}`
    ).join("|");
    const areasPart = [...(template?.plantableAreas || []), ...(template?.exclusionAreas || [])].map((area) =>
      `${area.id}:${area.x}:${area.z}:${area.width || area.radius || 0}:${area.depth || 0}`
    ).join("|");
    return `${plantsPart}§${structuresPart}§${areasPart}`;
  }, [state, template]);

  return (
    <section
      className="scene-panel"
      aria-label="交互式 3D 花园场景"
      data-scene-signature={signature}
      data-dragging={dragging ? "true" : "false"}
    >
      {import.meta.env.MODE === "test" ? (
        <div className="scene-test-canvas" role="img" aria-label="3D 场景测试渲染器" />
      ) : (
        <Canvas
          shadows
          camera={{ position: cameraPresets[view].position, fov: 45 }}
          dpr={[1, 2]}
          gl={{ preserveDrawingBuffer: true }}
          onCreated={({ gl }) => {
            if (captureRef) {
              captureRef.current = () => gl.domElement.toDataURL("image/png");
            }
          }}
          onPointerMissed={() => onSelect(null)}
        >
          <Suspense fallback={null}>
            <GardenWorld
              state={state}
              template={template}
              plantsById={plantsById}
              editTarget={editTarget}
              view={view}
              cameraPresets={cameraPresets}
              selection={selection}
              onSelect={onSelect}
              conflictSpecimenIds={conflictSpecimenIds}
              dragging={dragging}
              setDragging={setDragging}
              onMovePlant={onMovePlant}
              onMoveTemplateItem={onMoveTemplateItem}
            />
          </Suspense>
        </Canvas>
      )}
      <div className="scene-view-toolbar" aria-label="3D 视角控制">
        <button type="button" className={view === "orbit" ? "active" : ""} onClick={() => setView("orbit")} aria-label="环绕视角">
          <ScanEye size={15} /> 环绕
        </button>
        <button type="button" className={view === "front" ? "active" : ""} onClick={() => setView("front")} aria-label="正面视角">
          <ZoomIn size={15} /> 正面
        </button>
        <button type="button" className={view === "top" ? "active" : ""} onClick={() => setView("top")} aria-label="俯视视角">
          <ZoomIn size={15} /> 俯视
        </button>
        <button type="button" onClick={() => setView("orbit")} aria-label="重置视角">
          <RotateCcw size={15} />
        </button>
      </div>
    </section>
  );
}

function GardenWorld({
  state,
  template,
  plantsById,
  editTarget,
  view,
  cameraPresets,
  selection,
  onSelect,
  conflictSpecimenIds,
  dragging,
  setDragging,
  onMovePlant,
  onMoveTemplateItem
}) {
  const controls = useRef(null);
  const preset = cameraPresets[view];
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;

  // 指针在对象上按下 → 选中并开始拖拽；OrbitControls 在拖拽期间暂停，
  // 松开立即恢复 —— 视角与编辑不再互斥。
  function beginDrag(event, drag, sel) {
    event.stopPropagation();
    onSelect(sel);
    setDragging(drag);
  }

  function endDrag() {
    setDragging(null);
  }

  useEffect(() => {
    if (!dragging) return undefined;
    window.addEventListener("pointerup", endDrag);
    return () => window.removeEventListener("pointerup", endDrag);
  }, [dragging]);

  return (
    <>
      <color attach="background" args={["#e8eef0"]} />
      <fog attach="fog" args={["#e8eef0", maxDistance * 0.55, maxDistance * 1.5]} />
      {/* 不用 drei SoftShadows：其 PCSS 着色器补丁在部分 GL 环境（软渲染）
          编译失败会导致所有标准材质整体消失，普通 PCF 阴影足够。 */}
      <Sky sunPosition={[2, 4, 2]} turbidity={4} rayleigh={1.3} mieCoefficient={0.02} />
      <ambientLight intensity={0.72} />
      <directionalLight castShadow position={[4.5, 8, 5]} intensity={2.4} shadow-mapSize={[2048, 2048]} />
      <Terrain template={template} interactive={editTarget === "build"} selection={selection} beginDrag={beginDrag} onSelect={onSelect} />
      <Structures template={template} interactive={editTarget === "build"} selection={selection} beginDrag={beginDrag} />
      <Planting
        state={state}
        template={template}
        plantsById={plantsById}
        interactive={editTarget === "plants"}
        selection={selection}
        conflictSpecimenIds={conflictSpecimenIds}
        beginDrag={beginDrag}
      />
      {dragging ? (
        <DragPlane
          template={template}
          state={state}
          dragging={dragging}
          endDrag={endDrag}
          onMovePlant={onMovePlant}
          onMoveTemplateItem={onMoveTemplateItem}
        />
      ) : null}
      <CameraPreset preset={preset} controls={controls} />
      <OrbitControls
        ref={controls}
        target={preset.target}
        minDistance={3}
        maxDistance={maxDistance}
        maxPolarAngle={Math.PI * 0.49}
        enabled={!dragging}
        enableDamping
        makeDefault
      />
    </>
  );
}

// 拖拽期间铺在被拖对象地面高度上的隐形接收面：把指针位置换算成场景坐标。
function DragPlane({ template, state, dragging, endDrag, onMovePlant, onMoveTemplateItem }) {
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

function findTemplateItem(template, kind, id) {
  if (!template) return null;
  if (kind === "terrace") return (template.terraces || []).find((item) => item.id === id);
  if (kind === "structure") return (template.structures || []).find((item) => item.id === id);
  if (kind === "area") return (template.plantableAreas || []).find((item) => item.id === id);
  if (kind === "exclusion") return (template.exclusionAreas || []).find((item) => item.id === id);
  return null;
}

function CameraPreset({ preset, controls }) {
  const { camera } = useThree();

  useEffect(() => {
    camera.position.set(...preset.position);
    camera.lookAt(...preset.target);
    if (controls.current) {
      controls.current.target.set(...preset.target);
      controls.current.update();
    }
  }, [camera, controls, preset]);

  return null;
}

// —— 数据驱动地形 ——
// 草坪底座 + 台地（terraces）+ 种植床/禁植区（plantable/exclusionAreas），
// 全部来自模板数据，全部可点选可拖拽。

function Terrain({ template, interactive, selection, beginDrag, onSelect }) {
  const { widthM, depthM } = templateSize(template);
  return (
    <group>
      <mesh
        receiveShadow
        position={[0, -0.04, 0]}
        onPointerDown={(event) => {
          event.stopPropagation();
          onSelect(null);
        }}
      >
        <boxGeometry args={[widthM + 0.6, 0.08, depthM + 0.6]} />
        <meshStandardMaterial color="#91aa68" roughness={0.94} />
      </mesh>
      {(template?.terraces || []).map((terrace) => (
        <group key={terrace.id}>
          <mesh
            receiveShadow
            castShadow
            position={[terrace.x, Math.max(terrace.elevation, 0.02) / 2 - 0.02, terrace.z]}
            onPointerDown={interactive ? (event) => beginDrag(event, { kind: "terrace", id: terrace.id }, { kind: "terrace", id: terrace.id }) : undefined}
          >
            <boxGeometry args={[terrace.width, Math.max(terrace.elevation, 0.02) + 0.02, terrace.depth]} />
            <meshStandardMaterial color="#d2c09c" roughness={0.98} />
          </mesh>
          <mesh receiveShadow position={[terrace.x, terrace.elevation + 0.005, terrace.z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[Math.max(terrace.width - 0.1, 0.1), Math.max(terrace.depth - 0.1, 0.1)]} />
            <meshStandardMaterial color="#a3b578" roughness={0.95} />
          </mesh>
          {isSelected(selection, "terrace", terrace.id) ? (
            <SelectionFootprint x={terrace.x} z={terrace.z} width={terrace.width} depth={terrace.depth} y={terrace.elevation + 0.03} />
          ) : null}
        </group>
      ))}
      {(template?.plantableAreas || []).map((area) => {
        const y = groundYAt(template, area.x, area.z);
        return (
          <group key={area.id}>
            <mesh
              receiveShadow
              castShadow
              position={[area.x, y + 0.045, area.z]}
              onPointerDown={interactive ? (event) => beginDrag(event, { kind: "area", id: area.id }, { kind: "area", id: area.id }) : undefined}
            >
              {area.shape === "circle" ? (
                <cylinderGeometry args={[area.radius, area.radius, 0.09, 32]} />
              ) : (
                <boxGeometry args={[area.width, 0.09, area.depth]} />
              )}
              <meshStandardMaterial color="#8a6f4d" roughness={0.98} />
            </mesh>
            {isSelected(selection, "area", area.id) ? (
              <SelectionFootprint x={area.x} z={area.z} width={area.width || area.radius * 2} depth={area.depth || area.radius * 2} y={y + 0.1} />
            ) : null}
          </group>
        );
      })}
      {(template?.exclusionAreas || []).map((area) => {
        const y = groundYAt(template, area.x, area.z);
        return (
          <group key={area.id}>
            <mesh
              position={[area.x, y + 0.065, area.z]}
              rotation={[-Math.PI / 2, 0, 0]}
              onPointerDown={interactive ? (event) => beginDrag(event, { kind: "exclusion", id: area.id }, { kind: "exclusion", id: area.id }) : undefined}
            >
              {area.shape === "circle" ? (
                <circleGeometry args={[area.radius, 48]} />
              ) : (
                <planeGeometry args={[area.width, area.depth]} />
              )}
              <meshBasicMaterial color="#cf6c5a" transparent opacity={0.3} depthWrite={false} />
            </mesh>
            {isSelected(selection, "exclusion", area.id) ? (
              <SelectionFootprint x={area.x} z={area.z} width={area.width || area.radius * 2} depth={area.depth || area.radius * 2} y={y + 0.12} />
            ) : null}
          </group>
        );
      })}
    </group>
  );
}

function isSelected(selection, kind, id) {
  return selection && selection.kind === kind && selection.id === id;
}

// 选中态：对象足迹四周的金色描边框。
function SelectionFootprint({ x, z, width, depth, y }) {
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
          <meshBasicMaterial color="#f3c64e" transparent opacity={0.9} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

// —— 数据驱动硬景观 ——
// 挡土墙 / 台阶 / 围栏 / 平台 / 现有乔木，全部由 template.structures 参数生成。

function Structures({ template, interactive, selection, beginDrag }) {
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

// —— 种植渲染 ——

function Planting({ state, template, plantsById, interactive, selection, conflictSpecimenIds, beginDrag }) {
  return (
    <group>
      {state.plants.map((plantSelection) => (
        <PlantCluster
          key={plantSelection.plantId}
          selection={plantSelection}
          template={template}
          profile={plantsById[plantSelection.plantId]}
          interactive={interactive}
          selected={isSelected(selection, "plant", plantSelection.plantId)}
          selectedSpecimenIndex={isSelected(selection, "plant", plantSelection.plantId) ? selection.index : null}
          conflictSpecimenIds={conflictSpecimenIds}
          beginDrag={beginDrag}
        />
      ))}
    </group>
  );
}

// React.memo：拖拽时只有被移动的植物组重渲染，其余组跳过
const PlantCluster = memo(function PlantCluster({
  selection,
  template,
  profile,
  interactive,
  selected,
  selectedSpecimenIndex,
  conflictSpecimenIds,
  beginDrag
}) {
  if (!selection.enabled || selection.count <= 0) return null;
  const positions = resolveSpecimenPositions(template, selection, profile?.spacingM);
  const [centerX, centerZ] = plantCenter(selection);

  return (
    <group>
      {selected ? (
        <mesh position={[centerX, groundYAt(template, centerX, centerZ) + 0.03, centerZ]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.72, 0.86, 48]} />
          <meshBasicMaterial color="#f3c64e" transparent opacity={0.78} />
        </mesh>
      ) : null}
      {positions.map((specimen, index) => {
        const conflict = conflictSpecimenIds?.has?.(specimen.id);
        return (
          <group key={specimen.id}>
            <GardenPlant
              profile={profile}
              color={selection.color}
              position={[specimen.x, groundYAt(template, specimen.x, specimen.z), specimen.z]}
              index={index}
              selected={selected && selectedSpecimenIndex === index}
              onPointerDown={interactive ? (event) => {
                const cluster = event.nativeEvent?.shiftKey;
                beginDrag(
                  event,
                  { kind: "plant", id: selection.plantId, index, scope: cluster ? "cluster" : "single" },
                  { kind: "plant", id: selection.plantId, index }
                );
              } : undefined}
            />
            {conflict ? (
              <ConflictMarker
                x={specimen.x}
                z={specimen.z}
                y={groundYAt(template, specimen.x, specimen.z) + Math.max(profile?.matureHeightM || 0.5, 0.4) + 0.35}
              />
            ) : null}
          </group>
        );
      })}
    </group>
  );
});

// 规则冲突标记：悬在植株上方的红色菱形。
function ConflictMarker({ x, y, z }) {
  return (
    <mesh position={[x, y, z]}>
      <octahedronGeometry args={[0.13]} />
      <meshBasicMaterial color="#d64f3f" />
    </mesh>
  );
}

// —— 程序化植物造型 ——
// GardenPlant dispatches on profile.form (falling back to type) so each
// species renders a recognisable silhouette. `index` seeds deterministic
// per-specimen variation (rotation / scale jitter) for a natural look.

const FOLIAGE = { light: "#6b9455", mid: "#4f7344", deep: "#3c5c36", stem: "#54763f" };

function jitter(index, spread = 0.14) {
  return 1 - spread / 2 + ((index * 37) % 100) / 100 * spread;
}

// 贴图植被卡：交叉的 alpha 裁剪面片（游戏植被技术），纹理/材质/几何
// 均来自 foliage.js 的全局缓存，同种同色植物共享 GPU 资源。
function FoliageCards({ kind = "leaf", color, width, height, y, seed = 0, cards = 3, horizontal = true }) {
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

function GardenPlant({ profile, color, position, index, selected, onPointerDown }) {
  const marker = selected ? (
    <mesh position={[position[0], position[1] + 0.04, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.28, 0.38, 32]} />
      <meshBasicMaterial color="#ffe16a" transparent opacity={0.86} />
    </mesh>
  ) : null;
  const type = profile?.type || "perennial";
  const height = Math.max(profile?.matureHeightM || 0.5, 0.15);
  const spread = Math.max(profile?.matureSpreadM || 0.5, 0.15);
  const form = profile?.form || "";
  const rotation = [0, (index * 1.7) % (Math.PI * 2), 0];
  const scale = jitter(index);
  const shared = { color, height, spread, index, onPointerDown };

  let body;
  if (type === "tree") {
    body = <StylisedTree {...shared} evergreen={profile?.evergreen} />;
  } else if (type === "climber") {
    body = <Climber {...shared} />;
  } else if (form === "blade" || type === "grass") {
    body = <GrassClump {...shared} />;
  } else if (form === "spike") {
    body = <SpikeFlower {...shared} />;
  } else if (form === "daisy") {
    body = <DaisyFlower {...shared} />;
  } else if (form === "globe") {
    body = type === "shrub" ? <GlobeShrub {...shared} /> : <GlobeFlower {...shared} tall={type === "bulb"} />;
  } else if (form === "cup") {
    body = <CupFlower {...shared} clusterSize={type === "bulb" ? 3 : 2} />;
  } else if (form === "plume") {
    body = <PlumeFlower {...shared} />;
  } else if (form === "rosette") {
    body = <RosetteLeaf {...shared} />;
  } else if (form === "fan") {
    body = <FanLeaf {...shared} />;
  } else if (form === "mound" || type === "groundcover") {
    body = <MoundPlant {...shared} flat={type === "groundcover"} />;
  } else if (form === "dome") {
    body = <DomeShrub {...shared} />;
  } else if (type === "shrub" && profile?.evergreen) {
    body = <EvergreenCone {...shared} />;
  } else if (type === "bulb") {
    body = <CupFlower {...shared} clusterSize={3} />;
  } else if (type === "shrub") {
    body = <FloweringShrub {...shared} />;
  } else {
    body = <PerennialClump {...shared} />;
  }

  return (
    <>
      {marker}
      <group position={position} rotation={rotation} scale={scale}>
        {body}
      </group>
    </>
  );
}

// 乔木：锥形收分树干 + 分枝 + 贴图树冠（内核球撑体积，叶卡出剪影）
function StylisedTree({ color, height, spread, evergreen, index, onPointerDown }) {
  const trunkHeight = height * 0.42;
  const crownWidth = Math.max(spread * 0.95, 0.8);
  const crownHeight = Math.max(height * 0.62, 0.6) * (evergreen ? 1.1 : 1);
  const crownY = trunkHeight + crownHeight * 0.42;
  return (
    <group onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, trunkHeight / 2, 0]}>
        <cylinderGeometry args={[0.06, 0.13, trunkHeight, 10]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.92} />
      </mesh>
      {[[0.35, 0.5], [-0.4, 0.62]].map(([lean, at], branchIndex) => (
        <mesh castShadow key={branchIndex} position={[lean * 0.35, trunkHeight * (at + 0.25), 0]} rotation={[0, 0, -lean]}>
          <cylinderGeometry args={[0.03, 0.05, trunkHeight * 0.6, 7]} />
          <meshStandardMaterial color="#5b3a26" roughness={0.92} />
        </mesh>
      ))}
      <FoliageCards color={color} width={crownWidth} height={crownHeight} y={crownY} seed={index * 0.9} cards={4} />
    </group>
  );
}

// 开花灌木：贴图枝叶 + 表面散布花球
function FloweringShrub({ color, height, spread, index, onPointerDown }) {
  const bodyHeight = Math.min(height * 0.55, 0.9);
  const bodyRadius = Math.max(spread * 0.4, 0.3);
  const blooms = bloomRing(bodyRadius * 0.72, 7, index);
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={bodyRadius * 2.2} height={bodyHeight * 1.5} y={bodyHeight * 0.72} seed={index} cards={4} />
      {blooms.map(([x, z, s], bloomIndex) => (
        <RoseBloom key={bloomIndex} color={color} position={[x, bodyHeight * (0.95 + (bloomIndex % 3) * 0.09), z]} scale={s} seed={bloomIndex + index} />
      ))}
    </group>
  );
}

// 球花灌木（绣球/木绣球）：贴图枝叶 + 大型球状花序
function GlobeShrub({ color, height, spread, index, onPointerDown }) {
  const bodyHeight = Math.min(height * 0.5, 0.8);
  const bodyRadius = Math.max(spread * 0.4, 0.3);
  const blooms = bloomRing(bodyRadius * 0.6, 5, index);
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={bodyRadius * 2.1} height={bodyHeight * 1.4} y={bodyHeight * 0.65} seed={index} cards={4} />
      {blooms.map(([x, z, s], bloomIndex) => (
        <group key={bloomIndex} position={[x, bodyHeight * 1.02 + s * 0.05, z]}>
          <FloretBall color={color} radius={s * 0.24} seed={bloomIndex + index} />
        </group>
      ))}
    </group>
  );
}

// 修剪型常绿球（黄杨/山茶/杜鹃）：叶面填充的致密扁球 + 少量花点
function DomeShrub({ color, height, spread, index, onPointerDown }) {
  const domeRadius = Math.max(spread * 0.42, 0.25);
  const domeHeight = Math.min(height * 0.85, domeRadius * 2.1);
  const isFoliageColor = luminance(color) < 0.32;
  const blooms = isFoliageColor ? [] : bloomRing(domeRadius * 0.66, 6, index);
  return (
    <group onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, domeHeight * 0.48, 0]} scale={[1, domeHeight / (domeRadius * 2), 1]} material={getFillMaterial(isFoliageColor ? color : FOLIAGE.deep)}>
        <sphereGeometry args={[domeRadius, 20, 14]} />
      </mesh>
      {blooms.map(([x, z, s], bloomIndex) => (
        <RoseBloom key={bloomIndex} color={color} position={[x, domeHeight * (0.62 + (bloomIndex % 3) * 0.14), z]} scale={s * 0.62} seed={bloomIndex + index} />
      ))}
    </group>
  );
}

// 塔形常绿（松柏类背景）：层叠枝层贴图卡
function EvergreenCone({ color, height, index, onPointerDown }) {
  const coneHeight = Math.max(Math.min(height, 2.2), 0.8) * 0.95;
  const coneWidth = coneHeight * 0.62;
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards kind="conifer" color={color} width={coneWidth} height={coneHeight} y={coneHeight / 2} seed={index * 0.5} cards={3} horizontal={false} />
    </group>
  );
}

// 穗状花序（鼠尾草/薰衣草/飞燕草）：叶丛 + 垂直花穗
function SpikeFlower({ color, height, index, onPointerDown }) {
  const spikeHeight = Math.max(height * 0.85, 0.3);
  const spikes = [[0, 0, 0], [0.09, 0.12, -0.85], [-0.1, -0.08, 0.9], [0.13, -0.11, 0.5], [-0.14, 0.09, -0.5]];
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={0.42} height={spikeHeight * 0.5} y={spikeHeight * 0.22} seed={index} cards={2} horizontal={false} />
      {spikes.map(([x, z, tilt], spikeIndex) => {
        const h = spikeHeight * (0.8 + (spikeIndex % 3) * 0.12);
        return (
          <group key={spikeIndex} position={[x, 0, z]} rotation={[tilt * 0.12, 0, tilt * 0.1]}>
            <mesh castShadow position={[0, h * 0.45, 0]}>
              <cylinderGeometry args={[0.011, 0.017, h * 0.9, 5]} />
              <meshStandardMaterial color={FOLIAGE.stem} roughness={0.9} />
            </mesh>
            <mesh castShadow position={[0, h * 0.82, 0]}>
              <cylinderGeometry args={[0.028, 0.052, h * 0.42, 7]} />
              <meshStandardMaterial color={color} roughness={0.66} />
            </mesh>
            <mesh castShadow position={[0, h * 1.04, 0]}>
              <coneGeometry args={[0.028, h * 0.14, 7]} />
              <meshStandardMaterial color={shade(color, 1.15)} roughness={0.66} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// 菊形花（松果菊/金光菊/大滨菊）：花茎 + 扁平花盘 + 花心
function DaisyFlower({ color, height, index, onPointerDown }) {
  const stemHeight = Math.max(height * 0.8, 0.25);
  const heads = [[0, 0, 1], [0.13, -0.09, 0.85], [-0.12, 0.11, 0.9], [0.05, 0.15, 0.75]];
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={0.4} height={stemHeight * 0.45} y={stemHeight * 0.2} seed={index} cards={2} horizontal={false} />
      {heads.map(([x, z, s], headIndex) => {
        const h = stemHeight * (0.75 + (headIndex % 3) * 0.14);
        return (
          <group key={headIndex} position={[x, 0, z]}>
            <mesh castShadow position={[0, h * 0.5, 0]}>
              <cylinderGeometry args={[0.011, 0.016, h, 5]} />
              <meshStandardMaterial color={FOLIAGE.stem} roughness={0.9} />
            </mesh>
            <mesh
              castShadow
              geometry={getPlaneGeometry()}
              material={getCardMaterial("petal", color)}
              customDepthMaterial={getCardDepthMaterial("petal", color)}
              position={[0, h, 0]}
              rotation={[-Math.PI / 2 + 0.35, 0, headIndex]}
              scale={[0.2 * s, 0.2 * s, 1]}
            />
          </group>
        );
      })}
    </group>
  );
}

// 球形花（大花葱/芍药/福禄考）：花茎顶端的圆球花序
function GlobeFlower({ color, height, tall, index, onPointerDown }) {
  const stemHeight = Math.max(height * (tall ? 0.9 : 0.7), 0.25);
  const heads = tall ? [[0, 0, 1], [0.1, -0.08, 0.8], [-0.11, 0.09, 0.9]] : [[0, 0, 1], [0.14, -0.1, 0.8], [-0.13, 0.1, 0.85], [0.03, 0.16, 0.7]];
  const headRadius = tall ? 0.085 : 0.075;
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={0.44} height={stemHeight * 0.5} y={stemHeight * 0.22} seed={index} cards={2} horizontal={false} />
      {heads.map(([x, z, s], headIndex) => {
        const h = stemHeight * (0.8 + (headIndex % 3) * 0.12);
        return (
          <group key={headIndex} position={[x, 0, z]}>
            <mesh castShadow position={[0, h * 0.5, 0]}>
              <cylinderGeometry args={[0.012, 0.018, h, 5]} />
              <meshStandardMaterial color={FOLIAGE.stem} roughness={0.9} />
            </mesh>
            <group position={[0, h + headRadius * s * 0.7, 0]} scale={s}>
              <FloretBall color={color} radius={headRadius} seed={headIndex + index} florets={12} />
            </group>
          </group>
        );
      })}
    </group>
  );
}

// 杯形花（郁金香/百合/萱草）：花茎 + 郁金香蛋形或喇叭形花冠
function CupFlower({ color, height, clusterSize = 3, index, onPointerDown }) {
  const stemHeight = Math.max(height * 0.75, 0.22);
  const heads = [[0, 0], [0.11, -0.08], [-0.1, 0.1]].slice(0, clusterSize);
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards kind="sword" color={FOLIAGE.light} width={0.3} height={stemHeight * 0.55} y={stemHeight * 0.26} seed={index} cards={2} horizontal={false} />
      {heads.map(([x, z], headIndex) => {
        const h = stemHeight * (0.85 + (headIndex % 2) * 0.12);
        return (
          <group key={headIndex} position={[x, 0, z]}>
            <mesh castShadow position={[0, h * 0.5, 0]}>
              <cylinderGeometry args={[0.012, 0.017, h, 5]} />
              <meshStandardMaterial color={FOLIAGE.stem} roughness={0.9} />
            </mesh>
            <mesh castShadow position={[0, h + 0.05, 0]} scale={[1, 1.4, 1]} rotation={[0, headIndex * 1.1, 0]} material={getSurfaceMaterial("cuppetal", color)}>
              <cylinderGeometry args={[0.055, 0.026, 0.09, 12]} />
            </mesh>
            <mesh position={[0, h + 0.115, 0]} rotation={[0, headIndex * 1.1, 0]}>
              <coneGeometry args={[0.052, 0.028, 6, 1, true]} />
              <meshStandardMaterial color={shade(color, 0.8)} roughness={0.58} side={2} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// 羽状花序（落新妇）：柔软直立的羽状圆锥
function PlumeFlower({ color, height, index, onPointerDown }) {
  const plumeHeight = Math.max(height * 0.8, 0.3);
  const plumes = [[0, 0, 0], [0.1, 0.1, 0.5], [-0.11, -0.07, -0.5], [0.04, -0.13, 0.9]];
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.deep} width={0.42} height={plumeHeight * 0.5} y={plumeHeight * 0.24} seed={index} cards={2} horizontal={false} />
      {plumes.map(([x, z, tilt], plumeIndex) => {
        const h = plumeHeight * (0.85 + (plumeIndex % 2) * 0.15);
        return (
          <group key={plumeIndex} position={[x, 0, z]} rotation={[tilt * 0.16, 0, tilt * 0.12]}>
            <mesh castShadow position={[0, h * 0.66, 0]} scale={[1, 1, 0.55]}>
              <coneGeometry args={[0.055, h * 0.75, 8]} />
              <meshStandardMaterial color={color} roughness={0.75} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// 叶丛（玉簪/矾根/蕨类）：放射排列的阔叶贴图卡，颜色即叶色
function RosetteLeaf({ color, height, spread, index, onPointerDown }) {
  const leafLength = Math.max(spread * 0.55, 0.22);
  const leafHeight = Math.max(height * 0.75, 0.18);
  const material = getCardMaterial("broadleaf", color);
  const depthMaterial = getCardDepthMaterial("broadleaf", color);
  const geometry = getPlaneGeometry();
  const leaves = Array.from({ length: 10 }, (_, leafIndex) => leafIndex);
  return (
    <group onPointerDown={onPointerDown}>
      {leaves.map((leafIndex) => {
        const angle = (leafIndex / leaves.length) * Math.PI * 2 + index;
        const droop = 0.7 + (leafIndex % 3) * 0.18;
        return (
          <group key={leafIndex} rotation={[0, -angle, 0]}>
            <mesh
              castShadow
              geometry={geometry}
              material={material}
              customDepthMaterial={depthMaterial}
              position={[leafLength * 0.3, leafHeight * 0.5, 0]}
              rotation={[0, 0.35, -droop]}
              scale={[leafLength * 0.55, leafLength * 1.05, 1]}
            />
          </group>
        );
      })}
    </group>
  );
}

// 剑叶（鸢尾）：剑形叶贴图扇 + 顶端花朵
function FanLeaf({ color, height, index, onPointerDown }) {
  const bladeHeight = Math.max(height * 0.9, 0.32);
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards kind="sword" color={FOLIAGE.mid} width={bladeHeight * 0.6} height={bladeHeight} y={bladeHeight / 2} seed={index * 0.6} cards={2} horizontal={false} />
      {[[-0.06, 0.9], [0.07, 1.0]].map(([x, at], bloomIndex) => (
        <mesh castShadow key={bloomIndex} position={[x, bladeHeight * at, 0.02]} scale={[1, 1.25, 1]}>
          <sphereGeometry args={[0.05, 10, 8]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

// 垫状（石竹/百里香/地被）：低矮绿垫 + 表面花点
function MoundPlant({ color, height, spread, flat, index, onPointerDown }) {
  const moundRadius = Math.max(spread * 0.45, 0.16);
  const moundHeight = flat ? 0.06 : Math.max(height * 0.55, 0.08);
  const blooms = bloomRing(moundRadius * 0.62, 8, index);
  return (
    <group onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, moundHeight * 0.5, 0]} scale={[1, moundHeight / moundRadius, 1]} material={getFillMaterial(FOLIAGE.mid)}>
        <sphereGeometry args={[moundRadius, 14, 10]} />
      </mesh>
      {blooms.map(([x, z, s], bloomIndex) => (
        <mesh castShadow key={bloomIndex} position={[x, moundHeight * (0.9 + (bloomIndex % 2) * 0.16), z]} scale={s * 0.045}>
          <sphereGeometry args={[1, 8, 7]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

// 观赏草：交叉草叶贴图卡 + 直立草穗
function GrassClump({ color, height, index, onPointerDown }) {
  const bladeHeight = Math.max(height * 0.9, 0.32);
  const clumpWidth = bladeHeight * 0.9;
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards kind="grass" color={color} width={clumpWidth} height={bladeHeight} y={bladeHeight / 2} seed={index * 0.7} cards={3} horizontal={false} />
      {[[-0.04, 0.15], [0.05, -0.1], [0, 0.03]].map(([x, z], plumeIndex) => (
        <group key={plumeIndex} position={[x, 0, z]} rotation={[z * 0.8, 0, x * 1.6]}>
          <mesh castShadow position={[0, bladeHeight * 1.02, 0]}>
            <cylinderGeometry args={[0.008, 0.011, bladeHeight * 0.5, 4]} />
            <meshStandardMaterial color={shade(color, 1.1)} roughness={0.85} />
          </mesh>
          <mesh castShadow position={[0, bladeHeight * 1.3, 0]} scale={[1, 1, 0.65]}>
            <coneGeometry args={[0.03, bladeHeight * 0.24, 6]} />
            <meshStandardMaterial color={shade(color, 1.3)} roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// 宿根兜底：小型开花丛
function PerennialClump({ color, height, index, onPointerDown }) {
  const clumpHeight = Math.min(Math.max(height * 0.55, 0.15), 0.5);
  const flowers = [[0, 0], [0.12, 0.06], [-0.12, 0.03], [0.04, -0.12], [-0.04, 0.13]];
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards color={FOLIAGE.mid} width={0.55} height={clumpHeight * 1.5} y={clumpHeight * 0.7} seed={index} cards={2} horizontal={false} />
      {flowers.map(([x, z], flowerIndex) => (
        <mesh castShadow key={flowerIndex} position={[x, clumpHeight + flowerIndex * 0.014, z]} scale={0.1}>
          <sphereGeometry args={[1, 10, 8]} />
          <meshStandardMaterial color={color} roughness={0.68} />
        </mesh>
      ))}
    </group>
  );
}

// 藤本：方尖碑花架 + 攀附枝叶 + 花朵
function Climber({ color, height, index, onPointerDown }) {
  const frameHeight = Math.min(Math.max(height * 0.7, 0.9), 2.2);
  const legOffset = 0.2;
  const legs = [[-legOffset, -legOffset], [legOffset, -legOffset], [-legOffset, legOffset], [legOffset, legOffset]];
  const blooms = bloomRing(0.24, 6, index);
  return (
    <group onPointerDown={onPointerDown}>
      {legs.map(([x, z], legIndex) => (
        <mesh castShadow key={legIndex} position={[x * 0.6, frameHeight / 2, z * 0.6]} rotation={[z * 0.16, 0, -x * 0.16]}>
          <boxGeometry args={[0.04, frameHeight, 0.04]} />
          <meshStandardMaterial color="#8a6f4d" roughness={0.85} />
        </mesh>
      ))}
      <mesh castShadow position={[0, frameHeight + 0.03, 0]}>
        <sphereGeometry args={[0.05, 8, 7]} />
        <meshStandardMaterial color="#8a6f4d" roughness={0.85} />
      </mesh>
      {[0.35, 0.65].map((at) => (
        <mesh key={at} position={[0, frameHeight * at, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[legOffset * (1.15 - at * 0.4), 0.014, 6, 16]} />
          <meshStandardMaterial color="#8a6f4d" roughness={0.85} />
        </mesh>
      ))}
      <FoliageCards color={FOLIAGE.mid} width={0.62} height={frameHeight * 0.9} y={frameHeight * 0.5} seed={index} cards={3} horizontal={false} />
      {blooms.map(([x, z, s], bloomIndex) => (
        <mesh
          castShadow
          key={bloomIndex}
          geometry={getPlaneGeometry()}
          material={getCardMaterial("petal", color)}
          customDepthMaterial={getCardDepthMaterial("petal", color)}
          position={[x * 1.3, frameHeight * (0.4 + (bloomIndex % 4) * 0.16), z * 1.3]}
          rotation={[0, Math.atan2(x, z), 0]}
          scale={[s * 0.16, s * 0.16, 1]}
        />
      ))}
    </group>
  );
}

// 月季花瓣圈定义：外圈大而展开，内圈小而收拢（参照真实月季的开放形态）
const ROSE_RINGS = [
  { count: 7, radius: 0.34, tilt: 1.05, petal: 0.62, y: 0.0 },
  { count: 5, radius: 0.18, tilt: 0.62, petal: 0.52, y: 0.1 },
  { count: 4, radius: 0.07, tilt: 0.26, petal: 0.4, y: 0.2 }
];

// 重瓣花朵：三圈立体花瓣由外向内收拢 + 卷心（月季/山茶等）
function RoseBloom({ color, position, scale, seed = 0 }) {
  const geometry = getPlaneGeometry();
  const material = getCardMaterial("rosepetal", color);
  const depthMaterial = getCardDepthMaterial("rosepetal", color);
  return (
    <group position={position} scale={scale * 0.3} rotation={[(seed % 3) * 0.14 - 0.1, seed * 1.3, (seed % 2) * 0.12]}>
      {ROSE_RINGS.map((ring, ringIndex) =>
        Array.from({ length: ring.count }, (_, petalIndex) => {
          const angle = (petalIndex / ring.count) * Math.PI * 2 + ringIndex * 0.7 + seed * 0.5;
          return (
            <group key={`${ringIndex}-${petalIndex}`} rotation={[0, -angle, 0]}>
              <group position={[ring.radius, ring.y, 0]} rotation={[0, 0, -ring.tilt]}>
                <mesh
                  castShadow
                  geometry={geometry}
                  material={material}
                  customDepthMaterial={depthMaterial}
                  position={[0, ring.petal * 0.42, 0]}
                  rotation={[0, Math.PI / 2, 0]}
                  scale={[ring.petal * 0.85, ring.petal, 1]}
                />
              </group>
            </group>
          );
        })
      )}
      {/* 花心卷苞：立体花瓣的收拢中心 */}
      <mesh castShadow position={[0, 0.18, 0]} scale={[0.11, 0.17, 0.11]}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color={shade(color, 0.72)} roughness={0.6} />
      </mesh>
    </group>
  );
}

// 小花球方位（斐波那契均匀分布在球面上半部），模块级共享
const FLORET_DIRECTIONS = Array.from({ length: 22 }, (_, i) => {
  const y = 0.05 + (i / 21) * 0.9;
  const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
  const angle = i * 2.39996;
  const direction = { x: Math.cos(angle) * ringRadius, y, z: Math.sin(angle) * ringRadius };
  return {
    position: direction,
    rotation: [-Math.asin(direction.y), Math.atan2(direction.x, direction.z), 0, "YXZ"]
  };
});

// 小花攒聚的花球（绣球/木绣球/大花葱等）：小花卡贴附球面朝外 + 内衬球补隙
function FloretBall({ color, radius, seed = 0, florets = FLORET_DIRECTIONS.length }) {
  const geometry = getPlaneGeometry();
  const material = getCardMaterial("floretcard", color);
  const depthMaterial = getCardDepthMaterial("floretcard", color);
  return (
    <group rotation={[seed * 0.5, seed * 1.1, 0]}>
      <mesh castShadow scale={radius * 0.8} material={getSurfaceMaterial("floret", color)}>
        <sphereGeometry args={[1, 12, 10]} />
      </mesh>
      {FLORET_DIRECTIONS.slice(0, florets).map(({ position, rotation }, floretIndex) => (
        <mesh
          key={floretIndex}
          geometry={geometry}
          material={material}
          customDepthMaterial={depthMaterial}
          position={[position.x * radius * 0.92, position.y * radius * 0.92, position.z * radius * 0.92]}
          rotation={rotation}
          scale={[radius * (0.62 + (floretIndex % 3) * 0.1), radius * (0.62 + (floretIndex % 3) * 0.1), 1]}
        />
      ))}
    </group>
  );
}

// 在半径 radius 的圆环上生成 count 个 [x, z, scale]，由 seed 决定相位
function bloomRing(radius, count, seed = 0) {
  return Array.from({ length: count }, (_, ringIndex) => {
    const angle = (ringIndex / count) * Math.PI * 2 + seed * 0.8;
    const wobble = 0.75 + ((ringIndex * 53 + seed * 17) % 100) / 100 * 0.4;
    return [Math.cos(angle) * radius * wobble, Math.sin(angle) * radius * wobble, 0.8 + ((ringIndex * 31 + seed * 7) % 100) / 100 * 0.45];
  });
}
