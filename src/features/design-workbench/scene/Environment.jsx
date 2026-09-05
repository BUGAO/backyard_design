import { Environment as SkyEnvironment, Grid, Sky } from "@react-three/drei";
import { memo, useLayoutEffect, useRef } from "react";
import * as THREE from "three";

import { templateSize } from "../geometry.js";
import { SNAP_MAJOR_M } from "../interaction/snapping.js";

// 场景环境：背景色、雾、天空、灯光与环境光照；plan（正交俯视）模式下换成"纸面"环境：
//   - 不挂雾：正交相机在 60m 高处所有片元深度都 ≈ 60，雾会把整屏吞成背景色；
//   - 不挂 Sky / 环境贴图：Sky 是 1000 倍的盒子，俯视时花园外会露出盒子底面；
//   - 关阴影、抬环境光：平面图要平整，不要斜射阴影当"噪声"；
//   - 铺 PlanGrid：草坪与台地顶面各一层 0.5m 网格，5m 主格。
//
// 环绕模式（阶段 2C 裁决 8）：
//   - 太阳：暖白方向光 + 2048 阴影贴图，阴影相机 ±0.7×max(宽, 深) 覆盖整园（three 默认 ±5m 会裁掉两侧花床），
//     bias / normalBias / radius 压叶卡的阴影痤疮；PCFShadowMap（Canvas shadows 属性，SEAM:renderer），不用 VSM（薄叶卡漏光）。
//   - 半球光（天青 / 草绿）+ 弱环境光补阴面。
//   - 环境光照：drei <Environment frames={1}> 把子树（同参数的 Sky + 一张深绿地面盘）渲进 256 立方贴图，three 自动做 PMREM ——
//     零资产、无网络（drei 的 preset 会从 CDN 拉 HDR）。子树只渲一次：SkyDome 是无 props 的 memo 组件，模板编辑不会让它重渲染。
//   - 不做后处理（peer 依赖不符、SSAO 对薄叶卡出黑边）；接触阴影见 ContactBlobs。

export const SUN_DIRECTION = [2, 4, 2];
export const SUN_DISTANCE_M = 18;
export const SUN = {
  color: "#fff1dc",
  // 2.6 在 ACES 下把草坪压成粉白（集成截图复审），降到 1.9：受光面 ≈ 太阳 1.55 + PMREM 0.7 + 半球 0.4 + 环境 0.15
  intensity: 1.9,
  shadowMapSize: 2048,
  near: 1,
  far: 45,
  bias: -0.0004,
  normalBias: 0.03,
  radius: 3
};
export const SHADOW_EXTENT_FACTOR = 0.7;
export const HEMISPHERE = { sky: "#cfe3ff", ground: "#65763f", intensity: 0.5 };
export const AMBIENT_INTENSITY = 0.15;
export const SKY = { turbidity: 4, rayleigh: 1.3, mieCoefficient: 0.02 };
export const ENVIRONMENT = { frames: 1, resolution: 256, intensity: 0.7, groundColor: "#4f6a38", groundY: -0.5, groundRadius: 400 };
export const ORBIT_BACKGROUND = "#e8eef0";
export const PLAN_BACKGROUND = "#eef1ea";
export const PLAN_LIGHTING = { ambient: 0.9, sun: 1.6, sunPosition: [4.5, 8, 5] };

// 太阳位置：方向归一化 × 距离（阴影相机的 near/far 按这个距离定）
export function sunPosition(direction = SUN_DIRECTION, distance = SUN_DISTANCE_M) {
  const length = Math.hypot(direction[0], direction[1], direction[2]) || 1;
  return direction.map((component) => (component / length) * distance);
}

// 阴影相机半边长：覆盖整园（含边缘植株的树冠）
export function shadowExtent(template) {
  const { widthM, depthM } = templateSize(template);
  return Math.max(widthM, depthM) * SHADOW_EXTENT_FACTOR;
}

// 雾的起止距离（环绕模式）
export function fogRange(template) {
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  return [maxDistance * 0.55, maxDistance * 1.5];
}

const SUN_POSITION = sunPosition();

