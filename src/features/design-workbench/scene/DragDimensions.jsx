import { Html } from "@react-three/drei";

import { BED_SLAB_HEIGHT, findTemplateItem, groundYAt, structureBaseY, surfaceYAt } from "../geometry.js";
import { dragTargetCenter } from "../interaction/dragMath.js";
import { selectDrag, useInteraction } from "../interaction/interactionStore.js";
import { itemExtent } from "../interaction/snapping.js";

// 拖动尺寸标注（Canvas 内，drei Html）：拖模板项 / 手柄时在对象中心上方显示「3.40 m × 1.90 m」+ 位置，
// 圆形显示 r，旋转手柄显示角度，多边形取包围盒，植株与多边形顶点只显示 (x, z)。
// 只订阅 interactionStore.drag：拖拽每帧只重渲染这一个小组件；不拖时不渲染。
// Html 的 DOM 盖在 canvas 上：wrapperClass="drag-dimension-wrap" 配合 CSS pointer-events:none 不拦截指针；
// zIndexRange={[12, 1]} 压在浮动面板（z-index ≥ 25）之下。

const MINUS = "−";

// 两位小数；吸到别的项的边后尺寸 / 坐标会带上候选边的精度（平台西边 −1.125 → 宽 4.475、中心 −3.3625），
// 两位放不下时用刚好放得下的三 / 四位——与选中卡里的数字一致，存储值不动；1 厘米以内的值一律两位（−0.001 → 0.00）。
export function fixedMeters(value) {
  const number = Number.isFinite(value) ? value : 0;
  if (Math.abs(number) >= 0.01) {
    for (const digits of [2, 3, 4]) {
      const text = number.toFixed(digits);
      if (Math.abs(Number(text) - number) < 1e-9) return text;
    }
  }
  return number.toFixed(2);
}

export function formatMeters(value) {
  return `${fixedMeters(value)} m`;
}

// 坐标：两位小数（吸附边的精度需要时三 / 四位），负号用排版减号（U+2212），−0.00 归 0.00。
export function formatCoord(value) {
  const fixed = fixedMeters(Math.abs(Number.isFinite(value) ? value : 0));
  const negative = value < 0 && Number(fixed) !== 0;
  return `${negative ? MINUS : ""}${fixed}`;
}

export function formatAngle(deg) {
  const rounded = Math.round((Number.isFinite(deg) ? deg : 0) * 10) / 10;
  return `${rounded}°`;
}

// { main, sub } | null。kind = plant | structure | area | exclusion | terrace | surface；
// options.handle = "rotate" 时显示角度；options.x / z 覆盖显示位置（植株传中心）。
export function formatDims(kind, item, { handle, x, z } = {}) {
  if (!item) return null;
  const px = Number.isFinite(x) ? x : item.x;
  const pz = Number.isFinite(z) ? z : item.z;
  const position = `(${formatCoord(px)}, ${formatCoord(pz)})`;
  if (kind === "plant") return { main: position, sub: null };
  if (handle === "rotate") return { main: formatAngle(item.rotationDeg || 0), sub: position };
  if (item.shape === "circle") return { main: `r ${formatMeters(item.radius || 0)}`, sub: position };
  const extent = item.shape === "polygon" ? itemExtent(kind, item) : null;
  const width = extent ? extent.maxDx - extent.minDx : item.width || 0;
  const depth = extent ? extent.maxDz - extent.minDz : item.depth || 0;
  return { main: `${formatMeters(width)} × ${formatMeters(depth)}`, sub: position };
}

// 标注锚点高度：对象顶面之上 0.15m（平面模式下高度不影响位置）。
export function labelY(template, kind, item) {
  if (kind === "structure") return structureBaseY(template, item) + (item.height || 0) + 0.15;
  if (kind === "terrace") return (item.elevation || 0) + 0.15;
  const ground = groundYAt(template, item.x, item.z);
  return kind === "area" ? ground + BED_SLAB_HEIGHT + 0.15 : ground + 0.15;
}

export function DragDimensions({ template, state, plantsById }) {
  const drag = useInteraction(selectDrag);
  const target = drag?.target;
  if (!target) return null;
  // 植物刷的一笔没有尺寸可标
  if (target.kind === "brush") return null;
  const handle = target.kind === "handle" ? target.handle ?? drag.handle ?? null : null;
  const kind = target.kind === "handle" ? target.itemKind : target.kind;
  let item;
  let x;
  let z;
  let y;
  if (kind === "plant" || kind === "vertex") {
    const center = dragTargetCenter(state, template, target, plantsById);
    if (!center) return null;
    item = center;
    x = center.x;
    z = center.z;
    y = surfaceYAt(template, x, z) + 0.2;
  } else {
    item = findTemplateItem(template, kind, target.id);
    if (!item) return null;
    x = item.x;
    z = item.z;
    y = labelY(template, kind, item);
  }
  const dims = formatDims(kind === "vertex" ? "plant" : kind, item, { handle, x, z });
  if (!dims) return null;
  return (
    <Html position={[x, y, z]} center zIndexRange={[12, 1]} wrapperClass="drag-dimension-wrap" eps={0.5}>
      <div className="drag-dimension">
        <span className="drag-dimension-main">{dims.main}</span>
        {dims.sub ? <small>{dims.sub}</small> : null}
      </div>
    </Html>
  );
}
