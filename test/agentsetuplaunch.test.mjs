// The launcher that runs the agent account setup from one Inbox approval (agent-account-setup-launch.ps1): its dry
// run through the real setup -DryRun, the result it prints from a log, and its handling of a declined prompt, a
// finished, closed or slow window and a second run. No administrator prompt can appear: Start-Process is replaced
// by a stub before Start-Setup is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(repo, 'atelier', 'scripts', 'agent-account-setup-launch.ps1');
const skip = process.platform !== 'win32' && 'Windows only';
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-launch-'));
const quote = s => `'${s.replace(/'/g, "''")}'`;
const logOf = home => path.join(home, 'runs', 'agent-account-setup', 'setup.log');
const writeLog = (home, lines) => { fs.mkdirSync(path.dirname(logOf(home)), { recursive: true }); fs.writeFileSync(logOf(home), lines.join('\r\n') + '\r\n'); };
const run = (args, home) => spawnSync(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args],
  { encoding: 'utf8', windowsHide: true, timeout: 90_000, env: { ...process.env, ATELIER_HOME: home } });

// Loads the launcher's functions and constants without running its body, then runs `body` against them.
function harness(home, body) {
  const file = path.join(home, 'harness.ps1');
  fs.writeFileSync(file, `$ErrorActionPreference = 'Stop'
$ast = [Management.Automation.Language.Parser]::ParseFile(${quote(script)}, [ref]$null, [ref]$null)
foreach ($s in $ast.EndBlock.Statements) {
  if ($s -is [Management.Automation.Language.FunctionDefinitionAst] -or $s.Extent.Text -match '^\\$(Marker|Powershell|WaitSeconds) =') { . ([scriptblock]::Create($s.Extent.Text)) }
}
$log = Get-LogPath
function Fake-Window([bool]$Exited) { New-Object psobject -Property @{ HasExited = $Exited } }
${body}
`);
  return run(['-File', file], home);
}
const stubbed = stub => `function Start-Process { ${stub} }\nexit (Start-Setup 'C:\\nowhere\\launch.ps1')`;

test('dry run goes through the real setup -DryRun and reports every planned check', { skip }, () => {
  const home = tmp();
  const r = run(['-File', script, '-DryRun'], home);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const tail = r.stdout.slice(r.stdout.indexOf('Self-check:'));
  assert.match(tail, /would check 1\./);
  assert.match(tail, /Dry run finished: \d+ checks planned, nothing changed/);
  assert.match(tail.trim().split(/\r?\n/).at(-1), /^RESULT: dry run only\. Nothing was changed\.$/);
  assert.equal(fs.existsSync(logOf(home)), false, 'a dry run leaves no log that could pass for a real result');
});

test('the report shows each check, the reason for a failure only, and the result last', { skip }, () => {
  const home = tmp();
  writeLog(home, ['  ... make things', 'PASS  1. first check', '       pass reason', 'FAIL  2. second check', '       fail reason',
    '1 passed, 1 failed, 0 skipped.', 'Not ready: ...', 'Setup window finished, exit code 1']);
  const r = run(['-File', script, '-Report'], home);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS {2}1\. first check\r?\nFAIL {2}2\. second check\r?\n {7}fail reason\r?\n1 passed, 1 failed/);
  assert.doesNotMatch(r.stdout, /pass reason|make things/);
  assert.match(r.stdout.trim().split(/\r?\n/).at(-1), /^RESULT: not ready/);
});

test('the report shows a refusal made before any check, and says when there is no finished run', { skip }, () => {
  const home = tmp();
  assert.equal(run(['-File', script, '-Report'], home).status, 3);
  writeLog(home, ['git and node must both be installed.', 'Setup window finished, exit code 2']);
  const r = run(['-File', script, '-Report'], home);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /git and node must both be installed/);
  assert.match(r.stdout, /RESULT: the setup did not finish/);
});

test('a declined administrator prompt is said plainly', { skip }, () => {
  const r = harness(tmp(), stubbed(`throw (New-Object ComponentModel.Win32Exception(1223))`));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /RESULT: you declined the administrator prompt/);
});

test('it waits for the window, ignores an older log and prints this run’s result', { skip }, () => {
  const home = tmp();
  writeLog(home, ['FAIL  1. old run', '       old', 'Setup window finished, exit code 1']);
  const r = harness(home, stubbed(`Set-Content -LiteralPath $log -Value 'PASS  1. new run', '       fine', 'Setup window finished, exit code 0'; Fake-Window $false`));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS {2}1\. new run/);
  assert.doesNotMatch(r.stdout, /old run/);
  assert.match(r.stdout, /RESULT: the agents' account is ready/);
});

test('a window closed half way, or still going at the deadline, is not reported as done', { skip }, () => {
  const closed = harness(tmp(), stubbed(`Set-Content -LiteralPath $log -Value '  ... half way'; Fake-Window $true`));
  assert.equal(closed.status, 1, closed.stdout + closed.stderr);
  assert.match(closed.stdout, /RESULT: the setup window closed before the setup finished/);
  const slow = harness(tmp(), `$WaitSeconds = 1\n${stubbed('Fake-Window $false')}`);
  assert.equal(slow.status, 3, slow.stdout + slow.stderr);
  assert.match(slow.stdout, /RESULT: still running/);
});

test('a second run while the first still writes the log is refused, with no prompt', { skip }, () => {
  const home = tmp();
  writeLog(home, ['  ... first run']);
  const r = harness(home, `$held = New-Object IO.StreamWriter($log, $true)\n${stubbed(`Write-Output 'PROMPTED'; throw 'no'`)}`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /already running/);
  assert.doesNotMatch(r.stdout, /PROMPTED|Asking Windows/);
});
