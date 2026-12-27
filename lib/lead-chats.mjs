// One entry per lead chat in the Claude desktop app (C-60). The owner keeps the leads' connected chats ("x lead"),
// but every restart left a second entry beside the old one, titled like "Atelier shift restart". Both are one
// session seen twice: the connected chat on claude.ai, and the session's transcript on this PC, which the desktop
// app lists by itself as a terminal chat (it reads ~/.claude/projects/<folder>/<session>.jsonl). While the lead
// runs the app joins the two; once it has ended it can't. So an ended lead's transcript is moved (never copied or
// deleted) into Atelier's own lead-chats folder, where the app doesn't look and lib/meter.mjs still does. Nothing
// about how a lead starts is changed. To get one back, move the file back to the folder it is named after.
//
// Only sessions noted by a lead's own hooks from now on are moved: chats already in the list are left alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as project from './project.mjs';
import { readJson, writeJson, alive, copiedHome } from './home.mjs';
import { LEAD_CHATS } from './meter.mjs';

export const projectsRoot = () => process.env.ATELIER_CLAUDE_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

// The path only: project.dir() creates the folder.
const listFile = alias => path.join(project.PROJECTS, alias, 'lead-chats.json');
const read = file => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// Called from the lead's SessionStart and Stop hooks with what Claude Code told them.
export function note(alias, session, transcript) {
  if (!/^[0-9a-f-]{8,}$/i.test(session || '') || !transcript) return;
  if (path.basename(transcript) !== `${session}.jsonl` || !same(path.dirname(path.dirname(transcript)), projectsRoot())) return;
  const list = readJson(listFile(alias), {});
  if (list[session] === transcript) return;
  project.dir(alias);
  writeJson(listFile(alias), { ...list, [session]: transcript });
}

// The sessions Claude Code says are open now (~/.claude/sessions/<pid>.json), or null when that can't be told.
function openSessions() {
  const dir = path.join(path.dirname(projectsRoot()), 'sessions');
  const open = new Set();
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const j = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (alive(j.pid)) open.add(j.sessionId);
    }
  } catch { return null; }
  return open;
}

// A transcript is only moved when it shows on its face that it is this lead's, and nobody has taken it over: it
// holds the lead's opening orders (leadContext; a sentence about the owner's messages can come first), and every
// line was written by the terminal program. A chat the owner carried on in the desktop app has other lines, and stays.
export function leadsOwn(file, alias) {
  let opened = false;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e?.entrypoint && e.entrypoint !== 'cli') return false;
    const a = e?.attachment;
    if (a?.type === 'hook_additional_context' && a.hookEvent === 'SessionStart') opened ||= [a.content].flat().some(c => String(c).includes(`You are the lead for ${alias}.`));
  }
  return opened;
}

// Not renameRetry: it removes the source when it gives up, which is right for a temp file and would lose a chat.
// A file that is busy stays where it is and the next pass takes it.
function move(from, to) {
  try {
    if (fs.existsSync(to)) return false; // never written over
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    return true;
  } catch { return false; }
}

// Moves every ended session of this project's lead aside, and returns how many moved.
export function setAside(alias) {
  const list = readJson(listFile(alias), {});
  if (!Object.keys(list).length || copiedHome()) return 0; // a copy of the board must not move the owner's files
  const open = openSessions();
  if (!open) return 0;
  const dir = path.join(project.PROJECTS, alias), record = path.join(dir, 'lead-transcript.txt');
  const current = read(record);
  // While the lead's claude runs, the session it last reported is its own, whatever the registry says.
  const running = alive(Number(read(path.join(dir, 'lead.pid'))));
  let moved = 0, changed = false;
  for (const [session, file] of Object.entries(list)) {
    if (open.has(session) || (running && current && same(current, file))) continue;
    if (!fs.existsSync(file)) {
      if (!running) { delete list[session]; changed = true; }
      continue;
    }
    let own = false; try { own = leadsOwn(file, alias); } catch { continue; }
    const to = path.join(LEAD_CHATS,path.basename(path.dirname(file)), path.basename(file));
    // Not the lead's to move (never was, or the owner took it over): forget it, so it isn't read again.
    if (own && !move(file, to)) continue;
    delete list[session]; changed = true;
    if (!own) continue;
    moved++;
    // Its sub-agents' transcripts and long results sit in a folder of the same name, and go with it.
    const extras = file.slice(0, -'.jsonl'.length);
    if (fs.existsSync(extras)) move(extras, to.slice(0, -'.jsonl'.length));
    // The dashboard still reads a stopped lead's last step from here. The time stays: the scheduler compares it
    // with lead.pid to tell this session's record from the last one's.
    if (current && same(current, file)) {
      const { atime, mtime } = fs.statSync(record);
      fs.writeFileSync(record, to);
      fs.utimesSync(record, atime, mtime);
    }
  }
  if (changed) writeJson(listFile(alias), list);
  return moved;
}

// The scheduler's pass, for leads whose own loop didn't get to it (the PC shut down, or the loop is older than this).
export function sweep() {
  for (const alias of project.list()) {
    try { setAside(alias); } catch { /* the next pass */ }
  }
}
