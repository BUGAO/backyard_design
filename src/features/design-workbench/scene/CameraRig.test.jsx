import { render } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createBuiltinTemplate } from "../fixtures.js";
import { CameraRig, NO_INSETS, PLAN_CAMERA_HEIGHT, cameraPresetsFor, planFit } from "./cameras.jsx";

// CameraRig 在 jsdom 里跑：useThree 换成读一份可变的假 r3f 状态，drei 的相机 / controls 组件换成空组件，
// 相机与 controls.target 是真实 three 对象，断言的是 CameraPreset 两个 effect 的施加时机。
const r3f = vi.hoisted(() => ({ state: null }));
vi.mock("@react-three/fiber", () => ({ useThree: (selector) => selector(r3f.state) }));
vi.mock("@react-three/drei", () => ({ OrbitControls: () => null, OrthographicCamera: () => null }));

const template = createBuiltinTemplate();
const presets = cameraPresetsFor(template);
const desktop = { width: 1440, height: 1000 };
const bothPanels = { left: 388, right: 428, top: 110, bottom: 64 };
// 脏提示条把顶部占位推低（只动 target）；左栏收成图标栏（zoom 从 42.16 变成 63.24）
const dirtyHint = { left: 388, right: 428, top: 146, bottom: 64 };
const leftCollapsed = { left: 76, right: 428, top: 110, bottom: 64 };
const dragTarget = { kind: "terrace", id: "upper-terrace" };

function fakeState(camera, size) {
  const controls = { object: camera, target: new THREE.Vector3(), update: vi.fn(), enabled: true };
  r3f.state = { camera, controls, size: { ...size }, get: () => r3f.state };
  return controls;
}

// 同值的新 size 对象：r3f 每次 Canvas 渲染都会这样 setSize 一次。
function churnSize() {
  r3f.state = { ...r3f.state, size: { ...r3f.state.size } };
}

function rigProps(overrides = {}) {
  return {
    view: "orbit",
    template,
    presets,
    dragging: null,
    insets: NO_INSETS,
    fitToken: 0,
    onCameraChange: vi.fn(),
    controlsRef: { current: null },
    ...overrides
  };
}

const position = (camera) => camera.position.toArray().map((v) => Math.round(v * 1000) / 1000);

afterEach(() => {
  r3f.state = null;
});

describe("CameraRig：透视预设只在视角 / 预设 / 重置时施加", () => {
  test("同值 size 对象、insets 变化、模板编辑都不会把转过的环绕相机拉回预设；fitToken 才会", () => {
    const camera = new THREE.PerspectiveCamera(45, desktop.width / desktop.height, 0.1, 1000);
    const controls = fakeState(camera, desktop);
    const props = rigProps();
    const view = render(<CameraRig {...props} />);
    expect(position(camera)).toEqual(presets.orbit.position.map((v) => Math.round(v * 1000) / 1000));
    expect(controls.target.toArray()).toEqual(presets.orbit.target);
    expect(props.onCameraChange).toHaveBeenCalledTimes(1);
    expect(props.onCameraChange.mock.calls[0][0].kind).toBe("perspective");

    // 用户转了视角
    camera.position.set(1, 2, 3);
    controls.target.set(0.5, 0, 0.5);

    churnSize();
    view.rerender(<CameraRig {...props} />);
    expect(position(camera)).toEqual([1, 2, 3]);

    view.rerender(<CameraRig {...props} insets={bothPanels} />);
    expect(position(camera)).toEqual([1, 2, 3]);

    view.rerender(<CameraRig {...props} insets={dirtyHint} template={{ ...template, structures: [] }} />);
    expect(position(camera)).toEqual([1, 2, 3]);
    expect(controls.target.toArray()).toEqual([0.5, 0, 0.5]);
    expect(props.onCameraChange).toHaveBeenCalledTimes(1);

    // 重置视角 / 适应花园：fitToken 递增才重新施加预设
    view.rerender(<CameraRig {...props} insets={dirtyHint} fitToken={1} />);
    expect(position(camera)).toEqual(presets.orbit.position.map((v) => Math.round(v * 1000) / 1000));
    expect(controls.target.toArray()).toEqual(presets.orbit.target);
    expect(props.onCameraChange).toHaveBeenCalledTimes(2);
  });

  test("默认相机是正交相机时（切换中途的一轮）透视 effect 直接跳过", () => {
    const ortho = new THREE.OrthographicCamera(-720, 720, 500, -500, 0.1, 200);
    ortho.position.set(0, PLAN_CAMERA_HEIGHT, 0);
    fakeState(ortho, desktop);
    const props = rigProps();
    render(<CameraRig {...props} />);
    expect(position(ortho)).toEqual([0, PLAN_CAMERA_HEIGHT, 0]);
    expect(props.onCameraChange).not.toHaveBeenCalled();
  });
});

