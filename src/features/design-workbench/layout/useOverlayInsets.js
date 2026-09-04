import { useLayoutEffect, useState } from "react";

import { NO_INSETS } from "../scene/cameras.jsx";

// 侧栏与画布内容之间留的间隙（px）。
export const OVERLAY_GAP_PX = 14;
// 顶部浮层（顶栏 / 模式切换 / 提示条）下缘再留的间隙（px）。
export const OVERLAY_TOP_GAP_PX = 8;
// 底部固定占位：视角工具条一行（含提示）+ 边距。
export const OVERLAY_BOTTOM_PX = 64;
// 侧栏下缘超出顶部浮层带不到这个像素数时不算遮挡（收起后只剩一排页签/按钮及其外边距，
// 它们最多比模式切换条低十几像素，而拟合本身还留了 1m 边距）。
export const OVERLAY_SIDE_SLACK_PX = 24;

// 纯函数：由各浮层的 DOMRect 算出画布四边被遮挡的像素（插入量）。
//   - shell 为空或没有尺寸（jsdom）→ 全 0；
//   - 顶部插入量 = 顶部浮层里最靠下的下缘 + 间隙；
//   - 侧栏只在明显伸到顶部浮层带以下时才算占位：收起的右栏只剩顶部一排页签，收起的
//     左栏只剩一个展开按钮，都落在顶部插入量附近，不会遮住花园，所以不计入左右插入量。
export function computeInsets({ shell, left, right, top = [] }) {
  if (!shell || !(shell.width > 0) || !(shell.height > 0)) return NO_INSETS;
  const topEdge = top.reduce(
    (max, rect) => (rect && rect.height > 0 ? Math.max(max, rect.bottom - shell.top) : max),
    0
  );
  const topInset = topEdge > 0 ? Math.round(topEdge + OVERLAY_TOP_GAP_PX) : 0;
  const blocksSide = (rect) =>
    Boolean(rect) && rect.width > 0 && rect.height > 0 && rect.bottom - shell.top > topEdge + OVERLAY_SIDE_SLACK_PX;
  const leftInset = blocksSide(left) ? Math.max(0, Math.round(left.right - shell.left + OVERLAY_GAP_PX)) : 0;
  const rightInset = blocksSide(right) ? Math.max(0, Math.round(shell.right - right.left + OVERLAY_GAP_PX)) : 0;
  return { left: leftInset, right: rightInset, top: topInset, bottom: OVERLAY_BOTTOM_PX };
}

function sameInsets(a, b) {
  return a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;
}

// 量出浮层在画布四边占掉的像素，只在数值变化时 setState（对象引用稳定，方便下游 memo）。
// deps 是会改变浮层布局的状态（面板开合、编辑目标、视角…）；ResizeObserver 负责
// 尺寸变化，window resize 负责视口变化；jsdom 下没有 ResizeObserver 且 rect 全 0 → 全 0 插入量。
// 「布局已修改」提示条不参与测量：它随文档编辑出现 / 消失（建造模式拖拽的第一帧就会挂上），
// 若计入顶部占位，插入量会在拖拽中途变化并重设相机；它落在模式切换条下方的 1m 拟合留白里，不遮花园。
export function useOverlayInsets(shellRef, { leftRef, rightRef, topbarRef, modeRef } = {}, deps = []) {
  const [insets, setInsets] = useState(NO_INSETS);

  useLayoutEffect(() => {
    const rect = (ref) => (ref?.current ? ref.current.getBoundingClientRect() : null);
    const measure = () => {
      const next = computeInsets({
        shell: rect(shellRef),
        left: rect(leftRef),
        right: rect(rightRef),
        top: [rect(topbarRef), rect(modeRef)]
      });
      setInsets((current) => (sameInsets(current, next) ? current : next));
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (observer) {
      for (const ref of [shellRef, leftRef, rightRef, topbarRef]) {
        if (ref?.current) observer.observe(ref.current);
      }
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return insets;
}
