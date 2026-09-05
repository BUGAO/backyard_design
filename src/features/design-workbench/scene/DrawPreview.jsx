import { useMemo } from "react";
import * as THREE from "three";

import { shadeColor } from "../foliage.js";
import { areaTopY, shapePoints2D } from "../geometry.js";
import { selectDraw, useInteraction } from "../interaction/interactionStore.js";
import { PolygonOutline } from "./markers.jsx";
import { surfaceColor } from "./surfaceMaterials.js";

// 多边形绘制预览：只读订阅 interactionStore.draw（由多边形绘制工具写入）。
//   draw: null | {
//     spec: { areaKind: "area" | "exclusion" | "surface", surface? },
//     points: [[x, z], …]          // 已落顶点（绝对坐标）
//     cursor: { x, z } | null,     // 指针处的地面点
//     closable: boolean            // 指针已靠近首顶点，再点一下即闭合
//   }
// 画：已落顶点的折线 + 到指针的橡皮筋 + 回到首顶点的闭合虚线 + 首顶点环（可闭合时放大变白）+ ≥3 点时半透明填充。
// 颜色：填充用材质底色（drawPreviewColor），描边 / 顶点用压暗一档的 drawPreviewStroke——草坪表面的底色与草坪地面
// 几乎同色，描边不压暗就看不见正在画什么。
// 不挂任何指针事件，r3f 不会对它做射线求交；draw 为 null 时什么都不渲染。
// 与 PolygonHandles 一样关闭深度测试并抬高 renderOrder：预览画在区域顶面 +0.02，比床板顶（+0.09）低，
// 折线跨过种植床时不能被床板吃掉（绘制中必须始终看得见轮廓）。

export const DRAW_COLORS = { area: "#f3c64e", exclusion: "#cf6c5a" };
// 预览的绘制顺序：高于床板 / 表面片（0）与顶点手柄（3），低于缩放手柄（20）。
export const PREVIEW_RENDER_ORDER = 4;

// 表面描边相对底色的压暗系数（草坪 #9cb86f → #5e6e43，离草坪地面 #91aa68 约 87 个色阶）。
export const SURFACE_STROKE_SHADE = 0.6;
// 填充不透明度：草坪 / 砾石与地面同色系，填得实一点才看得出范围。
const FILL_OPACITY = { default: 0.22, lawn: 0.35, gravel: 0.35 };

// 填充色：床金色、禁植区红色、表面按材质底色。
export function drawPreviewColor(spec) {
  if (spec?.areaKind === "surface") return surfaceColor(spec.surface);
  return DRAW_COLORS[spec?.areaKind] || DRAW_COLORS.area;
}

// 描边 / 顶点色：表面按底色压暗一档，床 / 禁植区与填充同色（本来就与地面对比鲜明）。
export function drawPreviewStroke(spec) {
  if (spec?.areaKind === "surface") return shadeColor(surfaceColor(spec.surface), SURFACE_STROKE_SHADE);
  return drawPreviewColor(spec);
}

export function drawPreviewFillOpacity(spec) {
  if (spec?.areaKind === "surface") return FILL_OPACITY[spec.surface] ?? FILL_OPACITY.default;
  return FILL_OPACITY.default;
}

// 纯函数：预览几何。fill 在指针未靠近首顶点时把指针算进去（活的三角形 / 多边形），可闭合时只用已落顶点。
export function drawPreviewGeometry(draw) {
  const points = (draw?.points || []).filter((point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]));
  const cursor = draw?.cursor && Number.isFinite(draw.cursor.x) && Number.isFinite(draw.cursor.z) ? [draw.cursor.x, draw.cursor.z] : null;
  const last = points.length ? points[points.length - 1] : null;
  const tip = cursor || last;
  const ring = cursor && !draw?.closable ? [...points, cursor] : points;
  return {
    points,
    cursor,
    rubberBand: cursor && last ? [last, cursor] : null,
    closing: tip && points.length >= 2 ? [tip, points[0]] : null,
    fill: ring.length >= 3 ? ring : null
  };
}

export function DrawPreview({ template }) {
  const draw = useInteraction(selectDraw);
  if (!draw) return null;
  return <DrawPreviewBody template={template} draw={draw} />;
}

function DrawPreviewBody({ template, draw }) {
  const { points, cursor, rubberBand, closing, fill } = drawPreviewGeometry(draw);
  const fillColor = drawPreviewColor(draw.spec);
  const color = drawPreviewStroke(draw.spec);
  const first = points[0] || cursor;
  const y = first ? areaTopY(template, draw.spec?.areaKind, { x: first[0], z: first[1] }) + 0.02 : 0;
  // fill 是每次渲染新建的数组：按点集的值记忆化，只在点集变化时重建形状
  const fillKey = fill ? fill.map((point) => point.join("/")).join(";") : "";
  const fillShape = useMemo(
    () => (fillKey ? new THREE.Shape(shapePoints2D(fill).map(([x, v]) => new THREE.Vector2(x, v))) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fillKey]
  );
  if (!first) return null;
  return (
    <group>
      {fillShape ? (
        <mesh position={[0, y - 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={PREVIEW_RENDER_ORDER}>
          <shapeGeometry args={[fillShape]} />
          <meshBasicMaterial color={fillColor} transparent opacity={drawPreviewFillOpacity(draw.spec)} depthWrite={false} depthTest={false} side={THREE.DoubleSide} />
        </mesh>
      ) : null}
      {points.length >= 2 ? (
        <PolygonOutline points={points} y={y} color={color} opacity={0.95} lineWidth={2.5} closed={false} depthTest={false} renderOrder={PREVIEW_RENDER_ORDER + 1} />
      ) : null}
      {rubberBand ? (
        <PolygonOutline points={rubberBand} y={y} color={color} opacity={0.8} lineWidth={2} closed={false} depthTest={false} renderOrder={PREVIEW_RENDER_ORDER + 1} />
      ) : null}
      {closing ? (
        <PolygonOutline points={closing} y={y} color={color} opacity={0.5} lineWidth={1.5} closed={false} dashed depthTest={false} renderOrder={PREVIEW_RENDER_ORDER + 1} />
      ) : null}
      {points.map(([x, z], index) => (
        <mesh key={index} position={[x, y + 0.002, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={PREVIEW_RENDER_ORDER + 2}>
          {index === 0 ? (
            <ringGeometry args={draw.closable ? [0.16, 0.22, 32] : [0.09, 0.13, 32]} />
          ) : (
            <circleGeometry args={[0.06, 20]} />
          )}
          <meshBasicMaterial color={index === 0 && draw.closable ? "#ffffff" : color} transparent opacity={0.95} depthWrite={false} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}
