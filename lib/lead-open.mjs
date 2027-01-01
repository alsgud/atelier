// Did a project's lead really open its Claude session? If it didn't, the owner hears so once, in the Inbox, and
// Atelier stops trying until something changes.
// Why: on 2 January 2027, under the agents' own Windows account, tuesday-opt-visual's lead sat on Claude's "Trust this
// repository?" question in a console nobody can see. Its process lived, so everything here took it for a working
// lead: the supervisor left it up, the wake-up pass skipped it (it had no transcript to judge by), a new start said
// "already running", and the owner's messages went unanswered for as long as it was left.
//
// Two small files in the project's folder:
//   lead-session.json   the session `atelier lead` started last: when, and whether as the agents' account
//   lead-unopened.json  that session was given up on, and under which account setting. The supervisor starts no new
//                       one while it stands. The next `atelier lead` (the owner's Start button) clears it, and so does
//                       switching the agents' account on or off, which may well be the cure.
import fs from 'node:fs';
import path from 'node:path';
import { config, readJson, writeJson } from './home.mjs';
import * as project from './project.mjs';
import * as asks from './asks.mjs';
import { leadTranscript } from './agentcli.mjs';

// A start takes 20 s, and has passed a minute on a busy PC.
export const OPEN_WITHIN = 5 * 60_000;
export const NOT_OPENED = 'The lead didn’t open, so it can’t answer you';
export const NOT_TRUSTED = 'The lead can’t start until you trust the project folder';
export const WAITS_FOR_TRUST = 'The lead is waiting for you to trust the project folder'; // its own window shows the question

const file = (alias, name) => path.join(project.PROJECTS, alias, name);
const account = () => config().agentAccount || '';

// Just before the session starts. Returns the time everything of this session is newer than.
export function began(alias, { agent = false, cwd = '', root = '' } = {}) {
  const at = Date.now();
  writeJson(file(alias, 'lead-session.json'), { at, agent, cwd, root });
  fs.rmSync(file(alias, 'lead-unopened.json'), { force: true });
  return at;
}

export const session = alias => readJson(file(alias, 'lead-session.json'), null);

// A session writes its transcript as it opens, before its first answer. As the agents' account it is looked for where
// Claude keeps it; the owner's own lead has its path recorded by its SessionStart hook.
export function opened(alias, s = session(alias)) {
  if (!s) return true; // started by an older Atelier: nothing to judge by
  if (s.agent) return !!leadTranscript(s.cwd, s.root, s.at);
  return (fs.statSync(file(alias, 'lead-transcript.txt'), { throwIfNoEntry: false })?.mtimeMs || 0) >= s.at;
}

// The Inbox item, unless the same one is still unread.
export function tell(alias, title, body) {
  if (asks.all(alias).some(a => a.title === title && a.status === 'unread')) return;
  asks.ask(alias, { kind: 'update', separate: true, title, body });
}

// The lead stays off: told once, and not started again by Atelier (givenUp).
export function giveUp(alias, title, body) {
  writeJson(file(alias, 'lead-unopened.json'), { at: new Date().toISOString(), account: account() });
  tell(alias, title, body);
}
export function givenUp(alias) {
  const g = readJson(file(alias, 'lead-unopened.json'), null);
  return !!g && g.account === account();
}

const clock = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const nameOf = alias => project.tryLoad(alias)?.name || alias;
const AGAIN = 'Next step: open the project and press “Start the lead”. If you get this message again, choose “Run agents as you again” in Settings, and the lead starts as you.';

export const neverOpened = (alias, s) => s.agent
  ? `Atelier started the ${nameOf(alias)} lead at ${clock(s.at)} under the agents’ own Windows account, but its Claude session never opened. Atelier has closed it and won’t keep trying. Your messages to it are kept, and it reads them when it starts.\n\n${AGAIN}`
  : `Atelier started the ${nameOf(alias)} lead at ${clock(s.at)}, but its Claude session hasn’t opened yet, so it isn’t reading your messages. They are kept.\n\nNext step: open the project and press “Restart the lead”.`;
export const couldntStart = (alias, why) =>
  `The ${nameOf(alias)} lead couldn’t start under the agents’ own Windows account, and Atelier won’t keep trying. Your messages to it are kept, and it reads them when it starts. What went wrong: ${String(why).slice(0, 600)}\n\n${AGAIN}`;
export const notTrusted = (alias, repo) =>
  `Agents may only work in projects you trust yourself, and you haven’t told Claude yet that you trust ${nameOf(alias)}. So its lead wasn’t started.\n\nNext step: on your PC, open a terminal in ${repo}, type claude, and choose “Yes, I trust this repository”. Then open the project here and press “Start the lead”. You only do this once per project.`;

// Whether the owner has told Claude they trust this folder. Whether to trust one is the owner's call, so Atelier only
// reads their answer. `unsure`: what to say when it can't be read.
export function folderTrusted(dir, unsure = true) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude.json'), 'utf8'));
    const want = path.resolve(dir).replace(/\\/g, '/').toLowerCase();
    return Object.entries(j.projects || {}).some(([k, v]) => k.replace(/\\/g, '/').toLowerCase() === want && v?.hasTrustDialogAccepted === true);
  } catch { return unsure; }
}
