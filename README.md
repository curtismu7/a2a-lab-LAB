# A2A LAB

Tier: Demo.
Repo: https://github.com/curtismu7/a2a-lab-LAB

A generalist agent hands a task to a specialist sub-agent; Mock RFC 8693 token exchanges build a nested act chain and the Mock gateway routes the call only when the SPECIALIST is registered — PERMIT with a valid depth-2 chain, DENY for an unregistered specialist identity (UC2.6 PERMIT_THEN_DENY). This standalone models the AI-DEMO2 A2A track (UC2 / UC2.5 / UC2.6 / UC2.7 and the `a2aDelegationService` chained exchange / `GatewayTokenPolicy`). Real instead uses the explicitly configured issuer and A2A gateway; it does not configure a policy engine or tenant.

Three ideas:

1. **The nested act chain.** Exchange #1: the user consents, the generalist acts (`act={generalist}`). Exchange #2: the generalist's token plus the specialist actor builds `act={specialist, act:{generalist}}` — depth 2, still acting for the same user, each hop attributable and scoped.
2. **WHO is acting.** In Mock, authorization keys on the specialist's identity, read from the registry on EVERY decision: a registered specialist is PERMITted, the same call from an unregistered identity is DENIED — revoke a specialist and the next handoff moves (UC2.6). In Real, the configured remote policy owns that decision; the local registry is not used.
3. **Least privilege per hop.** The specialist holds only the scope the handoff granted; scope cannot grow across hops. Nested-act chains (depth >= 2) skip the exchanger actor allow-list because the PDP validates the whole chain instead.

The default brand and host come from the copied shared brand package (`server/src/brand/airlineBrand.js`). To use that default with an existing `customer.config.json`, remove its `cast.brand` and, if they override the shared host, `cast.host` entries, or copy the current `customer.config.example.json`; keep your intentional overrides. A saved `cast.brand` still wins over the default, so an old-brand override remains until you remove it.

**Default story: PingAir Airlines** (a fictional airline, vertical `airlines`): the page title, the gateway host (`a2a.pingair.example`), the Agent Card words and the story example are airline words. Retail, health and finance stay as vertical packs (header picker or `?vertical=`, or `customer.config.json`); an unknown vertical falls back to airlines. The specialist ids, the tool and the scope are the lab's own mock identifiers (no tenant object, nothing sent anywhere) and are pack tokens too: airlines uses `itinerary-specialist`, `rebooking-specialist`, `get_itinerary_summary` and `a2a:get_itinerary_summary`; retail, health and finance keep `portfolio-specialist`, `wire-specialist`, `get_portfolio_summary` and `a2a:get_portfolio_summary`. The registry is per workspace and per pack.

Mock + Real (rule 19): Mock is fully offline and is the default until every required Real setting below is present. A fully configured local build defaults to Real. The header switch is immediate and reloads the page; `MODE=mock` can force Mock at launch. Hosted builds stay Mock. An unconfigured Real switch answers 409 with setup guidance.

Scaffold copied from mcp-gateway-lab-LAB and hitl-mfa-lab-LAB (fork rule 4 attribution); every surface here is this lab's own. No cross-repo imports.

## Run it

- `./scripts/run.sh` — host-run on port 7700 (Node >= 26), opens the browser.
- Docker: `HOST_PORT=7700 docker compose up --build -d` (published on 127.0.0.1 only).
- Through the shared lab-proxy: `https://local.ping-devops.com:8443/a2a-lab/` (never a raw loopback URL).
- Tests: `npm ci && npm test` — server, web and packaging suites.

## Run from a clone

Prerequisites: Node 26 or newer. Docker (OrbStack) only if you use the Docker form. Mock needs no tenant, credentials or settings.

```
git clone https://github.com/curtismu7/a2a-lab-LAB.git
cd a2a-lab-LAB
npm ci
npm run build
npm run doctor
npm start
```

