// Canvas coordinates run down from the top. Grid edges span [0, N] from the bottom.
export interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}

export function normalizedToCanvas(
  p: Point,
  size: Size,
  mirrored: boolean,
): Point {
  return { x: (mirrored ? 1 - p.x : p.x) * size.width, y: p.y * size.height };
}
export function canvasToGrid(p: Point, size: Size, n: number): Point {
  return { x: (p.x / size.width) * n, y: (1 - p.y / size.height) * n };
}
export function normalizedToGrid(
  p: Point,
  n: number,
  mirrored: boolean,
): Point {
  // A unit canvas cancels both extents, even after a non-square resize.
  const unit = { width: 1, height: 1 };
  return canvasToGrid(normalizedToCanvas(p, unit, mirrored), unit, n);
}
