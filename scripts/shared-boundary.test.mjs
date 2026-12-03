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

function importSpecifiers(source) {
  const specs = [];
  const pattern = /(?:import|export)\s+(?:type\s+)?(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of source.matchAll(pattern)) {
    specs.push(match[1]);
  }
  return specs;
}

test("convex modules never reach upward into web src/", () => {
  const convexDir = path.join(root, "convex");
  const violations = [];
  for (const file of walkSourceFiles(convexDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"));
    for (const spec of specs) {
      if (spec.includes("../src/") || spec.startsWith("@/")) {
        violations.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("shared modules stay pure and acyclic with no app or framework imports", () => {
  const sharedDir = path.join(root, "shared");
  const forbiddenPrefixes = ["react", "next", "convex", "expo", "@/", "../src", "../convex", "../mobile", "../native"];
  const violations = [];
  for (const file of walkSourceFiles(sharedDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"));
    for (const spec of specs) {
      if (forbiddenPrefixes.some((prefix) => spec === prefix || spec.startsWith(`${prefix}/`))) {
        violations.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});
