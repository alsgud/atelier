// The environment criteria and holdout commands run in (lib/decisions.mjs verify). Under the agent account, or its
// clones, they are checks, so they carry no agent mode (ATELIER_AGENT, ATELIER_HOME, ATELIER_VIEW): agent mode makes
// lib/home.mjs ignore each test's own ATELIER_HOME (lib/agentgit.mjs checkEnv). With agentAccount unset they keep
// the caller's environment, as before. The clone path (ATELIER_AGENT_CLONES=1) needs no second Windows account.
//   node --test test/decisions.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-decisions-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_AGENT;
delete process.env.ATELIER_AGENT_CLONES;
process.env.OWNER_ONLY_SECRET = 'owner-secret-value';
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
const agentRoot = path.join(tmp, 'agent');
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'config.json'), JSON.stringify({ agentRoot }));

const decisions = await import('../lib/decisions.mjs');

after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const wt = path.join(tmp, 'wt');
fs.mkdirSync(wt);
// Prints what the command sees, as JSON on its last line.
const probe = path.join(tmp, 'probe.cjs');
fs.writeFileSync(probe, `const e = process.env;
console.log(JSON.stringify([e.ATELIER_AGENT ?? null, e.ATELIER_VIEW ?? null, e.ATELIER_HOME ?? null, e.OWNER_ONLY_SECRET ?? null]));
`);
const command = `"${process.execPath}" "${probe}"`;
decisions.saveCriteria('proj', { criteria: [{ id: 'AC-1', kind: 'test', verify: command, status: 'approved' }] });
fs.mkdirSync(decisions.holdoutDir('proj'), { recursive: true });
fs.writeFileSync(path.join(decisions.holdoutDir('proj'), 'holdout.json'), JSON.stringify({ command }));

// What the criterion command and the holdout command each saw.
function seen() {
  const v = decisions.verify('proj', wt, ['AC-1'], { timeoutMin: 1 });
  assert.equal(v.results[0].ok, true, v.results[0].out);
  assert.equal(v.holdout.ok, true, v.holdout.out);
  return [v.results[0].out, v.holdout.out].map(out => JSON.parse(out.split('\n').at(-1)));
}

test('criteria and holdout commands run through the agent side carry no agent mode', () => {
  process.env.ATELIER_AGENT_CLONES = '1';
  try {
    // Nor the owner's environment: it is still the agent side's allowlisted one.
    for (const got of seen()) assert.deepEqual(got, [null, null, null, null]);
  } finally { delete process.env.ATELIER_AGENT_CLONES; }
});

test('with agentAccount unset, they keep the caller\'s environment', () => {
  for (const got of seen()) assert.deepEqual(got, [null, null, process.env.ATELIER_HOME, 'owner-secret-value']);
});
