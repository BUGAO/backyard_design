import { RotateCcw, ScanEye, ZoomIn } from "lucide-react";

// 视角工具条：aria-label（3D 视角控制 / 环绕视角 / 正面视角 / 俯视视角 / 重置视角）被测试与脚本使用，必须保留。
export function SceneToolbar({ view, onView, onReset }) {
  return (
    <div className="scene-view-toolbar" aria-label="3D 视角控制">
      <button type="button" className={view === "orbit" ? "active" : ""} onClick={() => onView("orbit")} aria-label="环绕视角">
        <ScanEye size={15} /> 环绕
      </button>
      <button type="button" className={view === "front" ? "active" : ""} onClick={() => onView("front")} aria-label="正面视角">
        <ZoomIn size={15} /> 正面
      </button>
      <button type="button" className={view === "top" ? "active" : ""} onClick={() => onView("top")} aria-label="俯视视角">
        <ZoomIn size={15} /> 俯视
      </button>
      <button type="button" onClick={() => onReset()} aria-label="重置视角">
        <RotateCcw size={15} />
      </button>
    </div>
  );
}
