import { createContext, useContext } from "react";
import { useStore } from "zustand";

// 每个 Workbench 实例一份 store，经 context 提供给面板/卡片/场景；不用模块级单例，
// 否则测试里连续 render(<Workbench/>) 会互相泄漏历史。
const EditorStoreContext = createContext(null);

export function EditorStoreProvider({ store, children }) {
  return <EditorStoreContext.Provider value={store}>{children}</EditorStoreContext.Provider>;
}

export function useEditorStoreApi() {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error("useEditorStore 必须在 <EditorStoreProvider> 内使用");
  return store;
}

// 订阅 store 的一部分；返回对象的 selector 请用 zustand/react/shallow 的 useShallow 包裹。
export function useEditorStore(selector) {
  return useStore(useEditorStoreApi(), selector);
}
