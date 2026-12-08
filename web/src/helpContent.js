// What the Help dialog says. Plain, and as hedged as the rest of the lab (rule 2): what was measured, what is simulated, what is UNVERIFIED.
export const HELP_SECTIONS = [
  {
    heading: "What this lab is",
    body: [
      "A lab for agent-to-agent delegation: a generalist agent hands a task to a specialist sub-agent. Mock uses two local RFC 8693 exchanges to build a nested act chain (act={specialist, act:{generalist}}), and routes the specialist's call only when the specialist is registered and holds only the scope the handoff granted.",
      "In Mock the runs are simulated: the exchanges, Agent Card registry and gateway all run in this app's own process, and nothing leaves your machine. In Real the configured issuer and A2A gateway respond; only their actual responses are shown, and this lab reads no product logs."
    ]
  },
  {
    heading: "What was measured, and what was not",
    body: [
      "The decision contract (PERMIT for a valid depth-2 chain, DENY for an unregistered specialist, scope narrowed on an ungranted hop, 401 with no bearer in the Mock protocol probe) mirrors what was enforced live in AI-DEMO2 (UC2 / UC2.5 / UC2.6 / UC2.7). In Real the no-bearer probe is not manufactured locally, and the configured gateway owns the decision.",
      "No real policy engine, tenant or agent network is configured by this page: which product emits which act shape, and how a gateway maps nested-act chains to a specialist registry, is UNVERIFIED here. Mock enforces this lab's decision contract; Real reports the configured upstream's actual response without interpreting it as this local registry decision."
    ]
  },
  {
    heading: "The scenarios",
    body: [
      "In Mock, UC2: the handoff permits — exchange #1 then #2, the specialist call is routed, chain depth 2. UC2.6: the same delegation shape from an identity not in the registry is DENIED (PERMIT_THEN_DENY) — authorization keys on WHO is acting. In Real the remote policy service owns these decisions.",
      "SCOPE: the handoff did not grant the scope — the ungranted scope is narrowed away. NOT A HANDOFF: a plain act={agent} token is refused in Mock (chain_not_nested). UC2.7: the Agent Card is served, and a Mock call with no bearer is a local 401 probe — the protocol side of A2A beside the identity chain. Real uses the configured token exchanges and gateway rather than these local decisions."
    ]
  },
  {
    heading: "How to use the page",
    body: [
      "Delegation & entitlement tab: pick a scenario and run it; the Decision shows the outcome, the reason and the token's act chain. Vertical (airlines is the default; retail, health and finance stay) changes every name. Run observability, under the Decision, shows one row per decision across six layers for the current run — simulated in Mock, actual upstream responses in Real; this lab reads no product logs.",
      "Diagram: movable boxes, Reset in the header restores them. Talk track opens the script. Presenter hides the intro; the Mock / Real badge stays, and the Mock or Real modal opens once per session. Reset clears only your workspace: registry flips, exchanges and runs."
    ]
  },
  {
    heading: "Mock and Real",
    body: [
      "Mock (default without Real configuration): everything is in-process, nothing leaves the machine.",
      "Real: fill the documented A2ALAB_REAL_* settings to use two real client-credentials calls and RFC 8693 exchanges before the A2A call. The header switch takes effect immediately. Bearer values stay on the server; remote policy owns Real decisions. Upstream failures remain errors, never a Mock fallback."
    ]
  }
];
