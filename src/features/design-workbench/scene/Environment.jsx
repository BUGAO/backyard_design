import { Grid, Sky } from "@react-three/drei";

import { templateSize } from "../geometry.js";
import { SNAP_MAJOR_M } from "../interaction/snapping.js";

// 场景环境：背景色、雾、天空与灯光；plan（正交俯视）模式下换成"纸面"环境：
//   - 不挂雾：正交相机在 60m 高处所有片元深度都 ≈ 60，雾会把整屏吞成背景色；
//   - 不挂 Sky：它是 1000 倍的盒子，俯视时花园外会露出盒子底面；
//   - 关阴影、抬环境光：平面图要平整，不要斜射阴影当"噪声"；
//   - 铺 PlanGrid：草坪与台地顶面各一层 0.5m 网格，5m 主格。
export function Environment({ template, view }) {
  const plan = view === "top";
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  return (
    <>
      <color attach="background" args={[plan ? "#eef1ea" : "#e8eef0"]} />
      {plan ? null : <fog attach="fog" args={["#e8eef0", maxDistance * 0.55, maxDistance * 1.5]} />}
      {/* 不用 drei SoftShadows：其 PCSS 着色器补丁在部分 GL 环境（软渲染）
          编译失败会导致所有标准材质整体消失，普通 PCF 阴影足够。 */}
      {plan ? null : <Sky sunPosition={[2, 4, 2]} turbidity={4} rayleigh={1.3} mieCoefficient={0.02} />}
      <ambientLight intensity={plan ? 0.9 : 0.72} />
      <directionalLight castShadow={!plan} position={[4.5, 8, 5]} intensity={plan ? 1.6 : 2.4} shadow-mapSize={[2048, 2048]} />
      {plan ? <PlanGrid template={template} /> : null}
    </>
  );
}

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

function PlanGrid({ template }) {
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
