// lib/team.mjs: the one team count the dashboard and Tuesday (lib/mcp.mjs) both read. Covers that reading it
// creates no folder (no project folder, no run folder, no audits folder) and leaves a stale audit lock alone; that a
// fixture board gives the same counts the dashboard gave before the move (a paced task is not working); that idle.mjs
// still offers landing; and that team.mjs loads only the modules the connector may load.
// Runs in a throwaway ATELIER_HOME; the "lead" and the "auditor" are this test's own process.
//   node --test test/team.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-team-'));
const HOME = path.join(root, 'home');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(HOME, 'board'), { recursive: true });
fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true });
const team = await import('../lib/team.mjs');
const idle = await import('../lib/idle.mjs');
const cards = await import('../lib/card.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib');
const card = (id, alias, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, project: alias, status, created: new Date().toISOString(), ...extra }, body: '' }).meta;
// Every file and folder under the home, so a test can see that nothing was made.
const tree = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => { const p = path.join(dir, e.name); return e.isDirectory() ? [p + path.sep, ...tree(p)] : [p]; }).sort();
// A pid nothing is running as: a stale lock's.
const deadPid = () => { for (let p = 999_999; p > 900_000; p -= 7) { try { process.kill(p, 0); } catch (e) { if (e.code === 'ESRCH') return p; } } return 0; };

test('reading the team of a project with no folder makes no folder, and leaves a stale audit lock alone', () => {
  const ghost = { alias: 'ghost', tasks: [card('g1', 'ghost', 'running')], roster: [{ role: 'builder' }, { role: 'reviewer' }] };
  const before = tree(HOME);
  const lead = team.leadState('ghost');
  assert.deepEqual(lead, { running: false, pid: 0 });
  const t = team.team(ghost, lead);
  assert.deepEqual(tree(HOME), before, 'no project, run or audits folder appeared');
  assert.equal(t.agents.find(x => x.kind === 'lead').state, 'away');
  assert.equal(t.working, 1, 'the running task with no log yet still counts as working');

  // A lock whose auditor is gone: not auditing, and the lock is the auditor's to clear, not a reader's.
  const dir = path.join(HOME, 'projects', 'stale');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'audit.lock'), String(deadPid()));
  const was = tree(HOME);
  const s = team.team({ alias: 'stale', tasks: [], roster: [] }, team.leadState('stale'));
  assert.equal(s.agents.find(x => x.kind === 'auditor').state, 'idle');
  assert.deepEqual(tree(HOME), was, 'the lock is still there and no audits folder was made');
});

test('a fixture board gives the counts the dashboard gave before the move, and a paced task is not working', () => {
  const A = 'fix', dir = path.join(HOME, 'projects', A);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'lead.pid'), String(process.pid));
  // A running audit with one of two checkers finished.
  fs.writeFileSync(path.join(dir, 'audit.lock'), String(process.pid));
  const run = path.join(dir, 'audits', '2026-12-21-0900');
  fs.mkdirSync(run, { recursive: true });
  fs.writeFileSync(path.join(run, 'checker-1.jsonl'), '{"type":"result"}\n');
  fs.writeFileSync(path.join(run, 'checker-2.jsonl'), '{"type":"assistant"}\n');
  // The builder's run log, so the working task says what it is doing.
  fs.mkdirSync(path.join(HOME, 'runs', 'w1'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'runs', 'w1', 'iter-01.jsonl'), JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Wiring the **count** into the page. Then tests.' }] } }) + '\n');
  const tasks = [
    card('w1', A, 'running', { role: 'builder', iterations: 3, iteration: 1, landing: new Date().toISOString(), landing_pid: process.pid }),
    card('p1', A, 'running', { role: 'designer', reason: 'paced: plan window, resumes 2:30 pm' }),
    card('r1', A, 'running', { role: 'frontend', reason: 'in review (try 1)' }),
    card('n1', A, 'needs-you', { role: 'backend' }),
    card('s1', A, 'stalled', { role: 'backend' }),
    card('x1', A, 'done', { role: 'qa', reason: 'cancelled: folded into d1' }),
    card('d1', A, 'done', { role: 'qa' }),
    card('h1', A, 'paused', { role: 'qa' }),
  ];
  const s = { alias: A, tasks, roster: ['builder', 'designer', 'frontend', 'backend', 'qa', 'reviewer'].map(role => ({ role })), reviewer: { model: 'opus' } };
  const before = tree(HOME);
  const t = team.team(s, team.leadState(A));
  assert.deepEqual(tree(HOME), before, 'reading a live board writes nothing either');

  // Worked out from the pre-move lib/dashboard.mjs on this same board.
  assert.deepEqual({ working: t.working, paced: t.paced, needs: t.needs, duty: t.duty }, { working: 4, paced: 1, needs: 1, duty: 0 });
  const by = Object.fromEntries(t.agents.map(x => [x.id || x.kind + ':' + x.who, x]));
  assert.equal(by['lead:Lead'].state, 'working', 'bringing a task in is working');
  assert.equal(by['lead:Lead'].href, '#/t/w1');
  assert.equal(by.w1.state, 'working');
  assert.equal(by.w1.step, 'Wiring the count into the page.');
  assert.deepEqual(by.w1.prog, [1, 3, 'try']);
  assert.equal(by.p1.state, 'paced');
  assert.equal(by.p1.resumesAt, '14:30');
  assert.equal(by.p1.eta, null);
  assert.ok(!team.BUSY.has(by.p1.state), 'paced is not a working state');
  assert.equal(by.r1.state, 'reviewing');
  assert.equal(by.r1.kind, 'reviewer');
  assert.equal(by.n1.state, 'needs');
  assert.equal(by.s1.state, 'stuck');
  assert.equal(by['auditor:auditor'].state, 'auditing');
  assert.deepEqual(by['auditor:auditor'].prog, [1, 2, 'checkers']);
  assert.ok(!t.agents.some(x => x.kind === 'reviewer' && x.state === 'idle'), 'no idle reviewer desk while one is reviewing');
  const qa = by['role:qa'];
  assert.equal(qa.what, 'Task h1');
  assert.equal(qa.finished.id, 'd1', 'the recently finished task shows, the cancelled one never does');
  assert.equal(t.working, t.agents.filter(x => team.BUSY.has(x.state)).length);
});

