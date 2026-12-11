// Integrity for a lab's complete vendored shared/agent-run tree. Change shared/agent-run
// canonically, copy every file, then regenerate agent-run.sha256; never edit a lab's copy.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PIN_FILE = 'web/src/agent-run/agent-run.sha256';
export const WEB_DIR = 'web/src/agent-run';
export const SCRIPT_HELPER = 'scripts/agent-run-checkPin.mjs';
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const canonical = (rel) => typeof rel === 'string' && rel !== '' && !rel.startsWith('/') && !rel.includes('\\') && rel.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
// Dynamic diagnostics must stay one inert line, even for hostile manifest text or filenames.
const printable = (value) => JSON.stringify(String(value)).slice(1, -1);

export function pinText(sharedDir) {
  return `# sha256 of the files apps copy unchanged into web/src/agent-run/. Re-pin in shared/agent-run: node checkPin.mjs --write\n${files(sharedDir).filter((name) => !['README.md', 'agent-run.sha256'].includes(name)).map((name) => `${sha(path.join(sharedDir, name))}  ${name}`).join('\n')}\n`;
}

function files(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? files(path.join(dir, entry.name), name) : [name];
  }).sort();
}

export function checkPin(labRoot, { pinFile = PIN_FILE, requireScriptHelper = pinFile === PIN_FILE } = {}) {
  const problems = [];
  let root;
  try { root = fs.realpathSync(path.resolve(String(labRoot))); } catch { return [`${printable(labRoot)}: the lab folder does not exist`]; }
  const dir = path.dirname(pinFile);
  const tree = dir === '.' ? WEB_DIR : dir;
  const treePath = path.join(root, tree);
  let treeStat;
  try { treeStat = fs.lstatSync(treePath); } catch { return [`${printable(tree)}: the vendored tree does not exist`]; }
  if (treeStat.isSymbolicLink() || !treeStat.isDirectory()) return [`${printable(tree)}: must be a regular directory, not a symlink, file or device`];
  let treeRoot;
  try { treeRoot = fs.realpathSync(treePath); } catch { return [`${printable(tree)}: the vendored tree cannot be resolved`]; }
  if (treeRoot !== root && !treeRoot.startsWith(`${root}${path.sep}`)) return [`${printable(tree)}: resolves outside the lab`];
  const pinPath = path.join(root, pinFile);
  let st; try { st = fs.lstatSync(pinPath); } catch { return [`${printable(pinFile)}: the pin file is missing`]; }
  if (!st.isFile() || st.isSymbolicLink()) return [`${printable(pinFile)}: the pin file is not a regular file`];
  let text;
  try { text = fs.readFileSync(pinPath, 'utf8'); } catch { problems.push(`${printable(pinFile)}: the pin file cannot be read`); }
  if (text == null) return problems;
  const pinned = new Map();
  // Only a strict hash, two-space, relative-path record is valid. Any other manifest
  // text is one escaped diagnostic subject, not a path that can reach the filesystem.
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    // Keep the complete untrusted line through validation; trim only whitespace at
    // its ends. Never split path interiors into separately valid-looking records.
    const clean = line.trimEnd();
    const match = /^([0-9a-f]{64})  (.+)$/.exec(clean);
    const hash = match?.[1];
    const rel = match?.[2];
    if (!match || !canonical(rel) || rel === 'agent-run.sha256') { problems.push(`${printable(pinFile)}: cannot read the line "${printable(line.slice(0, 80))}"`); continue; }
    if (pinned.has(rel)) { problems.push(`${printable(pinFile)}: ${printable(rel)} is pinned twice`); continue; }
    pinned.set(rel, hash);
  }
  if (!pinned.size) problems.push(`${printable(pinFile)}: no vendored files are pinned`);
  for (const [rel, hash] of pinned) {
    // The web tree includes this helper so the canonical --write command travels with the
    // package. A lab that uses the scripts entry point explicitly opts in to both copies.
    const destinations = rel === 'checkPin.mjs' && requireScriptHelper ? [path.join(dir, rel), SCRIPT_HELPER] : [path.join(dir, rel)];
    for (const target of destinations) {
      const file = path.join(root, target);
      let stat; try { stat = fs.lstatSync(file); } catch { problems.push(`${printable(target)}: missing from the lab`); continue; }
      if (stat.isSymbolicLink() || !stat.isFile()) { problems.push(`${printable(target)}: must be a regular file, not a symlink, directory or device`); continue; }
      let real;
      try { real = fs.realpathSync(file); } catch { problems.push(`${printable(target)}: cannot be resolved`); continue; }
      if (!real.startsWith(`${root}${path.sep}`)) { problems.push(`${printable(target)}: resolves outside the lab`); continue; }
      let hashText;
      try { hashText = sha(file); } catch { problems.push(`${printable(target)}: cannot be read`); continue; }
      if (hashText !== hash) problems.push(`${printable(target)}: modified (re-vendor it byte-for-byte from shared/agent-run/checkPin.mjs)`);
    }
  }
  const known = new Set([...pinned.keys(), 'agent-run.sha256', 'README.md']);
  let actual;
  try { actual = fs.lstatSync(treePath).isDirectory() ? files(treePath) : []; }
  catch { problems.push(`${printable(tree)}: the vendored tree cannot be enumerated`); actual = []; }
  for (const rel of actual) if (!known.has(rel)) problems.push(`${printable(tree)}/${printable(rel)}: is not in the pin file (nothing else may live beside the vendored files)`);
  return problems;
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  if (process.argv[2] === '--write') {
    const here = path.dirname(fileURLToPath(import.meta.url));
    fs.writeFileSync(path.join(here, 'agent-run.sha256'), pinText(here));
    console.log('agent-run.sha256 written');
  } else if (process.argv[2] === '--canonical') {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const problems = checkPin(path.dirname(here), { pinFile: 'agent-run/agent-run.sha256', requireScriptHelper: false });
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
    console.log('canonical agent-run pin ok');
  } else if (!process.argv[2]) { console.error('usage: node agent-run-checkPin.mjs <labRoot>'); process.exit(2); }
  else { const problems = checkPin(process.argv[2]); if (problems.length) { console.error(problems.join('\n')); process.exit(1); } console.log('agent-run pin ok'); }
}