Open http://127.0.0.1:7700/ (the server serves the built page). `GET /api/health` answers `demo-health/1`. Or with Docker: `HOST_PORT=7700 docker compose up --build -d` from the same folder.

## Ports, and what to do if the port is taken

```
Ports: a2a-lab-LAB listens on 7700 by default (allowed range 7700-7709).
Docker publishes it on 127.0.0.1:7700 only.

If the port is taken:
1. Find what is using it:
   lsof -iTCP:7700 -sTCP:LISTEN -n -P
2. If it is an old copy of this lab (npm start), stop that process: kill <PID>.
   If it is this lab's container: docker compose down (from this folder).
3. If it is something else, stop it and free 7700. The server refuses ports outside
   7700-7709 on purpose (npm run doctor says so).
4. Then start again: npm start, or docker compose up -d.
```

## Real mode configuration

Copy `.env.example` to `.env` and replace every required `A2ALAB_REAL_*` placeholder. The server uses client credentials and two RFC 8693 token exchanges before sending A2A `message/send` with the delegated bearer. Endpoints must use HTTPS; redirects are never followed. The optional Agent Card URL enables real discovery. `A2ALAB_REAL_TIMEOUT_MS` is bounded to 100–30000 ms (default 10000).

Real mode relies on the configured issuer and remote gateway/policy; it does not reproduce the mock's local registry decision, nor does it read product logs. The remote response determines PERMIT/DENY. Tokens and configured credentials stay server-side: the UI receives workspace-scoped handles (`rt_v1_...`) plus decoded JWT claims for display, never a bearer value. If those claims repeat a configured or issued credential, the claims are withheld and the token is displayed as opaque. Opaque bearer tokens remain opaque. Reset and mode changes invalidate old handles. The card and registry controls identify remote ownership rather than pretending to update it.

Keep credentials in this repo's untracked `.env`, and store any newly created credential in Bitwarden. `.env` also supplies these values to `docker compose`. Never commit real credentials. No live tenant is provisioned by this lab.

## Scenarios

The five scenarios apply the local Mock decision contract below. In Real, actor identities and subject credentials come only from server configuration: the requested scope is sent to the configured issuer, but the UI cannot select a different client or specialist identity. Full handoff scenarios run both configured exchanges and `message/send`; the configured gateway owns the outcome. The plain-act scenario stops after exchange #1 because no gateway call was requested, and the no-bearer probe remains Mock-only.

1. **UC2: generalist hands off — nested act chain permits** — exchange #1 then #2, the specialist call is routed, chain depth 2 (UC2).
2. **UC2.6: unregistered specialist — PERMIT_THEN_DENY** — same user, same delegation shape, an identity not in the registry is DENIED (UC2.6).
3. **SCOPE: the handoff did not grant the scope** — the specialist asks for more than the handoff granted; the ungranted scope is narrowed away.
4. **NOT A HANDOFF: a plain act={agent} token is refused** — depth 1 without the nested chain fails (`chain_not_nested`).
5. **UC2.7: the Agent Card is served; no bearer is a local Mock 401 probe** — the Linux Foundation protocol beat side by side with the identity chain (UC2.7). Real requires a returned token handle, so no local no-bearer upstream refusal is invented.

## Surface

