# Real A2A path spec

**Status:** agreed   **Owner:** curtismu7

## Goal
Replace a2a-lab-LAB's reserved Real mode with real RFC 8693 delegation and a gated A2A call, using the same UI as Mock. Keep Mock completely offline.

## Acceptance criteria
1. Given the documented Real credentials and endpoints, exchange #1 obtains a generalist actor token and a delegated token; exchange #2 obtains a specialist actor token and a nested-act token. Opaque and JWT responses both work, the latter decoded without forging claims.
2. A permitted Real tool call sends `message/send` JSON-RPC with the unmodified delegated bearer, `traceparent`, and the requested skill. An upstream authorization refusal is shown as DENY; its status and bounded response are evidence.
3. Real hop transcripts contain real method, URL, status, trace context, form/JSON request fields with tokens redacted, and bounded upstream responses. Client secrets are never returned or logged.
4. Mock has zero outbound attempts. Real permits only the exact configured origin of an in-flight upstream request, never redirects to another origin. The header toggles immediately without a restart; Real is the default when fully configured, otherwise Mock.
5. Real observability labels upstream outcomes `response`, never `logged` or `simulated`, and calls out unavailable product-log reads.
6. Unavailable Real setup returns 409; opaque undecodable tokens remain opaque with no invented claims; malformed tokens or responses return an honest error. Upstream 4xx, 5xx, timeout and connection failure become named JSON errors. No automatic retries.
7. Tests drive the complete path with injected upstream stubs and fail when the Real branch is removed. Existing Mock tests continue to pass.

## Unhappy paths
- Repeated clicks remain explicit user actions; there is no replay timer.
- A token endpoint that rejects credentials, an expired/delegation-refused token, a gateway refusal, or an unavailable card returns its actual bounded error.
- Unsupported payload shapes and responses over 1 MiB are refused.
- Real registry mutations answer 409 rather than suggesting they affect the remote gateway.
- Handles are opaque, workspace- and reset-generation-scoped; Reset and mode switches invalidate them.
- Real operations serialize with mode changes and Reset. An upstream response and its local evidence are committed before a mode switch can take effect.
- Declining a streaming body at the 1 MiB cap aborts its reader instead of buffering the full response.

## Out of scope
Tenant/client provisioning, pi.flow sign-in, live tenant calls, new Privilege doors or keys, local deployment, remote policy interpretation beyond its returned result.

## Protected / must not break
Mock decision semantics and airline packs, workspace isolation, Host and same-origin checks, shared UI components and vendored files, write-only secrets.

## Verification plan
Run server, web and packaging suites plus doctor and build (Air first; local sequential fallback if unavailable), then a browser check of Mock and stubbed Real at desktop/mobile sizes. Independently review the exact diff. No deploy or live check without the owner.
