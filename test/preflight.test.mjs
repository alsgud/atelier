// An approval's command is checked before it reaches the owner: it must parse, the scripts it names must exist,
// and API keys they read must be set. Runs in a throwaway folder; nothing is executed.
//   node --test test/preflight.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preflight } from '../lib/asks.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-preflight-'));
fs.writeFileSync(path.join(dir, 'bad.ps1'), 'param($x)\nif ($x { Write-Output 1 }\n');
fs.writeFileSync(path.join(dir, 'good.ps1'), 'param($x)\nif ($x) { Write-Output 1 }\n');
fs.writeFileSync(path.join(dir, 'needs.py'), 'import os\nk = os.environ["ZZ_FAKE_API_KEY"]\n');
fs.writeFileSync(path.join(dir, 'has.py'), 'import os\nk = os.getenv("ZZ_SET_API_KEY")\n');
fs.writeFileSync(path.join(dir, '.env'), 'ZZ_SET_API_KEY=abc\n');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const win = process.platform === 'win32';

test('a script that does not exist is caught', () => {
  assert.match(preflight('python missing.py', 'powershell', dir).join('\n'), /missing\.py doesn't exist/);
});

test('a key the script reads but nobody set is caught; one in .env is fine', () => {
  assert.match(preflight('python needs.py', 'powershell', dir).join('\n'), /ZZ_FAKE_API_KEY/);
  assert.deepEqual(preflight('python has.py', 'powershell', dir), []);
});

// Made-up names, so nothing set on this PC can hide a report.
const reports = (command, name = 'ZZ_OWN_KEY') => preflight(command, 'powershell', dir).join('\n').includes(`it reads ${name},`);
const script = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return name; };

test('a key the script or command sets itself, before using it, is not asked for', () => {
  assert.ok(!reports("$env:ZZ_OWN_KEY = 'x'; Write-Output $env:ZZ_OWN_KEY"));
  assert.ok(!reports("$env:ZZ_OWN_KEY='x'"));
  assert.ok(!reports('${env:ZZ_OWN_KEY} = "x"'));
  // The installer's shape: the name listed as text first, then set, then read. A byte-order mark is not a mention.
  assert.deepEqual(preflight(`powershell -File ${script('own.ps1', "\uFEFF$env:ZZ_OWN_KEY = 'x'\r\nif ($true) {\r\n    $env:ZZ_TWO_KEY = 'a;b'\r\n}\r\nWrite-Output $env:ZZ_OWN_KEY $env:ZZ_TWO_KEY\r\n")}`, 'powershell', dir), []);
  assert.deepEqual(preflight(`python ${script('own.py', 'import os\nos.environ["ZZ_OWN_KEY"] = "x"\nk = os.environ["ZZ_OWN_KEY"]\n')}`, 'powershell', dir), []);
  assert.deepEqual(preflight(`node ${script('own.mjs', "process.env.ZZ_OWN_KEY = 'x';\nconsole.log(process.env.ZZ_OWN_KEY);\n")}`, 'powershell', dir), []);
});

test('a key read before it is set is still asked for', () => {
  assert.ok(reports("Write-Output $env:ZZ_OWN_KEY; $env:ZZ_OWN_KEY = 'x'"));
  assert.ok(reports("Write-Output \"${env:ZZ_OWN_KEY}\"; $env:ZZ_OWN_KEY = 'x'"));
  assert.ok(reports("if (-not $env:ZZ_OWN_KEY) { $env:ZZ_OWN_KEY = 'x' }"));
});

test('comparing a key is reading it', () => {
  assert.ok(reports("if ($env:ZZ_OWN_KEY -eq 'x') { 1 }"));
  assert.ok(reports(`python ${script('eq.py', 'import os\nos.environ["ZZ_OWN_KEY"] == "x"\n')}`));
  assert.ok(reports(`node ${script('eq.mjs', "process.env.ZZ_OWN_KEY === 'x';\n")}`));
  assert.ok(reports(`node ${script('eq2.mjs', "process.env.ZZ_OWN_KEY == 'x';\n")}`));
});

test('a key set from itself is still asked for', () => {
  assert.ok(reports('$env:ZZ_OWN_KEY = $env:ZZ_OWN_KEY'));
  assert.ok(reports("$env:ZZ_OWN_KEY = 'a;' + $env:ZZ_OWN_KEY"));
  assert.ok(reports("$env:ZZ_OWN_KEY = [Environment]::GetEnvironmentVariable('ZZ_OWN_KEY', 'User')"));
  assert.ok(reports("$env:ZZ_OWN_KEY =\r\n  $env:ZZ_OWN_KEY.Trim()"));
});

