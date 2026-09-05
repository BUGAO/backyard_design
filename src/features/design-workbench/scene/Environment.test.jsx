import { render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import {
  AMBIENT_INTENSITY,
  ENVIRONMENT,
  Environment,
  HEMISPHERE,
  ORBIT_BACKGROUND,
  PLAN_BACKGROUND,
  PlanGrid,
  SHADOW_EXTENT_FACTOR,
  SUN,
  SUN_DIRECTION,
  SUN_DISTANCE_M,
  fogRange,
  shadowExtent,
  sunPosition
} from "./Environment.jsx";

// 烟雾测试在 jsdom 里跑：drei 的 Sky / Environment / Grid 换成记录 props 的占位元素；<color> / <fog> / 灯光变成普通 DOM 元素。
vi.mock("@react-three/drei", () => ({
  Sky: vi.fn(() => <i data-sky="" />),
  Environment: vi.fn(({ children }) => <div data-environment="">{children}</div>),
  Grid: vi.fn(() => <i data-grid="" />)
}));

const template = createBuiltinTemplate();

afterEach(() => {
  vi.clearAllMocks();
});

describe("灯光与阴影参数（纯函数）", () => {
  test("太阳位置 = 方向归一化 × 距离；与 Sky 的 sunPosition 同向", () => {
    const position = sunPosition();
    expect(Math.hypot(...position)).toBeCloseTo(SUN_DISTANCE_M);
    const ratio = position[0] / SUN_DIRECTION[0];
    expect(position[1] / SUN_DIRECTION[1]).toBeCloseTo(ratio);
    expect(position[2] / SUN_DIRECTION[2]).toBeCloseTo(ratio);
    expect(sunPosition([0, 1, 0], 5)).toEqual([0, 5, 0]);
    expect(sunPosition([0, 0, 0], 5)).toEqual([0, 0, 0]);
  });

  test("阴影相机半边长 = 0.7 × max(宽, 深)：内置模板 8.96m，8×6 定制模板 5.6m，无模板按默认尺寸", () => {
    expect(SHADOW_EXTENT_FACTOR).toBe(0.7);
    expect(shadowExtent(template)).toBeCloseTo(12.8 * 0.7);
    expect(shadowExtent({ widthM: 8, depthM: 6 })).toBeCloseTo(5.6);
    expect(shadowExtent({ widthM: 4, depthM: 9 })).toBeCloseTo(6.3);
    expect(shadowExtent(null)).toBeCloseTo(12.8 * 0.7);
    // near / far 包住 18m 外的太阳到整园的距离范围
    expect(SUN.near).toBeLessThan(SUN_DISTANCE_M - shadowExtent(template));
    expect(SUN.far).toBeGreaterThan(SUN_DISTANCE_M + shadowExtent(template));
  });

  test("设计参数：叶卡阴影痤疮的 bias / normalBias / radius，半球光 + 弱环境光，Sky 生成的 PMREM 环境只渲一帧", () => {
    expect(SUN.bias).toBe(-0.0004);
    expect(SUN.normalBias).toBe(0.03);
    expect(SUN.radius).toBe(3);
    expect(SUN.shadowMapSize).toBe(2048);
    expect(HEMISPHERE.intensity).toBe(0.5);
    expect(AMBIENT_INTENSITY).toBeLessThan(0.3);
    expect(ENVIRONMENT.frames).toBe(1);
    expect(ENVIRONMENT.resolution).toBe(256);
    expect(ENVIRONMENT.intensity).toBeCloseTo(0.7);
    expect(fogRange(template)).toEqual([12.8 * 1.6 * 0.55, 12.8 * 1.6 * 1.5]);
    expect(PLAN_BACKGROUND).toBe("#eef1ea");
    expect(ORBIT_BACKGROUND).toBe("#e8eef0");
  });
});

describe("Environment（烟雾）", () => {
  test("环绕模式：可见 Sky + 由 Sky 与地面盘生成的环境贴图（frames=1、256、强度 0.7）、雾、投影太阳光、半球光；不铺网格", async () => {
    const drei = await import("@react-three/drei");
    const { container } = render(<Environment template={template} view="orbit" />);
    expect(drei.Sky).toHaveBeenCalledTimes(2);
    expect(drei.Environment).toHaveBeenCalledTimes(1);
    const props = drei.Environment.mock.calls[0][0];
    expect(props.frames).toBe(1);
    expect(props.resolution).toBe(256);
    expect(props.environmentIntensity).toBeCloseTo(0.7);
    expect(props.files).toBeUndefined();
    expect(props.preset).toBeUndefined();
    expect(drei.Grid).not.toHaveBeenCalled();
    // 环境贴图子树：一个 Sky + 一张地面盘
    const portal = container.querySelector("[data-environment]");
    expect(portal.querySelectorAll("[data-sky]")).toHaveLength(1);
    expect(portal.querySelectorAll("mesh")).toHaveLength(1);
    expect(container.querySelectorAll("fog")).toHaveLength(1);
    expect(container.querySelectorAll("hemisphereLight, hemispherelight")).toHaveLength(1);
    expect(container.querySelectorAll("directionalLight, directionallight")).toHaveLength(1);
    expect(container.querySelector("color").getAttribute("args")).toContain(ORBIT_BACKGROUND);
  });

  test("平面模式保持纸面：纸底色、无雾、无 Sky / 环境贴图、太阳光不投影、草坪 + 每块台地各一层网格", async () => {
    const drei = await import("@react-three/drei");
    const { container } = render(<Environment template={template} view="top" />);
    expect(drei.Sky).not.toHaveBeenCalled();
    expect(drei.Environment).not.toHaveBeenCalled();
    expect(drei.Grid).toHaveBeenCalledTimes(1 + template.terraces.length);
    expect(container.querySelectorAll("fog")).toHaveLength(0);
    expect(container.querySelector("color").getAttribute("args")).toContain(PLAN_BACKGROUND);
    expect(container.querySelectorAll("hemisphereLight, hemispherelight")).toHaveLength(0);
  });

  test("模板编辑（新对象、同尺寸）不重渲染天空子树；尺寸变化只影响阴影相机范围", async () => {
    const drei = await import("@react-three/drei");
    const view = render(<Environment template={template} view="orbit" />);
    const skyCalls = drei.Sky.mock.calls.length;
    view.rerender(<Environment template={{ ...template, structures: [] }} view="orbit" />);
    view.rerender(<Environment template={{ ...template, widthM: 20 }} view="orbit" />);
    expect(drei.Sky.mock.calls.length).toBe(skyCalls);
    expect(drei.Environment).toHaveBeenCalledTimes(1);
  });

  test("PlanGrid 单独导出：无台地模板只有草坪一层网格", async () => {
    const drei = await import("@react-three/drei");
    render(<PlanGrid template={{ widthM: 8, depthM: 6, terraces: [] }} />);
    expect(drei.Grid).toHaveBeenCalledTimes(1);
    expect(drei.Grid.mock.calls[0][0].args).toEqual([10, 8]);
  });
});
