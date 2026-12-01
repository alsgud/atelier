// How much of a project's team is working right now, for the lead each time it wakes. The owner, 1 Dec: the VA lead
// gave one member one thing at a time and waited on it. Over the three days before, no VA specialist was running
// half the time, two or more were running only a quarter of it, and the voice role did 69% of the work while
// cognition, persona, ml, designer and frontend sat idle. So the lead is shown its free slots, the roles with
// nothing to do, and what a file clash is holding back, and told to fill them.
import { config } from './home.mjs';
import * as project from './project.mjs';
import { overlaps } from './tick.mjs';

// Roles that don't take build work of their own from the lead's split.
const NOT_STAFFED = new Set(['lead', 'reviewer', 'auditor']);

export function of(alias) {
  const p = project.tryLoad(alias);
  if (!p || p.closed) return null;
  const tasks = project.tasks(alias).map(c => c.meta);
  const running = tasks.filter(t => t.status === 'running');
  const queued = tasks.filter(t => t.status === 'queued');
  const slots = config().perProject || 2;
  const held = queued.map(q => ({ q, by: running.find(r => overlaps(r, q)) })).filter(x => x.by);
  const busyRoles = new Set([...running, ...queued].map(t => t.role || 'builder'));
  const roster = (p.roster || []).map(r => r.role).filter(r => !NOT_STAFFED.has(r));
  const idleRoles = roster.filter(r => !busyRoles.has(r));
  // A queued task that isn't held will start on the next tick, so it already fills a slot.
  const free = Math.max(0, slots - running.length - (queued.length - held.length));
  return { slots, running, queued, held, idleRoles, free };
}

// One short paragraph, or '' when every slot is in use.
export function describe(alias) {
  const c = of(alias);
  if (!c || !c.free) return '';
  const who = c.running.length ? ` (${c.running.map(t => `${t.role || 'builder'} ${t.id}`).join(', ')})` : '';
  const lines = [`TEAM · ${c.running.length} of ${c.slots} task slots in use${who}; ${c.free} free.`];
  if (c.held.length) lines.push(`  Held by a file clash: ${c.held.map(x => `${x.q.id} waits on ${x.by.id}`).join(', ')}. Narrow --files so they can run side by side, or give the next piece to a role that owns other files.`);
  if (c.idleRoles.length) lines.push(`  Nothing to do: ${c.idleRoles.join(', ')}.`);
  lines.push('  Unless the owner asked you to hold work: if open checklist lines have work for those roles, split it and start it now (roles/lead.md, "Delegation").');
  return lines.join('\n');
}
