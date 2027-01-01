// The Ralph loop for one task: fresh `claude -p` per iteration, state in files, done = the check passes
// (and, when the project has a reviewer, the reviewer approves).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { PKG, paths, config, runDir, agentRoot, agentRunDir, agentRunFolder, repoAlias, lessonsFile, alive, AGENT, readJson, writeJson } from './home.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as models from './models.mjs';
import * as gitx from './git.mjs';
import * as tidy from './tidy.mjs';
import * as limits from './limits.mjs';
import * as project from './project.mjs';
import * as guard from './guard.mjs';
import * as decisions from './decisions.mjs';
import * as budget from './budget.mjs';
import * as toolkit from './toolkit.mjs';
import * as projenv from './projenv.mjs';
import * as messages from './messages.mjs';
import { hookSettings } from './guard.mjs';
import * as passcache from './passcache.mjs';
import { advanceBase } from './sync.mjs';
import { spawnAgent } from './bridge.mjs';
import * as agentgit from './agentgit.mjs';
import * as agentcli from './agentcli.mjs';
import * as inbox from './inbox.mjs';
import { failedLine, failedOr } from './failed-tests.mjs';
import { listProcesses, reused } from './reap.mjs'; // it imports this file too: use it only inside functions

export { alive };

const CLAUDE = process.env.ATELIER_CLAUDE || 'claude';
const MAX_REVIEW_ROUNDS = 2;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function run(id) {
  const cfg = config();
  let card = cards.load(id);
  let meta = card.meta;
  // dir: the runner's own files (lock, log, last check, iteration logs). work: what the agent writes (PROGRESS,
  // evidence, REVIEW.md, out\). The same folder unless config.agentRoot is set (lib/home.mjs, agentRoot).
  const dir = runDir(id);
  const work = agentRunDir(id);
  const log = msg => fs.appendFileSync(path.join(dir, 'runner.log'), `${new Date().toISOString()} ${msg}\n`);

  // One task, one runner: however many copies got started, only the lock's holder goes on. The others leave
  // the card alone (it belongs to the holder) and exit. Nothing here needs the owner to clean up.
  const lock = runnerLock(id);
  // A dead runner's lock can be held open for a moment by another process (a virus scan, a second runner clearing
  // it). Giving up at once left the task marked running with nobody on it (jxby), so wait while no live runner holds it.
  let locked = takeLock(lock, RUNNER_LOCK_MAX_MS);
  for (const until = Date.now() + DEAD_LOCK_WAIT_MS; !locked && !runnerPid(id) && Date.now() < until;) {
    await sleep(500);
    locked = takeLock(lock, RUNNER_LOCK_MAX_MS);
  }
  if (!locked) {
    // Still nobody's: back in the queue, for the next tick to start again.
    if (!runnerPid(id)) cards.updateIf(id, m => m.status === 'running', { status: 'queued', reason: '', pid: '' });
    return log(`runner ${process.pid} exiting: runner ${readLock(lock) || '?'} has this task`);
  }
  process.on('exit', () => dropLock(lock));
  // Every status or reason this runner writes: never over a cancel, a stop or a close made since it last looked.
  const put = patch => cards.updateIf(id, m => !cards.over(m), patch);
  // Started late (a busy PC can take minutes) and the task was stopped or finished meanwhile.
  card = cards.load(id);
  meta = card.meta;
  if (!['queued', 'running', 'stalled'].includes(meta.status)) return log(`runner ${process.pid} exiting: task is ${meta.status}`);
  if (cards.heldBy(meta).length) {
    const waiting = cards.queue(id, { pid: '' }, m => !cards.over(m));
    return log(`runner ${process.pid} exiting: ${waiting?.meta.reason || 'it has something to wait for'}`);
  }
  // While the agents' sign-in is expired, or a switch-over to their account waits for running tasks, a new start
  // goes back in the queue (inbox.agentHold). A switch-over can't count this task as running and wait for itself.
  const held = inbox.agentHold(cfg);
  if (held) {
    put({ status: 'queued', reason: `held: ${held}`, pid: '' });
    safe(() => switchPass());
    return log(`runner ${process.pid} exiting: held, ${held}`);
  }
  // The agent's run folder is made here, owner side, and its receipts\ sealed before the agent first runs, so the
  // agent can never make receipts\ itself and fill it with receipts Atelier didn't write (request qmer; ingest
  // refuses a run whose receipts\ is missing). Nothing to seal until the agent account is on.
  if (cfg.agentAccount) {
    try { agentcli.sealReceipts(work, cfg.agentAccount); } catch (e) {
      if (put({ status: 'paused', reason: `for the lead: the agent's run folder couldn't be prepared: ${e.message}`, pid: '' })) events.emit(id, 'needs-lead', `run folder not prepared: ${e.message}`);
      return log(`could not seal ${work}\\receipts: ${e.message}`);
    }
  }

  // Under the agent account the task works in the agent's own clone, and its git is split per
  // docs/agent-account-design.md section 4 (lib/agentgit.mjs taskGit). Otherwise a worktree of the owner repo.
  const clones = agentgit.enabled();
  // Agents switched back to the owner since this task last ran in an agent's clone: it starts again in an owner
  // worktree from the branch the owner already took, and the owner's git never runs inside that clone.
  if (!clones && agentgit.cloneRootOf(meta.worktree)) {
    log(`agents now run as you, so this task moves from the agent's clone (${meta.worktree}) to a worktree of your own, from ${meta.branch || `atelier/${id}`}`);
    meta.worktree = ''; cards.update(id, { worktree: '' });
  }
  const { branch, worktree, merged: startMerged = [], conflict: startConflict } = clones ? agentgit.ensureCheckout(meta) : gitx.ensureWorktree(meta);
  const tg = agentgit.taskGit(meta, worktree);
  if (clones) tg.collect(); // so refs/agent/<id> exists before the first read
  try { tidy.ensureExcludes(meta.repo); } catch { /* best effort */ }
  copyProjectData(meta, worktree, log);
  const setupError = setupWorktree(meta, worktree, dir, log);
  if (setupError) {
    if (put({ status: 'paused', reason: `for the lead: the project's setup command failed in a new worktree: ${setupError}`, pid: '' })) events.emit(id, 'needs-lead', `setup failed: ${setupError}`);
    return;
  }
  // Where it works is kept either way, so tidying finds the folder of a task cancelled during a long setup.
  cards.update(id, { branch, worktree });
  if (!put({ status: 'running', reason: '', pid: process.pid, heartbeat: now() })) return log(`runner ${process.pid} exiting: the task was cancelled, stopped or closed while this was getting ready`);
  events.emit(id, 'started', meta.title);
  log(`runner ${process.pid} started in ${worktree}`);

  for (const f of ['PROGRESS.md', 'DECISIONS.md', 'QUESTIONS.md']) {
    const p = path.join(work, f);
    if (!fs.existsSync(p)) fs.writeFileSync(p, `# ${f.replace('.md', '')} — ${id}: ${meta.title}\n`);
  }
  const lessons = lessonsFile(repoAlias(meta.repo));

  // A resumed task may be behind its base (approved docs, merged requests): bring them in.
  let syncNote = '';
  // (The agent's checkout took them in as ensureCheckout made it ready.)
  if (Number(meta.iteration || 0) > 0) syncNote = syncWithBase(worktree, meta.base, log, clones ? () => { if (startConflict) throw new Error(startConflict); return startMerged; } : undefined);

  const beat = setInterval(() => {
    safe(() => cards.update(id, { heartbeat: now() }));
    safe(() => { if (readLock(lock) === process.pid) fs.utimesSync(lock, new Date(), new Date()); });
  }, 60_000);
  const startedAt = Date.now();
  const baseElapsed = Number(meta.elapsed_min || 0);
  // Minutes worked: time held for the internet or the plan's pace doesn't use up the task's hours.
  const heldBefore = heldMs;
  const worked = () => baseElapsed + (Date.now() - startedAt - (heldMs - heldBefore)) / 60_000;
  const drops = { tries: 0, unsure: 0 }; // connection drops in a row (callClaude)
  let cutPrompt = ''; // the prompt of a round the connection cut off, for its next try
  let lastCheck = readLastCheck(dir);
  let noChange = 0;
  let outcome = null;
  let lastSuite = null; // { cmd, head } of the last full-suite pass in this run

  try {
    for (let i = Number(meta.iteration || 0) + 1; ; i++) {
      if (readLock(lock) !== process.pid) return log(`runner ${process.pid} exiting: runner ${readLock(lock) || '?'} took over this task`);
      card = cards.load(id);
      const m = card.meta;
      // Cancelled, stopped or closed by someone else (a specialist's own stop doesn't end this process): leave it be.
      if (cards.over(m)) { outcome = null; break; }
      const elapsed = worked();
      // Running out of room is the lead's call (extend, re-scope or stop), not the owner's.
      const forLead = why => ['paused', `for the lead: ${why}; check ${m.last_check || 'not run yet'}. Extend with: atelier extend ${id} (--iterations N --hours N --budget N)`];
      if (i > Number(m.iterations)) { outcome = forLead(`used all ${m.iterations} iterations`); break; }
      if (elapsed > Number(m.hours) * 60) { outcome = forLead(`used the ${m.hours}h time limit`); break; }
      if (m.project) {
        const spent = budget.taskSpend(m), cap = budget.taskLimit(m);
        if (spent >= cap) { outcome = forLead(`reached its $${cap} budget ($${spent.toFixed(2)} spent)`); break; }
        const d = budget.today(m.project);
        if (d.over) { outcome = ['paused', `daily budget: ${m.project} has spent $${d.spent} of $${d.limit} today. Resumes tomorrow, or when the owner raises the limit`]; break; }
      }

      const before = agentgit.tipOf(tg);
      log(`iteration ${i} start`);
      cards.update(id, { iter_started: now(), live_tokens: 0, gate: '' });
      const iterStart = worked();
      // A cut-off round's prompt is used again, not built anew: building it marks teammates' messages as read, so
      // the next try would never see them.
      const prompt = cutPrompt ? `${cutPrompt}\n\n${syncNote}` : buildPrompt(card, { i, dir: work, lessons, lastCheck, worktree, branch, syncNote });
      // What the agent sends while it runs is taken in as it goes (lib/ingest.mjs), and the rest before the reads below.
      const res = await takingIn(work, () => callClaude(id, log, prompt, {
        drops,
        cwd: worktree,
        logFile: path.join(dir, `iter-${String(i).padStart(2, '0')}.jsonl`),
        timeoutMs: project.roundMs(m.project, cfg),
        args: claudeArgs(m, work, `#${i}`, cfg),
        env: atelierEnv(m, work, worktree, i),
        liveId: id,
      }));
      syncNote = '';
      if (res.fatal) { outcome = ['failed', res.fatal]; break; }

      agentgit.commitIfDirty(tg, `atelier(${id}): iteration ${i} leftovers`);
      // Under the agent account, the reads below see the work only once it is taken back (refs/agent/<id>).
      let taken = tg.collect();
      const touched = testsTouched(worktree, before, tg);
      if (touched.length) {
        cards.update(id, { test_touch: touched.slice(0, 8).join(',') });
        events.emit(id, 'test-touch', `changed or deleted existing tests: ${touched.slice(0, 5).join(', ')}`);
      }
      const reverted = enforceOwnership(m, worktree, before, work, log, tg);
      if (reverted.length) taken = tg.collect();
      // With tg, an agent's checkout is tidied as the agent and the commit that moves media out is taken back.
      tidy.keepMediaOut(m, worktree, before, work, log, tg);
      if (reverted.length) syncNote = `The runner reverted your changes to files your role doesn't own (edits made through the shell are checked too): ${reverted.map(f => `\`${f}\``).join(', ')}. Use a request card for those.`;
      // An agent that rewrote commits already taken can't land them: tell it, and don't count the check.
      if (!taken.ok) {
        log(`refused the agent's branch: ${taken.reason}`);
        events.emit(id, 'refused', taken.reason);
        syncNote = [syncNote, `The runner didn't take your latest commits: ${taken.reason}`].filter(Boolean).join('\n\n');
      }
      // The connection dropped and callClaude has waited it out: the same round again, through the limits at the top.
      // Only here, once the work it left has had the ownership checks every round gets.
      if (res.outage) {
        addCost(id, res.cost, res.tokens);
        cutPrompt ||= prompt;
        syncNote = [CUT_OFF, syncNote].filter(Boolean).join('\n\n');
        i--;
        continue;
      }
      cutPrompt = '';
      noChange = before === agentgit.tipOf(tg) ? noChange + 1 : 0;

      const status = (res.text.match(/ATELIER_STATUS:\s*(CONTINUE|DONE|BLOCKED)/i)?.[1] || 'CONTINUE').toUpperCase();
      const check = taken.ok ? runCheck(m.check, worktree, cfg.checkTimeoutMin, m)
        : { ok: false, code: 'history', tail: `Not run: ${taken.reason}` };
      lastCheck = writeLastCheck(dir, { ...check, claimedDone: status === 'DONE' });

      cards.update(id, {
        iteration: i,
        last_check: check.ok ? 'pass' : 'fail',
        elapsed_min: Math.round(worked()),
        heartbeat: now(),
      });
      addCost(id, res.cost, res.tokens, worked() - iterStart);
      events.emit(id, 'iteration', `#${i} ${status.toLowerCase()} · check ${check.ok ? 'pass' : 'fail'}${res.cost ? ` · $${res.cost.toFixed(2)} api-equiv` : ''}`);
      log(`iteration ${i} done: agent=${status} check=${check.ok ? 'pass' : 'fail'}`);
      if (cards.over(cards.load(id).meta)) { outcome = null; break; }

      if (status === 'BLOCKED') {
        const waits = openRequests(id);
        cards.update(id, { waits_on: waits.join(',') });
        const question = inbox.unanswered(id)?.title || '';
        if (waits.length) outcome = ['paused', `waiting on request ${waits.join(', ')}`];
        else if (question) outcome = ['needs-you', question];
        else {
          // Blocked without writing a question: the reason is in its final message, and unblocking is the
          // lead's job (merging what it depends on, fixing tooling), not a question for the owner.
          const why = blockerSummary(res.text);
          fs.writeFileSync(path.join(dir, 'BLOCKED.md'), `# Blocked (iteration ${i})\n\n${String(res.text || '').replace(/ATELIER_STATUS:.*$/m, '').trim()}\n`);
          outcome = ['paused', `for the lead: blocked: ${why}`];
        }
        break;
      }
      // Nothing changed and nothing left but what it asked the lead for: wait off the slot, as BLOCKED does, instead
      // of re-verifying the same commit at full cost (14 Nov: rmy4 spent three iterations waiting on a paid run).
      // A DONE goes on through the gates below, so finished work still lands while the request waits.
      if (status === 'CONTINUE' && before === agentgit.tipOf(tg)) {
        const waits = openRequests(id);
        if (waits.length) { cards.update(id, { waits_on: waits.join(',') }); outcome = ['paused', `waiting on request ${waits.join(', ')}`]; break; }
      }
      // Shown working, checked first because it costs nothing: a missing proof used to send the task back only after
      // two 10-minute suites had run, and then they ran again (14 Nov). A build task's "done" must come with proof of a real run, made after its last
      // code change: screenshots, a recording or a log against real data, described in EVIDENCE.md.
      if (status === 'DONE' && check.ok && needsEvidence(m)) {
        const proof = evidenceState(work, worktree, tg);
        if (!proof.ok) {
          events.emit(id, 'evidence', `no proof of a real run yet: ${proof.why}`);
          lastCheck = { ok: false, code: 'evidence', claimedDone: true, tail: evidenceBrief(work, m, proof.why) };
          noChange = 0;
          continue;
        }
        events.emit(id, 'evidence', `proof attached: ${proof.files.join(', ').slice(0, 160)}`);
      }
      if (status === 'DONE' && check.ok && m.project) {
        gate(id, 'its acceptance checks');
        // The task's acceptance criteria and hidden holdout tests must pass too. Only this flips their status.
        const ids = decisions.criteriaIds(m.criteria);
        const v = decisions.verify(m.project, worktree, ids, { timeoutMin: cfg.checkTimeoutMin });
        for (const r of v.results.filter(r => r.ok !== null)) safe(() => decisions.setStatus(m.project, r.id, r.ok ? 'pass' : 'fail', `task ${id}`));
        const failed = v.results.filter(r => r.ok === false);
        const holdoutFailed = v.holdout && !v.holdout.ok;
        // The tests are named from the whole output (failed) where there is one: out is only its last lines, which
        // often hold just a to-do test that didn't fail.
        const outputs = failed.map(r => r.failed || r.out);
        events.emit(id, 'criteria', `${v.results.filter(r => r.ok).length}/${v.results.filter(r => r.ok !== null).length} criteria pass${v.holdout ? `, holdout ${v.holdout.ok ? 'pass' : 'FAIL'}` : ''}${naming(outputs)}`);
        if (failed.length || holdoutFailed) {
          // Holdout output stays hidden: telling the agent what the hidden tests check would defeat them.
          // Kept on disk too: if the task pauses here, its next round would otherwise read only "PASS" (xxau, 31 Dec).
          lastCheck = writeLastCheck(dir, {
            ok: false, code: 'criteria', claimedDone: true, failed: outputs,
            tail: [
              ...failed.map(r => `${r.id} FAILED:\n${r.out}`),
              ...(holdoutFailed ? ['Hidden holdout tests failed. Re-read the criteria and the spec: the solution must work for all valid inputs, not just the visible tests.'] : []),
            ].join('\n\n'),
          });
          noChange = 0;
          continue;
        }
      }
      // Tier 2: the project's full suite, so a task can't pass its own check while breaking others' work.
      const suiteCmd = project.tryLoad(m.project)?.suite;
      if (status === 'DONE' && check.ok && suiteCmd) {
        gate(id, 'the full test suite');
        const suite = passcache.once(suiteCmd, worktree, () => runCheck(suiteCmd, worktree, cfg.checkTimeoutMin, m));
        // Activity (dashboard/app.js eventWords) calls any suite event holding "pass" a pass, and names such as
        // passkeys.test.mjs do, so the word is capitalised here.
        events.emit(id, 'suite', suite.ok ? 'full suite passes' : `full suite FAILS${naming(suite.failed).replace(/pass/g, 'Pass')}`);
        lastSuite = suite.ok ? { cmd: suiteCmd, head: agentgit.tipOf(tg) } : null;
        if (!suite.ok) {
          lastCheck = writeLastCheck(dir, { ok: false, code: suite.code, claimedDone: true, failed: suite.failed, tail: `Your check passes, but the project's full suite (\`${suiteCmd}\`) fails. Your change must not break other work:\n\n${suite.tail}` });
          noChange = 0;
          continue;
        }
      }
      gate(id, '');
      if (status === 'DONE' && check.ok) {
        if (!needsReview(m)) { outcome = ['done', 'check passes'];  break; }
        const round = Number(m.review_rounds || 0) + 1;
        put({ reason: `in review (round ${round})` });
        events.emit(id, 'review-started', `round ${round}`);
        const verdict = await review(cards.load(id), { dir, work, worktree, cfg, round, log, suite: lastSuite, tg });
        if (verdict.fatal) { outcome = ['failed', verdict.fatal]; break; }
        if (!verdict.verdict) { put({ reason: '' }); outcome = ['paused', `for the lead: the reviewer ended twice without a verdict (round ${round}); the work itself passed its check. See review-${round}*.jsonl in the run folder, then resume it (atelier extend ${id}) or land it yourself`]; break; }
        cards.update(id, { review_rounds: round });
        put({ reason: '' });
        events.emit(id, 'reviewed', `round ${round}: ${verdict.verdict.toLowerCase()}`);
        if (verdict.verdict === 'APPROVE') { outcome = ['done', `check passes, reviewer approved (round ${round})`]; break; }
        if (round >= MAX_REVIEW_ROUNDS) { outcome = ['needs-you', `Reviewer still wants changes after ${round} rounds; see ${path.join(work, 'REVIEW.md')}`]; break; }
        lastCheck = { ...check, review: true };
        noChange = 0;
        continue;
      }
      if (noChange >= cfg.stallAfterNoChange) { outcome = ['stalled', `${noChange} iterations in a row changed nothing`]; break; }
    }

    // Looked at again before anything is merged or pushed: the review and the checks take minutes.
    if (outcome && cards.over(cards.load(id).meta)) outcome = null;
    if (outcome?.[0] === 'done') {
      // Criteria that need the owner's judgement never auto-pass: queue them for the owner's review.
      const m = cards.load(id).meta;
      if (m.project) {
        const ids = decisions.criteriaIds(m.criteria);
        for (const c of decisions.loadCriteria(m.project).criteria.filter(c => ids.includes(c.id) && c.kind === 'owner')) {
          decisions.setStatus(m.project, c.id, 'awaiting-owner', `task ${id}`);
          events.emit(m.project, 'owner-review', `${c.id} needs your judgement: ${c.statement} (task ${id})`);
        }
      }
      outcome = finish(id, log);
    }
  } catch (err) {
    outcome = ['failed', err.message];
    log(`runner crashed: ${err.stack}`);
  } finally {
    clearInterval(beat);
  }

  const [status, reason] = outcome || [];
  if (outcome && put({ status, reason, pid: '', gate: '' })) {
    events.emit(id, status, reason);
    // Wake the lead (its watch listens for these) when the decision is its to make.
    if (/^for the lead:/.test(reason)) events.emit(id, 'needs-lead', reason.replace(/^for the lead: /, ''));
    log(`runner exit: ${status} — ${reason}`);
  } else {
    cards.updateIf(id, m => m.pid === process.pid, { pid: '', gate: '' });
    log('runner exit: the task was cancelled, stopped or closed meanwhile, so it is left as it is');
  }
  dropLock(lock);
  // The last running task to finish completes a switch-over the owner asked for.
  safe(() => { const line = switchPass(); if (line) log(line); });
  // Free slot: let the scheduler start whatever is queued next.
  spawnDetached(['tick']);
}

