// Stub for "next/headers", used only by scripts/test-loader.mjs. There is
// no real HTTP request in a test script, so there is no real cookie jar.
//
// Session state is kept in an AsyncLocalStorage-scoped Map rather than one
// shared Map: a test that simulates two concurrent, independently
// logged-in admins (e.g. "initiator and approver call their actions at the
// same time") needs each call's `cookies()` to see only that call's own
// session cookie, exactly like two real concurrent HTTP requests would.
// Code that never calls withIsolatedSession() (the common, sequential
// case) falls back to one shared default Map, which is all it needs.
import { AsyncLocalStorage } from "node:async_hooks";

const defaultStore = new Map();
const als = new AsyncLocalStorage();

function currentStore() {
  return als.getStore() ?? defaultStore;
}

export async function cookies() {
  const store = currentStore();
  return {
    get: (name) => (store.has(name) ? { name, value: store.get(name) } : undefined),
    set: (name, value) => store.set(name, value),
    delete: (name) => store.delete(name),
    has: (name) => store.has(name),
  };
}

// Used by rateLimit.ts's getClientIp() to read x-forwarded-for. By default
// every caller resolves to the same synthetic "no IP" value, matching what
// getClientIp() falls back to anyway when the header isn't present in a
// real deployment. withIsolatedSession's optional `ip` lets a concurrency
// test simulate distinct source IPs (each with its own independent
// per-IP rate-limit bucket), instead of every simulated concurrent
// request sharing one bucket purely as an artifact of this stub.
export async function headers() {
  const store = currentStore();
  const ip = store.get("__simulated_ip__");
  return { get: (name) => (name.toLowerCase() === "x-forwarded-for" ? ip ?? null : null) };
}

/** Test-only: runs `fn` with its own isolated cookie jar, so code inside it
 *  (e.g. createSession() followed by a server action) never sees or clobbers
 *  another concurrent withIsolatedSession() call's session cookie. Pass
 *  `ip` to also simulate a distinct x-forwarded-for for this call. */
export function withIsolatedSession(fn, { ip } = {}) {
  const store = new Map();
  if (ip) store.set("__simulated_ip__", ip);
  return als.run(store, fn);
}
