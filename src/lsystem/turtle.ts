// Commands produce independent pairs of endpoints, including after a branch pop.
import { limits } from "./grammar";

interface State {
  x: number;
  y: number;
  heading: number;
}
export function turtle(commands: string, angle: number) {
  if (!Number.isFinite(angle) || commands.length > limits.symbols)
    throw new RangeError("Invalid plant geometry");
  let segments = 0,
    balance = 0;
  for (const command of commands) {
    if (command === "F") segments++;
    if (command === "[") balance++;
    if (command === "]" && --balance < 0)
      throw new Error("Unbalanced brackets");
  }
  if (balance !== 0) throw new Error("Unbalanced brackets");
  if (!segments || segments > limits.segments)
    throw new RangeError("Invalid segment count");
  const vertices = new Float32Array(segments * 4);
  const stack: State[] = [];
  const turn = (angle * Math.PI) / 180;
  let x = 0,
    y = 0,
    heading = Math.PI / 2,
    i = 0;
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  function emit() {
    vertices[i++] = x;
    vertices[i++] = y;
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  for (const command of commands) {
    switch (command) {
      case "F":
      case "f":
        if (command === "F") emit();
        x += Math.cos(heading);
        y += Math.sin(heading);
        if (command === "F") emit();
        break;
      case "+":
        heading += turn;
        break;
      case "-":
        heading -= turn;
        break;
      case "[":
        stack.push({ x, y, heading });
        break;
      case "]":
        ({ x, y, heading } = stack.pop() as State);
        break;
    }
  }
  return {
    vertices,
    centerX: (left + right) / 2,
    centerY: (bottom + top) / 2,
    extent: Math.max(right - left, top - bottom),
  };
}