// ---------- shown working ----------
// Roles whose work is a running product need proof of a real run before "done" counts. Planning and
// contract tasks are exempt, and the lead can exempt a task with `--evidence none`.
const EVIDENCE_ROLES = new Set(['frontend', 'gameplay', 'builder', 'backend', 'systems', 'designer', 'voice', 'cognition', 'persona', 'ml']);
const EVIDENCE_FILES = /\.(png|jpe?g|webp|gif|mp4|webm|wav|mp3|ogg|flac|m4a|log|txt|json|jsonl|csv|html)$/i;

export function needsEvidence(m) {
  if (m.evidence === 'none' || !m.project || m.role === 'researcher') return false;
  if (m.phase && m.phase !== 'design') return false;
  return EVIDENCE_ROLES.has(m.role || 'builder');
}

// The git of a task's own worktree, shaped as lib/agentgit.mjs taskGit: the default wherever a caller has no taskGit.
const here = wt => ({ agent: false, worktree: wt, at: wt, tip: 'HEAD', write: (...a) => gitx.git(wt, ...a), collect: () => ({ ok: true, moved: false }) });

export function evidenceState(dir, worktree, tg = here(worktree)) {
  const ev = path.join(dir, 'evidence');
  const notes = path.join(ev, 'EVIDENCE.md');
  if (!fs.existsSync(notes) || fs.readFileSync(notes, 'utf8').trim().length < 80) return { ok: false, why: 'evidence/EVIDENCE.md is missing or empty' };
  const files = fs.readdirSync(ev).filter(f => EVIDENCE_FILES.test(f) && f !== 'EVIDENCE.md');
  if (!files.length) return { ok: false, why: 'no screenshots, recording or run log in evidence/' };
  // Only commits that touched something other than evidence count: committing EVIDENCE.md or its shots must not make
  // them "older than the last code change" and send finished work round again (usage-waste #7).
  const lastCode = Number(gitx.git(tg.at, 'log', '-1', '--format=%ct', tg.tip, '--', '.', ':(exclude,glob)**/evidence/**', ':(exclude,glob)**/EVIDENCE.md').out || 0) * 1000;
  const newest = Math.max(...files.map(f => fs.statSync(path.join(ev, f)).mtimeMs), fs.statSync(notes).mtimeMs);
  if (lastCode && newest < lastCode) return { ok: false, why: 'the evidence is older than your last code change' };
  return { ok: true, files };
}

