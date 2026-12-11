# A2A Console proportions adoption

**Status:** Tier 2 integration candidate; publish after merged canonical bytes, verification and independent exact-diff review.
**Owner:** owner-authorized scoped Console/A2A release, 2026-12-10.

## Goal

Adopt the current canonical `shared/agent-run` Console so A2A retains a fixed 260px Preset prompt rail and gives Chat : Agent activity : Token chain the default 2 : 3 : 2 proportions. Selected prompts use the canonical neutral surface/text/bold/border/accent-underline treatment in normal, hover and busy states, in light and dark themes.

## Acceptance criteria

1. Every lab file listed by `scripts/check-console-suppliers.mjs` matches the merged canonical revision named there; no lab-only edits hide inside the canonical folders.
2. The reference Console diagram keeps its supplied desktop geometry. Compact/phone projections keep their narrower cards, separate rows and non-overlapping actors without changing protocol hops or returned evidence.
3. Both splitters work by pointer and keyboard, retain valid saved choices, respect each panel's floor, and restore the complete defaults on double-click. Collapsed desktop evidence is 44px. A stacked Chat retains a usable at-least-200px body with Send inside; 900px stacks and sufficiently wide measured desktop grids do not.
4. Preset selection/fill/send, request counts, refusal evidence, Console/Details navigation, aliases and Reset remain correct.
5. Real sign-in remains on its separate uncommitted `feat/real-user-signin` branch. No authentication, tenant, authorization, protocol, server or credential behavior is changed by this adoption.
6. Full A2A server/web/script tests and production build pass; real Chromium exercises desktop, compact and phone layouts with local recorded/mock requests only. Independent review receives the exact complete diff. Merge and focused A2A Docker deployment follow green CI.
7. No submodule pin, fleet re-vendor, unrelated container, live PingOne/PingFederate or provider request is part of this change.

## Unhappy paths

- Do not assume a viewport width guarantees desktop tracks: a narrow measured grid can intentionally stack at 901–1100px. Reset saved layouts before compact fixture measurements and assert the actual grid width and overflow.
- A pending evidence approval continues to block the ordinary composer, including a typed preset. An interrupted or Reset preset cannot submit later.
- A returned run can omit reference-graph actors. A2A's host alias mapping preserves the returned evidence and supplied geometry rather than creating new protocol operations.
- If canonical and local behavior diverge, retain existing scoped A2A host integration fixes and report any supplier issue rather than editing vendored bytes locally.

## Publication and verification

The canonical supplier PR merges first. This branch then re-vendors that exact merged tree, updates its canonical revision/pins, verifies tests/build/browser behavior and receives independent exact-diff review. After green A2A CI and merge, only the A2A image/container is deployed through OrbStack with an isolated Compose project. Verify through `https://local.ping-devops.com:8443/a2a-lab/`.

Live Real-mode sign-in interoperability is not verified by this mock/stub work and remains an owner-run check on the separate branch.
