import { OrbitControls, OrthographicCamera } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { templateSize } from "../geometry.js";

// 正交平面（plan）模式相机高度：远高于任何植物/结构，near/far 覆盖 60m 深度。
export const PLAN_CAMERA_HEIGHT = 60;
// 自由矩形（未被面板遮挡的画布区域）小于这个像素数时忽略 insets，整幅拟合（移动端兜底）。
export const PLAN_MIN_FREE_PX = 240;
// 拟合时花园四周留白（米）。
export const PLAN_MARGIN_M = 1;
export const NO_INSETS = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });

export function cameraPresetsFor(template) {
  const { widthM, depthM } = templateSize(template);
  const size = Math.max(widthM, depthM, 8);
  return {
    orbit: { position: [size * 0.6, size * 0.5, size * 0.75], target: [0, 0.55, 0] },
    front: { position: [0, size * 0.27, size * 0.85], target: [0, 0.6, -size * 0.12] },
    // 俯视：几乎正上方（z 微偏使屏幕上方=北），高度足以容纳整个花园
    top: { position: [0, size * 1.25, 0.02], target: [0, 0, 0] }
  };
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor || 0; // `|| 0` 把 -0 归一成 0，data-camera JSON 更稳定
}

// 按自由矩形拟合：r3f 正交相机的 frustum 就是像素尺寸，所以 1 世界米 = zoom 像素。
// insets 是左右面板 / 顶栏 / 底部工具条占掉的像素；花园被居中放进剩下的自由矩形。
// 返回 { zoom, target }：target 是相机注视点（世界坐标，y=0）。
export function planFit({ template, size, insets = NO_INSETS, marginM = PLAN_MARGIN_M }) {
  const { widthM, depthM } = templateSize(template);
  const width = Math.max(size?.width || 0, 0);
  const height = Math.max(size?.height || 0, 0);
  let ins = insets || NO_INSETS;
  let freeW = width - ins.left - ins.right;
  let freeH = height - ins.top - ins.bottom;
  if (freeW < PLAN_MIN_FREE_PX || freeH < PLAN_MIN_FREE_PX) {
    ins = NO_INSETS;
    freeW = width;
    freeH = height;
  }
  const raw = Math.min(freeW / (widthM + 2 * marginM), freeH / (depthM + 2 * marginM));
  const zoom = Number.isFinite(raw) && raw > 0 ? Math.max(round(raw, 2), 0.01) : 1;
  // 自由区中心相对画布中心的偏移（px）：右为正、下为正；up=-Z 时屏幕下方 = 世界 +Z。
  const dx = (ins.left - ins.right) / 2;
  const dy = (ins.top - ins.bottom) / 2;
  return { zoom, target: [round(-dx / zoom), 0, round(-dy / zoom)] };
}

// 写进 section[data-camera] 的相机快照（Playwright 断言的抓手）。
export function cameraSnapshot(camera, target) {
  return {
    kind: camera.isOrthographicCamera ? "orthographic" : "perspective",
    zoom: round(Number.isFinite(camera.zoom) ? camera.zoom : 1),
    target: [round(target[0]), round(target[1]), round(target[2])],
    position: [round(camera.position.x), round(camera.position.y), round(camera.position.z)]
  };
}

// 两种视角各自的鼠标 / 触摸映射（模块级常量：r3f 按引用比较对象 prop，避免每帧重设）。
const ORBIT_MOUSE = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const PLAN_MOUSE = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const ORBIT_TOUCH = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const PLAN_TOUCH = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };

