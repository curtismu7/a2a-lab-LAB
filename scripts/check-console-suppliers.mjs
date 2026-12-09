#!/usr/bin/env node
// Compare complete supplier folders to immutable canonical revisions, without a network or Secrets.
// The lab's documented components/JsonPane.css install keeps its established compatible pin.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const CONSOLE = "d58447f57b70993ee5c3c47b543e5e64809fedac";
export const COMPANIONS = "c29e3172775968d81d99bb9f1c68d9d33a54bc9f";
const meta = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: path.resolve(import.meta.dirname, "../../.."), encoding: "utf8" }).trim();
const DIAGRAM_KIT = "f80d5152c9770665435a39cfc6e1f2a21a35714a";
const revision = (kit) => ["agent-run", "top-menu"].includes(kit) ? CONSOLE : kit === "diagram-kit" ? DIAGRAM_KIT : COMPANIONS;
const list = (rev, folder) => execFileSync("git", ["-C", meta, "ls-tree", "-r", "--name-only", rev, folder], { encoding: "utf8" }).trim().split("\n").filter(Boolean).filter((file) => !file.endsWith("pageScroll.test.jsx"));
const same = (rev, file, local) => {
  if (!fs.existsSync(local) || !fs.lstatSync(local).isFile()) return [`${local}: missing or not a regular file`];
  const source = execFileSync("git", ["-C", meta, "show", `${rev}:${file}`]);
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
    ...folder(DIAGRAM_KIT, "shared/diagram-kit", path.join(root, "web/src/diagram-kit"), ["diagram-kit.sha256"], ["diagram-kit.sha256"]),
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
  console.log(problems.length ? problems.join("\n") : `Console suppliers match ${CONSOLE}; companions match ${COMPANIONS}.`);
  process.exitCode = problems.length ? 1 : 0;
}
