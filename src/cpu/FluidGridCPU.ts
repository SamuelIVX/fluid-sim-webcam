// One ghost cell surrounds the interior 1..N on each axis.
export function makeGrid(N = 128) {
  if (!Number.isSafeInteger(N) || N < 1)
    throw new RangeError("Invalid grid size");
  const stride = N + 2;
  const field = () => new Float32Array(stride * stride);
  return {
    N,
    stride,
    index: (i: number, j: number) => i + stride * j,
    u: field(),
    v: field(),
    dye: field(),
    du: field(),
    dv: field(),
    ink: field(),
    u0: field(),
    v0: field(),
    dye0: field(),
    pressure: field(),
    div: field(),
    scratch: field(),
    curl: undefined as Float32Array | undefined,
  };
}
export type FluidGridCPU = ReturnType<typeof makeGrid>;