// Said in the task prompt before the work starts (not only after a DONE is bounced), so proof is made once, after the last code change.
export const EVIDENCE_RULE = 'Proof rule: evidence/ files and EVIDENCE.md must be newer than your last commit of non-evidence files. Make the proof after your final code change; committing the evidence itself does not make it stale.';

function evidenceBrief(dir, m, why) {
  const ev = path.join(dir, 'evidence');
  return `You reported DONE and the check passes, but there's no proof yet that it works for real (${why}).
${EVIDENCE_RULE}
"Done" means shown working the way the owner will use it, not just tests passing. Before reporting DONE again:
1. Run the real thing end to end on real data: the actual app or CLI against the real core and the real library or files, never mocks or fakes.
   ${m.role === 'designer' ? 'For design: render every screen you changed in the headless browser (playwright) at desktop and phone widths, in its key states.' : 'For anything with a screen: capture it headlessly where you can (playwright for web; a golden or screenshot test for apps). If it truly needs a visible window, ask first: atelier screen request.'}${toolkit.chromePath() ? `\n   In a script of your own, start the browser on the graphics card: ${toolkit.GPU_LAUNCH}. Playwright's default headless shell draws WebGL on the CPU and pins the owner's PC.` : ''}
2. Save the proof in ${ev}: screenshots or a short recording, and/or the log of the real run.
3. Write ${path.join(ev, 'EVIDENCE.md')}: what you ran (exact commands), on what data, what happened, and anything that didn't work. Be honest: a known gap stated plainly is fine; a hidden one isn't.
The reviewer and the owner will look at this.`;
}

// Data the project's code needs that isn't in git (for example a persona file), copied from the owner's
// main checkout into the worktree once, as the owner configured (`atelier project data`). The copy is
// the task's own: nothing the task does reaches the owner's real files.
function copyProjectData(m, worktree, log) {
  const list = m.project ? project.tryLoad(m.project)?.dataCopy : null;
  if (!list?.length || fs.existsSync(path.join(worktree, '.atelier-data-copied'))) return;
  const src = m.repo;
  for (const rel of list) {
    const from = path.join(src, rel), to = path.join(worktree, rel);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
  }
  fs.writeFileSync(path.join(worktree, '.atelier-data-copied'), new Date().toISOString());
  log(`copied project data into the worktree: ${list.join(', ')}`);
}

// The project's setup command (for example `uv sync --all-extras`), run once in each new worktree with
// the project's keys, before the agent's first iteration. Returns an error line, or '' when ready.
function setupWorktree(m, worktree, dir, log) {
  const cmd = m.project ? project.tryLoad(m.project)?.setup : '';
  const marker = path.join(worktree, '.atelier-setup-done');
  if (!cmd || fs.existsSync(marker)) return '';
  log(`setting up the worktree: ${cmd}`);
  const env = atelierEnv(m, agentRunFolder(m.id), worktree);
  const opts = { cwd: worktree, shell: true, encoding: 'utf8', windowsHide: true, timeout: 30 * 60_000, maxBuffer: 32 * 1024 * 1024 };
  // It runs the project's own code, so under the agent account it runs as that account (as runCheck does).
  let r;
  if (agentgit.enabled()) {
    try { r = agentgit.runAsAgent(cmd, [], { ...opts, vars: env[TASK_VARS] }); }
    catch (e) { r = { status: 1, stdout: '', stderr: e.message }; }
  } else r = spawnSync(cmd, { ...opts, env });
  fs.writeFileSync(path.join(dir, 'setup.log'), `$ ${cmd}\n${r.stdout || ''}${r.stderr || ''}`);
  if (r.status !== 0) return `${cmd} exited ${r.status ?? 'on timeout'} (see setup.log in the run folder)`;
  fs.writeFileSync(marker, new Date().toISOString());
  return '';
}

// Requests this task filed that the lead hasn't settled yet.
export const openRequests = id => cards.all().filter(c => c.meta.requested_by === id && !['done', 'failed'].includes(c.meta.status)).map(c => c.meta.id);

function needsReview(m) {
  if (m.role === 'reviewer' || m.role === 'researcher') return false;
  return project.hasReviewer(project.tryLoad(m.project));
}

// What the runner already proved on this exact commit, so the reviewer doesn't spend its time re-running it
// (14 Nov: rmy4's reviewer re-ran a 20-minute suite, ended its session waiting on it, and gave no verdict).
export function suiteNote(suite, head) {
  if (!suite || suite.head !== head) return '';
  return `# Already verified by the runner\n\nThe project's full suite (\`${suite.cmd}\`) passed on this exact commit (${head.slice(0, 7)}) just before this review. Don't run it again: run only the tests that bear on what you're checking.`;
}

// The reviewer's verdict line, or '' when it ended without one (a crash, a timeout, or waiting on a command).
export const verdictOf = text => (String(text || '').match(/ATELIER_REVIEW:\s*(APPROVE|CHANGES)/i)?.[1] || '').toUpperCase();

