import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

import { registerCursorTarget } from "./cursor.js";

// Canvas 内部组件：把 r3f 的 get() 交给外部 ref。
// 暴露 get() 而不缓存 camera 对象——切换到 <OrthographicCamera makeDefault> 后
// state.camera 是新对象，每次求射线都要取当前相机；controls 同理（drei 会随相机重建）。
// 同时把画布元素登记为光标写入目标，内联光标能覆盖 plan 模式的 CSS 光标。
export function CameraBridge({ bridgeRef }) {
  const get = useThree((state) => state.get);
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    if (!bridgeRef) return undefined;
    const bridge = {
      get() {
        const state = get();
        return { camera: state.camera, gl: state.gl, size: state.size, controls: state.controls };
      }
    };
    bridgeRef.current = bridge;
    return () => {
      if (bridgeRef.current === bridge) bridgeRef.current = null;
    };
  }, [bridgeRef, get]);

  useEffect(() => registerCursorTarget(gl?.domElement), [gl]);

  return null;
}
