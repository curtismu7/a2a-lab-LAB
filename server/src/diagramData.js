// The delegation-flow diagram is diagram-studio/1 DATA (server/diagrams/*.json), loaded by name and checked with the studio's own
// validator copy. Nothing here builds nodes or edges by hand. The reference map stays visible; only matching returned hops carry evidence.
import fs from 'node:fs';
import { fillDeep } from './cast.js';
import { validateDiagram } from './diagramStudioValidate.js';

const DIR = new URL('../diagrams/', import.meta.url);
export const DIAGRAM_NAMES = ['a2a-flow'];

export function loadDiagram(name) {
  const doc = JSON.parse(fs.readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
  const problems = validateDiagram(doc);
  if (problems.length) throw new Error(`diagram ${name} is not valid diagram-studio/1: ${problems.join('; ')}`);
  return doc;
}
const DOCS = Object.fromEntries(DIAGRAM_NAMES.map((n) => [n, loadDiagram(n)]));
export const rawDiagram = (name = DIAGRAM_NAMES[0]) => DOCS[name];

export function buildDiagram(cast, name = DIAGRAM_NAMES[0]) {
  const d = fillDeep(DOCS[name] || DOCS[DIAGRAM_NAMES[0]], cast);
  return {
    title: d.title,
    intro: d.lede,
    nodes: d.nodes.map((n) => ({ id: n.id, label: n.label, sub: n.sub?.join(" · "), kind: n.group, x: n.x, y: n.y })),
    steps: d.edges.map((e) => ({ from: e.source, to: e.target, label: e.label, dashed: e.dashed, say: d.steps.find((s) => s.edges.includes(d.edges.indexOf(e)))?.what })),
  };
}
