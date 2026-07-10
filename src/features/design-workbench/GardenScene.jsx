import { OrbitControls, Sky, SoftShadows } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Lock, Move, RotateCcw, ScanEye, Unlock, ZoomIn } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

export const SCENE_LEVELS = {
  lowerGroundY: 0,
  retainingWallCenterY: 0.39,
  retainingWallHeight: 0.78,
  retainingWallTopY: 0.78,
  upperGroundY: 0.82
};

const upperPlantKinds = new Set(["hydrangea", "rose", "peony", "evergreen"]);
const plantNames = {
  hydrangea: "Hydrangea",
  rose: "Shrub rose",
  peony: "Peony",
  evergreen: "Evergreen structure",
  perennial: "Perennial matrix",
  grass: "Ornamental grass"
};

export function plantGroundY(kind) {
  return upperPlantKinds.has(kind) ? SCENE_LEVELS.upperGroundY : SCENE_LEVELS.lowerGroundY;
}

const cameraPresets = {
  orbit: { position: [7.5, 6.2, 9.5], target: [0, 0.55, 0] },
  front: { position: [0, 3.3, 10.5], target: [0, 0.7, -1.2] },
  top: { position: [0.05, 10.5, 0.05], target: [0, 0, 0] }
};

const layout = {
  hydrangea: { center: [-1.05, -1.8], offsets: [[-0.85, 0.4], [0, 0], [2.1, 0], [2.9, 0.45], [0.5, -0.55], [1.6, -0.55]] },
  rose: { center: [-3.35, -0.45], offsets: [[-0.85, 0], [0, -0.4], [0.8, -0.1], [5.9, -0.1], [6.7, -0.4], [7.55, 0], [-1.35, 0.8], [8.05, 0.8]] },
  peony: { center: [1.55, -0.25], offsets: [[-3.8, 0.3], [-3.1, 0], [-2.5, 0.37], [-0.6, 0.37], [0, 0], [0.7, 0.3]] },
  evergreen: { center: [4.0, -3.55], offsets: [[-9.2, 0.2], [-8, 0], [-6.7, 0.1], [-1.3, 0.1], [0, 0], [1.2, 0.2], [-9.3, 1.3], [1.3, 1.3]] },
  perennial: { center: [-1.25, 1.15], offsets: [[-3.75, -0.2], [-2.85, -0.05], [-1.95, -0.25], [-1, 0], [3.5, 0], [4.45, -0.25], [5.35, -0.05], [6.25, -0.2], [0, 0.1], [2.5, 0.1]] },
  grass: { center: [0.75, 3.3], offsets: [[-6, -0.6], [-4.8, -0.15], [-3.55, -0.3], [2.05, -0.3], [3.3, -0.15], [4.5, -0.6], [0, 0], [0, 0]] }
};

export function withDefaultPlantPositions(state) {
  return {
    ...state,
    plants: state.plants.map((plant) => {
      const [x, z] = plantCenter(plant);
      return { ...plant, x, z, specimens: normalizePlantSpecimens({ ...plant, x, z }, plant.count) };
    })
  };
}

