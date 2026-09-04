import { OrbitControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

import { templateSize } from "../geometry.js";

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

// 相机装置：预设相机位姿 + 环绕控制。今天就是拆分前的 CameraPreset + OrbitControls；
// 阶段 1 平面模式 agent 在这里加正交相机与 planFit（insets 是为它预留的透传参数）。
export function CameraRig({ view, template, presets, dragging, insets, controlsRef }) {
  const preset = presets[view];
  const { widthM, depthM } = templateSize(template);
  const maxDistance = Math.max(widthM, depthM) * 1.6;
  return (
    <>
      <CameraPreset preset={preset} controls={controlsRef} />
      <OrbitControls
        ref={controlsRef}
        target={preset.target}
        minDistance={3}
        maxDistance={maxDistance}
        maxPolarAngle={Math.PI * 0.49}
        enabled={!dragging}
        enableDamping
        makeDefault
      />
    </>
  );
}

function CameraPreset({ preset, controls }) {
  const { camera } = useThree();

  useEffect(() => {
    camera.position.set(...preset.position);
    camera.lookAt(...preset.target);
    if (controls.current) {
      controls.current.target.set(...preset.target);
      controls.current.update();
    }
  }, [camera, controls, preset]);

  return null;
}
