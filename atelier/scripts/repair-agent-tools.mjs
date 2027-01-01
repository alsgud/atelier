// Puts the agents' tools folder (C:\atelier-agent\tools) back as it should be. Run by the owner from an Inbox
// approval, never by an agent.
// Why: on 23 Dec 2026 the tests of task 66uc wrote into the real folder (request 8rfk): claude.cmd was left pointing
// at an 8-byte stand-in and atelier.cmd at an unmerged commit, with 12 stand-in claude folders and copies of Atelier
// beside them. It publishes Atelier and claude from the owner's main checkout (lib/agentcli.mjs), checks that both
// shortcuts start the real programs, and only then removes the leftovers it can name. Everything it doesn't
// recognise is listed and left alone. It changes no folder rights and never leaves tools\.
// It also removes tools\bin\claude.exe, a copy the sign-in script used to leave there: Windows finds it before
// claude.cmd, so agents would stay on it and miss every update. Like the rest, only once claude.cmd starts.
//   node atelier/scripts/repair-agent-tools.mjs [--dry-run]
//   [--root <folder>] [--repo <folder>]   for trying it on a throwaway copy (--repo only with another --root)
// Safe to run twice. The last line is always RESULT: ..., and the exit code is 1 when it failed or refused.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { paths, PKG } from '../../lib/home.mjs';
import * as gitx from '../../lib/git.mjs';
import * as agentcli from '../../lib/agentcli.mjs';
import { AGENT_ROOT } from '../../lib/bridge.mjs';
import { AGENT_ACCOUNT } from '../../lib/runner.mjs';

// The copies 66uc's tests published.
export const LEFTOVER_COMMITS = ['a18bb69', '1a2fe38', '40b3166', 'cdf9232'];
const LEFTOVER_DAY = '2026-12-23';
// A real claude.exe or node is far bigger than this; the tests' stand-ins were 8 bytes.
const REAL_BYTES = 1024 * 1024;
const BIN_KNOWN = new Set(['atelier', 'atelier.cmd', 'claude.cmd', ...agentcli.TOOL_NAMES.map(n => `${n}.exe`)]);

const list = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const text = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const sizeOf = file => fs.statSync(file, { throwIfNoEntry: false })?.size;
const day = at => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };

// What is running: whether the account's registry hive is loaded (Windows loads it for as long as anything runs as
// that account, and an ordinary user can see that it is, though not the processes), and the command lines this user
// can see, to tell which copies are in use.
export function look(account) {
  const script = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$u = Get-LocalUser -Name $env:REPAIR_ACCOUNT -ErrorAction SilentlyContinue
$hive = [bool]($u -and ([Microsoft.Win32.Registry]::Users.GetSubKeyNames() -contains $u.SID.Value))
$lines = @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID } | ForEach-Object { "$($_.ExecutablePath) $($_.CommandLine)" })
ConvertTo-Json -Compress -InputObject @{ account = $hive; lines = $lines }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, REPAIR_ACCOUNT: account } });
  if (r.status !== 0) throw new Error(`couldn't check whether agents are running (${(r.stderr || r.error?.message || '').trim()}), so nothing was changed. Try again.`);
  return JSON.parse(r.stdout);
}