// 相机装置：
//   - view === "top" 时挂一个 OrthographicCamera makeDefault（up=-Z：屏幕上方 = 北）；卸载时 drei 自动恢复透视相机。
//   - 同一个 OrbitControls 服务两种相机（默认相机一换 drei 就重建 controls），按 view 切换 props：
//     plan 模式左键平移、禁止旋转、无阻尼、滚轮朝指针缩放、maxPolarAngle=π（否则每帧被拉偏）。
//   - CameraPreset 在 view / 预设 / fitToken 变化时重新施加透视预设，在 view / 拟合值 / fitToken 变化时重新施加
//     正交拟合，并通过 onCameraChange 汇报。拟合值按数值记忆化，拖拽期间冻结（见下）。
export function CameraRig({ view, template, presets, dragging, insets, fitToken, onCameraChange, controlsRef }) {
  const plan = view === "top";
  // 只订阅像素宽高，不订阅 size 对象：r3f 的 Canvas 每次渲染都会 setSize 一个同值的新对象
  // （configure() 里 is.equ 因 react-use-measure 的 x/y/right/bottom 多余键而失败），按引用记忆化
  // 会让拟合在每次 UI 状态变化（选中、状态栏、拖拽帧）后都"变化"，把用户的视角拉回预设。
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  const { left: insetLeft, right: insetRight, top: insetTop, bottom: insetBottom } = insets || NO_INSETS;
  // 只依赖花园尺寸、画布像素尺寸与 insets 数值：编辑床位 / 结构不会触发重新拟合。
  const fit = useMemo(
    () =>
      planFit({
        template: { widthM, depthM },
        size: { width, height },
        insets: { left: insetLeft, right: insetRight, top: insetTop, bottom: insetBottom }
      }),
    [widthM, depthM, width, height, insetLeft, insetRight, insetTop, insetBottom]
  );
  // 拖拽期间冻结拟合：中途的 insets / 画布尺寸变化（面板开合、窗口 resize）不能重设正交相机——
  // 拖拽工具按当前相机投射线、抓取偏移在旧相机下算出，相机一跳被拖对象就跳；松手（dragging 回到 null）
  // 后再生效。<OrthographicCamera> 的 position / zoom 与 controls 的缩放上下限同样用冻结后的值。
  const frozenFitRef = useRef(fit);
  if (!dragging) frozenFitRef.current = fit;
  const appliedFit = frozenFitRef.current;
  // 预设按值稳定：模板对象每次编辑都会换引用，但预设数值只随花园尺寸变化。
  const rawPreset = presets[view] || presets.orbit;
  const presetKey = JSON.stringify(rawPreset);
  const preset = useMemo(() => JSON.parse(presetKey), [presetKey]);

  const changeRef = useRef(onCameraChange);
  changeRef.current = onCameraChange;
  const handleEnd = useCallback((event) => {
    const controls = event?.target;
    if (!controls?.object || !controls.target) return;
    changeRef.current?.(cameraSnapshot(controls.object, controls.target.toArray()));
  }, []);

  return (
    <>
      {plan ? (
        <OrthographicCamera
          makeDefault
          up={[0, 0, -1]}
          near={0.1}
          far={200}
          position={[appliedFit.target[0], PLAN_CAMERA_HEIGHT, appliedFit.target[2]]}
          zoom={appliedFit.zoom}
        />
      ) : null}
      <CameraPreset plan={plan} preset={preset} fit={appliedFit} fitToken={fitToken} changeRef={changeRef} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={!dragging}
        enableDamping={!plan}
        enableRotate={!plan}
        screenSpacePanning
        mouseButtons={plan ? PLAN_MOUSE : ORBIT_MOUSE}
        touches={plan ? PLAN_TOUCH : ORBIT_TOUCH}
        minDistance={3}
        maxDistance={plan ? PLAN_CAMERA_HEIGHT * 2 : maxDistance}
        minZoom={appliedFit.zoom * 0.5}
        maxZoom={appliedFit.zoom * 6}
        zoomToCursor={plan}
        maxPolarAngle={plan ? Math.PI : Math.PI * 0.49}
        onEnd={handleEnd}
      />
    </>
  );
}

// 施加位姿后的收尾：注视点、绑定了当前相机的 controls（避免碰到即将被 dispose 的旧实例）、汇报快照。
function settleCamera(camera, controls, target, changeRef) {
  camera.lookAt(...target);
  if (controls && controls.object === camera) {
    controls.target.set(...target);
    controls.update();
  }
  changeRef.current?.(cameraSnapshot(camera, target));
}

// 按当前默认相机类型施加透视预设或正交拟合。默认相机与 controls 都从 r3f 状态取：
// makeDefault 换相机 / 重建 controls 时会各触发一次重渲染，不匹配的那一轮直接跳过。
// 两个 effect 分开：透视预设绝不依赖 fit（面板开合、脏提示、状态栏变化都不能把用户转过的环绕视角拉回预设），
// 正交拟合只在视角切换、拟合值变化与「适应花园」时重新施加。
function CameraPreset({ plan, preset, fit, fitToken, changeRef }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  const get = useThree((s) => s.get);

  useEffect(() => {
    if (plan || !camera.isPerspectiveCamera) return;
    // plan 期间窗口 resize 只会更新当时的默认（正交）相机，切回时手动修正透视相机的 aspect。
    const { width, height } = get().size;
    camera.up.set(0, 1, 0);
    if (width > 0 && height > 0) camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.position.set(...preset.position);
    settleCamera(camera, controls, preset.target, changeRef);
  }, [camera, controls, get, plan, preset, fitToken, changeRef]);

  useEffect(() => {
    if (!plan || !camera.isOrthographicCamera) return;
    camera.up.set(0, 0, -1);
    camera.position.set(fit.target[0], PLAN_CAMERA_HEIGHT, fit.target[2]);
    camera.zoom = fit.zoom;
    camera.updateProjectionMatrix();
    settleCamera(camera, controls, fit.target, changeRef);
  }, [camera, controls, plan, fit, fitToken, changeRef]);

  return null;
}
