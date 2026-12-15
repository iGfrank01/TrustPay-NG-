// Node ESM loader hook used ONLY by test scripts (registered explicitly,
// never loaded by the app itself) so tests can import the REAL shipped
// TypeScript modules under src/lib — not a hand-reimplemented mirror of
// their logic — without needing ts-node/tsx/webpack:
//
//   1. "server-only" throws unconditionally outside a bundler (Next.js
//      swaps it for a no-op at build time via webpack resolution; plain
//      Node has no such swap). Redirected here to an actual no-op stub so
//      importing e.g. src/lib/dualApproval.ts doesn't crash on its first line.
//   2. "@/foo" is this project's tsconfig path alias for "./src/foo" —
//      Node's module resolution has no concept of tsconfig paths, so it's
//      rewritten here to the real absolute file, exactly matching
//      tsconfig.json's "@/*" -> "./src/*" mapping.
//
// This changes NOTHING about how the app itself runs — it only affects
// module resolution inside a process that explicitly calls
// module.register() with this file, which only scripts/*.js test files do.
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const SRC_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)), "src");
const SCRIPTS_DIR = fileURLToPath(new URL(".", import.meta.url));
const NOOP_STUB = pathToFileURL(path.join(SCRIPTS_DIR, "server-only-stub.mjs")).href;
const NEXT_CACHE_STUB = pathToFileURL(path.join(SCRIPTS_DIR, "next-cache-stub.mjs")).href;
const NEXT_HEADERS_STUB = pathToFileURL(path.join(SCRIPTS_DIR, "next-headers-stub.mjs")).href;
const NEXT_NAVIGATION_STUB = pathToFileURL(path.join(SCRIPTS_DIR, "next-navigation-stub.mjs")).href;
const NEXT_SERVER_STUB = pathToFileURL(path.join(SCRIPTS_DIR, "next-server-stub.mjs")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: NOOP_STUB, shortCircuit: true };
  }
  if (specifier === "next/cache") {
    return { url: NEXT_CACHE_STUB, shortCircuit: true };
  }
  if (specifier === "next/headers") {
    return { url: NEXT_HEADERS_STUB, shortCircuit: true };
  }
  if (specifier === "next/navigation") {
    return { url: NEXT_NAVIGATION_STUB, shortCircuit: true };
  }
  if (specifier === "next/server") {
    return { url: NEXT_SERVER_STUB, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const rel = specifier.slice(2);
    const abs = path.join(SRC_ROOT, rel) + ".ts";
    return { url: pathToFileURL(abs).href, shortCircuit: true };
  }
  // Relative imports inside src/lib (e.g. `from "./prisma"`) omit the
  // extension, as plain TS/bundler resolution allows but Node ESM does
  // not. If it's a relative specifier with no extension, try the sibling
  // .ts file; fall through to default resolution (which will surface the
  // real error) if that file doesn't exist.
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const candidate = path.join(parentDir, specifier) + ".ts";
    try {
      await import("node:fs/promises").then((fs) => fs.access(candidate));
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    } catch {
      // No matching .ts sibling — let default resolution handle (and report) it.
    }
  }
  return nextResolve(specifier, context);
}