// Refuses (throws) unless the account is off and nothing runs as it. Returns the visible command lines.
function mustBeIdle(running) {
  let cfg = {};
  // Read strictly: a config that can't be read must stop us, not pass for "the account is off".
  try { cfg = JSON.parse(fs.readFileSync(paths.config, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`your Atelier settings (${paths.config}) can't be read, so nothing was changed.`);
  }
  if (cfg.agentAccount || cfg.agentAccountPending) throw new Error("the agents' account is switched on. Switch it off in Settings first, then run this again. Nothing was changed.");
  const now = running(AGENT_ACCOUNT);
  if (now.account) throw new Error("something is still running as the agents' account. Wait for it to finish (or restart the PC), then run this again. Nothing was changed.");
  return now.lines.map(l => l.toLowerCase());
}

// The owner's main checkout: the one this repo's git folder sits in, wherever the script was started from.
function mainCheckout() {
  return path.dirname(gitx.must(PKG, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
}

// What is in tools\ now, sorted into leftovers to remove, things to keep and things not recognised.
// `keepSha` and `keepClaude` are what the shortcuts point at once repaired: never removed.
function survey({ root, repo, base, keepSha, keepClaude, lines }) {
  const remove = [], keep = [], unknown = [];
  const tools = path.join(root, 'tools');
  const running = dir => lines.some(l => l.includes(dir.toLowerCase() + path.sep));
  const inMain = sha => gitx.git(repo, 'merge-base', '--is-ancestor', sha, base).ok;

  for (const d of list(path.join(tools, 'claude'))) {
    const dir = path.join(tools, 'claude', d.name), name = `claude\\${d.name}`;
    const size = d.isDirectory() && /^\d+-\d+$/.test(d.name) ? sizeOf(path.join(dir, 'claude.exe')) : undefined;
    const extra = size !== undefined && list(dir).some(f => !['claude.exe', 'published.json'].includes(f.name));
    if (size === undefined || extra) unknown.push(name);
    else if (d.name === keepClaude) keep.push(`${name} (the claude agents use)`);
    else if (running(dir)) keep.push(`${name} (a program is running from it)`);
    else if (size >= REAL_BYTES) keep.push(`${name} (a real claude, not a stand-in)`);
    else remove.push({ dir, name, why: `a stand-in for claude (${size} bytes)` });
  }

  for (const d of list(path.join(tools, 'atelier'))) {
    const dir = path.join(tools, 'atelier', d.name);
    if (!d.isDirectory() || !/^[0-9a-f]{40}$/.test(d.name)) { unknown.push(`atelier\\${d.name}`); continue; }
    const name = `atelier\\${d.name.slice(0, 7)}`;
    let at = '';
    try { at = JSON.parse(text(path.join(dir, 'published.json'))).at; } catch { /* no stamp: only its commit can name it */ }
    const listed = LEFTOVER_COMMITS.some(c => d.name.startsWith(c));
    const stray = day(at) === LEFTOVER_DAY && !inMain(d.name);
    if (d.name === keepSha) keep.push(`${name} (the Atelier agents use)`);
    else if (running(dir)) keep.push(`${name} (a program is running from it)`);
    else if (listed) remove.push({ dir, name, why: 'a copy the tests published' });
    else if (stray) remove.push({ dir, name, why: 'published on 23 Dec from work that is not in main' });
    else keep.push(`${name} (an earlier copy, not one of the leftovers)`);
  }

  for (const d of list(tools)) if (!['atelier', 'bin', 'claude', 'plugins'].includes(d.name)) unknown.push(d.name);
  for (const d of list(path.join(tools, 'bin'))) if (!BIN_KNOWN.has(d.name) && d.name !== 'claude.exe') unknown.push(`bin\\${d.name}`);
  for (const d of list(path.join(tools, 'plugins'))) if (!agentcli.PLUGIN_NAMES.includes(d.name)) unknown.push(`plugins\\${d.name}`);
  // What the sign-in script used to copy. `running` can't be asked by folder here: the shortcuts sit beside it.
  const oldCopy = path.join(tools, 'bin', 'claude.exe');
  let inUse = false;
  if (fs.existsSync(oldCopy)) {
    inUse = lines.some(l => l.includes(oldCopy.toLowerCase()));
    if (!inUse) remove.push({ dir: oldCopy, name: 'bin\\claude.exe', why: 'an old copy of claude, which agents would start instead of the up-to-date one' });
  }
  return { remove, keep, unknown, inUse };
}

const IN_USE = 'bin\\claude.exe is in use, so it was left, and agents would still start that old copy. Close whatever is running from it (or restart the PC), then run this again.';

// Starts a shortcut in tools\bin with a throwaway settings folder, so the check writes nothing anywhere real.
// Returns the first line it printed; throws unless it exits 0 and that line is what `expect` says.
function startsAndSays(shim, arg, expect) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-repair-'));
  try {
    const env = { ...process.env, ATELIER_HOME: scratch, CLAUDE_CONFIG_DIR: scratch, ATELIER_NO_TICK: '1', DISABLE_AUTOUPDATER: '1' };
    delete env.ATELIER_AGENT; delete env.ATELIER_VIEW;
    // Long, because a busy PC is slow to start a program just copied: beside the UI tests, one repair took 58 s.
    const r = spawnSync(`"${shim}" ${arg}`, { shell: true, encoding: 'utf8', windowsHide: true, timeout: 120_000, env, cwd: scratch });
    const said = (r.stdout || '').trim().split(/\r?\n/)[0];
    if (r.status !== 0 || !expect.test(said)) throw new Error(`${path.basename(shim)} did not start properly (${(r.stderr || said || r.error?.message || `exit ${r.status}`).trim().split(/\r?\n/)[0].slice(0, 200)}), so no leftovers were removed.`);
    return said;
  } finally {
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* a temp folder: Windows clears it */ }
  }
}

const pointsAt = (shim, re) => text(shim).match(re)?.[1] || '';

// Returns the RESULT sentence. Throws with a plain reason when it refuses or fails.
export function repair({ root = AGENT_ROOT, repo = mainCheckout(), base = 'main', dryRun = false, claudeSource, running = look, say = console.log } = {}) {
  const lines = mustBeIdle(running);
  agentcli.checkRoot(root);
  if (!fs.existsSync(path.join(root, 'tools'))) throw new Error(`there is no tools folder in ${root}, so nothing was changed.`);
  const on = gitx.git(repo, 'symbolic-ref', '--short', '-q', 'HEAD').out;
  if (on !== base) throw new Error(`your main checkout (${repo}) is on "${on || 'no branch'}", not ${base}. Switch it back first. Nothing was changed.`);
  const sha = gitx.must(repo, 'rev-parse', 'HEAD');
  const source = claudeSource ?? agentcli.ownerClaude({ root });
  if (!source || !(sizeOf(source) >= REAL_BYTES)) throw new Error(`your own claude.exe wasn't found${source ? ` (${source} is too small to be it)` : ''}, so nothing was changed. Install Claude Code, then run this again.`);
  const st = fs.statSync(source);
  const claudeId = `${st.size}-${Math.round(st.mtimeMs)}`;

  const atelierShim = agentcli.shimFile(root), claudeShim = agentcli.claudeShimFile(root);
  const oldSha = pointsAt(atelierShim, /[\\/]([0-9a-f]{40})[\\/]bin[\\/]atelier\.mjs/);
  const oldClaude = pointsAt(claudeShim, /[\\/](\d+-\d+)[\\/]claude\.exe/);
  const oldSize = oldClaude ? sizeOf(path.join(agentcli.claudeDir(root), oldClaude, 'claude.exe')) : undefined;
  say(`Folder: ${path.join(root, 'tools')}`);
  say(`Now: atelier.cmd starts ${oldSha ? `the copy of commit ${oldSha.slice(0, 7)}` : 'nothing Atelier published'}.`);
  say(`Now: claude.cmd starts ${oldSize === undefined ? 'nothing that is there' : oldSize < REAL_BYTES ? `a stand-in (${oldSize} bytes)` : 'a real claude'}.`);
  say(`${dryRun ? 'Would publish' : 'Publishing'} Atelier at commit ${sha.slice(0, 7)} (from ${repo}) and your claude (from ${source}), and point both shortcuts at them.`);

  let checked = '';
  if (!dryRun) {
    const p = agentcli.publish({ repo, root, source });
    if (p.claudeError) throw new Error(`claude couldn't be copied (${p.claudeError}), so no leftovers were removed.`);
    // Atelier has no version command: `help` proves it starts, and its version is the one published beside it.
    if (pointsAt(atelierShim, /[\\/]([0-9a-f]{40})[\\/]bin[\\/]atelier\.mjs/) !== sha) throw new Error('atelier.cmd was not pointed at the new copy, so no leftovers were removed.');
    startsAndSays(atelierShim, 'help', /^atelier\b/);
    const { version } = JSON.parse(text(path.join(agentcli.toolsDir(root), sha, 'package.json')));
    say(`Checked: atelier.cmd starts Atelier ${version} (commit ${sha.slice(0, 7)}).`);
    const claudeSays = startsAndSays(claudeShim, '--version', /\d+\.\d+\.\d+/);
    say(`Checked: claude.cmd prints "${claudeSays}".`);
    checked = 'Both shortcuts start the real programs. ';
  }

  const found = survey({ root, repo, base, keepSha: sha, keepClaude: claudeId, lines });
  const failed = [];
  let removed = 0;
  for (const r of found.remove) {
    if (dryRun) { say(`Would remove ${r.name}: ${r.why}.`); continue; }
    try { fs.rmSync(r.dir, { recursive: true, force: true }); removed++; say(`Removed ${r.name}: ${r.why}.`); } catch (e) {
      // Windows won't delete a program that is running, even one this user can't see in the process list.
      if (r.name === 'bin\\claude.exe' && ['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { found.inUse = true; continue; }
      failed.push(r.name); say(`Couldn't remove ${r.name}: ${e.message}`);
    }
  }
  for (const k of found.keep) say(`Keeping ${k}.`);
  for (const u of found.unknown) say(`Left alone, not recognised: ${u}`);
  if (found.inUse) say(dryRun ? `In use: ${IN_USE.replace('so it was left', 'so a real run would leave it and not finish')}` : `In use: ${IN_USE}`);
  if (found.inUse && !dryRun) throw new Error(`${checked}${removed} leftovers removed, but the repair is not finished: ${IN_USE}${failed.length ? ` Also couldn't remove ${failed.join(', ')}.` : ''}`);
  if (failed.length) throw new Error(`${checked}${removed} leftovers removed, but ${failed.length} couldn't be (${failed.join(', ')}). Run this again in a minute.`);
  if (dryRun) return `dry run, nothing was changed. A real run would repair both shortcuts and remove ${found.remove.length} leftovers.`;
  return `OK. ${checked}Removed ${removed} leftovers; ${found.unknown.length} things not recognised were left alone.`;
}

export function main(argv = process.argv.slice(2), deps = {}) {
  try {
    const opts = { dryRun: false };
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--dry-run') opts.dryRun = true;
      else if (argv[i] === '--root' && argv[i + 1]) opts.root = path.resolve(argv[++i]);
      else if (argv[i] === '--repo' && argv[i + 1]) opts.repo = path.resolve(argv[++i]);
      // Refused, not ignored: a mistyped --dry-run must never turn into a real run.
      else throw new Error(`unknown option "${argv[i]}", so nothing was changed. Use --dry-run, or nothing.`);
    }
    if (opts.repo && path.resolve(opts.root || AGENT_ROOT).toLowerCase() === AGENT_ROOT.toLowerCase()) throw new Error(`--repo is only for a throwaway copy, never ${AGENT_ROOT}. Nothing was changed.`);
    console.log(`RESULT: ${repair({ ...deps, ...opts })}`);
    return 0;
  } catch (e) {
    console.log(`RESULT: FAILED, ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) process.exitCode = main();
