import { useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import TopologyView from "./agent-run/TopologyView.jsx";
import { diagramReferenceForConsole } from "./consoleAdapter.js";

/** The startup reference is separate from the empty run: no request, response or verdict is implied. */
export default function ConsolePreviewDiagram({ graph, empty }) {
  const reference = useMemo(() => diagramReferenceForConsole(graph), [graph]);
  const [canvas, setCanvas] = useState(null);
  useLayoutEffect(() => {
    if (!reference.graph || !empty) { setCanvas(null); return undefined; }
    const target = document.querySelector(".console-view")?.querySelector('[data-testid="console-diagram-canvas"]');
    setCanvas(target || null);
    return () => setCanvas(null);
  }, [reference.graph, empty]);
  if (!canvas || !reference.graph || !empty) return null;
  return createPortal(<div data-testid="console-reference-diagram" className="console-reference-diagram">
    <p className="console-reference-diagram__note">Reference flow · run steps appear here when they happen.</p>
    <TopologyView hops={reference.hops} shown={[]} graph={reference.graph} fitRoutes futureEdges />
  </div>, canvas);
}
