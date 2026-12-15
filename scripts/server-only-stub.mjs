// No-op replacement for the "server-only" package, used only by
// scripts/test-loader.mjs so test scripts can import real src/lib modules
// that start with `import "server-only"` without that import throwing.
export {};
