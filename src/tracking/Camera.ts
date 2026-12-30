// One camera object per permission request. Never attach a late stream to a new session.
export function cameraError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError")
      return "Camera permission denied. Allow camera access to retry.";
    if (error.name === "NotFoundError")
      return "No camera found. Connect a camera and try again.";
  }
  return "Camera unavailable. Check whether another app is using it.";
}
export class Camera {
  private stream?: MediaStream;
  private stopped = false;
  private cancel?: () => void;
  constructor(private video: HTMLVideoElement) {}
  async open(ended: () => void) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    if (this.stopped) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;
    for (const track of stream.getVideoTracks()) track.onended = ended;
    this.video.srcObject = stream;
    await this.video.play();
  }
  watch(
    capture: (
      mediaTime: number,
      timestampMs: number,
      image: () => ImageBitmap,
    ) => void,
  ) {
    const video = this.video;
    const surface = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    const ctx = surface.getContext("2d");
    if (!ctx) throw new Error("Frame capture unavailable");
    const image = () => {
      if (surface.width !== video.videoWidth) surface.width = video.videoWidth;
      if (surface.height !== video.videoHeight)
        surface.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, surface.width, surface.height);
      return surface.transferToImageBitmap();
    };
    const schedule = () => {
      if (this.stopped) return;
      if (typeof video.requestVideoFrameCallback === "function") {
        const id = video.requestVideoFrameCallback((now, meta) => {
          capture(meta.mediaTime, now, image);
          schedule();
        });
        this.cancel = () => video.cancelVideoFrameCallback(id);
      } else {
        const id = requestAnimationFrame((now) => {
          if (video.readyState >= 2) capture(video.currentTime, now, image);
          schedule();
        });
        this.cancel = () => cancelAnimationFrame(id);
      }
    };
    schedule();
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.cancel?.();
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.video.srcObject = null;
      this.stream = undefined;
    }
  }
}
