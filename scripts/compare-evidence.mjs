// Compare local sidecars without modifying either input.
import { readFile } from "node:fs/promises";
import { compareEvidence } from "./comparison.ts";

try {
  const [left, right, ...extra] = process.argv.slice(2);
  if (!left || !right || extra.length)
    throw new Error(
      "Usage: node scripts/compare-evidence.mjs baseline.json candidate.json",
    );
  const result = compareEvidence(
    JSON.parse(await readFile(left, "utf8")),
    JSON.parse(await readFile(right, "utf8")),
  );
  console.log(JSON.stringify(result));
  if (result.status === "incompatible") process.exitCode = 2;
} catch (error) {
  console.log(JSON.stringify({ status: "invalid", reasons: [String(error)] }));
  process.exitCode = 1;
}
