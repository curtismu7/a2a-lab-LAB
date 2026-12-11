# Compact Console introduction spec

**Status:** Owner-selected Option C verified in the A2A preview; publication in progress. **Owner:** curtismu7.

This is the A2A copy of the canonical spec `docs/specs/2026-12-11-compact-console-introduction.md` in `AI-DEMO-Standalone`, including its Option C decision, acceptance criteria, unhappy paths and preview-only scope. It carries only this lab's verification record; the canonical spec owns the contract.

## Goal
Adopt the owner's Option C Console introduction: a concise promise with **More about …** and **Understand the APIs** immediately visible, and **How it works** collapsed by default. This reduces the space before the request controls without removing the lab's teaching. The first preview is `a2a-lab-LAB` only.

**Owner's decision, 2026-12-11:** Option C (formerly Option 3), "Just the promise", replaces the earlier Console-spec requirement for four visible mobile step explanations. The full explanations remain available through **How it works**; **Understand the APIs** also remains collapsed by default.

## Acceptance criteria
1. Canonical `ConsoleViews.test.jsx`: the compact introduction shows its title, summary, both links/controls and no steps initially; activating **How it works** reveals every supplied step and permits toggling it closed.
2. The existing non-compact introduction test remains green, so labs that have not opted in retain their current introduction.
3. The title, More-about link and **How it works** button sit together; the API disclosure is below the summary. The expanded journey spans the introduction width, reflows to one phone column without clipping, and the updated layout assertion passes. Existing 44px disclosure targets are preserved.
4. `a2a-lab-LAB` opts into the compact introduction through its own `ConsoleHost`; its four existing authoritative explanations and API guide remain unchanged, with no protocol or policy claim altered.
5. Canonical and A2A web tests, A2A server tests and an A2A production build pass. Vendored A2A components match their canonical pin and the standard SHA-256 check passes.
6. In an isolated A2A browser preview at desktop and 390px phone width, both disclosures operate by mouse and keyboard, all four explanations and the complete API guide are readable, the composer remains available, and no horizontal overflow, external network request or browser error is introduced.

## Verification record
- 2026-12-11 focused Option C gate (local documented Air-overload fallback): **233 passes + 1 intentional skip** across `ConsoleViews.test.jsx` and `console.app.test.jsx`; production **737-module** build passed.
- 2026-12-11 isolated production preview, Chromium at **1600×1000 and 390×844**: independent mouse/Enter/Space operation, all four full explanations, complete API details, full idle greeting, typed-draft preservation, composer availability and work-first phone ordering passed. Each viewport's ordinary Mock handoff returned PERMITTED with Activity evidence. Zero document overflow, page errors or external requests; closed/open/run screenshots inspected.
- Complete final A2A gate: **126 server tests; 1,427 web tests + 2 intentional skips; 23 deployment tests; 7 pin-checker/observability tests; 737-module build; both agent-run helper destinations and the run-observability pin; diff whitespace check** passed. The retained-height integration failed first at **160px rather than the required retained 240px**, and passed after the canonical Reset opt-out was used without weakening that existing A2A regression. Canonical's matching **1,390 mock tests and 590-module build** also passed. The reviewed noncompact `intro.apis: []` regression was fixed with a failing-first assertion followed by the scoped compact-only empty-guide behavior. Local documented Air-overload fallback; exact-head CI remains the independent hosted gate.

- Independent-review remediation: the external shell now uses the kit's published Reset coordinator, and A2A's `beforeReset` clears its host only after the server succeeds. A failed Reset retains the local run and complete preset words without auto-submission or a successful Start-over message. Both `false` and rejected server-Reset variants pass in `console.app.test.jsx`. All **29** integration cases pass after the final wiring, as do **126 server tests, 1,429 web tests + 2 intentional skips, 23 deployment tests and a 737-module production build**. Canonical package/helper tests and both pin destinations pass, as does the canonical 590-module build. The full canonical mock gate passes **1,390 tests in 50 files**. Exact-head CI is pending at this revision. Pin diagnostics now escape hostile manifest text and filenames, with failing-first coverage in the canonical package mirrored byte-for-byte here.

## Unhappy paths
- Long titles, summaries and step text wrap rather than widening the viewport.
- Repeated disclosure toggles never start, reset or erase a run or conversation.
- An explicit empty API detail array is a valid collapse/expand state only for the compact opt-in; noncompact empty guides retain the neutral generic fallback.
- Keyboard focus remains visible. The **How it works** button exposes native Enter/Space activation and its `aria-expanded`/`aria-controls` relationship; the API guide exposes native `details.open` semantics.

## Out of scope
- No re-vendor or behavior change in any other lab before the owner reviews the A2A preview.
- No public deployment, tenant/Real-mode change, graph redesign, or Agent+Evidence modification.
- Flipping the shared opt-in default or deleting the legacy introduction happens only after approval.
