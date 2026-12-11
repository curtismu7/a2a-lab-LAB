#!/usr/bin/env node
// Compare complete supplier folders to immutable canonical revisions, without a network or Secrets.
// The lab's documented components/JsonPane.css install keeps its established compatible pin.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

// #1319 merged the collapsed evidence-header fix. Never use an open supplier PR or worktree.
export const CONSOLE = "12150ab85b609dc2b85c47661ddc15fbcaf8907d";
export const COMPANIONS = "2a9733c8d1e7ef87de0b12a7e902bc3934f6e315";
// The local standalone sibling supplies immutable canonical revisions; a standalone
// CI checkout has no meta-repository, so its recursive pin test covers every source byte.
export const CANONICAL_CHECKOUT = process.env.CONSOLE_META || path.resolve(import.meta.dirname, "../../..");
export const hasCanonicalSource = () => fs.existsSync(path.join(CANONICAL_CHECKOUT, ".git"));
const meta = () => execFileSync("git", ["-C", CANONICAL_CHECKOUT, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const revision = (kit) => ["agent-run", "top-menu", "diagram-kit"].includes(kit) ? CONSOLE : COMPANIONS;
const list = (rev, folder) => execFileSync("git", ["-C", meta(), "ls-tree", "-r", "--name-only", rev, folder], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const same = (rev, file, local) => {
  if (!fs.existsSync(local) || !fs.lstatSync(local).isFile()) return [`${local}: missing or not a regular file`];
  const source = execFileSync("git", ["-C", meta(), "show", `${rev}:${file}`]);
  return source.equals(fs.readFileSync(local)) ? [] : [`${local}: differs from ${file} at ${rev}`];
};
const folder = (rev, name, destination, exclusions = [], keep = []) => {
  const files = list(rev, name);
  const expected = files.map((file) => file.slice(name.length + 1));
  const actual = fs.readdirSync(destination, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(destination, path.join(entry.parentPath, entry.name)));
  return [
    ...actual.filter((file) => !expected.includes(file) && !keep.includes(file)).map((file) => `${path.join(destination, file)}: not present in ${name} at ${rev}`),
    ...files.filter((file) => !exclusions.includes(path.basename(file))).flatMap((file) => same(rev, file, path.join(destination, file.slice(name.length + 1)))),
  ];
};

export function verifyLayout(root) {
  const problems = [
    ...folder(COMPANIONS, "shared/evidence", path.join(root, "web/src/evidence")),
    ...folder(COMPANIONS, "shared/json", path.join(root, "web/src/json")),
    ...folder(revision("diagram-kit"), "shared/diagram-kit", path.join(root, "web/src/diagram-kit"), ["diagram-kit.sha256"], ["diagram-kit.sha256"]),
    ...folder(COMPANIONS, "shared/floating-dialog", path.join(root, "web/src/floating-dialog"), ["floating-dialog.sha256"], ["floating-dialog.sha256"]),
    ...folder(COMPANIONS, "shared/error-boundary", path.join(root, "web/src/error-boundary")),
    ...folder(CONSOLE, "shared/agent-run", path.join(root, "web/src/agent-run"), ["agent-run.sha256"], ["agent-run.sha256"]),
    ...folder(CONSOLE, "shared/top-menu", path.join(root, "web/src/top-menu"), ["top-menu.sha256"], ["top-menu.sha256", "top-menu.css.sha256", "pageScroll.test.jsx"]),
    ...folder(CONSOLE, "agent-ui-mocks/web/public/branding", path.join(root, "web/public/branding")),
  ];
  // Rule 24 requires the shared JsonPane at components/. The sibling json/ copy satisfies agent-run tests.
  for (const file of ["JsonPane.jsx", "JsonPane.sha256", "JsonPane.css.sha256"]) {
    problems.push(...same(COMPANIONS, `shared/json/${file}`, path.join(root, "web/src/components", file)));
  }
  problems.push(...same(COMPANIONS, "shared/error-boundary/ErrorBoundary.jsx", path.join(root, "web/src/components/ErrorBoundary.jsx")));
  return problems;
}

if (process.argv[1] === import.meta.filename) {
  const root = path.resolve(process.argv[2] || path.resolve(import.meta.dirname, ".."));
  const problems = verifyLayout(root);
  console.log(problems.length ? problems.join("\n") : `agent-run, top-menu and diagram-kit match ${CONSOLE}; other companions match ${COMPANIONS}.`);
  process.exitCode = problems.length ? 1 : 0;
}
