// The adapted agent-skills kit (lib/agent-skills): each role gets exactly its own skills, every kept skill is a valid
// skill file whose links resolve, nothing in it tells an agent to download or to ask a person, the agent account can
// read it, and every session Atelier starts has the owner's full agent-skills plugin turned off.
//   node --test test/agent-skills.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agent-skills-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const toolkit = await import('../lib/toolkit.mjs');
const { claudeArgs } = await import('../lib/runner.mjs');
const agentcli = await import('../lib/agentcli.mjs');
const { config } = await import('../lib/home.mjs');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const KIT = path.join(ROOT, 'lib', 'agent-skills');
const PLUGIN = 'agent-skills@addy-agent-skills';

const DEBUG = 'debugging-and-error-recovery', TDD = 'test-driven-development', API = 'api-and-interface-design';
const SEC = 'security-and-hardening', REVIEW = 'code-review-and-quality', A11Y = 'accessibility-engineering', PERF = 'performance-optimization';
const SKILLS = [DEBUG, TDD, API, SEC, REVIEW, A11Y, PERF];
const ROLES = {
  builder: [DEBUG, TDD], backend: [DEBUG, TDD, API, SEC], systems: [DEBUG, TDD, SEC], frontend: [DEBUG, A11Y, PERF],
  gameplay: [DEBUG, PERF], voice: [DEBUG, TDD], cognition: [DEBUG, TDD], ml: [DEBUG], reviewer: [SEC, REVIEW],
  designer: [A11Y], 'game-designer': [], auditor: [], persona: [], researcher: [],
};

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
// The two files written for people, not loaded by any agent.
const docs = () => walk(KIT).filter(f => f.endsWith('.md') && !['SOURCE.md', 'WHAT-WAS-TAKEN.md'].includes(path.basename(f)));
const kitSkills = role => toolkit.kitFor(role).filter(n => toolkit.TOOLS[n].kit?.startsWith('lib/agent-skills/'));

test("each role's kit has exactly its listed skills, and each loads as its own plugin folder", () => {
  assert.deepEqual(Object.keys(toolkit.ROLE_KITS).sort(), Object.keys(ROLES).sort());
  for (const [role, want] of Object.entries(ROLES)) {
    assert.deepEqual(kitSkills(role).sort(), [...want].sort(), role);
    const args = toolkit.args(kitSkills(role));
    const dirs = args.filter((_, i) => args[i - 1] === '--plugin-dir');
    assert.deepEqual(dirs.map(d => fs.readdirSync(path.join(d, 'skills'))).flat().sort(), [...want].sort(), `${role} loads no more than that`);
  }
});

test('the kit holds the seven skills, each a valid skill file in a named plugin, and no code', () => {
  assert.deepEqual(fs.readdirSync(KIT).sort(), ['LICENSE', 'SOURCE.md', 'WHAT-WAS-TAKEN.md', ...SKILLS].sort());
  const plugins = new Set();
  for (const n of SKILLS) {
    const dir = path.join(KIT, n);
    const plugin = JSON.parse(read(path.join(dir, '.claude-plugin', 'plugin.json')));
    assert.deepEqual(Object.keys(plugin).sort(), ['description', 'name', 'version'], `${n}: nothing but a name, so nothing runs by itself`);
    assert.notEqual(plugin.name, 'agent-skills', 'the fence must not turn these off');
    plugins.add(plugin.name);
    const skill = read(path.join(dir, 'skills', n, 'SKILL.md'));
    const front = skill.match(/^---\nname: (.+)\ndescription: (.+)\n---\n/);
    assert.ok(front, `${n}: frontmatter`);
    assert.equal(front[1], n);
    assert.ok(front[2].length > 40 && front[2].length < 250 && !front[2].includes(': '), `${n}: a short, plain description`);
    assert.match(skill, /\n> \*\*In Atelier:\*\* standing orders, your role prompt, the brief and the owner's rulings always win/, n);
  }
  assert.equal(plugins.size, SKILLS.length);
  assert.deepEqual(walk(KIT).filter(f => !/(\.md|plugin\.json|LICENSE)$/.test(f)), []);
  assert.match(read(path.join(KIT, 'LICENSE')), /MIT License/);
  assert.match(read(path.join(KIT, 'SOURCE.md')), /702dac3bb2282d8c88c003acb15070e21331cd08/);
});

test('every link and reference file named in a skill is there', () => {
  for (const file of docs()) {
    const text = read(file);
    for (const [, to] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = to.split('#')[0];
      if (!target || /^https?:/.test(target) || target.startsWith('/')) continue;
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), target)), `${path.relative(KIT, file)} links to ${to}`);
    }
    const skillDir = path.join(KIT, ...path.relative(KIT, file).split(path.sep).slice(0, 3));
    for (const [, named] of text.matchAll(/`((?:\.\.\/)?references\/[\w./-]+\.md)/g)) {
      assert.ok(fs.existsSync(path.join(skillDir, named)), `${path.relative(KIT, file)} names ${named}`);
    }
  }
});

test('nothing in the kit tells an agent to download anything or to ask a person', () => {
  const download = /\bnpx\b|\b(pnpm|yarn) dlx\b|\bnpm (install|i|ci)\b|\bpip3? install\b|\buv (add|pip)\b|\b(curl|wget) |Invoke-WebRequest|\bgit clone\b|\bbrew install\b/i;
  const person = /\bask (the |a )?(user|human|person|owner)|\bask (first|before)\b|user confirmation|human approval|human makes|surface it to the user|confirm with the user/i;
  for (const file of docs()) {
    read(file).split('\n').forEach((line, i) => {
      assert.ok(!download.test(line) && !person.test(line), `${path.relative(KIT, file)}:${i + 1}: ${line}`);
    });
  }
});

const settingsOf = args => JSON.parse(args[args.indexOf('--settings') + 1]);

test("agents, reviewers, auditors and leads start with the owner's plugin turned off", () => {
  for (const role of Object.keys(ROLES)) {
    const args = claudeArgs({ id: 'x1', role, model: 'haiku' }, tmp, 'test', config());
    assert.equal(args.filter(a => a === '--settings').length, 1, role);
    assert.equal(settingsOf(args).enabledPlugins[PLUGIN], false, role);
  }
  assert.equal(agentcli.leadSettings('demo').enabledPlugins[PLUGIN], false, 'lead');
});

test("the install script installs the plugin the fence turns off", () => {
  const script = read(path.join(ROOT, 'atelier', 'scripts', 'install-agent-skills.ps1'));
  assert.ok(script.includes(`$Plugin = '${PLUGIN}'`));
  assert.ok(/^[\x00-\x7f]*$/.test(script), 'ASCII, for Windows PowerShell');
});

test('agents under their own Windows account read the skills from the published copy', () => {
  // Published from HEAD, like the real thing; no claude.exe is copied (there is none at this source).
  const root = path.join(tmp, 'agent-root');
  const { sha } = agentcli.publish({ repo: ROOT, root, source: path.join(tmp, 'no-claude.exe') });
  const args = toolkit.args(SKILLS);
  const moved = agentcli.forAgent(args, { agentAccount: 'atelier-agent', agentRoot: root }, { home: path.join(tmp, 'owner') });
  assert.equal(moved.length, args.length);
  for (const n of SKILLS) {
    const dir = path.join(agentcli.toolsDir(root), sha, 'lib', 'agent-skills', n);
    assert.ok(moved.includes(dir), n);
    assert.ok(fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json')), `${n}: the manifest is published`);
    assert.ok(fs.existsSync(path.join(dir, 'skills', n, 'SKILL.md')), `${n}: the skill is published (commit it first)`);
  }
});