async function review(card, { dir, work = dir, worktree, cfg, round, log, suite, tg = here(worktree) }) {
  const m = card.meta;
  const tpl = fs.readFileSync(path.join(PKG, 'prompts', 'review.md'), 'utf8');
  const vars = {
    id: m.id, title: m.title, goal: card.body, base: m.base, branch: m.branch, check: m.check, round,
    depth: reviewDepth(m, worktree, tg),
    role: m.role || 'builder',
    decisions: path.join(work, 'DECISIONS.md'),
    progress: path.join(work, 'PROGRESS.md'),
    evidence: path.join(work, 'evidence'),
    reviewFile: path.join(work, 'REVIEW.md'),
    reviewerRole: project.roleTemplate('reviewer').prompt,
    suite: suiteNote(suite, agentgit.tipOf(tg)),
    planning: [
      m.project ? decisions.promptSection(m.project, worktree, decisions.criteriaIds(m.criteria)) : '',
      planningSection(worktree),
      m.test_touch ? `## Flagged: existing tests changed\n\nThis task modified or deleted existing tests: ${m.test_touch}. Check each change is legitimate (the spec changed, or the test was wrong) and not a way to make the check pass.` : '',
    ].filter(Boolean).join('\n\n'),
  };
  const prompt = tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
  // Reviewer model: the roster entry's, else the project dial (Opus at high effort by default).
  const p = project.tryLoad(m.project);
  const dial = project.dials(p).reviewer;
  const light = lightReview(m, worktree, tg);
  const rmodel = reviewerModel(p, dial, light);
  const rm = { ...m, role: 'reviewer', model: rmodel.model, effort: rmodel.effort };
  // A review that ends without a verdict line says nothing about the work, so it isn't counted as CHANGES (that
  // used up review rounds and sent finished work to the owner). It gets one more try, told why; then the lead hears.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const before = agentgit.tipOf(tg);
    const again = attempt > 1 ? `\n\n# Your last attempt ended without a verdict\n\nYour previous session ended before its \`ATELIER_REVIEW:\` line, probably while waiting on a command. Don't start anything in the background. Check what you need in the foreground, write ${vars.reviewFile}, and end with the verdict line.` : '';
    // The reviewer runs in the task's folder, so what it sends is taken in the same way.
    const res = await takingIn(work, () => callClaude(m.id, log, prompt + again, {
      cwd: worktree,
      logFile: path.join(dir, `review-${round}${attempt > 1 ? `-${attempt}` : ''}.jsonl`),
      timeoutMs: project.roundMs(m.project, cfg),
      args: claudeArgs(rm, work, `review ${round}`, cfg),
      env: atelierEnv(rm, work, worktree),
    }));
    if (res.fatal) return { fatal: res.fatal };
    if (res.over) return { verdict: '' }; // cancelled or stopped while it waited: the caller leaves the card alone
    // The reviewer owns nothing: drop uncommitted edits and revert anything it managed to commit.
    tg.write('checkout', '--', '.');
    let taken = tg.collect();
    if (enforceOwnership(rm, worktree, before, work, log, tg).length) taken = tg.collect();
    // A reviewer that rewrote the branch changes nothing the owner side lands: that is the tip last taken.
    if (!taken.ok) log(`refused the branch after review: ${taken.reason}`);
    addCost(m.id, res.cost, res.tokens);
    const verdict = verdictOf(res.text);
    log(`review round ${round}${attempt > 1 ? ` (attempt ${attempt})` : ''}: ${verdict || 'no verdict'}`);
    if (verdict) return { verdict };
  }
  return { verdict: '' };
}

// The runner pushes, never the agent. Autonomy (set per project; the owner chose `merge` for
// test projects and `pr` for client work) decides how far it goes:
//   branch: leave it on the local branch · pr: push the branch and open a draft PR
//   merge:  merge the latest base in, re-run the check, and push straight to base
// lib/git.mjs taskCommits, counted from `tip` (the accepted branch, in the owner repo, under the agent account).
function taskCommits(at, base, tip) {
  const r = gitx.git(at, 'rev-list', '--count', tip, `^${base}`, ...[gitx.remoteBase(at, base)].filter(Boolean).map(x => `^${x}`));
  return r.ok ? Number(r.out) : 0;
}

// Under the agent account all of this runs in the owner repo, on the branch the runner accepted (never in the
// agent's checkout, which has no GitHub credentials and whose git config the owner must never load).
function finish(id, log) {
  const m = cards.load(id).meta;
  const tg = agentgit.taskGit(m, m.worktree);
  const wt = tg.agent ? m.repo : m.worktree;
  if (taskCommits(wt, m.base, tg.agent ? `refs/heads/${m.branch}` : 'HEAD') === 0) return ['failed', 'check passes but the branch has no commits'];
  if (m.autonomy === 'merge') return mergeAndPush(m, log);
  if (m.autonomy !== 'pr') return ['review', `ready on local branch ${m.branch}`];
  if (!gitx.hasRemote(wt)) return ['review', `ready on local branch ${m.branch} (repo has no remote, so no PR)`];

  const push = gitx.git(wt, 'push', '-u', 'origin', m.branch);
  if (!push.ok) return ['review', `ready on ${m.branch}, but push failed: ${push.err.slice(0, 200)}`];
  const existing = spawnSync('gh', ['pr', 'view', m.branch, '--json', 'url', '-q', '.url'], { cwd: wt, encoding: 'utf8', windowsHide: true });
  let url = existing.status === 0 ? existing.stdout.trim() : '';
  if (!url) {
    const dir = runDir(id), work = agentRunFolder(id);
    const body = [
      `Opened by atelier task \`${id}\`${m.role ? ` (${m.role})` : ''}. The done-check \`${m.check}\` passes.`,
      section('Review', path.join(work, 'REVIEW.md'), 0),
      section('Progress', path.join(work, 'PROGRESS.md')),
      section('Decisions made without you', path.join(work, 'DECISIONS.md')),
      `## Open questions\n\n${inbox.questionsText(id).split('\n').slice(1).join('\n').trim() || '_none_'}`,
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
    ].join('\n\n');
    const bodyFile = path.join(dir, 'pr-body.md');
    fs.writeFileSync(bodyFile, body);
    const pr = spawnSync('gh', ['pr', 'create', '--draft', '--base', m.base, '--head', m.branch, '--title', m.title, '--body-file', bodyFile], { cwd: wt, encoding: 'utf8', windowsHide: true });
    if (pr.status !== 0) return ['review', `pushed ${m.branch}; PR create failed: ${(pr.stderr || '').slice(0, 200)}`];
    url = pr.stdout.trim().split('\n').pop();
  }
  cards.update(id, { pr: url });
  log(`draft PR ${url}`);
  return ['review', `draft PR ${url}`];
}

// Under the agent account the merge happens in the agent's checkout, as the agent, and comes back by the guarded
// fetch like any other commit; the push goes from the owner repo's accepted branch.
export function mergeAndPush(m, log) {
  const wt = m.worktree;
  const tg = agentgit.taskGit(m, wt);
  const owner = tg.agent ? m.repo : wt;
  const src = tg.agent ? `refs/heads/${m.branch}` : 'HEAD';
  if (!gitx.hasRemote(owner)) return ['review', `ready on local branch ${m.branch} (merge mode pushes to origin, and this repo has no remote)`];
  const cfg = config();
  for (let attempt = 1; attempt <= 3; attempt++) {
    let merged;
    // (remoteBase fetches origin's base into the owner repo first, so the export carries the newest.)
    try { merged = tg.agent ? (gitx.remoteBase(owner, m.base), agentgit.syncCheckout(m)) : gitx.mergeBases(wt, m.base); } catch {
      return ['needs-you', `done and reviewed, but it conflicts with the latest ${m.base}; needs a merge fix (branch ${m.branch})`];
    }
    if (merged.length) {
      const taken = tg.collect();
      if (!taken.ok) return ['needs-you', `done and reviewed, but its branch couldn't be taken after merging the latest ${m.base}: ${taken.reason}`];
      // Someone else's work landed meanwhile: make sure the combination still passes.
      const cmd = project.tryLoad(m.project)?.suite || m.check;
      const check = passcache.once(cmd, wt, () => runCheck(cmd, wt, cfg.checkTimeoutMin, m));
      if (!check.ok) {
        writeLastCheck(runDir(m.id), check);
        const what = failedLine(check.failed) || failedOr(check.tail, 1).trim().slice(0, 160);
        return ['needs-you', `done and reviewed, but the check fails after merging the latest ${m.base}${what ? ` (${what})` : ''}; see ${path.join(runDir(m.id), 'last-check.txt')}`];
      }
    }
    // Fast-forward only: a rejected push means base moved again, so merge and retry.
    const push = gitx.git(owner, 'push', 'origin', `${src}:refs/heads/${m.base}`);
    if (push.ok) {
      const full = gitx.git(owner, 'rev-parse', src).out;
      const sha = full.slice(0, 7);
      log(`merged into ${m.base} and pushed (${sha})`);
      // The main checkout's copy follows, so the lead's next commit doesn't diverge from GitHub.
      if (!advanceBase(m.repo, m.base, full)) log(`this PC's ${m.base} is left as it was (it has its own commits or changes in the way)`);
      return ['done', `merged into ${m.base} and pushed (${sha})`];
    }
    log(`push to ${m.base} rejected (attempt ${attempt}): ${push.err.slice(0, 160)}`);
  }
  return ['needs-you', `couldn't push to ${m.base} after 3 attempts (branch ${m.branch} is ready)`];
}