test('closedNotDone tells a cancelled close from a finished one, and idle.mjs still offers landing', () => {
  assert.equal(team.closedNotDone({ status: 'done', reason: 'superseded by k2' }), true);
  assert.equal(team.closedNotDone({ status: 'failed', reason: 'duplicate of k2' }), true);
  assert.equal(team.closedNotDone({ status: 'done', reason: 'check passed' }), false);
  assert.equal(team.closedNotDone({ status: 'running', reason: 'cancelled' }), false);
  assert.equal(team.closedNotDone(null), false);
  assert.ok(team.NOT_DONE.test('folded into abc'));
  assert.equal(idle.landing, team.landing);
  assert.equal(team.landing([{ id: 'a', landing: 'x', landing_pid: deadPid() }]), null);
});

test('team.mjs loads only home, project, card, events and lead-activity, and the dashboard reads it instead of its own copy', () => {
  const src = fs.readFileSync(path.join(LIB, 'team.mjs'), 'utf8');
  const local = [...src.matchAll(/^import[^'"]*['"](\.\/[^'"]+)['"]/gm)].map(m => m[1]).sort();
  assert.deepEqual(local, ['./card.mjs', './events.mjs', './home.mjs', './lead-activity.mjs', './project.mjs']);
  const code = src.replace(/\/\/.*$/gm, '');
  assert.deepEqual(code.match(/project\.dir\(|runDir\(|mkdirSync|writeFileSync|rmSync|renameSync|unlinkSync/g), null, 'nothing in team.mjs makes or removes a file');
  const dash = fs.readFileSync(path.join(LIB, 'dashboard.mjs'), 'utf8');
  assert.match(dash, /import \{[^}]*\bteam\b[^}]*\} from '\.\/team\.mjs'/);
  assert.doesNotMatch(dash, /function (team|leadState|nowDoing|auditProgress)\(|const (BUSY|NOT_DONE|closedNotDone) =/, 'moved, not copied');
});

test('a running task silent for 45+ minutes is quiet (maybe stuck), not working, with no time left; a long check or a short silence is not', () => {
  const A = 'qt', dir = path.join(HOME, 'projects', A);
  fs.mkdirSync(dir, { recursive: true });
  const log = (id, minAgo) => {
    const d = path.join(HOME, 'runs', id); fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, 'iter-01.jsonl');
    fs.writeFileSync(f, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the code first.' }] } }) + '\n');
    const t = new Date(Date.now() - minAgo * 60000); fs.utimesSync(f, t, t);
  };
  log('q1', 50); log('q2', 20); log('q3', 50); log('q4', 50);
  const tasks = [
    card('q1', A, 'running', { role: 'builder', eta: '10m' }),
    card('q2', A, 'running', { role: 'designer' }),
    card('q3', A, 'running', { role: 'backend', gate: 'tests', gate_at: new Date().toISOString() }),
    card('q4', A, 'running', { role: 'qa', reason: 'paced: plan window, resumes 2:30 pm' }),
  ];
  const t = team.team({ alias: A, tasks, roster: [] }, team.leadState(A));
  const by = Object.fromEntries(t.agents.filter(x => x.id).map(x => [x.id, x]));
  assert.equal(by.q1.state, 'quiet');
  assert.equal(by.q1.eta, null);
  assert.match(by.q1.quietWhy, /^No word from it for 5\d min; it may be stuck$/);
  assert.ok(by.q1.quietMin >= 50 && by.q1.lastAt);
  assert.ok(!team.BUSY.has('quiet'));
  assert.equal(by.q2.state, 'working', '20 minutes quiet is a nudge, not stuck');
  assert.ok(by.q2.quietMin >= 20);
  assert.equal(by.q3.state, 'working', 'a long check explains the silence');
  assert.equal(by.q4.state, 'paced');
  assert.equal(t.quiet, 1);
  assert.equal(t.working, 2);
});
