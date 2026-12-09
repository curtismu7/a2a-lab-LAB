import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Json from "./components/JsonPane.jsx";

// The kit walker infers transport-token roles. A2A separately names the public claim records
// returned by its local Mock exchanges; these are not signed JWTs or additional network calls.
export function MockTokenRoles({ records = [] }) {
  if (!records.length) return null;
  return <section className="a2a-token-roles" aria-label="Mock semantic token records" data-testid="mock-token-roles">
    <h3 className="a2a-token-roles__title">Mock semantic records</h3>
    <p className="ev-muted">Local computations from this run’s returned exchange claims. These are not signed JWTs or additional sign-in, actor-token or issuer requests.</p>
    <ol className="a2a-token-roles__list">{records.map(({ kind, title, exchange, claims }, index) => <li key={kind}>
      <details>
        <summary data-testid={`token-card-${kind}`}><b>{index + 1}. {title}</b><span className="ev-muted">local mock · exchange #{exchange}</span></summary>
        <p className="ev-muted">{kind === "token-exchange" ? "The returned delegated claims preserve the nested actor chain." : "A semantic projection of claims already returned by this local Mock exchange. No separate token issuance is claimed."}</p>
        <Json value={claims} label={`${title}: local mock claims`} testId={`mock-token-claims-${kind}`} />
      </details>
    </li>)}</ol>
  </section>;
}

// The published Console has no token-panel slot. Mount the lab-owned summary beside its existing
// Token chain content rather than replacing or editing the pinned shared component.
export default function ConsoleTokenRoles({ records = [], consoleView, runKey, shownKey }) {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    setTarget(null);
    if (consoleView !== "console" || !records.length) return undefined;
    const body = document.querySelector('.console-tokens .console-panel-body');
    if (!body) return undefined;
    const node = document.createElement("div");
    node.className = "console-token-roles";
    body.prepend(node);
    setTarget(node);
    return () => { setTarget(null); node.remove(); };
  }, [consoleView, runKey, shownKey, Boolean(records.length)]); // eslint-disable-line react-hooks/exhaustive-deps
  return target ? createPortal(<MockTokenRoles records={records} />, target) : null;
}
