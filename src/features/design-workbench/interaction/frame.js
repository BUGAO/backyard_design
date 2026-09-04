// rAF 节流小工具（拖拽工具与拖入区共用）：没有 requestAnimationFrame 的环境（node 测试）
// 退化为 setTimeout；每次调用时才读取全局，测试可以用 vi.stubGlobal 打桩。

export function requestFrame(callback) {
  return typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : setTimeout(callback, 16);
}

export function cancelFrame(handle) {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
  else clearTimeout(handle);
}
