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
  const staticPattern = /(?:import|export)\s+(?:type\s+)?(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicPattern = /(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of source.matchAll(staticPattern)) {
    specs.push(match[1]);
  }
  for (const match of source.matchAll(dynamicPattern)) {
    specs.push(match[1]);
  }
  return specs;
}

function isInsideDir(dir, target) {
  const rel = path.relative(dir, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function matchesPrefix(spec, prefix) {
  return prefix.endsWith("/") ? spec.startsWith(prefix) : spec === prefix || spec.startsWith(`${prefix}/`);
}

test("convex modules never reach upward into web src/", () => {
  const convexDir = path.join(root, "convex");
  const srcDir = path.join(root, "src");
  const violations = [];
  for (const file of walkSourceFiles(convexDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"));
    for (const spec of specs) {
      const reachesSrc =
        spec.startsWith("@/") || (spec.startsWith(".") && isInsideDir(srcDir, path.resolve(path.dirname(file), spec)));
      if (reachesSrc) {
        violations.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("shared modules stay pure and acyclic with no app or framework imports", () => {
  const sharedDir = path.join(root, "shared");
  const forbiddenPrefixes = ["react", "next", "convex", "expo", "@/"];
  const violations = [];
  for (const file of walkSourceFiles(sharedDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"));
    for (const spec of specs) {
      const escapesShared = spec.startsWith(".") && !isInsideDir(sharedDir, path.resolve(path.dirname(file), spec));
      const usesForbidden = forbiddenPrefixes.some((prefix) => matchesPrefix(spec, prefix));
      if (escapesShared || usesForbidden) {
        violations.push(`${path.relative(root, file)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});
