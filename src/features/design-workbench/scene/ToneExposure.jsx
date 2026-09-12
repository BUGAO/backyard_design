import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

// 按视角设置渲染器的色调映射曝光（ACES）：
//   - 环绕 / 正面：太阳 1.9 + PMREM 0.7 + 半球 0.5 + 环境 0.15 在曝光 1.0 下把草坪压成粉白（阶段 2C 集成截图复审），
//     降到 ORBIT_EXPOSURE 后草坪 / 床土回到中等饱和度，阴影对比保留；雾与背景色在色调映射之后混合，不受影响。
//   - 平面（正交）：Environment 的平面灯光（环境 0.9 + 无阴影平行光 1.6）按曝光 1.0 设计，纸底 / 网格 / 足迹对比
//     由 verify-plan-mode 的像素断言把关，保持 PLAN_EXPOSURE = 1。
// 只在 Canvas 内挂载（GardenWorld）；jsdom 测试里 GardenScene 用占位 div 代替 Canvas，本组件不会被渲染。
// 阶段 3：0.8 → 0.74。草坪压深后整园仍偏"过曝"（挡土墙灰白、远处草坪发亮），再降一档让草坪 / 床土的饱和度回来、
// 阴影对比略强；植物卡的烘焙明暗在 0.72–0.85 之间都能接受（阶段 2C 曝光探针 dist/verify/exposure-probe）。
export const ORBIT_EXPOSURE = 0.74;
export const PLAN_EXPOSURE = 1;

export function exposureFor(view) {
  return view === "top" ? PLAN_EXPOSURE : ORBIT_EXPOSURE;
}

export function ToneExposure({ view }) {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    if (!gl) return undefined;
    const previous = gl.toneMappingExposure;
    gl.toneMappingExposure = exposureFor(view);
    return () => {
      gl.toneMappingExposure = previous;
    };
  }, [gl, view]);
  return null;
}
