// Verify source and destination separately. Never learn pins from build output.
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import * as v from "valibot";

const dir = "public/mediapipe";
const dependency = "@mediapipe/tasks-vision";
const source = `node_modules/${dependency}`;
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
/** @param {string} path @returns {Promise<unknown>} */
async function json(path) {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in ${path}`);
  }
}
const installed = v.parse(
  v.object({ version: v.pipe(v.string(), v.nonEmpty()) }),
  await json(`${source}/package.json`),
);
const lock = v.safeParse(
  v.object({
    packages: v.object({
      [source]: v.object({ version: v.literal(installed.version) }),
    }),
  }),
  await json("package-lock.json"),
);
if (!lock.success) throw new Error("MediaPipe version differs from lockfile");
/** @param {string} name @param {string} origin @param {string} release */
function pin(name, origin, release) {
  return v.strictObject({
    name: v.literal(name),
    source: v.literal(origin),
    version: v.literal(release),
    sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
  });
}
const manifest = v.safeParse(
  v.strictTuple([
    pin("vision_wasm_module_internal.js", dependency, installed.version),
    pin("vision_wasm_module_internal.wasm", dependency, installed.version),
    pin("hand_landmarker.task", modelUrl, "1"),
  ]),
  await json("scripts/tracking-assets.json"),
);
if (!manifest.success)
  throw new Error("Invalid tracking manifest or MediaPipe version");
const assets = manifest.output;
/** @param {Uint8Array} data @param {string} digest */
const valid = (data, digest) =>
  createHash("sha256").update(data).digest("hex") === digest;
/** @param {string} file @param {string} digest */
async function model(file, digest) {
  try {
    const cache = await readFile(file);
    if (valid(cache, digest)) return cache;
    await rm(file);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  const response = await fetch(modelUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok || !response.body)
    throw new Error(`Hand model download failed (${response.status})`);
  // The pinned model is 7,819,105 bytes. Bound the actual stream even
  // when Content-Length is absent or describes a compressed response.
  const bytes = new Uint8Array(8 * 1024 * 1024);
  let used = 0;
  for await (const chunk of response.body) {
    if (chunk.byteLength > bytes.length - used)
      throw new Error("Hand model download exceeds 8 MiB");
    bytes.set(chunk, used);
    used += chunk.byteLength;
  }
  return bytes.subarray(0, used);
}
await mkdir(dir, { recursive: true });
const published = [];
const temp = await mkdtemp(`${dir}/.stage-`);
try {
  for (const { name, source: origin, sha256 } of assets) {
    const bytes =
      origin === dependency
        ? await readFile(`${source}/wasm/${name}`)
        : await model(`${dir}/${name}`, sha256);
    if (!valid(bytes, sha256))
      throw new Error(`Source checksum mismatch for ${name}`);
    await writeFile(`${temp}/${name}`, bytes);
  }
  for (const { name, sha256 } of assets) {
    const file = `${dir}/${name}`;
    await rename(`${temp}/${name}`, file);
    published.push(file);
    if (!valid(await readFile(file), sha256))
      throw new Error(`Staged checksum mismatch for ${name}`);
  }
  for (const name of ["LICENSE", "NOTICE"])
    await copyFile(`${source}/${name}`, `${dir}/${name}`);
  for (const [pkg, license] of [
    ["fflate", "LICENSE"],
    ["valibot", "LICENSE.md"],
    ["mediabunny", "LICENSE"],
    ["vite", "LICENSE.md"],
  ]) {
    await copyFile(
      `node_modules/${pkg}/${license}`,
      `${dir}/${pkg}-LICENSE.txt`,
    );
  }
  await copyFile("LICENSE", `${dir}/project-LICENSE.txt`);
} catch (error) {
  for (const file of published) await rm(file, { force: true });
  throw error;
} finally {
  await rm(temp, { recursive: true, force: true });
}
