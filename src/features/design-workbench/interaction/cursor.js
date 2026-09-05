// 分层光标：drag > tool > ghost > hover（tool = 多边形绘制等工具态的十字光标）。最高层的值写入 document.body 与已注册的画布元素；
// 全部清空时写回空字符串 ""（不是 "auto"），让 CSS（如 plan 模式的 grab）接管。
//
// 不用 drei useCursor 的原因：它是单一布尔 effect，拖拽中经过其他代理体的 over/out
// 会把 grabbing 覆盖成 grab/auto。这里每层可带 owner，迟到的 out 不会清掉别人的 over。

const PRIORITY = ["drag", "tool", "ghost", "hover"];
const layers = new Map();
const targets = new Set();

function resolve() {
  for (const layer of PRIORITY) {
    const entry = layers.get(layer);
    if (entry) return entry.value;
  }
  return "";
}

function apply() {
  const value = resolve();
  if (typeof document !== "undefined" && document.body) document.body.style.cursor = value;
  for (const element of targets) {
    if (element?.style) element.style.cursor = value;
  }
}

export function setCursor(layer, value, owner = null) {
  if (!PRIORITY.includes(layer)) return;
  layers.set(layer, { value, owner });
  apply();
}

// owner 传入时只清除同一 owner 写入的值（不同代理体之间的 over/out 乱序不会互相误清）。
export function clearCursor(layer, owner) {
  const entry = layers.get(layer);
  if (!entry) return;
  if (owner !== undefined && entry.owner !== null && entry.owner !== owner) return;
  layers.delete(layer);
  apply();
}

export function currentCursor() {
  return resolve();
}

// 把画布元素登记为光标写入目标（内联样式优先于 CSS 的 canvas 光标规则）；返回注销函数。
export function registerCursorTarget(element) {
  if (!element?.style) return () => {};
  targets.add(element);
  apply();
  return () => {
    targets.delete(element);
    element.style.cursor = "";
  };
}

export function resetCursorLayers() {
  layers.clear();
  apply();
}
