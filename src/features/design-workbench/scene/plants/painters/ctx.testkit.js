// 测试工具：记录型 Canvas 2D 上下文。jsdom 没有 Canvas 2D 实现，画笔测试用它把每次调用（方法名 + 四舍五入的参数、
// 属性赋值）记成一张操作表：既能断言"画了东西 / 烘焙了明暗"，也能逐项比对两次绘制是否一模一样（确定性）。
// 渐变对象返回一个只记录 addColorStop 的桩。

function round(value) {
  if (typeof value === "number") return Math.round(value * 1000) / 1000;
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && value.__gradient) return `gradient#${value.__gradient}`;
  return String(value);
}

export function createRecordingContext() {
  const ops = [];
  let gradients = 0;
  const state = {};
  const gradient = (kind, args) => {
    gradients += 1;
    const id = gradients;
    ops.push([kind, ...args.map(round), `gradient#${id}`]);
    return {
      __gradient: id,
      addColorStop(offset, color) {
        ops.push(["addColorStop", `gradient#${id}`, round(offset), color]);
      }
    };
  };
  return new Proxy(state, {
    get(target, prop) {
      if (prop === "ops") return ops;
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return (...args) => gradient(prop, args);
      if (prop === "canvas") return { width: 512, height: 512 };
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop in target) return target[prop];
      return (...args) => {
        ops.push([prop, ...args.map(round)]);
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      ops.push(["set", prop, round(value)]);
      return true;
    }
  });
}

// 操作表里方法 name 的调用次数
export function countOps(ctx, name) {
  return ctx.ops.filter((op) => op[0] === name).length;
}

// 是否设置过某个属性值（例如 globalCompositeOperation = "source-atop"）
export function hasSet(ctx, prop, value) {
  return ctx.ops.some((op) => op[0] === "set" && op[1] === prop && op[2] === value);
}
