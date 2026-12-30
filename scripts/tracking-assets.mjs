// Stage pinned detector binaries for Vite. Never fetch from a CDN at runtime.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const dir = "public/mediapipe";
const source = "node_modules/@mediapipe/tasks-vision";
const url =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const hash = "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1";
const file = `${dir}/hand_landmarker.task`;
await mkdir(dir, { recursive: true });
for (const name of [
  "vision_wasm_module_internal.wasm",
  "vision_wasm_module_internal.js",
]) {
  await copyFile(`${source}/wasm/${name}`, `${dir}/${name}`);
}
for (const name of ["LICENSE", "NOTICE"])
  await copyFile(`${source}/${name}`, `${dir}/${name}`);
let model;
try {
  model = await readFile(file);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const valid = (data) =>
  createHash("sha256").update(data).digest("hex") === hash;
if (!model || !valid(model)) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok)
    throw new Error(`Hand model download failed (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!valid(bytes)) throw new Error("Hand model checksum mismatch");
  await writeFile(file, bytes);
}
