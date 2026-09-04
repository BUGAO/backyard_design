import { afterEach, describe, expect, test } from "vitest";

import { clearCursor, currentCursor, registerCursorTarget, resetCursorLayers, setCursor } from "./cursor.js";

afterEach(() => resetCursorLayers());

describe("分层光标", () => {
  test("drag > ghost > hover，全清后写回空字符串（让 CSS 接管）", () => {
    setCursor("hover", "grab");
    expect(document.body.style.cursor).toBe("grab");
    setCursor("drag", "grabbing");
    expect(document.body.style.cursor).toBe("grabbing");
    setCursor("ghost", "copy");
    expect(currentCursor()).toBe("grabbing");
    clearCursor("drag");
    expect(document.body.style.cursor).toBe("copy");
    clearCursor("ghost");
    expect(document.body.style.cursor).toBe("grab");
    clearCursor("hover");
    expect(document.body.style.cursor).toBe("");
  });

  test("带 owner 的清除不会误清别人写入的值（迟到的 out 不覆盖新的 over）", () => {
    const a = {};
    const b = {};
    setCursor("hover", "grab", a);
    setCursor("hover", "grab", b);
    clearCursor("hover", a);
    expect(currentCursor()).toBe("grab");
    clearCursor("hover", b);
    expect(currentCursor()).toBe("");
    setCursor("hover", "grab", a);
    clearCursor("hover");
    expect(currentCursor()).toBe("");
  });

  test("登记的画布元素同步收到内联光标，注销后清空", () => {
    const canvas = document.createElement("canvas");
    const unregister = registerCursorTarget(canvas);
    setCursor("drag", "grabbing");
    expect(canvas.style.cursor).toBe("grabbing");
    unregister();
    expect(canvas.style.cursor).toBe("");
    setCursor("hover", "grab");
    expect(canvas.style.cursor).toBe("");
    expect(registerCursorTarget(null)).toBeTypeOf("function");
  });
});
