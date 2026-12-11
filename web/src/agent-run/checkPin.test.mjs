// The one agent-run pin check, against canonical-only and lab-shaped trees.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPin, pinText, PIN_FILE, WEB_DIR, SCRIPT_HELPER } from './checkPin.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const withTree = (fn) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-run-pin-'));
  try { return fn(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
};
const lab = (root, helper = true) => {
  const web = path.join(root, WEB_DIR);
  fs.cpSync(HERE, web, { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  if (helper) fs.copyFileSync(path.join(HERE, 'checkPin.mjs'), path.join(root, SCRIPT_HELPER));
  fs.copyFileSync(path.join(HERE, 'agent-run.sha256'), path.join(root, PIN_FILE));
  return root;
};

test('the canonical manifest is current and can validate itself without a lab scripts helper', () => {
  assert.equal(fs.readFileSync(path.join(HERE, 'agent-run.sha256'), 'utf8'), pinText(HERE));
  withTree((root) => {
    const canonicalRoot = path.join(root, 'shared');
    fs.cpSync(HERE, path.join(canonicalRoot, 'agent-run'), { recursive: true });
    assert.deepEqual(checkPin(canonicalRoot, { pinFile: 'agent-run/agent-run.sha256', requireScriptHelper: false }), []);
    const helper = path.join(canonicalRoot, 'agent-run/checkPin.mjs');
    const pin = path.join(canonicalRoot, 'agent-run/agent-run.sha256');
    fs.writeFileSync(pin, '# deliberately stale\n');
    execFileSync(process.execPath, [helper, '--write']);
    assert.equal(fs.readFileSync(pin, 'utf8'), pinText(path.dirname(helper)));
    execFileSync(process.execPath, [helper, '--canonical']);
  });
  withTree((root) => {
    lab(root, false);
    assert.match(checkPin(root).join('\n'), new RegExp(`${SCRIPT_HELPER.replace(/[.*]/g, '\\$&')}: missing from the lab`));
    fs.copyFileSync(path.join(HERE, 'checkPin.mjs'), path.join(root, SCRIPT_HELPER));
    assert.deepEqual(checkPin(root), []);
  });
});

test('malformed, unreadable and changed files are named instead of escaping as exceptions', () => {
  withTree((root) => {
    lab(root);
    const pin = path.join(root, PIN_FILE);
    fs.writeFileSync(pin, 'not a pin line\n');
    assert.doesNotThrow(() => checkPin(root));
    assert.match(checkPin(root)[0], /cannot read the line/);
    fs.writeFileSync(pin, '');
    assert.ok(checkPin(root).includes(`${PIN_FILE}: no vendored files are pinned`));
  });
  withTree((root) => {
    lab(root);
    fs.rmSync(path.join(root, SCRIPT_HELPER));
    assert.match(checkPin(root).join('\n'), new RegExp(`${SCRIPT_HELPER.replace(/[.*]/g, '\\$&')}: missing from the lab`));
    fs.writeFileSync(path.join(root, 'web/src/agent-run/AgentColumn.jsx'), 'changed\n');
    assert.match(checkPin(root).join('\n'), /AgentColumn\.jsx: modified/);
  });
});

test('diagnostics escape newlines, carriage returns and terminal controls in manifest text and filenames', () => {
  withTree((root) => {
    lab(root);
    const attack = 'bad\nforged: modified\n\x1b[2Jreturn\rbad.js';
    fs.writeFileSync(path.join(root, PIN_FILE), `${'a'.repeat(64)}  ${attack}\n`);
    const diagnostics = checkPin(root);
    const escapedAttack = JSON.stringify(attack).slice(1, -1);
    // A well-formed first record is diagnostic-free; only the forged continuation lines are rejected.
    for (const physicalLine of attack.split('\n').slice(1)) {
      const escapedLine = JSON.stringify(physicalLine).slice(1, -1);
      assert.ok(diagnostics.some((line) => line.includes(escapedLine)));
    }
    assert.ok(diagnostics.every((line) => !/[\r\n\x1b]/.test(line)));
    fs.writeFileSync(path.join(root, PIN_FILE), '');
    fs.writeFileSync(path.join(root, WEB_DIR, attack), 'inert\n');
    const filenameDiagnostics = checkPin(root);
    assert.ok(filenameDiagnostics.some((line) => line.includes(escapedAttack)));
    assert.ok(filenameDiagnostics.every((line) => !/[\r\n\x1b]/.test(line)));
  });
});

test('traversal and symlinked files are named, and recursive enumeration failures return safely', () => {
  withTree((root) => {
    lab(root);
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    const hash = 'a'.repeat(64);
    for (const rel of ['../outside/secret', '/tmp/secret', 'bad\\secret', 'nested/../../secret']) {
      fs.writeFileSync(path.join(root, PIN_FILE), `${hash}  ${rel}\n`);
      assert.doesNotThrow(() => checkPin(root));
      assert.match(checkPin(root)[0], /cannot read the line/);
    }
    fs.rmSync(path.join(root, PIN_FILE));
    fs.mkdirSync(path.join(root, PIN_FILE));
    assert.deepEqual(checkPin(root), [`${PIN_FILE}: the pin file is not a regular file`]);
  });
  withTree((root) => {
    lab(root);
    fs.rmSync(path.join(root, SCRIPT_HELPER));
    fs.symlinkSync(path.join(HERE, 'checkPin.mjs'), path.join(root, SCRIPT_HELPER));
    assert.match(checkPin(root).join('\n'), /agent-run-checkPin\.mjs: must be a regular file/);
    fs.rmSync(path.join(root, WEB_DIR), { recursive: true });
    fs.mkdirSync(path.join(root, WEB_DIR));
    fs.writeFileSync(path.join(root, PIN_FILE), `${'a'.repeat(64)}  unreadable.js\n`);
    fs.mkdirSync(path.join(root, WEB_DIR, 'nested'));
    fs.chmodSync(path.join(root, WEB_DIR, 'nested'), 0);
    try {
      if (process.getuid?.() === 0) return;
      assert.doesNotThrow(() => checkPin(root));
      assert.match(checkPin(root).join('\n'), /the vendored tree cannot be enumerated/);
    } finally { fs.chmodSync(path.join(root, WEB_DIR, 'nested'), 0o700); }
  });
});

test('pin files and tree roots reject symlink or directory replacement', () => {
  withTree((root) => {
    lab(root);
    fs.rmSync(path.join(root, PIN_FILE));
    fs.symlinkSync(path.join(HERE, 'agent-run.sha256'), path.join(root, PIN_FILE));
    assert.deepEqual(checkPin(root), [`${PIN_FILE}: the pin file is not a regular file`]);
  });
  withTree((root) => {
    lab(root);
    fs.chmodSync(path.join(root, PIN_FILE), 0);
    try {
      if (process.getuid?.() === 0) return;
      assert.deepEqual(checkPin(root), [`${PIN_FILE}: the pin file cannot be read`]);
    } finally { fs.chmodSync(path.join(root, PIN_FILE), 0o600); }
  });
  withTree((root) => {
    lab(root);
    fs.renameSync(path.join(root, WEB_DIR), path.join(root, 'actual'));
    fs.symlinkSync(path.join(root, 'actual'), path.join(root, WEB_DIR));
    assert.deepEqual(checkPin(root), [`${WEB_DIR}: must be a regular directory, not a symlink, file or device`]);
  });
  withTree((root) => {
    lab(root);
    fs.rmSync(path.join(root, WEB_DIR), { recursive: true });
    assert.deepEqual(checkPin(root), [`${WEB_DIR}: the vendored tree does not exist`]);
  });
});
