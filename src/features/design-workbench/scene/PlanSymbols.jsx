import { Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { selectPlanStyle, useInteraction } from "../interaction/interactionStore.js";
import { PlanLabel } from "./PlanLabel.jsx";
import { SELECTED_COLOR, budgetLabels, crownSymbols, itemLabels, itemOutlines, plantGroupLabels, shouldShowLabel, stackLabels } from "./planSymbols.js";

// 平面符号：plan（正交俯视）模式下的冠幅圆、植物组标签、模板项描边与名称标签。
// GardenWorld 只在 view === "top" 时挂载它，传入 state / template / plantsById / selection；数据全部由 planSymbols.js 的纯函数算出。
//
//   - 冠幅圆：每株一个（填充 + 环），全部塞进两个 InstancedMesh（两次 draw call，不随株数增长）；
//     depthTest:false + renderOrder 高于造型体 → 画在叶片之上、叶片透出来；无 handler，r3f 不对它做射线求交。
//   - 描边：drei Line（像素线宽），禁植区虚线，选中项金色更粗并最后画；同样 depthTest:false。
//   - 标签：PlanLabel（drei Html，pointer-events:none），按缩放阈值过滤：植物标签 ≥ 40 px/m，模板项标签 ≥ 24 px/m；
//     阈值跨越在 useFrame 里检测，只在跨越时 setState，不每帧重渲染。模板项标签与植物组标签一起经 budgetLabels
//    （≤ 30 条）与 stackLabels（相撞的往下错行）处理。
//   - 拖拽每帧提交的模板都是新克隆：描边 / 标签叶子按值记忆化（OutlineLine 按点集键、PlanLabel 按原始 props），
//     只有被拖的那一项重建 Line 几何 / 重渲染 Html。
//   - planStyle（interactionStore，工具条「平面符号」开关）："overlay" 叶片保留、符号淡淡叠在上面；
//     "symbols" 叶片隐藏（GardenWorld 传 Planting foliageVisible=false），圆本身就是植株，填充更实。
//   - 悬停 / 选中不在符号上做：沿用 SpecimenHitProxy 白环与 SelectionFootprint，这里只换颜色。

export const CROWN_STYLE = {
  overlay: { fill: 0.28, ring: 0.9 },
  symbols: { fill: 0.62, ring: 1 }
};
// 冠幅圆抬离所站表面的高度（米）：高于床板顶 / 悬停环，低到不会在环绕视角里悬空。
export const CROWN_LIFT_M = 0.035;
const CROWN_RENDER_ORDER = 10;
const OUTLINE_RENDER_ORDER = 11;
// 环内径（单位圆）：环宽 = 0.12 × 半径，最小冠幅 0.25 m 时正好 0.03 m。
const RING_INNER = 0.88;

// 单位圆盘 / 单位环（躺在 XZ 平面、法线朝上），全部冠幅圆共享，按株用实例矩阵缩放；模块级常量不 dispose。
const unitDisc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
const unitRing = new THREE.RingGeometry(RING_INNER, 1, 40).rotateX(-Math.PI / 2);

function crownMaterial(opacity) {
  // 白色基色 × instanceColor = 组色
  return new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthTest: false, depthWrite: false });
}

// 实例容量按 2 的幂增长（最少 16）：加减几株不用重建 InstancedMesh。
export function crownCapacity(count) {
  return Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(count, 1))));
}

const scratchMatrix = new THREE.Matrix4();
const scratchColor = new THREE.Color();

// 把冠幅符号写进两个 InstancedMesh（填充 + 环）：位置 / 半径进实例矩阵，组色进 instanceColor，选中株的环换金色，
// 填充 / 环的不透明度按 planStyle。超出容量的符号被截断（调用方按 crownCapacity 分配，正常不会发生）。
export function applyCrownInstances({ fill, ring }, crowns, style = "overlay") {
  const opacity = CROWN_STYLE[style] || CROWN_STYLE.overlay;
  fill.material.opacity = opacity.fill;
  ring.material.opacity = opacity.ring;
  const count = Math.min(crowns.length, fill.instanceMatrix.count, ring.instanceMatrix.count);
  for (let index = 0; index < count; index += 1) {
    const crown = crowns[index];
    scratchMatrix.makeScale(crown.radius, 1, crown.radius).setPosition(crown.x, crown.y + CROWN_LIFT_M, crown.z);
    fill.setMatrixAt(index, scratchMatrix);
    ring.setMatrixAt(index, scratchMatrix);
    fill.setColorAt(index, scratchColor.set(crown.color));
    ring.setColorAt(index, scratchColor.set(crown.selected ? SELECTED_COLOR : crown.color));
  }
  fill.count = count;
  ring.count = count;
  fill.instanceMatrix.needsUpdate = true;
  ring.instanceMatrix.needsUpdate = true;
  if (fill.instanceColor) fill.instanceColor.needsUpdate = true;
  if (ring.instanceColor) ring.instanceColor.needsUpdate = true;
}

