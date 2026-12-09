// Shell tests isolate the persistent Console host and its panels, just as they isolate lab panels.
// App owns the one external ShellBar; the real kit integration is exercised in console.app.test.jsx.

export function openDetailsView() {}
export function openConsoleView() {}
export function viewForHistoryState(state, hash = "") {
  if (hash === "#console") return "console";
  return ["console", "classic", "details"].includes(state?.consoleView) ? state.consoleView : "details";
}

export default function ConsoleHostMock({ renderDetails, onViewChange }) {
  return <>
    <nav aria-label="Console destination"><a href="#console" onClick={(event) => { event.preventDefault(); onViewChange?.("console"); }}>Back to Console</a></nav>
    {renderDetails(null, { run: null, hops: [] })}
  </>;
}
