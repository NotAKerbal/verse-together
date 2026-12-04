import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "_generated" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSourceFiles(full));
    else if (/\.(?:ts|tsx|mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("convex backend modules do not disable TypeScript with @ts-nocheck", () => {
  const convexDir = path.join(root, "convex");
  const violations = [];
  for (const file of walkSourceFiles(convexDir)) {
    const content = fs.readFileSync(file, "utf8");
    if (/@ts-nocheck/.test(content)) {
      violations.push(path.relative(root, file));
    }
  }
  assert.deepEqual(violations, []);
});