- `GET /api/a2a/agent-card` — the generalist agent's card (skills, endpoint).
- `GET /api/registry` / `POST /api/registry/set` — the specialist registry (seeded with the pack's two specialists: airlines `itinerary-specialist`, `rebooking-specialist`; the other packs `portfolio-specialist`, `wire-specialist`; add `?vertical=`); read on every decision.
- `POST /api/exchange/one` — user token + generalist actor -> `act={generalist}` (RFC 8693 exchange #1).
- `POST /api/exchange/two` — generalist token + specialist actor -> `act={specialist, act:{generalist}}` (exchange #2, the nested chain).
- `POST /api/tool` — the gated specialist call; 200 = permit, 403 = deny (`unregistered_specialist`, `chain_not_nested`), 401 = `missing_bearer` (the decision, reason and W3C-traceparent hops are the answer).
- `GET /api/scenarios` — the story as data. `GET /api/diagram` — the diagram-studio data. `GET /api/health` — `demo-health/1`.
- `GET /api/run-observability` — the current run's evidence (rule 27, below): `simulated` for Mock decisions, `response` for actual Real upstream responses, never an invented product-log read.
- Workspaces: every visitor carries an `X-Workspace` id; Reset clears only that workspace.

Safety: loopback Host check (+ `LAB_ALLOWED_HOSTS` behind the lab-proxy), same-origin writes, bounded payloads, `nosniff`, read-only container fs, non-root. Mock makes no outbound requests. Each Real upstream request temporarily permits only its configured exact origin. See `docs/safety.md` and `docs/talk-track.md` (generated from the same data the UI reads).

## Run observability (rule 27)

Under the Decision on the Delegation & entitlement tab, the shared panel (`web/src/run-observability/`, vendored byte for byte from AI-DEMO-Standalone `shared/run-observability` with the server-side core `server/src/runObservability.js`, pinned by `run-observability.sha256` and checked by `scripts/run-observability-checkPin.mjs`, never edited here; this lab reads no logs, so it does not vendor the readers file) shows, for the current run, one row per decision in time order across six layers: person, agent, Authorize, Privilege, agent gateway, resource server. Each row has a timestamp and an origin tag. The run is everything since the latest exchange #1, plus the no-bearer 401 probe just before it. Before a run the panel says "Run the demo".

**Mock.** Every row is `simulated`: it is a decision this lab's own mock computed on this run (the exchange #1 and #2 mints with the narrowed scope, the Agent Card registry lookup, the gateway PERMIT / DENY or the 401). None is presented as read from a log. A layer the mock did not touch says `not logged` and why.

**Real.** Issuer and gateway rows are `response`: the actual bounded upstream HTTP response received by this server. They are not log reads. Layers that were not called have no evidence and say so; this lab never labels an invented row `logged`. Switching modes resets run evidence, so Mock decisions cannot appear in a Real record or vice versa.

**One run per record.** A run starts at exchange #1 and ends at its gateway verdict. Exchange #2 and the gated call are tied to their run by the token they carry (else by the same subject); a registry flip belongs to the run only if it happened before that run's verdict. Starting a second run on the same workspace makes the new one current and leaves the old one out of the record.

**Where this run leaves logs, and where they stream.**

| Product | Lives in | Streams to |
|---|---|---|
| This lab's server | the container's stdout: one line per decision, `<ISO time> a2a-lab decision actor=<id> outcome=<allowed/refused/info> code=<code> stage=<exchange-1/exchange-2/registry/tool> trace=<W3C trace id>`; never a token | the family log collector to `demo-logs-a2a-lab`, then a SIEM, when the collector is set to watch this container (this lab does not ship them itself) |
| PingOne Authorize, Privilege, the agent gateway, a resource server | Mock: local simulations inside this server. Real: the configured issuer and gateway respond; this lab does not read their product logs. | nothing to stream from this lab |

Input errors (HTTP 400, such as a missing user or token) are not policy decisions and are not logged as decisions; refusals the mock itself decides (the 401, a DENY, a refused exchange) are.

**What is `not-logged` today.**
- Person: this lab has no sign-in; the person is a name given to exchange #1.
- Authorize: this lab has no separate Authorize decision (the mock gateway token policy decides; a real PingOne Authorize call has no container log either).
- Privilege: not part of this lab.
- Resource server: this lab has no tool server (`/api/tool` only returns the gateway verdict), so there is no resource event.
- PingFederate `audit.log` is not shipped by the collector, and gateway refusal and block lines are unconfirmed in any product log; nothing here claims otherwise.
- The shared matchers do not parse this lab's own decision lines, so even a future Real read of `demo-logs-a2a-lab` would show them as `not-logged` until a matcher is added in the canonical.
