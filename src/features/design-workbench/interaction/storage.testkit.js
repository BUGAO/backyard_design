// 单测用的内存 localStorage：vitest 4 的 jsdom 环境不暴露 jsdom 的 localStorage，全局的 localStorage 是
// Node 自带的实验性实现（无 --localstorage-file 时访问返回 undefined 并打一次 ExperimentalWarning）。
// 吸附偏好（interactionStore.snap → "garden.snap"）的持久化在测试里用 installStorage 把它装到全局上顶替。
export function memoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(String(key)) ? map.get(String(key)) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    }
  };
}

// 每次访问都抛错的存储（隐私模式 / 被策略禁用）：验证读写都被 try/catch 兜住。
export function blockedStorage(message = "storage blocked") {
  const fail = () => {
    throw new Error(message);
  };
  return { length: 0, key: fail, getItem: fail, setItem: fail, removeItem: fail, clear: fail };
}

// 把替身装到全局（globalThis.localStorage，即生产代码读取偏好的地方）上；value 传 undefined 模拟完全没有
// localStorage 的环境。返回 restore()，恢复原来的属性描述符（Node 的实验性访问器）。
export function installStorage(value, target = globalThis) {
  const original = Object.getOwnPropertyDescriptor(target, "localStorage");
  Object.defineProperty(target, "localStorage", { value, configurable: true, enumerable: true, writable: true });
  return () => {
    if (original) Object.defineProperty(target, "localStorage", original);
    else delete target.localStorage;
  };
}