// The PreToolUse hook only sees the edit tools. This checks what actually changed in git since
// `before`, by any means, and reverts files the role may not touch.
// `tg` (lib/agentgit.mjs taskGit): the diff is read at tg.at on tg.tip, the revert is made with tg.write.
export function enforceOwnership(m, wt, before, dir, log, tg = here(wt)) {
  const diff = gitx.git(tg.at, 'diff', '--name-status', '--no-renames', before, tg.tip);
  if (!diff.ok || !diff.out) return [];
  // Judge only what this task's own commits changed. Files that arrived by merging the base branch (other
  // builders' work, the lead's planning docs) aren't this task's edits, and reverting them wiped real work.
  const base = m.base || 'main';
  const notBase = [base, gitx.remoteBase(tg.at, base)].filter(Boolean);
  const own = new Set(gitx.git(tg.at, 'log', '--no-merges', '--format=', '--name-only', `${before}..${tg.tip}`, '--not', ...notBase).out.split('\n').map(s => s.trim()).filter(Boolean));
  const env = { ATELIER_ROOT: wt, ATELIER_ROLE: m.role || '', ATELIER_PROJECT: m.project || '', ATELIER_RUN_DIR: dir, ATELIER_FILES: m.files || '' };
  const bad = diff.out.split('\n').map(l => l.split('\t')).filter(([, f]) =>
    f && own.has(f) && guard.check({ tool_name: 'Write', tool_input: { file_path: path.join(wt, f) } }, env));
  if (!bad.length) return [];
  for (const [st, f] of bad) {
    if (st === 'A') tg.write('rm', '-q', '-f', '--', f);
    else tg.write('checkout', before, '--', f);
  }
  const files = bad.map(([, f]) => f);
  tg.write('add', '-A', '--', ...files);
  tg.write('commit', '-q', '--no-verify', '-m', `atelier(${m.id}): revert edits outside ${m.role || 'task'} ownership`);
  log(`reverted out-of-bounds edits: ${files.join(', ')}`);
  events.emit(m.id, 'ownership', `reverted ${files.length} file(s) outside ${m.role}'s ownership`);
  return files;
}

// `merge` does the merging and returns what it merged (an agent checkout's is lib/agentgit.mjs syncCheckout).
function syncWithBase(wt, base, log, merge = () => gitx.mergeBases(wt, base)) {
  try {
    const merged = merge();
    if (!merged.length) return '';
    log(`merged ${merged.join(', ')} into the branch`);
    return `Since your last iteration, the latest \`${base}\` was merged into your branch (approved planning docs or finished work may have landed). Check \`git log -5\`.`;
  } catch {
    log(`merge of ${base} conflicted; aborted`);
    return `\`${base}\` has moved on and couldn't be merged into your branch automatically (conflict). Carry on; mention it in the progress log so the lead can sort it out.`;
  }
}

// ---------- the agent account's sign-in and switch-over (agent-account design, step 9; request hnnw) ----------
// The states are read in lib/inbox.mjs (agentHold, agentSigninExpired, agentSwitching); these are the writes.
export const SIGNIN_POLL_MS = () => Number(process.env.ATELIER_SIGNIN_POLL_MS) || 60_000;

// A run as the agent account came back "not logged in": the account's sign-in expired, which no retry fixes and
// which would fail every task in turn. Hold this one (still running, so its iteration isn't lost) until the account
// signs in again from Settings, or the owner turns the account off; then the caller retries.
async function holdForSignin(id, log) {
  if (!inbox.agentSigninExpired()) writeJson(inbox.SIGNIN_STATE, { since: new Date().toISOString(), task: id });
  log('the agent account is not signed in to Claude; holding until it signs in again from Settings');
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: 'held: the agents’ Claude sign-in has expired; carries on once it is signed in again from Settings' }));
  events.emit(id, 'agent-signin', 'held: the agent account is not signed in to Claude (sign in again from Settings)');
  while (inbox.agentSigninExpired()) {
    await sleep(SIGNIN_POLL_MS());
    safe(() => cards.update(id, { heartbeat: now() }));
  }
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: '' }));
  log(config().agentAccount ? 'the agent account is signed in again; retrying' : 'the agent account was turned off; retrying as the owner');
}

// Finishes a switch-over the owner asked for (owner.setAgentAccount) once no task is running: sets agentAccount.
// Called by owner.setAgentAccount itself, by a runner that held its start, and by each runner as it ends.
// Returns a line for a log, or ''.
export function switchPass() {
  const raw = readJson(paths.config, {});
  if (!raw.agentAccountPending) return '';
  if (raw.agentAccount) { delete raw.agentAccountPending; writeJson(paths.config, raw); return ''; }
  const running = cards.all().filter(c => c.meta.status === 'running').length;
  if (running) return `switching agents to their own account: waiting for ${running} running task${running === 1 ? '' : 's'}`;
  delete raw.agentAccountPending;
  raw.agentAccount = AGENT_ACCOUNT;
  writeJson(paths.config, raw);
  events.emit('atelier', 'agent-account', 'agents now run as their own account');
  return 'agents now run as their own account';
}
// The account `atelier setup agent-account` makes (atelier/scripts/agent-account-setup.ps1, $User).
export const AGENT_ACCOUNT = 'atelier-agent';

// Tests only: stands in for starting claude, so callClaude's handling of a result can be driven without the agent
// account (which would start the program as that account through the bridge). null restores the real one.
let launch = runClaude;
export function launchForTests(fn) { launch = fn || runClaude; }

// While an agent runs, its parent (this runner, or the auditor) takes in that run's out\ folder about every two
// seconds, and once more after it ends, before anything reads what the run left behind (design section 2). Why:
// until task bmnf only the lead's wrapper did this, so a task agent's request sat unread in out\ and the agent saw
// only "Queued". With no agent side there are no drops, so no timer. A failure here never reaches the run.
// lib/ingest.mjs is loaded here, not at the top: it reads constants from modules (chat, among others) that import
// this one, so a top-level import fails whenever one of those is loaded first.
const TAKE_EVERY_MS = 2000, LAST_TAKE_WAIT_MS = 10_000;
export async function takingIn(folder, fn) {
  let ingestRun;
  try { if (folder && agentRoot()) ({ ingestRun } = await import('./ingest.mjs')); } catch { /* the tick's sweep picks them up later */ }
  if (!ingestRun) return fn();
  const take = opts => safe(() => ingestRun(folder, opts));
  const timer = setInterval(take, TAKE_EVERY_MS);
  try { return await fn(); } finally {
    clearInterval(timer);
    take({ wait: LAST_TAKE_WAIT_MS });
  }
}

// ---------- a dropped connection ----------
// On 16 and 22 Dec the internet dropped and tasks lost whole rounds to it: claude gives up after about three minutes
// with "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)", which came back as an
// ordinary answer. Now the task waits and tries again, and the round isn't counted.

// Time this process has spent held, for the internet or for the plan's pace. run() takes it off the task's hours.
let heldMs = 0;
// 30 s, then longer each time, up to 5 minutes apart.
const outageWaitMs = n => Number(process.env.ATELIER_OUTAGE_WAIT_MS) || Math.min(30_000 * 2 ** n, 300_000);
// Even while Claude's address doesn't answer us, claude itself is tried this often: it may have a way out we don't.
const OUTAGE_TRY_ANYWAY_MS = 30 * 60_000;
// Tries in a row that may go uncounted when it isn't certain that the connection is down.
const UNSURE_TRIES = 5;
const DROPPED = /^\s*API Error\b.{0,120}?(can.?t reach|no internet route|cannot reach|unable to connect|connection (error|refused|reset|closed|lost|timed out)|fetch failed|socket hang up|\bE(NOTFOUND|AI_AGAIN|CONNREFUSED|CONNRESET|TIMEDOUT|HOSTUNREACH|NETUNREACH|NETDOWN)\b)/i;
const CUT_OFF = 'Your last try at this iteration was cut off when the internet dropped, so it was not counted. Anything it did is still in your worktree and run folder: look at `git log -5`, `git status` and PROGRESS.md, and carry on from there.';

// Whether Claude's API answers at all: any HTTP reply counts.
async function apiAnswers() {
  try { await fetch('https://api.anthropic.com/', { method: 'HEAD', signal: AbortSignal.timeout(10_000) }); return true; } catch { return false; }
}
let answers = apiAnswers;
// Tests only, as launchForTests: stands in for asking Claude's API.
export function answersForTests(fn) { answers = fn || apiAnswers; }

// Whether a failed run failed because Claude couldn't be reached. Only a connection error while the API really doesn't
// answer may repeat without end. Anything less certain (the API answers again already, or it doesn't but the error
// says something else) gets UNSURE_TRIES in a row, then counts as an ordinary failure, so none becomes an endless wait.
async function dropped(why, res, drops) {
  // An HTTP status is an answer, and a program that never started met no network.
  if (res.result?.api_error_status || /^\s*API Error:?\s*\(?\d{3}\b/i.test(why) || /\bspawn\b/i.test(why)) return false;
  const plain = DROPPED.test(why), up = await answers();
  if (plain && !up) return true;
  if (!plain && up) return false;
  return ++drops.unsure <= UNSURE_TRIES;
}

// Holds the task until Claude can be reached again, or someone cancels or stops it.
async function waitForInternet(id, log, why, logFile, drops) {
  const from = Date.now();
  const card = () => safe(() => cards.load(id).meta) || {}; // an audit has none
  const was = card().reason || '';
  log(`can't reach Claude (${why.slice(0, 120)}); waiting for the internet`);
  if (!drops.tries) events.emit(id, 'outage', 'waiting for the internet: it carries on by itself, and this try is not counted');
  do {
    const until = Date.now() + outageWaitMs(drops.tries++);
    safe(() => cards.updateIf(id, m => !cards.over(m), { reason: `waiting for the internet, tries again at ${new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` }));
    // The card's main line is the newest thing said in the run's log (lib/team.mjs nowDoing), and a log that stands
    // still reads as stuck, so the wait is said there too. No usage in it, so it costs nothing.
    if (logFile) safe(() => fs.appendFileSync(logFile, `\n${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Waiting for the internet. It carries on by itself.' }] } })}\n`));
    while (Date.now() < until && !cards.over(card())) {
      await sleep(Math.min(15_000, Math.max(1, until - Date.now())));
      safe(() => cards.updateIf(id, m => !cards.over(m), { heartbeat: now() }));
    }
    // Not a plain connection error: claude is tried again after one wait, so an ordinary failure isn't held for long.
  } while (DROPPED.test(why) && !cards.over(card()) && !await answers() && Date.now() - from < OUTAGE_TRY_ANYWAY_MS);
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: was }));
  heldMs += Date.now() - from;
  log(`waited ${Math.round((Date.now() - from) / 1000)} s for the internet; trying again`);
}

