// The per-run MCP config (lib/toolkit.mjs args): mcp.json is written into a run folder the agent account can write,
// so it must replace whatever is at that name rather than write through it (request q6s9).
//   node --test test/toolkit.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-toolkit-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const { args } = await import('../lib/toolkit.mjs');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('mcp.json replaces a link planted at its name, leaving the linked file alone and no temp file behind', () => {
  const runDir = path.join(tmp, 'run');
  fs.mkdirSync(runDir);
  const victim = path.join(tmp, 'owner-file.txt');
  fs.writeFileSync(victim, 'owner data');
  const file = path.join(runDir, 'mcp.json');
  // A hard link: needs no special rights on Windows, and a plain write would go straight into the owner's file.
  fs.linkSync(victim, file);

  for (let i = 0; i < 2; i++) assert.deepEqual(args(['playwright'], runDir), [`--mcp-config=${file}`]);

  assert.equal(fs.readFileSync(victim, 'utf8'), 'owner data');
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.playwright);
  assert.deepEqual(fs.readdirSync(runDir), ['mcp.json']);
});