function CrownInstances({ crowns, style }) {
  const capacity = crownCapacity(crowns.length);
  const meshes = useMemo(() => {
    const fill = new THREE.InstancedMesh(unitDisc, crownMaterial(CROWN_STYLE.overlay.fill), capacity);
    const ring = new THREE.InstancedMesh(unitRing, crownMaterial(CROWN_STYLE.overlay.ring), capacity);
    for (const mesh of [fill, ring]) {
      // 包围球按原点处的单位几何体算，相机平移后整批会被误剔除
      mesh.frustumCulled = false;
      mesh.renderOrder = CROWN_RENDER_ORDER;
      mesh.count = 0;
    }
    return { fill, ring };
  }, [capacity]);
  // <primitive> 不由 r3f 自动 dispose：容量变化 / 卸载时自己释放材质与实例属性（几何体是共享常量）。
  useEffect(
    () => () => {
      for (const mesh of [meshes.fill, meshes.ring]) {
        mesh.material.dispose();
        mesh.dispose();
      }
    },
    [meshes]
  );
  useLayoutEffect(() => {
    applyCrownInstances(meshes, crowns, style);
  }, [meshes, crowns, style]);
  if (crowns.length === 0) return null;
  return (
    <>
      <primitive object={meshes.fill} />
      <primitive object={meshes.ring} />
    </>
  );
}

// 描边的值键：模板每次编辑都是新克隆，按值比较才能只重建被拖那一项的 Line 几何。
export function outlineKey(outline) {
  return `${outline.kind}:${outline.id}:${outline.color}:${outline.dashed}:${outline.selected}:${outline.points.map((point) => point.join("/")).join(";")}`;
}

const OutlineLine = memo(
  function OutlineLine({ outline }) {
    // 顶点不重复首点，这里闭合
    const points = useMemo(() => [...outline.points, outline.points[0]], [outline.points]);
    return (
      <Line
        points={points}
        color={outline.color}
        lineWidth={outline.selected ? 2 : 1.25}
        dashed={outline.dashed}
        dashSize={0.25}
        gapSize={0.15}
        transparent
        opacity={outline.selected ? 1 : 0.85}
        depthTest={false}
        depthWrite={false}
        renderOrder={OUTLINE_RENDER_ORDER}
      />
    );
  },
  (previous, next) => outlineKey(previous.outline) === outlineKey(next.outline)
);

// PlanLabel 的 props 全是原始值：默认浅比较就按值记忆化。
const MemoPlanLabel = memo(PlanLabel);

function bandFor(zoom) {
  return { plant: shouldShowLabel("plant", zoom), item: shouldShowLabel("item", zoom) };
}

// 当前相机缩放落在哪个标签档：每帧读 camera.zoom，只在跨越阈值时 setState。
export function useLabelZoomBand() {
  const camera = useThree((s) => s.camera);
  const [band, setBand] = useState(() => bandFor(camera?.zoom));
  const bandRef = useRef(band);
  useFrame((frame) => {
    const next = bandFor(frame.camera?.zoom);
    if (next.plant === bandRef.current.plant && next.item === bandRef.current.item) return;
    bandRef.current = next;
    setBand(next);
  });
  return band;
}

export function PlanSymbols({ state, template, plantsById, selection }) {
  const planStyle = useInteraction(selectPlanStyle);
  const band = useLabelZoomBand();
  const crowns = useMemo(() => crownSymbols(state, template, plantsById, selection), [state, template, plantsById, selection]);
  const groupLabels = useMemo(() => plantGroupLabels(state, template, plantsById, selection), [state, template, plantsById, selection]);
  const outlines = useMemo(() => {
    const all = itemOutlines(template, selection);
    // 选中项最后画：同一 renderOrder 下按场景顺序绘制，金色描边盖在相邻描边之上
    return [...all.filter((outline) => !outline.selected), ...all.filter((outline) => outline.selected)];
  }, [template, selection]);
  // 模板项标签在前、植物组标签在后（植物标签压在项标签之上）：预算与去重叠按这个顺序一起做，再按种类拆回两组
  const labels = useMemo(() => {
    const stacked = stackLabels(budgetLabels([...itemLabels(template, selection), ...groupLabels]));
    return { item: stacked.filter((label) => label.kind !== "plant"), plant: stacked.filter((label) => label.kind === "plant") };
  }, [template, selection, groupLabels]);

  return (
    <group name="plan-symbols">
      <CrownInstances crowns={crowns} style={planStyle} />
      {outlines.map((outline) => (
        <OutlineLine key={`${outline.kind}:${outline.id}`} outline={outline} />
      ))}
      {band.item ? labels.item.map((label) => <MemoPlanLabel key={`${label.kind}:${label.id}`} {...label} />) : null}
      {band.plant ? labels.plant.map((label) => <MemoPlanLabel key={`plant:${label.id}`} {...label} />) : null}
    </group>
  );
}