describe("CameraRig：正交拟合按值记忆、拖拽期间冻结", () => {
  test("同值 size 对象不重新拟合；insets 变化在拖拽中途不生效、松手后才施加；适应花园回到 fit", () => {
    const camera = new THREE.OrthographicCamera(-720, 720, 500, -500, 0.1, 200);
    const controls = fakeState(camera, desktop);
    const props = rigProps({ view: "top", insets: bothPanels });
    const view = render(<CameraRig {...props} />);
    const fit = planFit({ template, size: desktop, insets: bothPanels });
    expect(camera.zoom).toBe(fit.zoom);
    expect(position(camera)).toEqual([fit.target[0], PLAN_CAMERA_HEIGHT, fit.target[2]]);
    expect(controls.target.toArray()).toEqual(fit.target);
    expect(props.onCameraChange).toHaveBeenCalledTimes(1);
    expect(props.onCameraChange.mock.calls[0][0]).toMatchObject({ kind: "orthographic", zoom: fit.zoom });

    // 用户缩放 + 平移
    camera.zoom = 71.695;
    camera.position.set(2, PLAN_CAMERA_HEIGHT, -1);
    controls.target.set(2, 0, -1);

    churnSize();
    view.rerender(<CameraRig {...props} />);
    expect(camera.zoom).toBe(71.695);

    // 拖拽开始（建造模式拖台地）：第一帧置脏 / 面板开合导致 insets 变化，相机不能动
    churnSize();
    view.rerender(<CameraRig {...props} dragging={dragTarget} />);
    expect(camera.zoom).toBe(71.695);
    view.rerender(<CameraRig {...props} dragging={dragTarget} insets={dirtyHint} />);
    view.rerender(<CameraRig {...props} dragging={dragTarget} insets={leftCollapsed} />);
    expect(camera.zoom).toBe(71.695);
    expect(position(camera)).toEqual([2, PLAN_CAMERA_HEIGHT, -1]);
    expect(controls.target.toArray()).toEqual([2, 0, -1]);
    expect(props.onCameraChange).toHaveBeenCalledTimes(1);

    // 松手：拖拽期间变化的拟合值这时才施加
    view.rerender(<CameraRig {...props} dragging={null} insets={leftCollapsed} />);
    const refit = planFit({ template, size: desktop, insets: leftCollapsed });
    expect(refit.zoom).not.toBe(fit.zoom);
    expect(camera.zoom).toBe(refit.zoom);
    expect(controls.target.toArray()).toEqual(refit.target);
    expect(props.onCameraChange).toHaveBeenCalledTimes(2);

    // 静止时同值 size 对象、模板编辑仍不重新拟合
    camera.zoom = 50;
    churnSize();
    view.rerender(<CameraRig {...props} dragging={null} insets={leftCollapsed} template={{ ...template, structures: [] }} />);
    expect(camera.zoom).toBe(50);

    // 适应花园
    view.rerender(<CameraRig {...props} dragging={null} insets={leftCollapsed} fitToken={1} />);
    expect(camera.zoom).toBe(refit.zoom);
    expect(props.onCameraChange).toHaveBeenCalledTimes(3);
  });

  test("视角切回环绕（plan=false）时正交 effect 跳过，不碰仍是默认相机的正交相机", () => {
    const camera = new THREE.OrthographicCamera(-720, 720, 500, -500, 0.1, 200);
    fakeState(camera, desktop);
    const props = rigProps({ view: "top", insets: bothPanels });
    const view = render(<CameraRig {...props} />);
    camera.zoom = 55;
    view.rerender(<CameraRig {...props} view="orbit" />);
    expect(camera.zoom).toBe(55);
    expect(props.onCameraChange).toHaveBeenCalledTimes(1);
  });
});
