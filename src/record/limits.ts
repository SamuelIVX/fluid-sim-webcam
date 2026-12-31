// Inclusive import and capture budgets. See spec 06 for the measured workloads.
export const tickRate = 60;
export const maxTicks = 36_000;
export const maxEvents = 60_000;
export const maxFileBytes = 16 * 1024 * 1024;
export const maxMotionBytes = maxFileBytes - 4096;

const encoder = new TextEncoder();
export function utf8Bytes(text: string) {
  return encoder.encode(text).byteLength;
}
export function checkFileSize(bytes: number) {
  if (bytes === 0) throw new Error("Empty motion file");
  if (bytes > maxFileBytes) throw new Error("Motion file exceeds 16 MiB");
}
export function checkMotion(json: string) {
  if (utf8Bytes(json) > maxMotionBytes)
    throw new Error(`Motion exceeds ${maxMotionBytes} UTF-8 bytes.`);
  return json;
}
