import {
  Climber,
  CupFlower,
  DaisyFlower,
  DomeShrub,
  EvergreenCone,
  FanLeaf,
  FloweringShrub,
  GlobeFlower,
  GlobeShrub,
  GrassClump,
  MoundPlant,
  PerennialClump,
  PlumeFlower,
  RosetteLeaf,
  SpikeFlower,
  StylisedTree
} from "./forms.jsx";

// —— 程序化植物造型 ——
// GardenPlant dispatches on profile.form (falling back to type) so each
// species renders a recognisable silhouette. `index` seeds deterministic
// per-specimen variation (rotation / scale jitter) for a natural look.


function jitter(index, spread = 0.14) {
  return 1 - spread / 2 + ((index * 37) % 100) / 100 * spread;
}

export function GardenPlant({ profile, color, position, index, selected, onPointerDown }) {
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
