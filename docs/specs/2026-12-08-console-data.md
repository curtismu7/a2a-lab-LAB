# A2A Console data and existing-run preparation

**Status:** draft PR, blocked before Console integration
**Owner:** curtismu7 · **Tier:** 2 · **Base:** `d22ee81` (`origin/main`)
**Authority:** AI-DEMO-Standalone `docs/specs/2026-12-08-console-then-details.md`

## Goal

Supply the lab-owned data and run behavior that the published Console host will consume: scenario/preset selection, the four-hop response contract, protocol refusals and agent replies, the reference request diagram, token-classification helpers, and the Console title/four-step/API teaching content. Preserve one run when Show details is selected. Keep the current consumer UI until the shared kit exists.

This is not a Console implementation. `ConsoleViews` is absent from AI-DEMO-Standalone `origin/main`, so this branch must not hand-build or vendor a substitute. Final integration and browser acceptance of the new Console remain **BLOCKED: kit, ConsoleViews not published**.

## Acceptance criteria

1. Airline defaults expose scenarios in handoff/permission/off-protocol groups, with an invalid or ungrouped custom prompt rejected rather than silently run.
2. Preset data carries no adapter-level auto-run permission; the future host calls the existing run controller once for a preset, starts exchange one and exchange two, then the tool call, and preserves that run/tokens when details open.
3. Four returned hops project request and response evidence without inventing a separate response document. Mock and stubbed Real refusals retain their status/code and an attributable agent reply; sensitive Real bearer input never enters returned projection data.
4. The reference diagram retains every route; the existing Diagram view distinguishes neutral reference routes, returned exchanges/refusals and actual actor identities instead of suppressing or misattributing hops. Public token claims remain inspectable; raw credentials are classified for the shared token viewer rather than decoded again here. Issuer-less public claims depend on the separately reviewed AI-DEMO-Standalone draft #1163 (`fix/console-public-claims`); no unpublished kit is copied into this lab.
5. Guide data says a preset fills and immediately submits, teaches all four protocol steps and the API calls, and distinguishes Mock simulation from Real upstream responses.
6. New data behavior has failing-first Vitest coverage; the run controller tests prove one run, no preset auto-run at the data layer, no re-run on details, reset and failure behavior. Existing server/web/repository tests and the web production build pass locally because the Air is unavailable.
7. Independent diff review has no Critical/Important findings. Create a draft PR only; no merge, shared-kit pin, deployment, live-tenant change or new credential.

## Unhappy paths

- Unknown/empty prompt: explicit no-match reply and no selected scenario.
- Missing/truncated hop: null-safe projection; no fabricated claim or success.
- Malformed/raw token text: public text is visible but not represented as decoded JSON.
- HTTP/protocol refusal: typed error card and replacement agent reply, not a thrown render failure or a partially completed fake run.
- Reset/stale response: an earlier request cannot replace the current run.
- Real mode: tests stub upstream responses only; they never claim live tenant verification.

## Existing-page compatibility

- The Diagram remains the current consumer layout, with the reference-request map rather than a fabricated run graph.
- The existing page may receive route labels, route lookup, and box-detail corrections using its already published JSON pane. Do not add a substitute activity/Console evidence panel; the published Console will own the separate Request/Response disclosures.
- Diagram mounting stays under App's shared data-loading guard so switching views does not re-load or replay a run. Mock integration uses the tested adapter; Real rows already carry server-redacted responses and are never supplemented with browser token handles or claims.
- The lab vendors only the published `shared/agent-run/tokenChain.js` classifier at AI-DEMO-Standalone `1f25513` and exposes it through the adapter; it adds no lab-owned token viewer or second decoder. The issuer-less public-claims dependency remains a documented excluded test until supplier draft #1163 merges, not a failing committed suite. No unpublished `ConsoleViews`, evidence kit or canonical kit edits are included in the lab commit.

## Out of scope

- New Console layout, a replacement shared kit, `ConsoleViews` vendoring or a kit pin.
- Final two-view host wiring and its browser/screenshot acceptance.
- Changes to tenant apps, keys, policies, A2A identities, API authorization semantics or local deployment.
- Unrelated UI conversion, dependency upgrades, story changes or pre-existing advisories.

## Verification

- `npm test`
- There is no separate `test:repo` script; repository/package tests run as the third stage of `npm test`.
- `npm run build`
- independent committed-diff review
- draft PR records the local fallback and explicitly leaves final Console integration blocked.
