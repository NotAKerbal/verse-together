import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import enhancedResolve from "enhanced-resolve";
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

const NEXT_WEBPACK_EXTENSIONS = [".js", ".mjs", ".tsx", ".ts", ".jsx", ".json", ".wasm"];

const webpackClientResolve = enhancedResolve.create.sync({
  fileSystem: fs,
  extensions: NEXT_WEBPACK_EXTENSIONS,
  mainFields: ["browser", "module", "main"],
  conditionNames: ["import", "require", "webpack", "browser", "default"],
});

const webpackServerEsmResolve = enhancedResolve.create.sync({
  fileSystem: fs,
  extensions: NEXT_WEBPACK_EXTENSIONS,
  mainFields: ["module", "main"],
  conditionNames: ["import", "require", "webpack", "node", "default"],
});

const webpackServerCjsResolve = enhancedResolve.create.sync({
  fileSystem: fs,
  extensions: NEXT_WEBPACK_EXTENSIONS,
  mainFields: ["main", "module"],
  conditionNames: ["require", "import", "webpack", "node", "default"],
});

const WEBPACK_RESOLVERS = [webpackClientResolve, webpackServerEsmResolve, webpackServerCjsResolve];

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

function unwrapExpression(node) {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isRequireCallee(rawExpression) {
  const expression = unwrapExpression(rawExpression);
  if (ts.isIdentifier(expression) && expression.text === "require") return true;
  if (ts.isPropertyAccessExpression(expression) && expression.name.text === "require") {
    const receiver = unwrapExpression(expression.expression);
    return ts.isIdentifier(receiver) && REQUIRE_RECEIVERS.has(receiver.text);
  }
  if (
    ts.isElementAccessExpression(expression) &&
    readStringLiteral(unwrapExpression(expression.argumentExpression)) === "require"
  ) {
    const receiver = unwrapExpression(expression.expression);
    return ts.isIdentifier(receiver) && REQUIRE_RECEIVERS.has(receiver.text);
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

function addResolvedFile(candidate, results) {
  if (typeof candidate === "string" && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    results.add(path.resolve(candidate));
  }
}

function resolveLocalModules(fromFile, spec) {
  const results = new Set();
  const fromDir = path.dirname(fromFile);
  const base = path.resolve(fromDir, spec);

  const tsResolved = ts.resolveModuleName(spec, fromFile, COMPILER_OPTIONS, ts.sys).resolvedModule?.resolvedFileName;
  addResolvedFile(tsResolved, results);

  try {
    addResolvedFile(createRequire(fromFile).resolve(spec), results);
  } catch {
    addResolvedFile(null, results);
  }

  for (const resolver of WEBPACK_RESOLVERS) {
    try {
      const bundlerResolved = resolver(fromDir, spec);
      if (typeof bundlerResolved === "string") addResolvedFile(bundlerResolved, results);
    } catch {
      addResolvedFile(null, results);
    }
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
      "shared/reviewCommonJS.js": 'module.exports = [module.require("react"), module["require"]("next"), (module).require("expo")];\n',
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
        "shared/reviewCommonJS.js -> expo",
      ]);

      const cycles = findSharedCycles(path.join(dir, "shared"));
      assert.deepEqual(cycles, ["a.ts -> b.ts -> a.ts"]);
    }
  );
});

test("cycle detector matches Node CJS, TypeScript Bundler, and Next.js Webpack resolution", () => {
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
      "shared/esmA.ts": 'import { m } from "./esmPkg";\nexport const x = m;\n',
      "shared/esmPkg/package.json": '{"module":"./esm.mjs","exports":{"./feature":"./feature.cjs"}}\n',
      "shared/esmPkg/esm.mjs": 'import { x } from "../esmA.ts";\nexport const m = x;\n',
      "shared/esmPkg/feature.cjs": "module.exports = 1;\n",
      "shared/extA.ts": 'import { ext } from "./extB";\nexport const a = ext;\n',
      "shared/extB.mjs": 'import { a } from "./extA.ts";\nexport const ext = a;\n',
      "shared/sibA.ts": 'import { ok } from "./sibB";\nexport const s = ok;\n',
      "shared/sibB.js": "export const ok = 1;\n",
      "shared/sibB.mjs": 'import { s } from "./sibA.ts";\nexport const bad = s;\n',
      "shared/explicitA.ts": 'import { ok } from "./explicitPkg";\nexport const e = ok;\n',
      "shared/explicitPkg/package.json": '{"main":"./entry.js"}\n',
      "shared/explicitPkg/entry.js": "export const ok = 1;\n",
      "shared/explicitPkg/index.mjs": 'import { e } from "../explicitA.ts";\nexport const bad = e;\n',
      "shared/serverA.ts": 'import { entry } from "./serverPkg";\nexport const sv = entry;\n',
      "shared/serverPkg/package.json": '{"browser":"./browser.js","module":"./server.mjs"}\n',
      "shared/serverPkg/browser.js": "export const entry = 1;\n",
      "shared/serverPkg/server.mjs": 'import { sv } from "../serverA.ts";\nexport const entry = sv;\n',
      "shared/viewer.ts": 'import { ok } from "./view";\nexport const v = ok;\n',
      "shared/view.jsx": "export const ok = 1;\n",
      "shared/view.mts": 'import { v } from "./viewer.ts";\nexport const bad = v;\n',
    },
    (dir) => {
      const cycles = findSharedCycles(path.join(dir, "shared"));
      assert.deepEqual(cycles, [
        "a.cjs -> b/runtime/index.js -> a.cjs",
        "esmA.ts -> esmPkg/esm.mjs -> esmA.ts",
        "extA.ts -> extB.mjs -> extA.ts",
        "serverA.ts -> serverPkg/server.mjs -> serverA.ts",
        "typeA.ts -> typeB.d.mts -> typeA.ts",
      ]);
    }
  );
});
