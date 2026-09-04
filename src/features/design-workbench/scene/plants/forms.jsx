import {
  getCardDepthMaterial,
  getCardMaterial,
  getFillMaterial,
  getPlaneGeometry,
  getSurfaceMaterial,
  luminanceOf as luminance,
  shadeColor as shade
} from "../../foliage.js";
import { FoliageCards } from "./FoliageCards.jsx";

// 16 个植物造型器：由 GardenPlant 按 profile.form / type 分派。共享叶色常量与花朵/花球构件放在同一文件。

const FOLIAGE = { light: "#6b9455", mid: "#4f7344", deep: "#3c5c36", stem: "#54763f" };

// 乔木：锥形收分树干 + 分枝 + 贴图树冠（内核球撑体积，叶卡出剪影）
export function StylisedTree({ color, height, spread, evergreen, index, onPointerDown }) {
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
export function FloweringShrub({ color, height, spread, index, onPointerDown }) {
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
export function GlobeShrub({ color, height, spread, index, onPointerDown }) {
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
export function DomeShrub({ color, height, spread, index, onPointerDown }) {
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
export function EvergreenCone({ color, height, index, onPointerDown }) {
  const coneHeight = Math.max(Math.min(height, 2.2), 0.8) * 0.95;
  const coneWidth = coneHeight * 0.62;
  return (
    <group onPointerDown={onPointerDown}>
      <FoliageCards kind="conifer" color={color} width={coneWidth} height={coneHeight} y={coneHeight / 2} seed={index * 0.5} cards={3} horizontal={false} />
    </group>
  );
}

// 穗状花序（鼠尾草/薰衣草/飞燕草）：叶丛 + 垂直花穗
export function SpikeFlower({ color, height, index, onPointerDown }) {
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
export function DaisyFlower({ color, height, index, onPointerDown }) {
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
export function GlobeFlower({ color, height, tall, index, onPointerDown }) {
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
export function CupFlower({ color, height, clusterSize = 3, index, onPointerDown }) {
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
export function PlumeFlower({ color, height, index, onPointerDown }) {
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
export function RosetteLeaf({ color, height, spread, index, onPointerDown }) {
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
export function FanLeaf({ color, height, index, onPointerDown }) {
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
export function MoundPlant({ color, height, spread, flat, index, onPointerDown }) {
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
export function GrassClump({ color, height, index, onPointerDown }) {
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
export function PerennialClump({ color, height, index, onPointerDown }) {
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
export function Climber({ color, height, index, onPointerDown }) {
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
