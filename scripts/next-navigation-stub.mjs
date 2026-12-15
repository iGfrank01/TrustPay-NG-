// Stub for "next/navigation", used only by scripts/test-loader.mjs.
// redirect() is always the last statement in the server actions tests
// call here — by the time it runs, every DB write the test cares about
// has already committed, so a no-op (rather than reproducing Next's real
// throw-to-signal-redirect internals) is sufficient and simpler.
export function redirect() {}
