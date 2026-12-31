// Produce one labeled, four-panel PNG from a single retained solver tick.
import type { Panel } from "./FieldVisualizer";
export function contactSheet(fields: Panel[], canvas: HTMLCanvasElement) {
  if (
    fields.length !== 4 ||
    new Set(fields.map((f) => f.key)).size !== 4 ||
    new Set(fields.map((f) => f.tick)).size !== 1
  )
    throw new Error("Incomplete or mixed snapshot");
  canvas.width = 1200;
  canvas.height = 1392;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#050e1b";
  ctx.fillRect(0, 0, 1200, 1392);
  ctx.font = "bold 32px system-ui";
  ctx.fillStyle = "#f2f7ff";
  ctx.fillText("Inside a fluid tick", 48, 55);
  ctx.font = "20px system-ui";
  ctx.fillStyle = "#56dcff";
  ctx.fillText("− Negative", 680, 53);
  ctx.fillStyle = "#ffb54a";
  ctx.fillText("+ Positive", 815, 53);
  ctx.fillStyle = "#adbed4";
  ctx.fillText("√ magnitude", 945, 53);
  fields.forEach(({ pixels, label, scale, max }, i) => {
    const x = 48 + (i % 2) * 568,
      y = 116 + Math.floor(i / 2) * 644;
    ctx.font = "bold 24px system-ui";
    ctx.fillStyle = "#e2efff";
    ctx.fillText(label, x, y);
    const tile = canvas.ownerDocument.createElement("canvas");
    tile.width = tile.height = Math.sqrt(pixels.length / 4);
    const brush = tile.getContext("2d");
    if (!brush) throw new Error("Canvas unavailable");
    brush.putImageData(new ImageData(pixels, tile.width), 0, 0);
    ctx.drawImage(tile, x, y + 17, 536, 536);
    ctx.fillStyle = "#b4c6df";
    ctx.font = "18px monospace";
    ctx.fillText(
      `Peak ${max.toPrecision(4)}    Scale ${scale.toPrecision(4)}`,
      x,
      y + 584,
    );
  });
  return canvas.toDataURL("image/png");
}