test('a key shown in a comment or a message is not the script setting it', () => {
  for (const [i, text] of [
    "# $env:ZZ_OWN_KEY = 'your key'\r\nWrite-Output $env:ZZ_OWN_KEY\r\n",
    "<#\r\n$env:ZZ_OWN_KEY = 'your key'\r\n#>\r\nWrite-Output 1\r\n",
    "Write-Output 'Set $env:ZZ_OWN_KEY = your key first'\r\n",
  ].entries()) assert.ok(reports(`powershell -File ${script(`note${i}.ps1`, text)}`), text);
});

test('a semicolon inside a comment or a string does not make what follows a statement', () => {
  const k = '$env:ZZ_OWN_KEY', read = `\r\nWrite-Output ${k}\r\n`;
  for (const [i, text] of [
    `# Usage: cd app; ${k}='...'; .\\run.ps1`,
    `# Usage: $env:ZZ_A_KEY='..'; ${k}='..'; .\\run.ps1`,
    `Write-Output 'Run: cd app; ${k}="..."; .\\run.ps1'`,
    `Write-Output "Run: cd app; \`"quoted\`"; ${k}='...'"`,
    `<#\r\n  cd app; ${k} = 'x'\r\n#>`,
    `$help = @"\r\n${k} = 'x'\r\n"@`,
  ].entries()) assert.ok(reports(`powershell -File ${script(`semi${i}.ps1`, text + read)}`), text);
  for (const [name, text] of [
    ['semi.py', `# cd app; ${k}='...'; python x.py\nimport os\nk = os.environ["ZZ_OWN_KEY"]\n`],
    ['doc.py', `"""\n${k} = 'x'\n"""\nimport os\nk = os.environ["ZZ_OWN_KEY"]\n`],
    ['semi.mjs', `// cd app; ${k}='...'; node x.mjs\nconst k = process.env.ZZ_OWN_KEY;\n`],
    ['tail.mjs', `foo(); // process.env.ZZ_OWN_KEY = 'x'\nconst k = process.env.ZZ_OWN_KEY;\n`],
    ['block.mjs', `/*\nprocess.env.ZZ_OWN_KEY = 'x'\n*/\nconst k = process.env.ZZ_OWN_KEY;\n`],
    ['template.mjs', 'const help = `\nprocess.env.ZZ_OWN_KEY = 1\n`;\nconst k = process.env.ZZ_OWN_KEY;\n'],
    ['escaped.mjs', `const m = 'don\\'t; process.env.ZZ_OWN_KEY = 1';\nconst k = process.env.ZZ_OWN_KEY;\n`],
  ]) assert.ok(reports(`run ${script(name, text)}`), text);
});

test('keys really set after other code, comments and strings on the way still count as set', () => {
  assert.ok(!reports("$env:ZZ_OWN_KEY='x'; $env:ZZ_TWO_KEY='y'", 'ZZ_OWN_KEY'));
  assert.ok(!reports("$env:ZZ_OWN_KEY='x'; $env:ZZ_TWO_KEY='y'", 'ZZ_TWO_KEY'));
  assert.ok(!reports(`powershell -File ${script('mixed.ps1', "# don't forget; this # is a comment\r\n<# another #>\r\nWrite-Output 'it''s # fine'; $env:ZZ_OWN_KEY = 'a#b' # why\r\nGet-ChildItem src/*\r\n$env:ZZ_TWO_KEY = 'y'\r\n")}`, 'ZZ_TWO_KEY'));
});

test('a key set from itself on a later line is still asked for', () => {
  assert.ok(reports("$env:ZZ_OWN_KEY = if ($a) { 'x' } else {\n  $env:ZZ_OWN_KEY\n}"));
  assert.ok(reports("$env:ZZ_OWN_KEY = 'a' +\n  $env:ZZ_OWN_KEY"));
});

test('a key one script sets and another reads is still asked for', () => {
  script('sets.ps1', "$env:ZZ_OWN_KEY = 'x'\n");
  script('reads.ps1', 'Write-Output $env:ZZ_OWN_KEY\n');
  assert.ok(reports('powershell -File sets.ps1; powershell -File reads.ps1'));
  assert.ok(reports("$env:ZZ_OWN_KEY = 'x'; powershell -File reads.ps1"));
});

test('the agent-skills installer, which sets git\'s own GIT_CONFIG_KEY_n, can be sent to the owner', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  assert.deepEqual(preflight('powershell -ExecutionPolicy Bypass -File atelier\\scripts\\install-agent-skills.ps1', 'powershell', root), []);
});

test('PowerShell that does not parse is caught, in the command or in its script', { skip: !win }, () => {
  assert.match(preflight('Write-Output (1 + ', 'powershell', dir).join('\n'), /the command doesn't parse/);
  assert.match(preflight('powershell -File bad.ps1', 'powershell', dir).join('\n'), /bad\.ps1 doesn't parse/);
  assert.deepEqual(preflight('powershell -File good.ps1 -x 1', 'powershell', dir), []);
});
