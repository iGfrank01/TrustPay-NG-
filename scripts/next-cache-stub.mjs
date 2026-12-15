// Stub for "next/cache", used only by scripts/test-loader.mjs so test
// scripts can import real src/lib modules (config.ts, and anything that
// imports it) outside Next's own server runtime, where the real
// "next/cache" module doesn't function.
//
// unstable_cache's caching behavior is deliberately dropped here, not
// reimplemented — tests want every call to hit the real underlying
// function (and therefore the real database) fresh, every time, which is
// a STRONGER guarantee for a test than caching would be, not a weaker
// one. revalidateTag has nothing to invalidate without a cache, so it's a
// no-op. Neither changes what getPlatformConfig() actually returns.
export function unstable_cache(fn) {
  return (...args) => fn(...args);
}

export function revalidateTag() {}

export function revalidatePath() {}
