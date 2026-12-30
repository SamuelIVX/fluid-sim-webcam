// Forward pointerdown, pointermove, pointerup, pointercancel and lostpointercapture.
import type { Point } from "./transform";

function clamp(v: number) {
  return Math.max(0, Math.min(1, v));
}

export class PointerAdapter {
  private capture?: { canvas: HTMLCanvasElement; id: number };

  release() {
    const held = this.capture;
    this.capture = undefined;
    if (held?.canvas.hasPointerCapture(held.id))
      held.canvas.releasePointerCapture(held.id);
  }

  // null asks the pipeline to reset and release capture. Ignore undefined events.
  read(canvas: HTMLCanvasElement, e: PointerEvent): Point | null | undefined {
    if (e.type === "pointerdown") {
      if (this.capture || !e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.capture = { canvas, id: e.pointerId };
    } else {
      if (this.capture?.id !== e.pointerId || this.capture.canvas !== canvas)
        return;
      if (e.type !== "pointermove") return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: clamp((e.clientX - rect.left) / rect.width),
      y: clamp((e.clientY - rect.top) / rect.height),
    };
  }
}
