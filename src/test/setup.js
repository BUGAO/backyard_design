import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import { installStorage, memoryStorage } from "../features/design-workbench/interaction/storage.testkit.js";

// vitest 4 + Node ≥ 22 的 jsdom 环境没有可用的 localStorage（Node 的实验性访问器在无 --localstorage-file 时返回
// undefined 并打一次 ExperimentalWarning）：统一装一份内存实现，吸附偏好等持久化在测试里有处可写。
installStorage(memoryStorage());

afterEach(() => cleanup());