// Runs one claude -p call, waiting out plan limits and dropped connections and retrying, so callers only see real
// outcomes. A caller that passes `drops` (its own count of drops in a row) gets { outage } back after the wait instead,
// and starts the try again itself. { over }: the task was cancelled or stopped during the wait.
export async function callClaude(id, log, prompt, { drops: callers, ...opts }) {
  const drops = callers || { tries: 0, unsure: 0 };
  let cost = 0, spent = 0; // what tries cut off by the connection used
  for (;;) {
    await pace(id, log);
    // A model whose own allowance has run out (Fable) runs on its stand-in until it resets (lib/models.mjs).
    const args = models.swapArgs(opts.args);
    if (args !== opts.args) { log(`${opts.args[opts.args.indexOf('--model') + 1]} is out until it resets; running on ${args[args.indexOf('--model') + 1]}`); opts = { ...opts, args }; }
    const launched = Date.now();
    const res = await launch(prompt, opts);
    const text = res.result?.result || '';
    const outage = async why => {
      if (!await dropped(why, res, drops)) return false;
      // claude's own retries, when it never got through, were waiting too.
      if (!res.result?.total_cost_usd && !res.tokens) heldMs += Date.now() - launched;
      cost += res.result?.total_cost_usd || 0;
      spent += res.tokens || 0;
      await waitForInternet(id, log, why, opts.logFile, drops);
      return true;
    };
    const again = () => {
      const over = !!safe(() => cards.over(cards.load(id).meta));
      if (callers || over) return { text: '', cost, tokens: spent, outage: true, over };
      if (!prompt.endsWith(CUT_OFF)) prompt += `\n\n${CUT_OFF}`;
      return null;
    };
    if (res.result?.is_error || (!res.result && res.code !== 0)) {
      const why = text || res.stderr.slice(-500) || `exit ${res.code}`;
      if (/not logged in|\/login/i.test(why)) {
        // As the owner, the owner's own Claude is signed out: theirs to fix in a terminal, so the task fails as before.
        if (!config().agentAccount) return { fatal: 'Claude Code CLI is not signed in. Run: claude auth login' };
        await holdForSignin(id, log);
        continue;
      }
      // Before the plan limits: their pattern finds "rate" and "limit" inside ordinary words of a connection error.
      if (DROPPED.test(why) && await outage(why)) { const r = again(); if (r) return r; continue; }
      if (models.noteLimit(why) && models.swapArgs(opts.args) !== opts.args) {
        events.emit(id, 'model-fallback', `${why.slice(0, 80)}: switching to ${models.effective(opts.args[opts.args.indexOf('--model') + 1])}`);
        continue;
      }
      if (/limit|rate|usage|overloaded|429|529/i.test(why) || [429, 529].includes(res.result?.api_error_status)) {
        const until = limits.waitUntil() || Date.now() / 1000 + 20 * 60;
        log(`hit a limit (${why.slice(0, 120)}); waiting until ${new Date(until * 1000).toISOString()}`);
        await waitWithStatus(id, until, 'paced: plan limit');
        continue;
      }
      if (!DROPPED.test(why) && await outage(why)) { const r = again(); if (r) return r; continue; }
      log(`claude errored: ${why.slice(0, 300)}`);
    }
    Object.assign(drops, { tries: 0, unsure: 0 });
    return { text, cost: cost ? cost + (res.result?.total_cost_usd || 0) : res.result?.total_cost_usd, tokens: spent + (res.tokens || 0) };
  }
}

// A task whose own spend is under $2 and that changed no security or owner-path file gets a cheaper review (usage-waste #2).
// Review is never skipped. Turn off: ATELIER_LIGHT_REVIEW=0.
const OWNER_PATH = /^(lib\/(owner|webauthn|inbox|owner-signatures|passkeys)\.mjs|lib\/dashboard\.mjs|lib\/guard[^/]*\.mjs)$|auth|security/i;
export function lightReview(m, wt, tg = here(wt)) {
  if (process.env.ATELIER_LIGHT_REVIEW === '0') return false;
  if (Number(m.cost_usd || 0) >= 2 || m.test_touch) return false;
  const d = gitx.git(tg.at, 'diff', '--name-only', `${m.base}...${tg.tip}`);
  if (!d.ok) return false;
  return !d.out.split('\n').filter(Boolean).some(f => OWNER_PATH.test(f));
}

// The reviewer's model: its roster entry's, else the project's team model, else the reviewer dial (Opus, high).
// `light` (see lightReview) moves a dial-or-team choice to Sonnet at medium effort; an explicit roster model still wins.
export function reviewerModel(p, dial = project.dials(p).reviewer, light = false) {
  const team = project.teamModel(p);
  const rosterModel = p?.roster?.find(r => r.role === 'reviewer')?.model;
  if (light && !rosterModel) return { model: 'sonnet', effort: 'medium' };
  return { model: p?.roster?.find(r => r.role === 'reviewer')?.model || team?.id || dial.model, effort: team?.effort || dial.effort };
}

export function claudeArgs(m, dir, label, cfg) {
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose',
    '--permission-mode', m.permission || cfg.defaults.permission,
    // Nobody is at the keyboard: anything that would prompt is denied, not left hanging.
    '--permission-prompts', 'none',
    '--append-system-prompt-file', path.join(PKG, 'prompts', 'standing-orders.md'),
    '--settings', JSON.stringify(hookSettings()),
    '--add-dir', dir, paths.lessons,
    '-n', `atelier ${m.id} ${label}${m.role ? ` (${m.role})` : ''}`,
    '--disallowedTools', ...cfg.deny,
  ];
  const team = m.project ? project.teamModel(m.project) : null;
  // The task's own model, else what project.roleModel says: always named, so never claude's own default (Fable).
  const model = m.model || project.roleModel(m.project, m.role), effort = m.effort || team?.effort;
  args.push('--model', String(model));
  if (effort) args.push('--effort', String(effort));
  const kit = toolkit.kitFor(m.role, m.tools);
  args.push(...toolkit.args(kit, dir));
  // Only the toolkit's MCP servers: without this every agent also loads the owner's claude.ai connectors (Figma, Gmail,
  // Drive...) and their tool lists, on every turn. `--tools connectors` on a task opts back in, and
  // "strictMcp": false in config.json turns this off for everyone.
  if (cfg.strictMcp !== false && !kit.includes('connectors')) args.push('--strict-mcp-config');
  return args;
}

// Windows only reads PATH when a process starts, so a runner launched by a long-running dashboard
// wouldn't see software installed since (a new Rust or Flutter, say). Rebuild it from the registry.
let pathCache = { at: 0, value: '' };
function freshPath() {
  if (process.platform !== 'win32') return process.env.PATH || process.env.Path || '';
  if (Date.now() - pathCache.at < 300_000) return pathCache.value;
  const read = key => {
    const r = spawnSync('reg', ['query', key, '/v', 'Path'], { encoding: 'utf8', windowsHide: true });
    const line = (r.stdout || '').split(/\r?\n/).find(l => /\sREG_(EXPAND_)?SZ\s/.test(l)) || '';
    return line.replace(/^\s*Path\s+REG_(EXPAND_)?SZ\s+/i, '').trim();
  };
  const expand = s => s.replace(/%([^%]+)%/g, (all, v) => process.env[v] ?? all);
  const parts = [read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), read('HKCU\\Environment'), process.env.Path || process.env.PATH || '']
    .flatMap(s => expand(s).split(';')).map(s => s.trim()).filter(Boolean);
  const seen = new Set();
  pathCache = { at: Date.now(), value: parts.filter(p => { const k = p.toLowerCase().replace(/\\$/, ''); return seen.has(k) ? false : seen.add(k); }).join(';') };
  return pathCache.value;
}

// The task's own variables, which agent programs get on top of their base environment: the project's run keys
// and settings (never a .env file in the worktree), then the ATELIER_* hints.
export function taskVars(m, dir, root, iteration = '') {
  return {
    ...projenv.forRuns(m.project),
    ...runEnv(m),
    ATELIER_TASK: m.id || '',
    ATELIER_ROLE: m.role || '',
    ATELIER_PROJECT: m.project || '',
    ATELIER_FILES: m.files || '',
    ATELIER_ITER: String(iteration),
    ATELIER_ROOT: root,
    ATELIER_RUN_DIR: dir || '',
    // The lead's approval for paid runs on this task (what, up to what cost); empty means none.
    ATELIER_PAID: m.paid || '',
  };
}

// Where atelierEnv keeps the task's own variables, so runClaude can hand only those to the agent bridge (which
// builds the rest itself, lib/bridge.mjs) without every caller passing them twice. Not enumerable: spreading or
// passing the env to spawn never sees it.
export const TASK_VARS = Symbol('atelier task vars');

// The environment a run gets as the owner, as today: the owner's whole environment plus the task's variables.
export function atelierEnv(m, dir, root, iteration = '') {
  const PATH = freshPath();
  const vars = taskVars(m, dir, root, iteration);
  const env = { ...process.env, ...vars, ...(process.platform === 'win32' ? { Path: PATH, PATH } : {}) };
  return Object.defineProperty(env, TASK_VARS, { value: vars });
}

