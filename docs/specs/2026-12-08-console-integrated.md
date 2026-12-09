# A2A published ConsoleViews integration

**Status:** rebased for verification · **Owner:** curtismu7 · **Tier:** 2 · **Base:** A2A `247faec` (#56, including approved #55 `88cda84`) · **Current-kit supplier:** AI-DEMO-Standalone `a7c10780` (#1215 merge)

## Goal
Open A2A on the published shared `ConsoleViews`; Show details reveals the shared Agent + Evidence views of the same draft, conversation and returned run. Keep the lab's scenarios, branding, full reference diagram and protocol evidence without a substitute Console, token viewer or auto-run.

## Acceptance criteria
1. With no saved view, loaded scenarios show the kit's Console, four teaching steps, grouped presets, Chat, activity and token panels; no exchange/tool request occurs on mount, reset or details navigation. A preset fills and immediately calls `useA2aRun` exactly once; arbitrary typed text waits for Send and returns an explicit unmatched reply.
2. Show details renders the kit `AgentColumn` and `EvidenceColumn` with all five views, the Decision and lab panels; the agent DOM node, conversation, draft, returned hops and selected evidence survive both directions. App owns the one external `ShellBar`, using the kit's `externalHeader`/`onViewChange(view, extra)` contract for desktop and phone navigation without a second header or DOM-based view inspection. Existing Diagram and Talk track remain accessible and the complete shipped diagram is unchanged. The explanatory A2A summary sits immediately below the one `ShellBar`, outside the instructional card; the Console summary carries only a returned local refusal. Keep #56's natural-height guide/neutral diagram and remaining-viewport workspace without clipping the Chat, composer, graph or token panels.
3. Every vendored kit file matches its named AI-DEMO-Standalone source byte for byte: `agent-run`, `top-menu` and the matching compact-diagram fixes in `diagram-kit` at `a7c10780` (#1215 merge), the other shared kits at `54408bc9`. Sibling kits keep their canonical imports (`evidence` uses the required shared `components/JsonPane`); the existing compatible lab `components/JsonPane.css` stays on its established pin rather than replacing the supplier manifest. Only `elkjs` 0.12.2 and `motion` 14.14.0 are newly required. Verify the neutral supplied A2A graph before a run, after Reset and after a mode change, unsent drafts cleared by both phone and desktop Reset and preserved by view navigation, and the persistent Chat, composer and same-run Agent + Evidence at 1600×1000 and phone widths.
4. Permit, authorization DENY, protocol 401 followed by PERMIT, malformed/unmatched prompt, reset/stale response and stubbed Real failure preserve returned request/response, public-claims/redaction and error classification. Returned hops only populate run evidence; the reference diagram remains complete. Local Mock semantic cards contain only returned claims plus an explicit local-source explanation: User/Agent `sub` comes from exchange #1 and `aud` is the returned `a2a-gateway`, never an invented `client_id` or raw transport token. Stubbed Real labels attribute exchange #2 and the specialist actor-token request to the specialist, not the generalist.
5. `npm test`, production build and `PORT=7708 npm run doctor` pass locally (Air unreachable), including targeted Console-first, same-run, panel and pin tests. The doctor's free-port check uses an unused port; the separate Mock-only candidate serves 127.0.0.1:7708 and the hostname preview `https://local.ping-devops.com:8446/a2a-current/`. Desktop/phone light/dark browser checks inspect Console, all Details views, prompts, refusals, diagram, composer and overflow with no JavaScript errors.
6. Independent committed-diff review produces no unresolved correctness findings. Publish only a new draft PR after checks; approved #55 and gateway-suite #35 remain unchanged. No merge, tenant/live-Real credential, hosted deployment, canonical 7700 service change, supplier-kit edit or meta pin.

## Unhappy paths
- Unknown/missing prompt or mode: no API action; explain the choice or keep actions unavailable.
- Busy/repeated preset: one run only; no orphaned working turn.
- Failed/late exchange: preserve actual evidence, not a fabricated gateway DENY; reset invalidates it.
- Empty run/masked token: the kit empty/masked state appears; no decoded or inferred credential.
- Supplier #1163 remains an open draft: issuer-less token-shaped claims cannot be classified as a JWT; document the limitation rather than vendor that unpublished commit.

## Out of scope
Live Real, Story/Consumer conversion, new registry semantics, manual-step editor changes, unrelated UI work and deployment. Existing pre-searched node_modules may be reused; dependency fetch is limited to the two declared verified pins.
