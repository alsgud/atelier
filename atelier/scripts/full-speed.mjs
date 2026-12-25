// Full speed for a few days, and back again. Run by the owner from an Inbox approval, never by an agent.
// Why: on 23 Dec 2026 the owner asked for as many parallel agents and smart models as wanted for about 2 days.
//   node atelier/scripts/full-speed.mjs on  [--pc N] [--dry-run]   no holding for the plan, no blocked models; N on the whole PC if --pc is given
//   node atelier/scripts/full-speed.mjs off [--dry-run]   put the holding and the blocked models back as they were
// How many agents work at once is the owner's, set in Settings (task 377t): off never touches those two numbers, and on
// changes only the PC's, and only when --pc says so.
// Safe to run twice: the "before" values are saved once and never overwritten while full speed is on.
import fs from 'node:fs';
import path from 'node:path';
import { paths, HOME, writeJson } from '../../lib/home.mjs';

const mode = process.argv[2], dry = process.argv.includes('--dry-run');
if (!['on', 'off'].includes(mode)) { console.error('say on or off'); process.exit(1); }
// The whole-PC limit changes only with --pc. Capped at 12, as the PC already ran at 83 to 100% with 6.
const at = process.argv.indexOf('--pc');
const pc = at < 0 ? null : Number(process.argv[at + 1]);
if (pc !== null && (!Number.isInteger(pc) || pc < 1 || pc > 12)) { console.error('--pc takes a whole number from 1 to 12'); process.exit(1); }
const saved = path.join(HOME, 'full-speed-before.json');
// Read strictly: a config that can't be read must stop us, not be replaced by an empty one.
const cfg = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
const show = c => `${c.perProject} per project, ${c.maxParallel} on the whole PC, holding work for the plan: ${c.pace?.enabled === false ? 'off' : 'on'}, blocked models: ${(c.blockedModels || []).join(', ') || 'none'}`;
console.log(`before: ${show(cfg)}`);

if (mode === 'on') {
  if (!fs.existsSync(saved) && !dry) {
    // Only what the config really says: a setting that isn't there is left out here, so `off` leaves it out again
    // instead of writing today's default into the config.
    writeJson(saved, { paceEnabled: cfg.pace?.enabled, blockedModels: cfg.blockedModels });
  }
  Object.assign(cfg, { ...(pc !== null && { maxParallel: pc }), blockedModels: [], pace: { ...cfg.pace, enabled: false } });
} else {
  if (!fs.existsSync(saved)) { console.log('nothing to put back: full speed is not on'); process.exit(0); }
  // A file saved by an older version also holds the two numbers: they are not read.
  const b = JSON.parse(fs.readFileSync(saved, 'utf8'));
  Object.assign(cfg, { blockedModels: b.blockedModels, pace: { ...cfg.pace, enabled: b.paceEnabled } });
  console.log('How many agents work at once stays as it is, on the whole PC and per project: change it in Settings > Agents at once.');
}
if (!dry) {
  writeJson(paths.config, cfg);
  if (mode === 'off') fs.rmSync(saved);
}
console.log(`${dry ? 'would be' : 'now'}: ${show(cfg)}`);
