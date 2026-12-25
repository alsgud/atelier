// What a lead is doing right now, read from its own Claude session record (the path its hooks write to
// projects/<alias>/lead-transcript.txt). Used by the dashboard and the scheduler's idle check.
import fs from 'node:fs';
import path from 'node:path';
import * as project from './project.mjs';

// What the lead is doing, from its own Claude session record: busy from its first thought until its turn ends,
// and in words, from what it last did. Events alone missed most of it: a lead reading, thinking or writing to the
// owner showed as idle (15 Nov).
const LEAD_CMD = [[/\batelier say\b/, 'Replying to you'], [/\batelier ask\b.*\breply\b/, 'Replying to you'], [/\batelier ask\b/, 'Writing to you'], [/\batelier (add|approve)\b/, 'Planning tasks'],
  [/\batelier checklist\b/, 'Working on the checklist'], [/\batelier (land|merge)\b/, 'Bringing in finished work'], [/\batelier (extend|cancel|stop)\b/, 'Steering the team'],
  [/\batelier (board|asks|checklist|status|costs)\b/, 'Checking the board'], [/\bgit\b/, 'Looking at the code history']];
export function leadActivity(file, now = Date.now()) {
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try { const size = fs.fstatSync(fd).size, n = Math.min(256 * 1024, size), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return null; }
  const entries = text.split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const last = entries.filter(e => ['assistant', 'user', 'system'].includes(e.type)).at(-1);
  if (!last) return null;
  const at = Date.parse(last.timestamp || 0);
  if (last.type === 'system' && ['stop_hook_summary', 'turn_duration'].includes(last.subtype)) return { busy: false, since: last.timestamp };
  if (now - at > 30 * 60_000) return { busy: false, since: last.timestamp }; // a turn that never closed isn't work
  const said = entries.filter(e => e.type === 'assistant').at(-1)?.message?.content || [];
  const tool = [...said].reverse().find(c => c.type === 'tool_use');
  let doing = said.some(c => c.type === 'text') && !tool ? 'Writing' : 'Thinking';
  if (tool) {
    const cmd = String(tool.input?.command || '');
    doing = ['Bash', 'PowerShell'].includes(tool.name) ? (LEAD_CMD.find(([re]) => re.test(cmd))?.[1] || 'Running a command')
      : ['Read', 'Grep', 'Glob'].includes(tool.name) ? 'Reading the project'
      : ['Edit', 'Write', 'MultiEdit'].includes(tool.name) ? 'Writing plans and notes'
      : tool.name === 'Agent' ? 'Sending a helper to look into something' : 'Working';
  }
  return { busy: true, doing, since: last.timestamp };
}

