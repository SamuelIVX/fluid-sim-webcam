// Exercise the real prebuild entry in disposable directories without network access.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import pins from "../../scripts/tracking-assets.json";

const pkg = "node_modules/@mediapipe/tasks-vision";
const dir = "public/mediapipe";
const script = resolve("scripts/tracking-assets.mjs");
const manifest = pins.map((p, i) => ({
  ...p,
  sha256: createHash("sha256")
    .update(Buffer.from([i, 42]))
    .digest("hex"),
}));
let cwd: string;
function put(path: string, data: string | Uint8Array) {
  writeFileSync(resolve(cwd, path), data);
}
beforeEach(() => {
  cwd = mkdtempSync(resolve(tmpdir(), "tracking-"));
  for (const d of [
    "scripts",
    dir,
    `${pkg}/wasm`,
    "node_modules/fflate",
    "node_modules/valibot",
    "node_modules/vite",
    "node_modules/mediabunny",
  ])
    mkdirSync(resolve(cwd, d), { recursive: true });
  for (const file of [
    "LICENSE",
    "package-lock.json",
    `${pkg}/package.json`,
    `${pkg}/LICENSE`,
    `${pkg}/NOTICE`,
    "node_modules/fflate/LICENSE",
    "node_modules/valibot/LICENSE.md",
    "node_modules/mediabunny/LICENSE",
    "node_modules/vite/LICENSE.md",
  ])
    copyFileSync(file, resolve(cwd, file));
  put("scripts/tracking-assets.json", JSON.stringify(manifest));
  for (const [i, p] of manifest.slice(0, 2).entries())
    put(`${pkg}/wasm/${p.name}`, Buffer.from([i, 42]));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

// Damage the destination after rename to distinguish re-reading from hashing the source twice.
function stage(model: number | "oversize" = 42, corrupt = "") {
  return spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
 import fs from "node:fs/promises";
 import {syncBuiltinESMExports} from "node:module";
 globalThis.fetch=async(url, options)=>{
   if(options.redirect !== "error") throw new Error("Unexpected redirect policy");
   console.log("download");
   const model=${JSON.stringify(model)};
   return new Response(new ReadableStream({
     start(controller){
       controller.enqueue(new Uint8Array([2]));
       controller.enqueue(model==="oversize" ? new Uint8Array(8*1024*1024) : new Uint8Array([model]));
       controller.close();
     }
   }));
 };
 const rename=fs.rename;
 fs.rename=async(from,to)=>{
 await rename(from,to);
 if(to===${JSON.stringify(`${dir}/${corrupt}`)}){const data=await fs.readFile(to);data[1]^=1;await fs.writeFile(to,data)}
 };
 syncBuiltinESMExports();
 await import(${JSON.stringify(script)});
 `,
    ],
    { cwd, encoding: "utf8" },
  );
}

test("stagedAssetIntegrity verifies clean, warm and repaired caches", () => {
  const cold = stage();
  expect(cold.status, cold.stderr).toBe(0);
  expect(cold.stdout).toContain("download");
  const warm = stage(0);
  expect(warm.status, warm.stderr).toBe(0);
  expect(warm.stdout).toBe("");
  for (const [i, p] of manifest.entries())
    expect(readFileSync(resolve(cwd, dir, p.name))).toEqual(
      Buffer.from([i, 42]),
    );
  put(`${dir}/hand_landmarker.task`, Buffer.from([2, 43]));
  const repaired = stage();
  expect(repaired.status, repaired.stderr).toBe(0);
  expect(repaired.stdout).toContain("download");
  expect(readFileSync(resolve(cwd, dir, "hand_landmarker.task"))).toEqual(
    Buffer.from([2, 42]),
  );
});
function rejected(model: number | "oversize" = 42, corrupt = "") {
  const result = stage(model, corrupt);
  expect(result.status, result.stderr).toBeGreaterThan(0);
  return result;
}
for (const [i, p] of manifest.entries()) {
  test(`reject changed source and destination ${p.name}`, () => {
    if (i < 2) put(`${pkg}/wasm/${p.name}`, Buffer.from([i, 43]));
    expect(rejected(43).stderr).toContain(
      `Source checksum mismatch for ${p.name}`,
    );
    if (i < 2) put(`${pkg}/wasm/${p.name}`, Buffer.from([i, 42]));
    expect(rejected(42, p.name).stderr).toContain(
      `Staged checksum mismatch for ${p.name}`,
    );
    expect(readdirSync(resolve(cwd, dir))).toEqual([]);
  });
}
test("reject missing and truncated sources", () => {
  const path = `${pkg}/wasm/vision_wasm_module_internal.js`;
  put(path, "");
  expect(rejected().stderr).toContain("Source checksum mismatch");
  rmSync(resolve(cwd, path));
  expect(rejected().stderr).toContain("ENOENT");
});
test("reject missing, repeated, stale and malformed pins before downloading", () => {
  for (const entries of [
    manifest.slice(1),
    [manifest[0], manifest[0], manifest[2]],
    ...[
      { version: "stale" },
      { version: undefined },
      { sha256: "PRIVATE_INPUT" },
      { source: "untrusted" },
    ].map((change) => [{ ...manifest[0], ...change }, ...manifest.slice(1)]),
  ]) {
    put("scripts/tracking-assets.json", JSON.stringify(entries));
    const result = rejected();
    expect(result.stderr).toContain("Invalid tracking manifest");
    expect(result.stderr).not.toContain("PRIVATE_INPUT");
    expect(result.stdout).toBe("");
  }
});

test("reject a stale installed package even with matching manifest pins", () => {
  put(
    "package-lock.json",
    JSON.stringify({ packages: { [pkg]: { version: "0.0.0" } } }),
  );
  expect(rejected().stderr).toContain(
    "MediaPipe version differs from lockfile",
  );
});
test("a corrupt cache cannot hide a failed replacement", () => {
  put(`${dir}/hand_landmarker.task`, Buffer.from([2, 43]));
  const result = rejected(43);
  expect(result.stderr).toContain(
    "Source checksum mismatch for hand_landmarker.task",
  );
  expect(readdirSync(resolve(cwd, dir))).toEqual([]);
});

test("reject an oversized chunked model before staging", () => {
  expect(rejected("oversize").stderr).toContain(
    "Hand model download exceeds 8 MiB",
  );
  expect(readdirSync(resolve(cwd, dir))).toEqual([]);
});
