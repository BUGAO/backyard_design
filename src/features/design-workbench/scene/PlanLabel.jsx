import { Html } from "@react-three/drei";

// drei Html 的薄封装：平面模式里的名称标签。
//   - 不拦截指针：Html 把 DOM 挂在 canvas 的包裹 div 里、盖在 canvas 之上，标签的包裹层（wrapperClass）与内容
//     都是 pointer-events:none（CSS + 内联双保险），所以标签中心仍能抓到它下面的植株；
//   - z-index 压在浮动面板之下：面板 z-index ≥ 25，这里 [12, 1]（.studio-canvas 不构成层叠上下文，
//     Html 默认的 16777271 会盖住所有面板）；
//   - 随相机平移 / 缩放由 Html 自己的 useFrame 重定位，eps=0.5px 以内的抖动不写 transform；
//   - anchor: "center" 时标签以锚点为中心，"nw" 时标签左上角落在锚点（模板项锚在西北角内侧）；
//     锚点写在 data-anchor 上，样式表据此把与结构同心的圆形禁植区标签（李子树根系保护区 / 成年李子树）错开一行。
export const PLAN_LABEL_Z_INDEX_RANGE = [12, 1];
const NO_POINTER_STYLE = { pointerEvents: "none" };

export function PlanLabel({ x, y = 0, z, text, color, kind = "item", selected = false, anchor = "center" }) {
  return (
    <Html
      position={[x, y, z]}
      center={anchor === "center"}
      zIndexRange={PLAN_LABEL_Z_INDEX_RANGE}
      wrapperClass="plan-label-wrap"
      eps={0.5}
      style={NO_POINTER_STYLE}
    >
      <span
        className={`plan-label plan-label-${kind}${selected ? " is-selected" : ""}`}
        data-kind={kind}
        data-anchor={anchor}
        style={color ? { "--swatch": color } : undefined}
      >
        {text}
      </span>
    </Html>
  );
}