// How big the lead's session is now, in tokens: what its last answer read in (fresh input plus cached, read or
// written). 0 when the record can't be read or has no answer yet. Only the end of the record is read; a lead's
// runs to tens of MB.
export function contextTokens(file) {
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try { const size = fs.fstatSync(fd).size, n = Math.min(256 * 1024, size), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return 0; }
  for (const line of text.split('\n').reverse()) {
    if (!line.includes('"usage"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const u = e.type === 'assistant' && !e.isSidechain && e.message?.usage;
    if (u) return (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  }
  return 0;
}

// When the owner last wrote to the lead in its own session (ms, 0 if not in the record's end). Claude Code marks a
// typed message origin.kind "human" (a user line, or a queued_command attachment when typed mid-turn); the
// supervisor's start-up prompt is marked the same, so it is left out. The scheduler must not end a session the owner
// is talking in just because it went quiet while they read or type. A busy half hour can write megabytes of tool
// output after the owner's message, so this reads the last 4 MB; it is only called when a rotation is otherwise due.
const START_PROMPT = /^(Fresh restart: start your shift|Start your shift)/;
export function ownerSpokeAt(file) {
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try { const size = fs.fstatSync(fd).size, n = Math.min(4 * 1024 * 1024, size), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return 0; }
  for (const line of text.split('\n').reverse()) {
    if (!line.includes('"human"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const queued = e.type === 'attachment' && e.attachment?.type === 'queued_command' && e.attachment.origin?.kind === 'human';
    if (!queued && (e.type !== 'user' || e.origin?.kind !== 'human')) continue;
    const c = queued ? e.attachment.prompt : e.message?.content;
    const said = typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x.text || '').join('') : '';
    if (START_PROMPT.test(said.trim())) continue;
    return Date.parse(e.timestamp || 0) || 0;
  }
  return 0;
}

// Sub-agents, background commands and monitors the session started since `since` (ms) and hasn't heard the end of,
// by task id. The turn having ended says nothing about these: the lead starts helpers and waits, and ending the
// session ends them with it (25 Nov: four sub-agents running through 8 quiet minutes). A launch is a tool result
// carrying a task id; the end is a task notification with a status (a monitor's ordinary events have none) or a
// TaskStop. The lead's own watch isn't work. Reads back from the end of the record until it passes `since`.
const WATCH_CMD = /\batelier(\.mjs)?["']?\s+watch\b/;
export function openWork(file, since = 0) {
  let lines = [];
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      for (let n = 4 * 1024 * 1024; ; n *= 2) {
        const len = Math.min(n, size), buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        lines = buf.toString('utf8').split('\n');
        if (len === size) break;
        lines.shift(); // cut off part way
        // A turn's own line, not any "timestamp" in it: a file snapshot can carry one much older than its place.
        let first = 0;
        for (const l of lines) {
          let e; try { e = JSON.parse(l); } catch { continue; }
          if (['user', 'assistant', 'system'].includes(e.type) && (first = Date.parse(e.timestamp))) break;
        }
        if (first < since) break;
      }
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  const commands = new Map(), open = new Map();
  for (const line of lines) {
    if (!/"tool_use"|"toolUseResult"|<task-notification>/.test(line)) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain) continue;
    const c = e.message?.content;
    if (e.type === 'assistant' && Array.isArray(c)) for (const b of c) if (b.type === 'tool_use') commands.set(b.id, String(b.input?.command || ''));
    const notice = e.type === 'queue-operation' ? e.content : e.type === 'attachment' ? e.attachment?.prompt
      : e.type === 'user' ? (typeof c === 'string' ? c : Array.isArray(c) ? c.find(b => b.type === 'text')?.text : '') : '';
    if (typeof notice === 'string' && notice.startsWith('<task-notification>')) {
      if (notice.includes('<status>')) open.delete(/<task-id>([^<]+)<\/task-id>/.exec(notice)?.[1]);
      continue;
    }
    const r = e.type === 'user' && e.toolUseResult;
    if (!r || typeof r !== 'object') continue;
    if (r.task_id && /stopped/i.test(r.message || '')) { open.delete(r.task_id); continue; }
    // resumedAgentId: a finished sub-agent sent another message runs again under the same id.
    const id = r.backgroundTaskId || r.resumedAgentId || (r.status === 'async_launched' ? r.agentId || r.taskId : r.timeoutMs !== undefined ? r.taskId : '');
    if (!id || !(Date.parse(e.timestamp) >= since)) continue;
    const use = Array.isArray(c) ? c.find(b => b.type === 'tool_result')?.tool_use_id : '';
    if (!WATCH_CMD.test(commands.get(use) || '')) open.set(id, e.timestamp);
  }
  return [...open.keys()];
}

// News about a task that no longer waits on the lead, going by the task's status now: a request already ruled on, a
// pause or stall that has since been resumed (by the lead, or by the scheduler's own one-off resume and extension,
// lib/tick.mjs). The watch doesn't wake the lead for it and the scheduler doesn't restart an idle lead over it.
// status: the card's status now, or undefined when the line isn't about a task (project news always counts).
export function settled(event, status) {
  if (!status) return false;
  if (event.type === 'requested') return status !== 'requested';
  if (event.type === 'needs-lead') return status !== 'paused';
  if (event.type === 'stalled') return status !== 'stalled';
  return false;
}

// The same for a project: null when no record is known.
export function forProject(alias) {
  let file = '';
  try { file = fs.readFileSync(path.join(project.PROJECTS, alias, 'lead-transcript.txt'), 'utf8').trim(); } catch { return null; }
  return file ? leadActivity(file) : null;
}
