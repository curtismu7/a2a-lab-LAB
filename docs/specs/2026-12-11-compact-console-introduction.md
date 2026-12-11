# Compact Console introduction spec

**Status:** Owner-selected Option C verified in the A2A preview; publication in progress. **Owner:** curtismu7.

This is the A2A copy of the canonical spec `docs/specs/2026-12-11-compact-console-introduction.md` in `AI-DEMO-Standalone`, including its Option C decision, acceptance criteria, unhappy paths and preview-only scope. It carries only this lab's verification record; the canonical spec owns the contract.

## Goal
Adopt the owner's Option C Console introduction: a concise promise with **More about …** and **Understand the APIs** immediately visible, and **How it works** collapsed by default. This reduces the space before the request controls without removing the lab's teaching. The first preview is `a2a-lab-LAB` only.

**Owner's decision, 2026-12-11:** Option C (formerly Option 3), "Just the promise", replaces the earlier Console-spec requirement for four visible mobile step explanations. The full explanations remain available through **How it works**; **Understand the APIs** also remains collapsed by default.

**Owner's visual follow-up, 2026-12-11:** match the supplied compact navy banner on the existing `--box-dark` surface. **More about A2A**, then **How it works**, sit at the title's far edge; **Understand the APIs** is below the concise promise, and the preset hint aligns at the far right. The native disclosures, teaching content and phone work-first placement remain. This supersedes the earlier phone control-order choice.

## Acceptance criteria
1. Canonical `ConsoleViews.test.jsx`: the compact introduction shows its title, summary, both links/controls and no steps initially; activating **How it works** reveals every supplied step and permits toggling it closed.
2. The existing non-compact introduction test remains green, so labs that have not opted in retain their current introduction.
3. On the existing navy `--box-dark` surface, the title has legible `--on-box` text, the More-about link precedes **How it works** at its far edge, and the API disclosure is below the summary. The preset hint aligns at the far right on desktop. The expanded guides sit on light reading surfaces; the journey spans the introduction width and reflows to one phone column without clipping. Existing 44px disclosure targets and phone work-first placement are preserved.
4. `a2a-lab-LAB` opts into the compact introduction through its own `ConsoleHost`; its four existing authoritative explanations and API guide remain unchanged, with no protocol or policy claim altered.
5. Canonical and A2A web tests, A2A server tests and an A2A production build pass. Vendored A2A components match their canonical pin and the standard SHA-256 check passes.
6. In an isolated A2A browser preview at desktop and 390px phone width, both disclosures operate by mouse and keyboard, all four explanations and the complete API guide are readable, the composer remains available, and no horizontal overflow, external network request or browser error is introduced.

## Verification record
- 2026-12-11 focused Option C gate (local documented Air-overload fallback): **233 passes + 1 intentional skip** across `ConsoleViews.test.jsx` and `console.app.test.jsx`; production **737-module** build passed.
- 2026-12-11 isolated production preview, Chromium at **1600×1000 and 390×844**: navy `--box-dark` banner, white title, More-about then How-it-works controls, independent mouse/Enter/Space operation, all four full explanations, complete API details on light reading surfaces, full idle greeting, typed-draft preservation, composer availability and work-first phone ordering passed. Each viewport's ordinary Mock handoff returned PERMITTED with Activity evidence. Zero document overflow, page errors or external requests; closed/open/run screenshots inspected.
- Complete final A2A gate: **126 server tests; 1,427 web tests + 2 intentional skips; 23 deployment tests; 7 pin-checker/observability tests; 737-module build; both agent-run helper destinations and the run-observability pin; diff whitespace check** passed. The final navy follow-up again passes **126 server tests, 1,429 web tests + 2 intentional skips, 23 deployment tests**, canonical **1,390 tests in 50 files**, and both production builds. Measured banner contrast is **17.67:1** for the title and **9.55:1** for its other text and focus color. The retained-height integration failed first at **160px rather than the required retained 240px**, and passed after the canonical Reset opt-out was used without weakening that existing A2A regression. Canonical's matching **1,390 mock tests and 590-module build** also passed. The reviewed noncompact `intro.apis: []` regression was fixed with a failing-first assertion followed by the scoped compact-only empty-guide behavior. Local documented Air-overload fallback; exact-head CI remains the independent hosted gate.

- Independent-review remediation: Space activates once on summary keyup, cancelling the native default and delegating to the retained native `<details>` click, instead of the old duplicate keydown toggle. The pre-fix Chromium reproduction leaves `details.open` false after one complete Space press; the post-fix browser matrix asserts open and close with complete Space and Enter presses at desktop and phone widths, with mouse, draft, overflow/error, complete-guide and ordinary Mock checks passing. Real Chrome also opens on the first Space and closes on the second. The jsdom regression spies one click per keyup (failing on the old keydown handler) rather than modeling partial native-default emulation. The external shell now uses the kit's published Reset coordinator, and A2A's `beforeReset` clears its host only after the server succeeds. A failed Reset retains the local run and complete preset words without auto-submission or a successful Start-over message. Both `false` and rejected server-Reset variants pass in `console.app.test.jsx`. All **29** integration cases pass after the final wiring, as do **126 server tests, 1,429 web tests + 2 intentional skips, 23 deployment tests and a 737-module production build**. Canonical package/helper tests and both pin destinations pass, as does the canonical 590-module build. The full canonical mock gate passes **1,390 tests in 50 files**. Exact-head CI is pending at this revision. Pin diagnostics now escape hostile manifest text and filenames, with failing-first coverage in the canonical package mirrored byte-for-byte here.

## Unhappy paths
- Long titles, summaries and step text wrap rather than widening the viewport.
- Repeated disclosure toggles never start, reset or erase a run or conversation.
- An explicit empty API detail array is a valid collapse/expand state only for the compact opt-in; noncompact empty guides retain the neutral generic fallback.
- Keyboard focus remains visible. The **How it works** button exposes native Enter/Space activation and its `aria-expanded`/`aria-controls` relationship; the API guide exposes native `details.open` semantics.

## Out of scope
- No re-vendor or behavior change in any other lab before the owner reviews the A2A preview.
- No public deployment, tenant/Real-mode change, graph redesign, or Agent+Evidence modification.
- Flipping the shared opt-in default or deleting the legacy introduction happens only after approval.
