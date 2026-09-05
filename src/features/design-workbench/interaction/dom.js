// 无依赖的 DOM 小工具。焦点是否落在输入控件里：快捷键（hooks/useEditorShortcuts）与多边形绘制工具的
// 键盘监听都据此把 Enter / Esc / ⌫ / 方向键放行给浏览器。
export function isTypingTarget(target) {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}
