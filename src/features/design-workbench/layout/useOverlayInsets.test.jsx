import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, test } from "vitest";

import { NO_INSETS } from "../scene/cameras.jsx";
import { OVERLAY_BOTTOM_PX, computeInsets, useOverlayInsets } from "./useOverlayInsets.js";

function rect(left, top, right, bottom) {
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

const shell = rect(0, 0, 1440, 1000);
const topbar = rect(14, 10, 1426, 60);
const mode = rect(640, 62, 800, 106);

describe("computeInsets：浮层占位量算", () => {
  test("两栏都打开：左 388、右 428（面板宽 + 14 边距 + 14 间隙）、顶 = 模式切换下缘 + 8", () => {
    const insets = computeInsets({
      shell,
      left: rect(14, 68, 374, 800),
      right: rect(1026, 68, 1426, 800),
      top: [topbar, mode]
    });
    expect(insets).toEqual({ left: 388, right: 428, top: 114, bottom: OVERLAY_BOTTOM_PX });
  });

  test("右栏收起只剩顶部一排页签（含 8px 外边距）：落在顶部占位带附近，不计入右侧占位", () => {
    const insets = computeInsets({
      shell,
      left: rect(14, 68, 314, 800),
      right: rect(1176, 68, 1426, 116),
      top: [topbar, mode]
    });
    expect(insets.right).toBe(0);
    expect(insets.left).toBe(328);
  });

  test("左栏收起只剩展开按钮：不计入左侧占位；打开的右栏照常计入", () => {
    const insets = computeInsets({
      shell,
      left: rect(14, 68, 90, 104),
      right: rect(1026, 68, 1426, 800),
      top: [topbar, mode]
    });
    expect(insets.left).toBe(0);
    expect(insets.right).toBe(428);
  });

  test("脏提示条把顶部占位推低；缺失的浮层（null）被忽略", () => {
    const insets = computeInsets({ shell, left: null, right: null, top: [topbar, mode, rect(500, 108, 940, 138), null] });
    expect(insets).toEqual({ left: 0, right: 0, top: 146, bottom: OVERLAY_BOTTOM_PX });
  });

  test("没有外壳尺寸（jsdom）→ 返回同一个 NO_INSETS 引用", () => {
    expect(computeInsets({ shell: rect(0, 0, 0, 0), left: rect(14, 68, 374, 800), top: [topbar] })).toBe(NO_INSETS);
    expect(computeInsets({ shell: null })).toBe(NO_INSETS);
  });
});

function Probe() {
  const shellRef = useRef(null);
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const topbarRef = useRef(null);
  const modeRef = useRef(null);
  const hintRef = useRef(null);
  const insets = useOverlayInsets(shellRef, { leftRef, rightRef, topbarRef, modeRef, hintRef }, [true]);
  return (
    <main ref={shellRef} data-testid="shell" data-insets={JSON.stringify(insets)} data-same={String(insets === NO_INSETS)}>
      <header ref={topbarRef} />
      <div ref={modeRef} />
      <aside ref={leftRef} />
      <aside ref={rightRef} />
    </main>
  );
}

describe("useOverlayInsets：jsdom 守卫", () => {
  test("没有 ResizeObserver、rect 全 0 时不抛错，返回全 0 插入量且引用稳定", () => {
    render(<Probe />);
    const shellNode = screen.getByTestId("shell");
    expect(JSON.parse(shellNode.dataset.insets)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(shellNode.dataset.same).toBe("true");
  });
});
