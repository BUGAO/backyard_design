import { render } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

// useThree 在 Canvas 外不可用：用一个假的渲染器状态代替（与 CameraRig.test 的做法一致）。
const gl = { toneMappingExposure: 1 };
vi.mock("@react-three/fiber", () => ({
  useThree: (selector) => selector({ gl })
}));

const { ORBIT_EXPOSURE, PLAN_EXPOSURE, ToneExposure, exposureFor } = await import("./ToneExposure.jsx");

describe("ToneExposure（按视角的色调映射曝光）", () => {
  test("环绕 / 正面视角曝光低于 1（草坪不再粉白），平面视角保持 1（纸底 / 足迹对比由 verify-plan-mode 把关）", () => {
    expect(ORBIT_EXPOSURE).toBeGreaterThan(0.6);
    expect(ORBIT_EXPOSURE).toBeLessThan(1);
    expect(PLAN_EXPOSURE).toBe(1);
    expect(exposureFor("orbit")).toBe(ORBIT_EXPOSURE);
    expect(exposureFor("front")).toBe(ORBIT_EXPOSURE);
    expect(exposureFor(undefined)).toBe(ORBIT_EXPOSURE);
    expect(exposureFor("top")).toBe(PLAN_EXPOSURE);
  });

  test("挂载后写入 gl.toneMappingExposure，切换视角随之更新，卸载时还原", () => {
    gl.toneMappingExposure = 1;
    const { rerender, unmount } = render(<ToneExposure view="orbit" />);
    expect(gl.toneMappingExposure).toBe(ORBIT_EXPOSURE);
    rerender(<ToneExposure view="top" />);
    expect(gl.toneMappingExposure).toBe(PLAN_EXPOSURE);
    rerender(<ToneExposure view="front" />);
    expect(gl.toneMappingExposure).toBe(ORBIT_EXPOSURE);
    unmount();
    expect(gl.toneMappingExposure).toBe(1);
  });
});