export function GardenScene({ state, template, focusPlantId, onMovePlant }) {
  const [view, setView] = useState("orbit");
  const [editMode, setEditMode] = useState(false);
  const [editScope, setEditScope] = useState("cluster");
  const [selectedPlantId, setSelectedPlantId] = useState("rose");
  const [selectedSpecimenIndex, setSelectedSpecimenIndex] = useState(0);
  const [draggingPlantId, setDraggingPlantId] = useState("");
  const [draggingSpecimen, setDraggingSpecimen] = useState(null);
  const signature = useMemo(
    () => state.plants.map((plant) => {
      const [x, z] = plantCenter(plant);
      const specimens = resolveSpecimenPositions(plant).map((specimen) => `${specimen.id}:${specimen.x}:${specimen.z}`).join(",");
      return `${plant.plantId}:${plant.color}:${plant.count}:${plant.enabled}:${x}:${z}:${specimens}|${plant.plantId}:${x}:${z}`;
    }).join("|"),
    [state]
  );
  const selectedPlant = state.plants.find((plant) => plant.plantId === selectedPlantId) || state.plants[0];
  const selectedSpecimens = selectedPlant ? resolveSpecimenPositions(selectedPlant) : [];
  const selectedSpecimen = selectedSpecimens[Math.min(selectedSpecimenIndex, Math.max(selectedSpecimens.length - 1, 0))];

  useEffect(() => {
    if (focusPlantId && state.plants.some((plant) => plant.plantId === focusPlantId)) {
      selectPlant(focusPlantId);
    }
  }, [focusPlantId, state.plants]);

  function moveSelected(dx, dz) {
    if (!selectedPlant || !onMovePlant) return;
    const [x, z] = plantCenter(selectedPlant);
    const next = clampPlantPosition(selectedPlant.plantId, x + dx, z + dz);
    onMovePlant(selectedPlant.plantId, next.x, next.z, { moveSpecimens: true });
  }

  function moveSelectedSpecimen(dx, dz) {
    if (!selectedPlant || !selectedSpecimen || !onMovePlant) return;
    const next = clampPlantPosition(selectedPlant.plantId, selectedSpecimen.x + dx, selectedSpecimen.z + dz);
    onMovePlant(selectedPlant.plantId, next.x, next.z, { specimenIndex: selectedSpecimenIndex });
  }

  function selectPlant(plantId) {
    setSelectedPlantId(plantId);
    setSelectedSpecimenIndex(0);
  }

  return (
    <section
      className="scene-panel"
      aria-label="Interactive 3D garden scene"
      data-scene-signature={signature}
      data-edit-mode={editMode ? "true" : "false"}
	  data-constraint-overlay={editMode ? "visible" : "hidden"}
    >
      <div className="scene-toolbar">
        <div>
          <h2>Interactive 3D Garden</h2>
          <p>{editMode ? "Edit mode locks this camera angle so dragging moves the selected planting group." : "Drag to orbit, scroll to zoom, and use the camera presets to inspect the planting design."}</p>
        </div>
        <div className="scene-actions" aria-label="3D camera controls">
          <button type="button" className={view === "orbit" ? "active" : ""} onClick={() => setView("orbit")} aria-label="Orbit view" disabled={editMode}>
            <ScanEye size={16} /> Orbit
          </button>
          <button type="button" className={view === "front" ? "active" : ""} onClick={() => setView("front")} aria-label="Front view" disabled={editMode}>
            <ZoomIn size={16} /> Front
          </button>
          <button type="button" className={view === "top" ? "active" : ""} onClick={() => setView("top")} aria-label="Top view" disabled={editMode}>
            <ZoomIn size={16} /> Top
          </button>
          <button type="button" onClick={() => setView("orbit")} aria-label="Reset camera" disabled={editMode}>
            <RotateCcw size={16} /> Reset
          </button>
          <button
            type="button"
            className={editMode ? "active" : ""}
            onClick={() => {
              setDraggingPlantId("");
              setDraggingSpecimen(null);
              setEditMode((current) => !current);
            }}
            aria-label={editMode ? "Finish editing planting positions" : "Edit planting positions"}
          >
            {editMode ? <Lock size={16} /> : <Unlock size={16} />}
            {editMode ? "Done" : "Edit"}
          </button>
        </div>
      </div>
      {editMode ? (
        <div className="scene-edit-strip" aria-label="3D plant movement controls">
          <div className="scene-edit-mode" aria-label="Plant edit scope">
            <button type="button" className={editScope === "cluster" ? "selected" : ""} onClick={() => setEditScope("cluster")} aria-label="Cluster mode">
              Cluster
            </button>
            <button type="button" className={editScope === "single" ? "selected" : ""} onClick={() => setEditScope("single")} aria-label="Single plant mode">
              Single plant
            </button>
          </div>
          <div className="scene-selectors">
            {state.plants.map((plant) => (
              <button
                type="button"
                key={plant.plantId}
                className={selectedPlantId === plant.plantId ? "selected" : ""}
                onClick={() => selectPlant(plant.plantId)}
                aria-label={`Select ${plantNames[plant.plantId] || plant.plantId}`}
              >
                {plantNames[plant.plantId] || plant.plantId}
              </button>
            ))}
          </div>
          {editScope === "single" ? (
            <div className="scene-specimens" aria-label="Single plant selectors">
              {selectedSpecimens.map((specimen, index) => (
                <button
                  type="button"
                  key={specimen.id}
                  className={selectedSpecimenIndex === index ? "selected" : ""}
                  onClick={() => setSelectedSpecimenIndex(index)}
                  aria-label={`Select ${plantNames[selectedPlantId] || selectedPlantId} plant ${index + 1}`}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          ) : null}
          {editScope === "cluster" ? (
            <div className="scene-nudge" aria-label="Selected plant movement">
              <span><Move size={15} /> {plantNames[selectedPlantId] || selectedPlantId}</span>
              <button type="button" onClick={() => moveSelected(0, -0.35)} aria-label="Move selected north">North</button>
              <button type="button" onClick={() => moveSelected(0, 0.35)} aria-label="Move selected south">South</button>
              <button type="button" onClick={() => moveSelected(-0.35, 0)} aria-label="Move selected west">West</button>
              <button type="button" onClick={() => moveSelected(0.35, 0)} aria-label="Move selected east">East</button>
            </div>
          ) : (
            <div className="scene-nudge" aria-label="Selected single plant movement">
              <span><Move size={15} /> Plant {selectedSpecimenIndex + 1}</span>
              <button type="button" onClick={() => moveSelectedSpecimen(0, -0.2)} aria-label="Move selected plant north">North</button>
              <button type="button" onClick={() => moveSelectedSpecimen(0, 0.2)} aria-label="Move selected plant south">South</button>
              <button type="button" onClick={() => moveSelectedSpecimen(-0.2, 0)} aria-label="Move selected plant west">West</button>
              <button type="button" onClick={() => moveSelectedSpecimen(0.2, 0)} aria-label="Move selected plant east">East</button>
            </div>
          )}
        </div>
      ) : null}
      <div className="scene-canvas-wrap">
        {import.meta.env.MODE === "test" ? (
          <div className="scene-test-canvas" role="img" aria-label="3D scene test renderer" />
        ) : (
          <Canvas shadows camera={{ position: cameraPresets[view].position, fov: 45 }} dpr={[1, 2]}>
            <Suspense fallback={null}>
              <GardenWorld
                state={state}
				template={template}
				focusPlantId={focusPlantId}
                view={view}
                editMode={editMode}
                editScope={editScope}
                selectedPlantId={selectedPlantId}
                selectedSpecimenIndex={selectedSpecimenIndex}
                draggingPlantId={draggingPlantId}
                draggingSpecimen={draggingSpecimen}
                setSelectedPlantId={setSelectedPlantId}
                setSelectedSpecimenIndex={setSelectedSpecimenIndex}
                setDraggingPlantId={setDraggingPlantId}
                setDraggingSpecimen={setDraggingSpecimen}
                onMovePlant={onMovePlant}
              />
            </Suspense>
          </Canvas>
        )}
      </div>
      <div className="scene-legend" aria-label="3D scene legend">
        <span><i style={{ background: "#31543a" }} /> evergreen structure</span>
        <span><i style={{ background: "#e8b9c8" }} /> hydrangea shade bed</span>
        <span><i style={{ background: "#d96f85" }} /> rose and peony sun beds</span>
        <span><i style={{ background: "#8f7bb7" }} /> wall-edge perennial matrix</span>
      </div>
    </section>
  );
}

function GardenWorld({
  state,
	template,
	focusPlantId,
  view,
  editMode,
  editScope,
  selectedPlantId,
  selectedSpecimenIndex,
  draggingPlantId,
  draggingSpecimen,
  setSelectedPlantId,
  setSelectedSpecimenIndex,
  setDraggingPlantId,
  setDraggingSpecimen,
  onMovePlant
}) {
  const controls = useRef(null);
  const preset = cameraPresets[view];

  return (
    <>
      <color attach="background" args={["#e8eef0"]} />
      <fog attach="fog" args={["#e8eef0", 9, 22]} />
      <Sky sunPosition={[2, 4, 2]} turbidity={4} rayleigh={1.3} mieCoefficient={0.02} />
      <SoftShadows size={28} samples={12} focus={0.45} />
      <ambientLight intensity={0.72} />
      <directionalLight castShadow position={[4.5, 8, 5]} intensity={2.4} shadow-mapSize={[2048, 2048]} />
      <BackyardStructure />
	  {editMode ? <ConstraintOverlays template={template} /> : null}
      <PlumTree />
      <Planting
        state={state}
        editMode={editMode}
        editScope={editScope}
        selectedPlantId={selectedPlantId}
        selectedSpecimenIndex={selectedSpecimenIndex}
        setSelectedPlantId={setSelectedPlantId}
        setSelectedSpecimenIndex={setSelectedSpecimenIndex}
        setDraggingPlantId={setDraggingPlantId}
        setDraggingSpecimen={setDraggingSpecimen}
		focusPlantId={focusPlantId}
      />
      {editMode ? (
        <GroundDragSurface
          selectedPlantId={selectedPlantId}
          selectedSpecimenIndex={selectedSpecimenIndex}
          editScope={editScope}
          draggingPlantId={draggingPlantId}
          draggingSpecimen={draggingSpecimen}
          setDraggingPlantId={setDraggingPlantId}
          setDraggingSpecimen={setDraggingSpecimen}
          onMovePlant={onMovePlant}
        />
      ) : null}
      <CameraPreset preset={preset} controls={controls} />
      <OrbitControls
        ref={controls}
        target={preset.target}
        minDistance={5}
        maxDistance={17}
        maxPolarAngle={Math.PI * 0.48}
        enabled={!editMode}
        enableDamping
        makeDefault
      />
    </>
  );
}

function ConstraintOverlays({ template }) {
  if (!template) return null;
  return (
    <group>
      {(template.plantableAreas || []).map((area) => (
        <mesh key={area.id} position={[area.x, 0.055, area.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[area.width, area.depth]} />
          <meshBasicMaterial color="#6fa36c" transparent opacity={0.18} depthWrite={false} />
        </mesh>
      ))}
      {(template.exclusionAreas || []).map((area) => area.shape === "circle" ? (
        <mesh key={area.id} position={[area.x, SCENE_LEVELS.upperGroundY + 0.025, area.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[Math.max(0.05, area.radius - 0.045), area.radius, 48]} />
          <meshBasicMaterial color="#cf6c5a" transparent opacity={0.66} />
        </mesh>
      ) : (
        <mesh key={area.id} position={[area.x, 0.065, area.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[area.width, area.depth]} />
          <meshBasicMaterial color="#cf6c5a" transparent opacity={0.32} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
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

function BackyardStructure() {
  const upperSoilBottomY = -0.04;
  const upperSoilHeight = SCENE_LEVELS.upperGroundY - upperSoilBottomY;
  const upperSoilCenterY = upperSoilBottomY + upperSoilHeight / 2;

  return (
    <group>
      <mesh receiveShadow position={[0, -0.04, 1.35]}>
        <boxGeometry args={[12.8, 0.08, 7.2]} />
        <meshStandardMaterial color="#91aa68" roughness={0.94} />
      </mesh>
      <mesh receiveShadow castShadow position={[0, upperSoilCenterY, -1.75]}>
        <boxGeometry args={[12.8, upperSoilHeight, 3.1]} />
        <meshStandardMaterial color="#d2c09c" roughness={0.98} />
      </mesh>
      <mesh receiveShadow castShadow position={[0, SCENE_LEVELS.retainingWallCenterY, 0.15]}>
        <boxGeometry args={[12.8, SCENE_LEVELS.retainingWallHeight, 0.38]} />
        <meshStandardMaterial color="#8d8f86" roughness={0.82} />
      </mesh>
      {[-5.6, -4.0, -2.4, -0.8, 0.8, 2.4, 4.0, 5.6].map((x, index) => (
        <mesh key={`wall-block-${index}`} position={[x, SCENE_LEVELS.retainingWallCenterY + 0.01, 0.345]}>
          <boxGeometry args={[1.38, 0.04, 0.035]} />
          <meshStandardMaterial color={index % 2 === 0 ? "#a0a39a" : "#777b73"} roughness={0.86} />
        </mesh>
      ))}
      {[-5.7, -4.55, -3.4, -2.25, -1.1, 0.05, 1.2, 2.35, 3.5, 4.65, 5.8].map((x) => (
        <mesh castShadow key={x} position={[x, SCENE_LEVELS.upperGroundY + 0.82, -3.55]}>
          <boxGeometry args={[0.12, 1.65, 0.18]} />
          <meshStandardMaterial color="#a86d3e" roughness={0.78} />
        </mesh>
      ))}
      <mesh castShadow position={[0, SCENE_LEVELS.upperGroundY + 1.42, -3.62]}>
        <boxGeometry args={[12.8, 0.18, 0.16]} />
        <meshStandardMaterial color="#c78d55" roughness={0.72} />
      </mesh>
      <mesh castShadow position={[0, SCENE_LEVELS.upperGroundY + 0.66, -3.64]}>
        <boxGeometry args={[12.8, 0.18, 0.13]} />
        <meshStandardMaterial color="#c78d55" roughness={0.72} />
      </mesh>
      <Stairs />
      <mesh receiveShadow position={[0, 0.03, 2.25]} rotation={[0, 0, 0]}>
        <boxGeometry args={[2.25, 0.05, 1.65]} />
        <meshStandardMaterial color="#d7c7aa" roughness={0.92} />
      </mesh>
    </group>
  );
}

function Stairs() {
  return (
    <group position={[0, 0.05, 0.7]}>
      {[0, 1, 2, 3, 4, 5].map((step) => (
        <mesh key={step} castShadow receiveShadow position={[0, step * 0.13, step * -0.31]}>
          <boxGeometry args={[1.55, 0.16, 0.42]} />
          <meshStandardMaterial color="#bdb7a8" roughness={0.86} />
        </mesh>
      ))}
      <mesh receiveShadow position={[0, -0.01, 0.95]}>
        <boxGeometry args={[2.0, 0.05, 0.9]} />
        <meshStandardMaterial color="#d7c7aa" roughness={0.88} />
      </mesh>
    </group>
  );
}

function PlumTree() {
  return (
    <group position={[0, SCENE_LEVELS.upperGroundY, -2.0]}>
      <mesh castShadow position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.17, 0.24, 1.7, 10]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.9} />
      </mesh>
      <TreeCrown position={[0, 1.85, 0]} scale={[1.45, 1.05, 1.35]} color="#657d50" />
      <TreeCrown position={[-0.62, 1.55, 0.2]} scale={[0.85, 0.65, 0.75]} color="#728c5a" />
      <TreeCrown position={[0.72, 1.55, -0.1]} scale={[0.9, 0.66, 0.78]} color="#728c5a" />
    </group>
  );
}

function TreeCrown({ position, scale, color }) {
  return (
    <mesh castShadow position={position} scale={scale}>
      <sphereGeometry args={[0.75, 24, 16]} />
      <meshStandardMaterial color={color} roughness={0.95} />
    </mesh>
  );
}

function Planting({
  state,
  editMode,
  editScope,
  selectedPlantId,
  selectedSpecimenIndex,
  setSelectedPlantId,
  setSelectedSpecimenIndex,
  setDraggingPlantId,
  setDraggingSpecimen,
  focusPlantId
}) {
  return (
    <group>
      {state.plants.map((selection) => (
        <PlantCluster
          key={selection.plantId}
          selection={selection}
          selected={selection.plantId === selectedPlantId && (editMode || selection.plantId === focusPlantId)}
          editScope={editScope}
          selectedSpecimenIndex={selectedSpecimenIndex}
          editMode={editMode}
          setSelectedPlantId={setSelectedPlantId}
          setSelectedSpecimenIndex={setSelectedSpecimenIndex}
          setDraggingPlantId={setDraggingPlantId}
          setDraggingSpecimen={setDraggingSpecimen}
        />
      ))}
      {state.customPlants.map((plant) => (
        <JapaneseMaple key={plant.id} plant={plant} />
      ))}
    </group>
  );
}

function PlantCluster({
  selection,
  selected,
  editScope,
  selectedSpecimenIndex,
  editMode,
  setSelectedPlantId,
  setSelectedSpecimenIndex,
  setDraggingPlantId,
  setDraggingSpecimen
}) {
  if (!selection.enabled || selection.count <= 0) return null;
  const spec = layout[selection.plantId];
  if (!spec) return null;
  const positions = resolveSpecimenPositions(selection);

  return (
    <group>
      {selected ? (
        <mesh position={[plantCenter(selection)[0], plantGroundY(selection.plantId) + 0.03, plantCenter(selection)[1]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.72, 0.86, 48]} />
          <meshBasicMaterial color="#f3c64e" transparent opacity={0.78} />
        </mesh>
      ) : null}
      {positions.map((specimen, index) => {
        const singleSelected = selected && editScope === "single" && selectedSpecimenIndex === index;
        return (
          <GardenPlant
            key={specimen.id}
            kind={selection.plantId}
            color={selection.color}
            position={[specimen.x, plantGroundY(selection.plantId), specimen.z]}
            index={index}
            selected={singleSelected}
            onPointerDown={editMode ? (event) => {
              event.stopPropagation();
              setSelectedPlantId(selection.plantId);
              if (editScope === "single") {
                setSelectedSpecimenIndex(index);
                setDraggingSpecimen({ plantId: selection.plantId, index });
                return;
              }
              setDraggingPlantId(selection.plantId);
            } : undefined}
          />
        );
      })}
    </group>
  );
}

function GardenPlant({ kind, color, position, index, selected, onPointerDown }) {
  const marker = selected ? (
    <mesh position={[position[0], position[1] + 0.04, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.28, 0.38, 32]} />
      <meshBasicMaterial color="#ffe16a" transparent opacity={0.86} />
    </mesh>
  ) : null;
  if (kind === "evergreen") {
    return (
      <>
        {marker}
        <Evergreen color={color} position={position} scale={0.82 + (index % 3) * 0.07} onPointerDown={onPointerDown} />
      </>
    );
  }
  if (kind === "grass") {
    return (
      <>
        {marker}
        <Grass color={color} position={position} onPointerDown={onPointerDown} />
      </>
    );
  }
  if (kind === "perennial") {
    return (
      <>
        {marker}
        <FlowerMound color={color} position={position} flowerScale={0.26} height={0.38} onPointerDown={onPointerDown} />
      </>
    );
  }
  if (kind === "hydrangea") {
    return (
      <>
        {marker}
        <FlowerMound color={color} position={position} flowerScale={0.42} height={0.62} foliage="#486b43" onPointerDown={onPointerDown} />
      </>
    );
  }
  if (kind === "rose") {
    return (
      <>
        {marker}
        <FlowerMound color={color} position={position} flowerScale={0.31} height={0.55} foliage="#3f6d38" onPointerDown={onPointerDown} />
      </>
    );
  }
  if (kind === "peony") {
    return (
      <>
        {marker}
        <FlowerMound color={color} position={position} flowerScale={0.34} height={0.42} foliage="#557447" onPointerDown={onPointerDown} />
      </>
    );
  }
  return null;
}

function FlowerMound({ color, position, flowerScale, height, foliage = "#4f7344", onPointerDown }) {
  const flowers = [[0, 0], [0.18, 0.08], [-0.18, 0.04], [0.05, -0.18], [-0.05, 0.2]];
  return (
    <group position={position} onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, height * 0.45, 0]} scale={[0.65, height, 0.52]}>
        <sphereGeometry args={[0.46, 18, 12]} />
        <meshStandardMaterial color={foliage} roughness={0.98} />
      </mesh>
      {flowers.map(([x, z], index) => (
        <mesh castShadow key={`${x}-${z}`} position={[x, height + index * 0.015, z]} scale={flowerScale}>
          <sphereGeometry args={[0.42, 14, 10]} />
          <meshStandardMaterial color={color} roughness={0.72} />
        </mesh>
      ))}
    </group>
  );
}

function Evergreen({ color, position, scale, onPointerDown }) {
  return (
    <group position={position} scale={scale} onPointerDown={onPointerDown}>
      <mesh castShadow position={[0, 0.42, 0]}>
        <coneGeometry args={[0.48, 1.05, 14]} />
        <meshStandardMaterial color={color} roughness={0.92} />
      </mesh>
      <mesh castShadow position={[0, 0.86, 0]}>
        <coneGeometry args={[0.34, 0.78, 14]} />
        <meshStandardMaterial color={color} roughness={0.92} />
      </mesh>
    </group>
  );
}

function Grass({ color, position, onPointerDown }) {
  return (
    <group position={position} onPointerDown={onPointerDown}>
      {[-0.18, -0.09, 0, 0.09, 0.18].map((offset, index) => (
        <mesh castShadow key={offset} position={[offset, 0.35, 0]} rotation={[0.25, 0, (index - 2) * 0.18]}>
          <coneGeometry args={[0.045, 0.72 + index * 0.035, 6]} />
          <meshStandardMaterial color={color} roughness={0.86} />
        </mesh>
      ))}
    </group>
  );
}

function JapaneseMaple({ plant }) {
  return (
    <group position={[0.95, SCENE_LEVELS.upperGroundY, -2.55]}>
      <mesh castShadow position={[0, 0.5, 0]}>
        <cylinderGeometry args={[0.08, 0.11, 1.0, 8]} />
        <meshStandardMaterial color="#5b3a26" roughness={0.9} />
      </mesh>
      <mesh castShadow position={[0, 1.15, 0]} scale={[0.75, 0.5, 0.75]}>
        <sphereGeometry args={[0.62, 18, 12]} />
        <meshStandardMaterial color={plant.color} roughness={0.88} />
      </mesh>
    </group>
  );
}

function GroundDragSurface({
  selectedPlantId,
  selectedSpecimenIndex,
  editScope,
  draggingPlantId,
  draggingSpecimen,
  setDraggingPlantId,
  setDraggingSpecimen,
  onMovePlant
}) {
  if (!selectedPlantId || !onMovePlant) return null;
  const y = plantGroundY(selectedPlantId) + 0.015;

  function moveToPoint(event) {
    const next = clampPlantPosition(selectedPlantId, event.point.x, event.point.z);
    if (editScope === "single") {
      onMovePlant(selectedPlantId, next.x, next.z, { specimenIndex: selectedSpecimenIndex });
      return;
    }
    onMovePlant(selectedPlantId, next.x, next.z, { moveSpecimens: true });
  }

  function moveFromEvent(event) {
    if (editScope === "single" && !draggingSpecimen) return;
    if (editScope === "cluster" && !draggingPlantId) return;
    moveToPoint(event);
  }

  return (
    <mesh
      position={[0, y, selectedPlantId === "grass" || selectedPlantId === "perennial" ? 2.2 : -1.6]}
      rotation={[-Math.PI / 2, 0, 0]}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (editScope === "single") {
          setDraggingSpecimen({ plantId: selectedPlantId, index: selectedSpecimenIndex });
        } else {
          setDraggingPlantId(selectedPlantId);
        }
        moveToPoint(event);
      }}
      onPointerMove={moveFromEvent}
      onPointerUp={() => {
        setDraggingPlantId("");
        setDraggingSpecimen(null);
      }}
      onPointerLeave={() => {
        setDraggingPlantId("");
        setDraggingSpecimen(null);
      }}
    >
      <planeGeometry args={[12.6, selectedPlantId === "grass" || selectedPlantId === "perennial" ? 4.4 : 3.6]} />
      <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
    </mesh>
  );
}

function plantCenter(selection) {
  const fallback = layout[selection.plantId]?.center || [0, 0];
  const hasX = Number.isFinite(selection.x);
  const hasZ = Number.isFinite(selection.z);
  return [hasX ? selection.x : fallback[0], hasZ ? selection.z : fallback[1]];
}

export function clampPlantPosition(plantId, x, z) {
  const upper = upperPlantKinds.has(plantId);
  const bounds = upper
    ? { minX: -5.65, maxX: 5.65, minZ: -3.6, maxZ: 0.05 }
    : { minX: -5.65, maxX: 5.65, minZ: 0.75, maxZ: 3.45 };
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, Math.round(x * 100) / 100)),
    z: Math.min(bounds.maxZ, Math.max(bounds.minZ, Math.round(z * 100) / 100))
  };
}

export function normalizePlantSpecimens(selection, count = selection.count) {
  if (count <= 0) return [];
  const generated = expandClusterPositions(selection.plantId, plantCenter(selection), layout[selection.plantId]?.offsets || [[0, 0]], count);
  const existing = Array.isArray(selection.specimens) ? selection.specimens : [];
  return generated.map((position, index) => {
    const specimen = existing[index];
    const fallbackId = `${selection.plantId}-${index + 1}`;
    if (!specimen || !Number.isFinite(specimen.x) || !Number.isFinite(specimen.z)) {
      return { id: specimen?.id || fallbackId, x: position.x, z: position.z };
    }
    const next = clampPlantPosition(selection.plantId, specimen.x, specimen.z);
    return { id: specimen.id || fallbackId, x: next.x, z: next.z };
  });
}

export function resolveSpecimenPositions(selection) {
  return normalizePlantSpecimens(selection, selection.count);
}

function expandClusterPositions(plantId, center, offsets, count) {
  const capped = Math.min(Math.max(count, 0), 18);
  const positions = [];
  for (let index = 0; index < capped; index += 1) {
    const offset = offsets[index % offsets.length];
    const ring = Math.floor(index / offsets.length);
    const jitter = ring * 0.23;
    const next = clampPlantPosition(plantId, center[0] + offset[0] + Math.sin(index * 1.7) * jitter, center[1] + offset[1] + Math.cos(index * 1.3) * jitter);
    positions.push({ x: next.x, z: next.z });
  }
  return positions;
}
