// Stub for "next/server", used only by scripts/test-loader.mjs so test
// scripts can import real App Router route handlers (e.g.
// src/app/api/webhooks/paystack/route.ts) directly. NextResponse.json is
// a thin wrapper around a real Response in production; this reproduces
// just that behavior using the platform Response/Request globals Node
// already provides, so route code that calls NextResponse.json(...) and
// a test that reads the result's .status/.json() both see real, standard
// Response semantics — nothing Next-specific is faked here.
export class NextResponse extends Response {
  static json(body, init) {
    const headers = new Headers(init?.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new NextResponse(JSON.stringify(body), { ...init, headers });
  }
}