// Review depth by risk: small, contained diffs get a light pass; anything touching tests, contracts,
// planning docs, or a lot of code gets a full one. (Patch size and file types predict review effort well.)
export function reviewDepth(m, wt, tg = here(wt)) {
  const stat = gitx.git(tg.at, 'diff', '--numstat', `${m.base}...${tg.tip}`).out.split('\n').filter(Boolean).map(l => l.split('\t'));
  const lines = stat.reduce((n, [a, d]) => n + (Number(a) || 0) + (Number(d) || 0), 0);
  const files = stat.map(s => s[2] || '');
  const risky = m.test_touch || files.some(f => f.startsWith('atelier/') || /contract|schema|migration|auth|security/i.test(f));
  if (risky || lines > 300 || files.length > 8 || Number(m.review_rounds || 0) > 0) {
    return `**Full review.** ${risky ? 'This change touches tests, contracts, planning docs or sensitive code. ' : ''}${lines} lines across ${files.length} files. Work through the whole rubric.`;
  }
  return `**Light review.** Small, contained change (${lines} lines, ${files.length} files). Verify the objective and criteria, run the check, and scan for gamed tests; go deeper only if something looks off.`;
}

// Existing test files modified or deleted since `before` (new tests are fine). These go to the reviewer
// and the lead: changing a test to make it pass is the classic way agents game a check.
export function testsTouched(wt, before, tg = here(wt)) {
  const diff = gitx.git(tg.at, 'diff', '--name-status', '--no-renames', before, tg.tip);
  if (!diff.ok || !diff.out) return [];
  return diff.out.split('\n').map(l => l.split('\t'))
    .filter(([st, f]) => f && (st === 'M' || st === 'D') && decisions.TEST_GLOBS.some(g => guard.matches(f, g)))
    .map(([st, f]) => `${f}${st === 'D' ? ' (deleted)' : ''}`);
}

function planningSection(worktree) {
  const docs = ['atelier/BRIEF.md', 'atelier/SPEC.md', 'atelier/DESIGN.md', 'atelier/contracts']
    .filter(d => fs.existsSync(path.join(worktree, d)));
  const list = docs.length ? `Planning docs in this repo (read the ones relevant to your task; approved ones are frozen):\n${docs.map(d => `- \`${d}\``).join('\n')}` : 'This repo has no atelier planning docs yet.';
  return [list, tasteSection(worktree)].filter(Boolean).join('\n\n');
}

// The owner's standing taste (atelier/TASTE.md, kept by the lead from the owner's feedback), in full in every
// brief: the same notes kept coming back round after round when they lived only in one task's goal (review, 10 Nov).
function tasteSection(worktree) {
  let text = '';
  try { text = fs.readFileSync(path.join(worktree, 'atelier', 'TASTE.md'), 'utf8').trim(); } catch { return ''; }
  if (!text) return '';
  if (text.length > 8000) text = `${text.slice(0, 8000)}\n\n(cut here: read the rest in atelier/TASTE.md)`;
  return `## The owner's taste: this must hold in everything you make\n\nThe owner said these themselves, often more than once. Work that breaks one is sent back, whatever else it gets right. If your task seems to need breaking one, stop and say so in the progress log instead.\n\n${text}`;
}

export function buildPrompt(card, { i, dir, lessons, lastCheck, worktree, branch, syncNote }) {
  const m = card.meta;
  const tpl = fs.readFileSync(path.join(PKG, 'prompts', 'iteration.md'), 'utf8');
  let checkText = !lastCheck
    ? 'Not run yet.'
    : `${lastCheck.ok ? 'PASS' : 'FAIL'} (exit ${lastCheck.code})${lastCheck.claimedDone && !lastCheck.ok ? ' — the previous iteration said DONE but the check failed.' : ''}\n\n\`\`\`\n${lastCheck.tail}\n\`\`\``;
  const reviewFile = path.join(dir, 'REVIEW.md');
  if (lastCheck?.review && fs.existsSync(reviewFile)) {
    checkText += `\n\n**The reviewer asked for changes.** Address every "Must fix" item in \`${reviewFile}\` before saying DONE again:\n\n${fs.readFileSync(reviewFile, 'utf8').trim()}`;
  }
  const t = m.role ? project.roleTemplate(m.role) : null;
  const p = project.tryLoad(m.project);
  const roleSection = t
    ? `## Your role: ${t.title}\n\nYou may edit only: ${project.ownsFor(p, m.role).map(g => `\`${g}\``).join(', ') || 'nothing (read-only)'}. Writes elsewhere are blocked; if you need something outside them, file a request (see your standing orders).\n\n${t.prompt}`
    : '';
  const evidenceRule = needsEvidence(m) ? `## Proof of a real run\n\n${EVIDENCE_RULE} Save it in ${path.join(dir, 'evidence')} with an EVIDENCE.md.` : '';
  const vars = {
    id: m.id, title: m.title, i, max: m.iterations, hours: m.hours, check: m.check,
    goal: card.body, worktree, branch, base: m.base,
    progress: path.join(dir, 'PROGRESS.md'),
    decisions: path.join(dir, 'DECISIONS.md'),
    questions: path.join(dir, 'QUESTIONS.md'),
    lessons, lastCheck: checkText,
    roleSection: [roleSection, evidenceRule].filter(Boolean).join('\n\n'),
    planning: [
      m.project ? decisions.promptSection(m.project, worktree, decisions.criteriaIds(m.criteria)) : '',
      planningSection(worktree),
    ].filter(Boolean).join('\n\n'),
    syncNote: syncNote ? `## Note\n\n${syncNote}` : '',
    // The answers to its questions come from the owner-side store with their true labels, never from QUESTIONS.md,
    // which the agent itself edits (agent-account design, build step 3).
    inbox: [safe(() => inbox.answersSection(m.id)) || '', m.project ? (safe(() => messages.render(messages.inbox(m.project, m))) || '') : ''].filter(Boolean).join('\n\n'),
  };
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
}

// Tokens per API call, keyed by message id (a streamed message repeats its usage as it grows).
const tokensOf = u => (u?.input_tokens || 0) + (u?.output_tokens || 0) + (u?.cache_read_input_tokens || 0) + (u?.cache_creation_input_tokens || 0);

function runClaude(prompt, { cwd, logFile, timeoutMs, args, env, liveId }) {
  return new Promise(resolve => {
    // Under the agent account (config.agentAccount, once set up and turned on), claude runs as that account
    // through the bridge with only the allowlisted environment. Until then it runs as today, as the owner with
    // the owner's Path, which specialists still need for the owner's installed tools. Its arguments then name the
    // published copy's files, not the owner's checkout (agentcli.forAgent).
    let child;
    try {
      child = config().agentAccount
        ? spawnAgent(CLAUDE, agentcli.forAgent(args), { cwd, vars: env[TASK_VARS] || {} })
        // A .mjs ATELIER_CLAUDE is a test's stand-in agent: node itself refuses claude's flags, and a .cmd needs a shell.
        : /\.mjs$/i.test(CLAUDE) ? spawn(process.execPath, [CLAUDE, ...args], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : spawn(CLAUDE, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { return resolve({ code: 1, result: null, tokens: 0, stderr: e.message }); }
    const out = fs.createWriteStream(logFile, { flags: 'a' });
    let buf = '', stderr = '', result = null, timedOut = false;
    // Live usage for the dashboard: how many tokens this run has used so far, written every 20 seconds.
    const usage = new Map();
    const liveTokens = () => [...usage.values()].reduce((n, u) => n + tokensOf(u), 0);
    const live = liveId ? setInterval(() => safe(() => cards.update(liveId, { live_tokens: liveTokens() })), 20_000) : null;
    child.stdout.on('data', chunk => {
      out.write(chunk);
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'result') {
            result = ev;
            // The turn is over. A shell the agent left running (say, one waiting on stdin) would
            // keep claude alive until the iteration timeout, so give it a short grace period.
            setTimeout(() => { if (child.exitCode === null) killTree(child.pid); }, 30_000).unref();
          }
          if (ev.type === 'rate_limit_event') safe(() => limits.saveFromStream(ev.rate_limit_info));
          if (ev.type === 'assistant' && ev.message?.usage) usage.set(ev.message.id || usage.size, ev.message.usage);
        } catch { /* partial or non-JSON line */ }
      }
    });
    child.stderr.on('data', c => { stderr += c; out.write(c); });
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutMs);
    child.on('error', err => { stderr += String(err); });
    child.on('close', code => {
      clearTimeout(timer);
      if (live) clearInterval(live);
      out.end();
      // Prefer the run's own final totals; fall back to what the stream showed.
      const tokens = result?.usage ? tokensOf(result.usage) : liveTokens();
      resolve({ code, result, tokens, stderr: timedOut ? `timed out after ${timeoutMs / 60_000} min\n${stderr}` : stderr });
    });
    child.stdin.end(prompt);
  });
}

// Which long check a finished task is in, for the board and the Office (the check blocks the runner, so its heartbeat
// stops meanwhile and the task otherwise looks stuck).
function gate(id, what) {
  safe(() => cards.update(id, { gate: what, gate_at: what ? new Date().toISOString() : '', heartbeat: new Date().toISOString() }));
}

// Settings a project's task runs and checks always get, set with `atelier project runenv`. For example
// voice-assistant's STT_PRIORITY=normal: its speech code raises its own process above normal priority, which is
// right for the owner's live Tuesday but let a 10-minute test suite starve the owner's desktop (26 Nov).
export const runEnv = m => (m?.project && project.tryLoad(m.project)?.runEnv) || {};

