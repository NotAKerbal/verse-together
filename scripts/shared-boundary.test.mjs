import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mts|cts|mjs|js|cjs|jsx)$/;
const ALLOWED_SHARED_BARE_IMPORTS = new Set();
const REQUIRE_RECEIVERS = new Set(["module", "globalThis", "global"]);

const COMPILER_OPTIONS = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowJs: true,
  allowImportingTsExtensions: true,
};

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "_generated" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSourceFiles(full));
    else if (SOURCE_EXTENSIONS.test(entry.name)) out.push(full);
  }
  return out.sort();
}

function readStringLiteral(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function scriptKindFor(filePath) {
  if (filePath.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (filePath.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(?:mjs|js|cjs)$/.test(filePath)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function isRequireCallee(expression) {
  if (ts.isIdentifier(expression) && expression.text === "require") return true;
  if (
    ts.isPropertyAccessExpression(expression) &&
    expression.name.text === "require" &&
    ts.isIdentifier(expression.expression) &&
    REQUIRE_RECEIVERS.has(expression.expression.text)
  ) {
    return true;
  }
  if (
    ts.isElementAccessExpression(expression) &&
    readStringLiteral(expression.argumentExpression) === "require" &&
    ts.isIdentifier(expression.expression) &&
    REQUIRE_RECEIVERS.has(expression.expression.text)
  ) {
    return true;
  }
  return false;
}

function importSpecifiers(source, filePath) {
  const specs = [];
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKindFor(filePath));

  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const value = readStringLiteral(node.moduleSpecifier);
      if (value !== null) specs.push(value);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const value = readStringLiteral(node.moduleReference.expression);
      if (value !== null) specs.push(value);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const value = readStringLiteral(node.argument.literal);
      if (value !== null) specs.push(value);
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isDynamicImport || isRequireCallee(node.expression)) {
        const value = readStringLiteral(node.arguments[0]);
        if (value !== null) specs.push(value);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specs;
}

function isInsideDir(dir, target) {
  const rel = path.relative(dir, target);
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

function resolveLocalModules(fromFile, spec) {
  const results = new Set();
  const base = path.resolve(path.dirname(fromFile), spec);

  const tsResolved = ts.resolveModuleName(spec, fromFile, COMPILER_OPTIONS, ts.sys).resolvedModule?.resolvedFileName;
  if (tsResolved && fs.existsSync(tsResolved) && fs.statSync(tsResolved).isFile()) {
    results.add(path.resolve(tsResolved));
  }

  try {
    const nodeResolved = createRequire(fromFile).resolve(spec);
    if (fs.existsSync(nodeResolved) && fs.statSync(nodeResolved).isFile()) {
      results.add(path.resolve(nodeResolved));
    }
  } catch {
    if (fs.existsSync(base) && fs.statSync(base).isFile()) {
      results.add(base);
    }
  }

  if (fs.existsSync(base) && fs.statSync(base).isFile()) {
    results.add(base);
  }

  return results.size > 0 ? Array.from(results).sort() : [base];
}

function findConvexSrcViolations(convexDir, srcDir, baseRoot) {
  const violations = [];
  for (const file of walkSourceFiles(convexDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"), file);
    for (const spec of specs) {
      const reachesSrc =
        spec.startsWith("@/") ||
        (spec.startsWith(".") &&
          resolveLocalModules(file, spec).some((resolved) => isInsideDir(srcDir, resolved)));
      if (reachesSrc) {
        violations.push(`${path.relative(baseRoot, file)} -> ${spec}`);
      }
    }
  }
  return violations;
}

function findSharedBoundaryViolations(sharedDir, baseRoot, allowedBareImports = ALLOWED_SHARED_BARE_IMPORTS) {
  const violations = [];
  for (const file of walkSourceFiles(sharedDir)) {
    const specs = importSpecifiers(fs.readFileSync(file, "utf8"), file);
    for (const spec of specs) {
      if (spec.startsWith(".")) {
        const escapes = resolveLocalModules(file, spec).some((resolved) => !isInsideDir(sharedDir, resolved));
        if (escapes) {
          violations.push(`${path.relative(baseRoot, file)} -> ${spec}`);
        }
      } else if (!allowedBareImports.has(spec)) {
        violations.push(`${path.relative(baseRoot, file)} -> ${spec}`);
      }
    }
  }
  return violations;
}

function findSharedCycles(sharedDir) {
  const files = walkSourceFiles(sharedDir);
  const fileSet = new Set(files);
  const adjacency = new Map();

  for (const file of files) {
    const deps = new Set();
    for (const spec of importSpecifiers(fs.readFileSync(file, "utf8"), file)) {
      if (!spec.startsWith(".")) continue;
      for (const resolved of resolveLocalModules(file, spec)) {
        if (fileSet.has(resolved)) deps.add(resolved);
      }
    }
    adjacency.set(file, Array.from(deps).sort());
  }

  const state = new Map();
  const stack = [];
  const cycles = [];

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const startIndex = stack.indexOf(next);
        const cyclePath = [...stack.slice(startIndex), next].map((entry) => path.relative(sharedDir, entry));
        cycles.push(cyclePath.join(" -> "));
      } else if (nextState === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const file of files) {
    if ((state.get(file) ?? 0) === 0) dfs(file);
  }
  return cycles;
}

function withTempWorkspace(files, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shared-boundary-test-"));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(dir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("convex modules never reach upward into web src/", () => {
  const violations = findConvexSrcViolations(path.join(root, "convex"), path.join(root, "src"), root);
  assert.deepEqual(violations, []);
});

test("shared modules stay pure with no app, alias, or bare package imports", () => {
  const violations = findSharedBoundaryViolations(path.join(root, "shared"), root);
  assert.deepEqual(violations, []);
});

test("shared modules form an acyclic dependency graph", () => {
  const cycles = findSharedCycles(path.join(root, "shared"));
  assert.deepEqual(cycles, []);
});

test("boundary guard catches whitespace-free Convex imports, bare/module.require shared imports, and ignores ordinary require methods", () => {
  withTempWorkspace(
    {
      "src/web.mjs": "export const value = 1;\n",
      "convex/bad.ts": 'import"../src/web.mjs";\n',
      "shared/badNative.ts": 'import { Text } from "react-native";\nimport { Link } from "expo-router";\nexport { Text, Link };\n',
      "shared/reviewCommonJS.js": 'module.exports = [module.require("react"), module["require"]("next")];\n',
      "shared/domain.cjs": 'const values = { require(name) { return name.length; } };\nmodule.exports = values.require("title");\n',
      "shared/a.ts": 'import { b } from "./b.ts";\nexport const a = b;\n',
      "shared/b.ts": 'import { a } from "./a.ts";\nexport const b = a;\n',
    },
    (dir) => {
      const convexViolations = findConvexSrcViolations(path.join(dir, "convex"), path.join(dir, "src"), dir);
      assert.deepEqual(convexViolations, ["convex/bad.ts -> ../src/web.mjs"]);

      const sharedViolations = findSharedBoundaryViolations(path.join(dir, "shared"), dir);
      assert.deepEqual(sharedViolations, [
        "shared/badNative.ts -> react-native",
        "shared/badNative.ts -> expo-router",
        "shared/reviewCommonJS.js -> react",
        "shared/reviewCommonJS.js -> next",
      ]);

      const cycles = findSharedCycles(path.join(dir, "shared"));
      assert.deepEqual(cycles, ["a.ts -> b.ts -> a.ts"]);
    }
  );
});

test("cycle detector matches Node CJS and TypeScript Bundler resolution without false subpath cycles", () => {
  withTempWorkspace(
    {
      "shared/a.cjs": 'module.exports = require("./b");\n',
      "shared/b/package.json": '{"main":"./runtime","types":"./types.d.ts"}\n',
      "shared/b/types.d.ts": "export type Entry = string;\n",
      "shared/b/runtime/index.js": 'module.exports = require("../../a.cjs");\n',
      "shared/subpathA.cjs": 'module.exports = require("./subpathPkg");\n',
      "shared/subpathPkg/package.json": '{"main":"./entry.cjs","exports":{"./feature":"./feature.cjs"}}\n',
      "shared/subpathPkg/entry.cjs": "module.exports = 1;\n",
      "shared/subpathPkg/feature.cjs": 'module.exports = require("../subpathA.cjs");\n',
      "shared/typeA.ts": 'import type { B } from "./typeB.mjs";\nexport type A = B;\n',
      "shared/typeB.mjs": "export const value = 1;\n",
      "shared/typeB.d.mts": 'import type { A } from "./typeA.ts";\nexport type B = A;\n',
    },
    (dir) => {
      const cycles = findSharedCycles(path.join(dir, "shared"));
      assert.deepEqual(cycles, [
        "a.cjs -> b/runtime/index.js -> a.cjs",
        "typeA.ts -> typeB.d.mts -> typeA.ts",
      ]);
    }
  );
});
