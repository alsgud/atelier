// What every lead reads at each start (roles/lead.md): it says how to use the conversation with the owner
// (lib/chat.mjs), and every atelier command and flag it names is one bin/atelier.mjs really has. A lead runs what it
// is told, so a made-up flag would cost a failed command in every project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const role = read('roles/lead.md');
const cli = read('bin/atelier.mjs');

const code = [...role.matchAll(/```[\s\S]*?```|`[^`\n]+`/g)].map(m => m[0]).join('\n');
const hasCommand = name => cli.includes(`case '${name}':`);
// Read by the code, not just mentioned in a usage line.
const reads = flag => new RegExp(`flags\\.${flag}\\b|flags\\['${flag}'\\]|\\b(str|flagText|flagNum|commaList)\\('${flag}'\\)`).test(cli);

test('the lead is told how to use the conversation', () => {
  assert.match(role, /`owner-chat`/);
  assert.match(role, /`atelier say \{\{alias\}\} --text-file [^`]+`/);
  assert.match(role, /must decide still goes through `atelier ask`/);
  assert.match(role, /`owner-note`[\s\S]*?`atelier ask \{\{alias\}\} reply A-n/);
  for (const name of ['say', 'ask']) assert.ok(hasCommand(name), `atelier ${name}`);
  for (const flag of ['text-file', 'attach', 'about']) {
    assert.ok(role.includes(`--${flag}`), `lead.md names --${flag}`);
    assert.ok(reads(flag), `bin/atelier.mjs reads --${flag}`);
  }
});

test('every atelier command and flag the lead is told about exists', () => {
  const commands = new Set([...code.matchAll(/(?:^|`)atelier ([a-z][\w-]*)/gm)].map(m => m[1]));
  assert.ok(commands.has('say') && commands.has('ask'));
  assert.deepEqual([...commands].filter(c => !hasCommand(c)), []);
  const flags = new Set([...code.matchAll(/(?<![\w-])--([a-z][\w-]*)/g)].map(m => m[1]));
  const other = ['ff-only']; // git's, not atelier's
  assert.deepEqual([...flags].filter(f => !other.includes(f) && !reads(f) && !new RegExp(`--${f}(?![\\w-])`).test(cli)), []);
});
