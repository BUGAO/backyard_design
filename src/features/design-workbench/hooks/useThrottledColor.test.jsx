import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { COLOR_COMMIT_INTERVAL_MS, useThrottledColor } from "./useThrottledColor.js";

describe("useThrottledColor：取色器拖动时的提交节流", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("首拍立即提交；间隔内的连续变化只更新草稿，到期提交最后一个值", () => {
    const commit = vi.fn();
    const { result } = renderHook(() => useThrottledColor("#111111", commit));
    expect(result.current[0]).toBe("#111111");
    act(() => result.current[1]({ target: { value: "#222222" } }));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenLastCalledWith("#222222");
    expect(result.current[0]).toBe("#222222");
    act(() => {
      result.current[1]("#333333");
      result.current[1]("#444444");
      result.current[1]("#555555");
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.current[0]).toBe("#555555");
    act(() => vi.advanceTimersByTime(COLOR_COMMIT_INTERVAL_MS));
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenLastCalledWith("#555555");
    // 间隔过后再次变化：又是首拍
    act(() => vi.advanceTimersByTime(COLOR_COMMIT_INTERVAL_MS));
    act(() => result.current[1]("#666666"));
    expect(commit).toHaveBeenCalledTimes(3);
    expect(commit).toHaveBeenLastCalledWith("#666666");
  });

  test("外部值变化同步到草稿；卸载时冲掉未提交的草稿；非字符串输入忽略", () => {
    const commit = vi.fn();
    const { result, rerender, unmount } = renderHook(({ value }) => useThrottledColor(value, commit), { initialProps: { value: "#111111" } });
    rerender({ value: "#abcdef" });
    expect(result.current[0]).toBe("#abcdef");
    act(() => result.current[1]({ target: { value: "#000001" } }));
    act(() => result.current[1]({ target: { value: "#000002" } }));
    expect(commit).toHaveBeenCalledTimes(1);
    act(() => result.current[1](undefined));
    act(() => result.current[1]({ target: {} }));
    expect(result.current[0]).toBe("#000002");
    unmount();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenLastCalledWith("#000002");
    act(() => vi.advanceTimersByTime(COLOR_COMMIT_INTERVAL_MS * 2));
    expect(commit).toHaveBeenCalledTimes(2);
  });
});