// The done-check, the full suite and criteria checks run code an agent wrote. Under the agent account they run as
// that account (lib/agentgit.mjs runAsAgent, docs/agent-account-design.md section 4), never as the owner; until
// then, as today. Without agent mode (agentgit.checkEnv), so a test's own ATELIER_HOME is the one it gets.
// Takes the card (`m`), so no caller can give a project's settings and leave out which project it is: checks once
// ran without the agents' read-only copies for that reason, and a model test skipped itself (n4ag review).
export function runCheck(command, cwd, timeoutMin, m) {
  const extraEnv = runEnv(m);
  const opts = { cwd, encoding: 'utf8', windowsHide: true, timeout: timeoutMin * 60_000, maxBuffer: 32 * 1024 * 1024 };
  let r;
  if (agentgit.enabled()) {
    try { r = agentgit.runAsAgent(command, [], { ...opts, shell: true, check: true, vars: extraEnv, project: m?.project }); }
    catch (e) { r = { status: 1, stdout: '', stderr: e.message }; }
  } else r = spawnSync(command, { ...opts, shell: true, env: { ...process.env, ...extraEnv } });
  const all = `${r.stdout || ''}${r.stderr || ''}`.trim();
  // failed: the output the failed tests are named from (failed-tests.mjs), whole, because their names are often above the tail.
  return { ok: r.status === 0, code: r.status ?? 'timeout', tail: all.split('\n').slice(-60).join('\n'), ...(r.status !== 0 && { failed: all }) };
}

// The failed tests, as the end of an event's sentence; '' when the output names none.
const naming = output => { const l = failedLine(output); return l && `: ${l}`; };

// What the task's next round is told failed (readLastCheck), and what a held-up task's reason points at. Returns the
// check with the names on top of its tail, so the next round of this same run is told them too.
function writeLastCheck(dir, { failed, ...check }) {
  const names = check.ok ? '' : failedLine(failed, 20);
  const tail = `${names ? `Failed tests: ${names}\n\n` : ''}${check.tail}`;
  fs.writeFileSync(path.join(dir, 'last-check.txt'), `${check.ok ? 'PASS' : 'FAIL'} (exit ${check.code})\n${tail}`);
  return { ...check, tail };
}

// Asked again every minute, so raising the ceiling, a window resetting or usage catching up ends the hold right away.
export async function pace(id, log, everyMs = Number(process.env.ATELIER_PACE_POLL_MS) || 60_000) {
  let until = limits.waitUntil();
  if (!until) return;
  log(`pacing: plan window nearly full, waiting until ${new Date(until * 1000).toISOString()}`);
  const reason = 'paced: plan window nearly full';
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: `${reason}, resumes ${new Date(until * 1000).toLocaleTimeString()}` }));
  events.emit(id, 'paced', reason);
  const from = Date.now();
  while ((until = limits.waitUntil())) {
    await sleep(everyMs);
    safe(() => cards.update(id, { heartbeat: now() }));
  }
  heldMs += Date.now() - from; // two of xxau's three hours went on this wait (31 Dec)
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: '' }));
  log('pacing: over, carrying on');
}

async function waitWithStatus(id, untilSec, reason) {
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: `${reason}, resumes ${new Date(untilSec * 1000).toLocaleTimeString()}` }));
  events.emit(id, 'paced', reason);
  while (Date.now() / 1000 < untilSec) {
    await sleep(60_000);
    safe(() => cards.update(id, { heartbeat: now() }));
  }
  safe(() => cards.updateIf(id, m => !cards.over(m), { reason: '' }));
}

function readLastCheck(dir) {
  const p = path.join(dir, 'last-check.txt');
  if (!fs.existsSync(p)) return null;
  const [first, ...rest] = fs.readFileSync(p, 'utf8').split('\n');
  return { ok: first.startsWith('PASS'), code: first.match(/exit (\S+)\)/)?.[1], tail: rest.join('\n') };
}

// The first sentence or line of a blocked agent's final message, as a one-line reason.
function blockerSummary(text) {
  const t = String(text || '').replace(/ATELIER_STATUS:.*$/m, '').replace(/[*_`#>]/g, '').trim();
  const first = (t.split(/\n\s*\n/)[0] || t).replace(/\s+/g, ' ').trim();
  const sentence = (first.match(/^.*?[.!?](\s|$)/) || [first])[0].trim();
  return (sentence || 'no reason given').slice(0, 220);
}

// Record an answer to task <id>'s question in the owner-side store (~/.atelier/answers/<id>.jsonl), which no agent
// can write, instead of QUESTIONS.md, which the agent edits and so could forge an "ANSWER from owner" in. The one
// writer for the dashboard and `atelier answer`; the lead's drops land in the same file through lib/ingest.mjs.
// from: 'owner' only when the caller has checked it is the owner (the signed-in dashboard, owner.caller()).
// It answers the question that is open now, so the Inbox and the runner stop treating that one as open.
export function recordAnswer(id, { from, label, text }) {
  const f = inbox.answerFile(id);
  if (!f) throw new Error(`no task ${id}.`);
  const said = String(text || '').trim();
  if (!said) throw new Error('an answer needs some text.');
  const entry = { at: new Date().toISOString(), from: from || 'unknown', label: inbox.answerLabel(from, label), text: said, question: inbox.unanswered(id)?.title || '' };
  fs.mkdirSync(inbox.ANSWERS, { recursive: true });
  fs.appendFileSync(f, JSON.stringify(entry) + '\n');
  return entry;
}

function section(title, file, skipLines = 1) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(skipLines).join('\n').trim() : '';
  return `## ${title}\n\n${text || '_none_'}`;
}

// Never from agent code: a tick or runner it started would run as the agent account against the view, and starting
// Atelier's processes is the owner side's job (docs/agent-account-design.md, section 2). Returns 0: nothing started.
export function spawnDetached(args) {
  if (AGENT) return 0;
  const out = fs.openSync(path.join(paths.runs, 'detached.log'), 'a');
  const script = path.join(PKG, 'bin', 'atelier.mjs');
  if (process.platform === 'win32') {
    // Launch through a short-lived hidden helper: once it exits, the runner has no living parent, so
    // stopping whoever started it (a lead session, a shell) with a tree kill can't take the runner down
    // too. Both hops are hidden; `cmd start` used to give each runner its own blank console window.
    const hop = `const { spawn } = require('child_process'); const [exe, ...rest] = JSON.parse(process.argv[1]);
      spawn(exe, rest, { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref();`;
    const child = spawn(process.execPath, ['-e', hop, JSON.stringify([process.execPath, script, ...args])], {
      detached: true, windowsHide: true, stdio: ['ignore', out, out],
    });
    child.unref();
    return child.pid;
  }
  const child = spawn(process.execPath, [script, ...args], { detached: true, windowsHide: true, stdio: ['ignore', out, out] });
  child.unref();
  return child.pid;
}

export function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
  else safe(() => process.kill(-pid, 'SIGTERM'));
}

// ---------- locks ----------
// A lock file holds its owner's pid and counts for as long as that process lives, however slow it is. The age
// limit only covers Windows reusing a dead owner's pid. A runner can block for a long check, so its limit is long.
const RUNNER_LOCK_MAX_MS = 2 * 3600_000;
// How long a new runner waits for a lock no live runner holds: past the 30 s after which a stuck clearing is dropped.
const DEAD_LOCK_WAIT_MS = 45_000;
const runnerLock = id => path.join(runDir(id), 'runner.lock');

function readLock(file) {
  try { return Number(fs.readFileSync(file, 'utf8').trim()) || 0; } catch { return 0; }
}

function lockHolder(file, maxAgeMs) {
  const pid = readLock(file);
  if (!pid || !alive(pid)) return 0;
  try { return Date.now() - fs.statSync(file).mtimeMs < maxAgeMs ? pid : 0; } catch { return 0; }
}

// Atomic: the pid is already in the file when it appears, so nobody ever reads an empty lock.
export function takeLock(file, maxAgeMs) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, String(process.pid));
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { fs.linkSync(tmp, file); return true; } catch { /* taken, or left behind */ }
      if (lockHolder(file, maxAgeMs) || !clearDeadLock(file, maxAgeMs)) return false;
    }
    return false;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// Only one process at a time may clear a dead lock; otherwise a second one could delete the new owner's.
function clearDeadLock(file, maxAgeMs) {
  const guard = `${file}.clearing`;
  try { fs.mkdirSync(guard); } catch {
    safe(() => { if (Date.now() - fs.statSync(guard).mtimeMs > 30_000) fs.rmdirSync(guard); });
    return false;
  }
  try {
    if (lockHolder(file, maxAgeMs)) return false;
    fs.rmSync(file, { force: true });
    return true;
  } catch { return false; } finally {
    safe(() => fs.rmdirSync(guard));
  }
}

export function dropLock(file) {
  safe(() => { if (readLock(file) === process.pid) fs.rmSync(file, { force: true }); });
}

// The live runner of a task, or 0. The card's pid can't answer this: on Windows it starts as the launcher's.
export function runnerPid(id) {
  return lockHolder(runnerLock(id), RUNNER_LOCK_MAX_MS);
}

// Who to stop for a task: its real runner when one holds the lock, else whatever the card knows. A number nobody has
// vouched for in minutes may be another program's by now, so Windows is asked first, and a stranger is left alone.
export function stopRunner(m, { list = listProcesses, kill = killTree } = {}) {
  const holder = runnerPid(m.id), pid = holder || (alive(m.pid) ? Number(m.pid) : 0);
  if (!pid) return;
  const vouched = holder ? safe(() => fs.statSync(runnerLock(m.id)).mtimeMs) : Date.parse(m.heartbeat);
  if (Date.now() - vouched > 3 * 60_000 && safe(() => reused(list().find(p => p.pid === pid), vouched, 'run', m.id))) return;
  kill(pid);
}

const now = () => new Date().toISOString();
function safe(fn) { try { return fn(); } catch { return undefined; } }

// API-equivalent cost per task, for the owner's metrics (on a subscription it's usage, not a bill).
// Also records tokens and iteration minutes, which feed the dashboard's live spend estimate and ETAs.
function addCost(id, cost, tokens = 0, minutes = 0) {
  safe(() => cards.update(id, m => ({
    cost_usd: (Number(m.cost_usd || 0) + (cost || 0)).toFixed(3),
    tokens_total: Number(m.tokens_total || 0) + (tokens || 0),
    live_tokens: 0,
    ...(minutes ? { iter_minutes: [...String(m.iter_minutes || '').split(',').filter(Boolean), minutes.toFixed(1)].slice(-12).join(',') } : {}),
  })));
}
