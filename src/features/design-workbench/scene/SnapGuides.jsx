import { Line } from "@react-three/drei";

import { groundYAt } from "../geometry.js";
import { selectGuides, useInteraction } from "../interaction/interactionStore.js";

// 吸附引导线（Canvas 内）：订阅 interactionStore.guides，每条画一段红色虚线（drei Line，像素线宽，
// depthTest 关 → 永远画在对象之上）。只在拖拽中非空；guides 由 snapping 经 setGuides 浅比较后写入，
// 所以不会每帧重建几何。无事件 handler，r3f 不做射线求交。
//   plan 模式：y 固定 1.5m（正交俯视下高度不影响位置，但要高于床板 / 表面片）；
//   环绕模式：取线段两端与中点处地面的最高者 + 0.05（穿过台地时浮在台地之上）。

export const GUIDE_COLOR = "#e2554a";
export const PLAN_GUIDE_Y = 1.5;

// axis "x" = 竖直线 x = value（沿 z 从 from 到 to）；axis "z" = 水平线 z = value（沿 x 从 from 到 to）。
export function guidePoints(guide, y) {
  if (guide.axis === "x") return [[guide.value, y, guide.from], [guide.value, y, guide.to]];
  return [[guide.from, y, guide.value], [guide.to, y, guide.value]];
}

export function guideY(template, guide, plan) {
  if (plan) return PLAN_GUIDE_Y;
  const [[x0, , z0], [x1, , z1]] = guidePoints(guide, 0);
  const samples = [
    [x0, z0],
    [x1, z1],
    [(x0 + x1) / 2, (z0 + z1) / 2]
  ];
  return Math.max(...samples.map(([x, z]) => groundYAt(template, x, z))) + 0.05;
}

export function SnapGuides({ template, view }) {
  const guides = useInteraction(selectGuides);
  if (!guides.length) return null;
  const plan = view === "top";
  return (
    <>
      {guides.map((guide, index) => (
        <Line
          key={`${guide.axis}-${index}`}
          points={guidePoints(guide, guideY(template, guide, plan))}
          color={GUIDE_COLOR}
          lineWidth={1}
          dashed
          dashSize={0.18}
          gapSize={0.1}
          depthTest={false}
          transparent
          opacity={0.95}
          renderOrder={40}
        />
      ))}
    </>
  );
}