export function Environment({ template, view }) {
  const plan = view === "top";
  if (plan) {
    return (
      <>
        <color attach="background" args={[PLAN_BACKGROUND]} />
        <ambientLight intensity={PLAN_LIGHTING.ambient} />
        <directionalLight castShadow={false} position={PLAN_LIGHTING.sunPosition} intensity={PLAN_LIGHTING.sun} shadow-mapSize={[2048, 2048]} />
        <PlanGrid template={template} />
      </>
    );
  }
  const [fogNear, fogFar] = fogRange(template);
  return (
    <>
      <color attach="background" args={[ORBIT_BACKGROUND]} />
      <fog attach="fog" args={[ORBIT_BACKGROUND, fogNear, fogFar]} />
      <SkyDome />
      <SunLight extent={shadowExtent(template)} />
      <hemisphereLight args={[HEMISPHERE.sky, HEMISPHERE.ground, HEMISPHERE.intensity]} />
      <ambientLight intensity={AMBIENT_INTENSITY} />
    </>
  );
}

// 可见天空 + 由同一片天空生成的 PMREM 环境光照。无 props 的 memo：children 引用稳定，drei 的 EnvironmentPortal 只渲一次。
const SkyDome = memo(function SkyDome() {
  return (
    <>
      <Sky sunPosition={SUN_DIRECTION} turbidity={SKY.turbidity} rayleigh={SKY.rayleigh} mieCoefficient={SKY.mieCoefficient} />
      <SkyEnvironment frames={ENVIRONMENT.frames} resolution={ENVIRONMENT.resolution} environmentIntensity={ENVIRONMENT.intensity}>
        <Sky sunPosition={SUN_DIRECTION} turbidity={SKY.turbidity} rayleigh={SKY.rayleigh} mieCoefficient={SKY.mieCoefficient} />
        <mesh position-y={ENVIRONMENT.groundY} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[ENVIRONMENT.groundRadius, 32]} />
          <meshBasicMaterial color={ENVIRONMENT.groundColor} side={THREE.DoubleSide} />
        </mesh>
      </SkyEnvironment>
    </>
  );
});

// 太阳方向光。阴影相机的范围在 effect 里设并 updateProjectionMatrix（dashed props 改不到已建相机的投影矩阵）；
// extent 是数字，模板编辑只在尺寸变化时才重跑。
const SunLight = memo(function SunLight({ extent }) {
  const lightRef = useRef(null);
  useLayoutEffect(() => {
    const camera = lightRef.current?.shadow?.camera;
    if (!camera) return;
    camera.left = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.bottom = -extent;
    camera.near = SUN.near;
    camera.far = SUN.far;
    camera.updateProjectionMatrix();
  }, [extent]);
  return (
    <directionalLight
      ref={lightRef}
      castShadow
      color={SUN.color}
      intensity={SUN.intensity}
      position={SUN_POSITION}
      shadow-mapSize={[SUN.shadowMapSize, SUN.shadowMapSize]}
      shadow-bias={SUN.bias}
      shadow-normalBias={SUN.normalBias}
      shadow-radius={SUN.radius}
    />
  );
});

// drei Grid 的着色器把 position.xzy 交换后直接躺在 XZ 平面，无需旋转；mesh 没有事件
// handler，r3f 不会对它做射线检测。台地顶面也铺一层，否则上层台地会把草坪网格盖住。
// 细格 = 吸附层的 SNAP_MAJOR_M（0.5m 主格；吸附本身按 SNAP_GRID_M 0.1m），两处只有一份数字。
const GRID_PROPS = {
  cellSize: SNAP_MAJOR_M,
  sectionSize: 5,
  cellColor: "#a9b39c",
  sectionColor: "#6f7f63",
  cellThickness: 0.6,
  sectionThickness: 1.2,
  fadeDistance: 200,
  fadeStrength: 0,
  infiniteGrid: false
};

export function PlanGrid({ template }) {
  const { widthM, depthM } = templateSize(template);
  return (
    <>
      <Grid position={[0, 0.02, 0]} args={[widthM + 2, depthM + 2]} {...GRID_PROPS} />
      {(template?.terraces || []).map((terrace) => (
        <Grid
          key={terrace.id}
          position={[terrace.x, terrace.elevation + 0.012, terrace.z]}
          args={[Math.max(terrace.width - 0.1, 0.1), Math.max(terrace.depth - 0.1, 0.1)]}
          {...GRID_PROPS}
        />
      ))}
    </>
  );
}
