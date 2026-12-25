// The owner's conversation with a project's lead (lib/chat.mjs, C-49), server side:
//   - the store: whole text, pages, what counts as answered and as unread;
//   - the endpoints on a real dashboard: sending, uploads (type, size, name), reading, seen marks, files only from the
//     view port, and what a request without a session or the x-atelier header gets;
//   - the same message sent twice is one message, and a message about an Inbox item says what the item says now;
//   - who may write and read: never an agent as the owner, never another project's agent, never a task agent;
//   - delivery: a message wakes the real watch whole in under 5 seconds, without the board being read, before the
//     start-up sweep is over and with no other news lost, a few sent quickly arrive together, a lead
//     that was off or restarted gets every unanswered one whole, and a conversation holds off a lead restart;
//   - under the agents' own account: the view, `atelier say` through a drop and through the real .cmd (several lines and
//     an attachment), and the lead's wrapper taking it in.
// Everything runs in a throwaway ATELIER_HOME on a spare port; no agent ever starts.
//   node --test test/chat.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-chat-'));
const HOME = process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
// This file may itself be run by a task agent: its identity must not leak into the shells made here.
for (const k of Object.keys(process.env)) if (/^ATELIER_(AGENT|TASK|ROLE|PROJECT|ROOT|FILES|ITER|RUN_DIR|VIEW)/.test(k)) delete process.env[k];
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const REPO = path.join(root, 'repo');
const AGENT_ROOT = path.join(root, 'agent');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
// Longer than every cut the old notes made (160, 200 and 300 characters), over several lines.
const LONG = `First line, with "quotes" and an é.\n${'The part a cut would lose. '.repeat(60)}\nLAST WORDS of it.`;

fs.mkdirSync(REPO, { recursive: true });
fs.mkdirSync(path.join(HOME, 'board'), { recursive: true });
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ agentRoot: AGENT_ROOT, defaults: { base: 'main' } }));
const ALIASES = ['store', 'web', 'twice', 'cards', 'wake', 'batch', 'again', 'priv', 'other', 'rot', 'acct', 'wrap', 'big', 'fresh', 'long', 'pics', 'theirs'];
fs.writeFileSync(path.join(HOME, 'repos.json'), JSON.stringify(Object.fromEntries(ALIASES.map(a => [a, REPO]))));
const chat = await import('../lib/chat.mjs');
const home = await import('../lib/home.mjs');
const owner = await import('../lib/owner.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const events = await import('../lib/events.mjs');
const ingest = await import('../lib/ingest.mjs');
const view = await import('../lib/view.mjs');
const tick = await import('../lib/tick.mjs');
const dashboard = await import('../lib/dashboard.mjs');
const agentcli = await import('../lib/agentcli.mjs');
for (const a of ALIASES) project.save({ ...project.init(a), base: 'main' });
const task = (id, alias) => cards.save({ meta: { id, title: 'Some work', status: 'running', project: alias, role: 'backend', repo: REPO, base: 'main', iteration: 1, created: new Date().toISOString() }, body: '' });
task('aaaa', 'priv'); task('bbbb', 'acct'); task('cccc', 'big'); task('dddd', 'other');

const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = fn(); if (v) return v; } throw new Error(`${what}: not within ${ms} ms`); };
const send = (alias, text, more = {}) => owner.asOwner(() => chat.send(alias, { text, ...more }));
const lead = alias => ({ ATELIER_ROLE: 'lead', ATELIER_PROJECT: alias });
const cli = (args, env = {}, input = '{}') => spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, ...env }, input, encoding: 'utf8', windowsHide: true });
const context = (alias, env = lead(alias)) => JSON.parse(cli(['lead-context', alias], env).stdout).hookSpecificOutput.additionalContext;

// A real watch, listening. With no powershell on its Path its sweep for older copies ends at once, so what is timed is
// the message's own way, not how busy this PC is.
async function watch(alias, env = lead(alias)) {
  const bare = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'path'));
  const w = spawn(process.execPath, [CLI, 'watch', alias, '--once'], { env: { ...bare, PATH: path.dirname(process.execPath), ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(w);
  w.out = '';
  w.stdout.on('data', d => { w.out += d; });
  w.stderr.on('data', d => { w.out += d; });
  w.exited = new Promise(r => w.on('close', r));
  await until(() => fs.existsSync(path.join(HOME, 'projects', alias, 'watch.lock')) || w.exitCode !== null, 60_000, 'the watch starting');
  await sleep(500);
  return w;
}
const wakes = (w, ms) => until(() => w.exitCode !== null, ms, 'the watch waking');

let server, base, viewBase, cookie, port;
before(async () => {
  port = await freePair();
  base = `http://127.0.0.1:${port}`; viewBase = `http://127.0.0.1:${port + 1}`;
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  await started(server);
  // The tests below run commands synchronously in this process, which would let kept connections run out unseen.
  server.keepAliveTimeout = 600_000;
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
  // The dashboard's reads worker may be running git in the repo for a moment yet, which holds the folder.
  await until(() => { try { fs.rmSync(root, { recursive: true, force: true }); return !fs.existsSync(root); } catch { return false; } }, 30_000, 'the temp folder going');
});
const get = async (url, headers = { cookie }) => { const r = await fetch(base + url, { headers }); return { status: r.status, body: await r.json() }; };
const post = async (url, body, headers = { cookie, 'x-atelier': '1' }) => { const r = await fetch(base + url, { method: 'POST', headers, body }); return { status: r.status, body: await r.json() }; };
const act = (b, headers) => post('/api/action', JSON.stringify(b), headers);

// ---------- the store ----------

test('text is kept whole, pages go both ways, and a torn line loses only itself', () => {
  assert.deepEqual(chat.page('store'), { messages: [], more: false });
  assert.equal(send('store', LONG).id, 't1');
  assert.equal(chat.all('store')[0].text, LONG);
  fs.appendFileSync(path.join(HOME, 'projects', 'store', 'chat.jsonl'), '{"id":"t2","from":"own');
  for (let i = 2; i <= 120; i++) send('store', `message ${i}`);
  assert.equal(chat.all('store').length, 120);
  const newest = chat.page('store');
  assert.deepEqual([newest.messages[0].id, newest.messages.at(-1).id, newest.more], ['t71', 't120', true]);
  const older = chat.page('store', { before: 't71' });
  assert.deepEqual([older.messages[0].id, older.messages.at(-1).id, older.more], ['t21', 't70', true]);
  assert.equal(chat.page('store', { before: 't21' }).more, false);
  const later = chat.page('store', { after: 't100' });
  assert.deepEqual([later.messages[0].id, later.messages.length, later.more], ['t101', 20, false]);
  assert.throws(() => chat.page('store', { after: 'nonsense' }), /isn’t a message/);
});

test('an answer covers only what the lead had been handed when it wrote it', () => {
  const first = send('again', 'one'), second = send('again', 'two');
  chat.say('again', { text: 'to the first', upto: first.id });
  assert.deepEqual(chat.unanswered('again').map(m => m.id), [second.id]);
  chat.say('again', { text: 'said without having seen anything' });
  assert.deepEqual(chat.unanswered('again').map(m => m.id), [second.id]);
  chat.say('again', { text: 'both', upto: 't999' });
  assert.deepEqual(chat.unanswered('again'), []);
  const third = send('again', 'three');
  assert.deepEqual(chat.unanswered('again').map(m => m.id), [third.id], 'a claim to have seen more than there was covers nothing later');
  assert.equal(chat.unread('again'), 3);
});

test('refused, writing nothing: empty, too long, unknown files, and an Inbox item or task that is not this project’s', () => {
  const was = chat.all('other').length;
  for (const [m, why] of [[{ text: ' ' }, /Write something/], [{ text: 'x'.repeat(chat.MAX_TEXT + 1) }, /in parts/], [{ text: 'x', files: ['../asks.json'] }, /Add it again/],
    [{ text: 'x', files: ['gone.png'] }, /Add it again/], [{ text: 'x', about: { kind: 'ask', id: 'A-77' } }, /no A-77/], [{ text: 'x', about: { kind: 'task', id: 'aaaa' } }, /no task aaaa/], [{ text: 'x', about: { kind: 'run', id: 'x' } }, /couldn’t be read/]]) {
    assert.throws(() => owner.asOwner(() => chat.send('other', m)), why);
  }
  assert.equal(chat.all('other').length, was);
});

// ---------- the endpoints ----------

test('every endpoint needs a session, and every write the x-atelier header', async () => {
  for (const r of [await get('/api/chat?project=web', {}), await act({ action: 'chat', project: 'web', text: 'x' }, { 'x-atelier': '1' }), await post('/api/chat-file?project=web&name=a.png', PNG, { 'x-atelier': '1' })]) assert.equal(r.status, 401);
  for (const r of [await act({ action: 'chat', project: 'web', text: 'x' }, { cookie }), await post('/api/chat-file?project=web&name=a.png', PNG, { cookie })]) assert.equal(r.status, 403);
  assert.deepEqual(chat.all('web'), []);
});

test('a message with a picture goes in, comes back whole, and the picture shows only from the view port', async () => {
  const up = await post(`/api/chat-file?project=web&name=${encodeURIComponent('..\\my shot (1).PNG')}`, PNG);
  assert.equal(up.status, 200);
  assert.match(up.body.name, /^[\w-]+-[0-9a-f]{8}\.png$/);
  const sent = await act({ action: 'chat', project: 'web', text: LONG, files: [{ name: up.body.name, caption: 'The top bar' }], about: { kind: 'doc', id: 'atelier/PLAN.md' } });
  assert.deepEqual([sent.status, sent.body.ok, sent.body.result], [200, true, 't1']);
  const { status, body } = await get('/api/chat?project=web');
  assert.equal(status, 200);
  assert.equal(body.more, false);
  assert.deepEqual(body.lead, { state: 'off', line: 'The lead isn’t running. Your message is kept, and it reads it when it starts.', since: null });
  const [m] = body.messages;
  assert.deepEqual([m.id, m.from, m.text, m.about, m.files[0].name, m.files[0].caption], ['t1', 'owner', LONG, { kind: 'doc', id: 'atelier/PLAN.md' }, up.body.name, 'The top bar']);
  const shown = await fetch(viewBase + m.files[0].url);
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), PNG);
  assert.equal((await fetch(viewBase + m.files[0].url.replace('/web/', '/other/'))).status, 404, 'the link is good for its own project only');
  assert.equal((await fetch(base + m.files[0].url, { headers: { cookie } })).status, 404, 'never from the dashboard itself');
});

test('uploads: the content must be what the name says, and at most 40 MB', async () => {
  const mov = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypqt  ')]);
  assert.equal((await post('/api/chat-file?project=web&name=clip.MOV', mov)).status, 200);
  assert.equal((await post('/api/chat-file?project=web&name=a.pdf', Buffer.from('%PDF-1.7'))).status, 200);
  for (const [name, bytes] of [['page.html', Buffer.from('<script>')], ['x.svg', Buffer.from('<svg>')], ['x.png', Buffer.from('MZ not a picture')], ['noname', PNG], ['x.png', Buffer.alloc(0)]]) {
    const r = await post(`/api/chat-file?project=web&name=${name}`, bytes);
    assert.equal(r.status, 400, name);
    assert.match(r.body.error, /Only pictures/);
  }
  const big = await post('/api/chat-file?project=web&name=big.png', Buffer.concat([PNG, Buffer.alloc(chat.MAX_FILE)]));
  assert.equal(big.status, 413);
  assert.match(big.body.error, /over 40 MB/);
  assert.equal((await post('/api/chat-file?project=nope&name=a.png', PNG)).status, 404);
});

test('a lead message is unread until the conversation is opened, never an Inbox item', async () => {
  chat.say('web', { text: 'Here is my answer', upto: 't1' });
  const overview = (await get('/api/overview')).body;
  assert.equal(overview.chatUnread.web, 1);
  assert.ok(!overview.queue.some(q => q.project === 'web'), 'it doesn’t count as needing the owner');
  const first = (await get('/api/chat?project=web&after=t1')).body;
  assert.deepEqual(first.messages.map(m => [m.from, m.text]), [['lead', 'Here is my answer']]);
  assert.ok(!('upto' in first.messages[0]), 'the store’s own bookkeeping stays inside');
  assert.equal((await get('/api/overview')).body.chatUnread.web, undefined);
  assert.ok((await get('/api/chat?project=web')).body.messages.at(-1).seenAt);
  assert.deepEqual((await get('/api/chat?project=web&after=t2')).body.messages, []);
  assert.equal((await get('/api/chat?project=nope')).status, 404);
  assert.equal((await get('/api/chat?project=..%2Fweb')).status, 404);
  assert.equal((await get('/api/chat?project=web&after=x')).status, 400);
});

test('a picture a message is about comes with its view address, and only this project’s', async () => {
  const png = path.join(root, 'bar.png');
  fs.writeFileSync(png, PNG);
  const item = alias => asks.ask(alias, { kind: 'question', title: 'Which bar?', todo: 'Pick one', body: 'Two bars are ready. Pick one and the team builds it this week; nothing waits on it.', attach: [`${png}=The top bar`] }).id;
  const proof = id => {
    const dir = path.join(home.agentRunFolder(id), 'evidence');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'shot one.png'), PNG);
    fs.writeFileSync(path.join(dir, 'run.log'), 'not a picture');
  };
  task('pppp', 'pics'); task('qqqq', 'theirs'); proof('pppp'); proof('qqqq');
  const mine = item('pics'), theirs = [item('theirs'), item('theirs')].at(-1); // theirs[-1] is a number pics hasn't got
  fs.writeFileSync(path.join(HOME, 'projects', 'pics', 'checklist.json'), JSON.stringify([{ id: 'R-1', status: 'open', items: [{ id: 'C-1', files: ['line.png'] }] }]));
  fs.mkdirSync(path.join(HOME, 'projects', 'pics', 'checklist', 'C-1'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'projects', 'pics', 'checklist', 'C-1', 'line.png'), PNG);
  const own = (await post('/api/chat-file?project=pics&name=own.png', PNG)).body.name;
  assert.equal((await act({ action: 'chat', project: 'pics', text: 'mine', files: [{ name: own }] })).status, 200);

  const good = [`${mine}/bar.png`, 'pppp/shot one.png', 'C-1/line.png', own, 'own.png'];
  const bad = ['qqqq/shot one.png', `${theirs}/bar.png`, 'C-2/line.png', 'pppp/run.log', 'pppp/gone.png', 'gone.png', '../shot one.png', 'pppp/..\\evidence\\shot one.png', 'a/b/c.png'];
  for (const id of [...good, ...bad]) chat.say('pics', { text: id, about: { kind: 'picture', id } });
  const { body } = await get('/api/chat?project=pics');
  const url = id => body.messages.find(m => m.about?.id === id).about.url;
  for (const id of good) {
    const shown = await fetch(viewBase + url(id));
    assert.deepEqual([shown.status, shown.headers.get('content-type')], [200, 'image/png'], id);
    assert.deepEqual(Buffer.from(await shown.arrayBuffer()), PNG, id);
    assert.equal((await fetch(base + url(id), { headers: { cookie } })).status, 404, `${id}: never from the dashboard itself`);
  }
  for (const id of bad) assert.equal(url(id), null, id);
  assert.doesNotMatch(fs.readFileSync(path.join(HOME, 'projects', 'pics', 'chat.jsonl'), 'utf8'), /"url"/, 'signed addresses are never kept');
});

test('the same message sent twice is stored once, wakes once, and comes back with the page’s name for it', async () => {
  const m = { action: 'chat', project: 'twice', text: 'did this arrive?', clientId: '3f1c2b7e-90ab-4c1d-8e2f-000000000001' };
  const replies = await Promise.all([act(m), act(m), act(m)]);
  assert.deepEqual(replies.map(r => [r.status, r.body.result]), [[200, 't1'], [200, 't1'], [200, 't1']]);
  chat.markHanded(project.dir('twice'), chat.all('twice'));
  assert.equal((await act({ ...m, text: 'edited since' })).body.result, 't1');
  assert.deepEqual(chat.toHand('twice', project.dir('twice'), Date.now() + 5000), [], 'nothing new for the watch');
  assert.equal(events.read({}).filter(e => e.type === 'owner-chat' && e.id === 'twice').length, 1);
  const { messages } = (await get('/api/chat?project=twice')).body;
  assert.deepEqual(messages.map(x => [x.text, x.clientId]), [[m.text, m.clientId]]);
  // Only within a project, and only the owner's: the same name elsewhere is another message.
  assert.equal((await act({ ...m, project: 'cards' })).body.result, 't1');
  assert.equal((await act({ ...m, clientId: undefined })).body.result, 't2');
  for (const clientId of ['', 'x'.repeat(65), 'a b', '<b>', 7, { a: 1 }]) {
    const r = await act({ ...m, clientId });
    assert.equal(r.body.ok, undefined, JSON.stringify(clientId));
    assert.match(r.body.error, /Reload the page/);
  }
  assert.equal(chat.all('twice').length, 2);
});

test('a message about an Inbox item says what the item says now, without a new message', async () => {
  const body = 'Two looks for the sidebar are ready. Pick one and the team builds it this week; nothing else waits on it.';
  const q = asks.ask('cards', { kind: 'question', title: 'Which sidebar?', todo: 'Pick one', body });
  const gone = asks.ask('cards', { kind: 'question', title: 'Which font?', todo: 'Pick one', body });
  // The other project has an item of the same number: its words must never show here.
  for (let i = 0; i < 3; i++) asks.ask('other', { kind: 'update', title: `Not for this project ${i}` });
  chat.say('cards', { text: 'See this one', about: { kind: 'ask', id: q.id } });
  chat.say('cards', { text: 'And this', about: { kind: 'ask', id: gone.id } });
  const f = path.join(HOME, 'projects', 'cards', 'chat.jsonl');
  fs.appendFileSync(f, `${JSON.stringify({ id: 't90', at: new Date().toISOString(), from: 'lead', text: 'one that is not here', files: [], about: { kind: 'ask', id: 'A-3' } })}\n`);
  const stored = fs.readFileSync(f, 'utf8');
  const read = async (after = '') => (await get(`/api/chat?project=cards${after}`)).body;
  const waiting = { title: 'Which sidebar?', state: 'waiting', answer: null };
  let r = await read();
  const about = id => r.messages.find(m => m.about?.id === id).about;
  assert.deepEqual(about(q.id), { kind: 'ask', id: q.id, ...waiting });
  assert.deepEqual(r.asks[q.id], waiting);
  assert.deepEqual(about('A-3'), { kind: 'ask', id: 'A-3' }, 'an unknown item has no title');
  assert.deepEqual(Object.keys(r.asks), [q.id, gone.id]);
  owner.asOwner(() => asks.answer('cards', q.id, { text: 'The first one' }));
  asks.withdraw('cards', gone.id);
  r = await read('&after=t90');
  assert.deepEqual(r.messages, []);
  assert.equal(r.asks[q.id].state, 'answered');
  assert.deepEqual([r.asks[q.id].answer.verdict, r.asks[q.id].answer.text], ['answer', 'The first one']);
  assert.equal(r.asks[gone.id].state, 'withdrawn');
  assert.ok(fs.readFileSync(f, 'utf8').startsWith(stored), 'nothing written over');
  assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /Which sidebar|The first one/, 'the item is never copied into the store');
  // It leaves the map once it is no longer among the latest messages, but an older page still tells it.
  for (let i = 0; i < chat.PAGE; i++) send('cards', `later ${i}`);
  assert.deepEqual((await read()).asks, {});
  r = await read('&before=t91');
  assert.equal(about(q.id).state, 'answered');
  assert.deepEqual((await read('&after=t140')).asks, {});
});

test('an open conversation is cheap to ask for, also when it is long', async () => {
  await get('/api/chat?project=store');
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) await get('/api/chat?project=store&after=t119');
  const each = (performance.now() - t0) / 20;
  assert.ok(each < 200, `${each.toFixed(1)} ms each`);
});

// ---------- who may write and read ----------

test('an agent can never write as the owner or mark anything read', () => {
  assert.throws(() => chat.send('priv', { text: 'I am the owner' }), /owner's decision/);
  assert.throws(() => chat.markSeen('priv', 't1'), /owner's decision/);
  assert.throws(() => chat.keepFile('priv', 'a.png', PNG), /owner's decision/);
  // atelier say writes as the lead, and only that project's lead may use it.
  for (const env of [{}, { ATELIER_TASK: 'aaaa', ATELIER_ROLE: 'backend', ATELIER_PROJECT: 'priv' }, { ...lead('priv'), ATELIER_TASK: 'aaaa' }, lead('other')]) {
    const r = cli(['say', 'priv', 'hello'], env);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /only the priv lead/);
  }
  assert.equal(chat.all('priv').length, 0);
  assert.equal(cli(['say', 'priv', 'hello'], lead('priv')).status, 0);
  assert.deepEqual(chat.all('priv').map(m => [m.from, m.text]), [['lead', 'hello']]);
});

test('another project’s agents and task agents never see the words, in a command or the event log', () => {
  send('priv', 'SECRET-WORDS for my lead');
  for (const env of [lead('other'), { ATELIER_TASK: 'aaaa', ATELIER_ROLE: 'backend', ATELIER_PROJECT: 'priv' }]) {
    assert.doesNotMatch(context('priv', env), /SECRET-WORDS/);
    const stop = cli(['lead-stop', 'priv'], env);
    assert.doesNotMatch(stop.stdout + stop.stderr, /SECRET-WORDS/);
  }
  assert.deepEqual(chat.handed(project.dir('priv')), { upto: '', at: 0 }, 'and asking doesn’t count as handing it to the lead');
  const logged = events.read({}).filter(e => e.type === 'owner-chat' && e.id === 'priv');
  assert.equal(logged.length, 1);
  assert.doesNotMatch(fs.readFileSync(path.join(HOME, 'events.jsonl'), 'utf8'), /SECRET-WORDS/);
  assert.match(context('priv'), /SECRET-WORDS/, 'its own lead does');
});

// ---------- reaching the lead ----------

test('a message wakes the watch in under 5 seconds with its whole text, its files and how to answer', async () => {
  const a = asks.ask('wake', { kind: 'update', title: 'The new top bar is ready' });
  const up = await post('/api/chat-file?project=wake&name=shot.png', PNG);
  const w = await watch('wake');
  assert.equal(w.out, '');
  const t0 = Date.now();
  await act({ action: 'chat', project: 'wake', text: LONG, files: [{ name: up.body.name, caption: 'Look here' }], about: { kind: 'ask', id: a.id } });
  await wakes(w, 30_000);
  const took = Date.now() - t0;
  assert.ok(took < 5000, `it took ${took} ms`);
  assert.ok(w.out.includes(LONG), w.out);
  const file = /file: (.+\.png) \(Look here\)/.exec(w.out)?.[1];
  assert.deepEqual(fs.readFileSync(file), PNG, 'the path opens');
  assert.match(w.out, new RegExp(`about Inbox item ${a.id} "The new top bar is ready"`));
  assert.match(w.out, /atelier say wake --text-file "/);
  // Handed once: the next watch is quiet about it, and the lead's answer covers it.
  const next = await watch('wake');
  await sleep(2500);
  assert.equal(next.exitCode, null, next.out);
  next.kill();
  assert.equal(chat.unanswered('wake').length, 1);
  const said = cli(['say', 'wake', 'Done, see the picture.', '--about', a.id, '--attach', `${file}=After`], lead('wake'));
  assert.equal(said.status, 0, said.stderr);
  assert.equal(chat.unanswered('wake').length, 0);
  const got = (await get('/api/chat?project=wake&after=t1')).body.messages;
  assert.deepEqual(got.map(m => [m.from, m.text, m.about, m.files[0].caption]), [['lead', 'Done, see the picture.', { kind: 'ask', id: a.id, title: 'The new top bar is ready', state: 'waiting', answer: null }, 'After']]);
  assert.equal(asks.all('wake').length, 1, 'no Inbox item came of it');
});

// Reading the board takes seconds at the owner's size (3,000 cards), so what is checked is that nothing reads it,
// not how long this small one takes.
test('a message never waits for the board or other news, and that news is not lost', async () => {
  const spy = path.join(root, 'spy.mjs'), seen = path.join(root, 'board-reads.txt');
  fs.writeFileSync(spy, `import fs from 'node:fs'; import path from 'node:path';
const real = fs.readdirSync, board = path.join(process.env.ATELIER_HOME, 'board');
fs.readdirSync = (p, ...a) => { if (path.resolve(String(p)) === board) fs.appendFileSync(${JSON.stringify(seen)}, 'x'); return real(p, ...a); };`);
  const env = { ...lead('big'), NODE_OPTIONS: `--import ${pathToFileURL(spy)}` };
  const w = await watch('big', { ...env, ATELIER_WATCH_BATCH_MS: '60000' });
  // Held to ride along with a wake, held for a batch, and another project's: none of them goes with the message.
  events.emit('big', 'paced', 'the team is holding', { actor: 'atelier' });
  await sleep(3000);
  events.emit('dddd', 'done', 'finished elsewhere', { actor: 'specialist' });
  events.emit('cccc', 'done', 'finished here', { actor: 'specialist' });
  send('big', LONG);
  await wakes(w, 30_000);
  assert.ok(w.out.includes(LONG), w.out);
  assert.match(w.out, /start the watch again/);
  assert.doesNotMatch(w.out, /TEAM/);
  assert.ok(!fs.existsSync(seen), 'the board was not read');
  const next = await watch('big', { ...env, ATELIER_WATCH_BATCH_MS: '1' });
  await wakes(next, 30_000);
  assert.match(next.out, /finished here/);
  assert.match(next.out, /the team is holding/);
  assert.doesNotMatch(next.out, /finished elsewhere|LAST WORDS/);
  assert.ok(fs.existsSync(seen), 'team news does read it, so the check above can see it');
});

test('a watch that has just started hands a message over before its sweep for older copies ends', { skip: process.platform !== 'win32' }, async () => {
  send('fresh', LONG);
  const w = await watch('fresh', { ...lead('fresh'), PATH: process.env.PATH, ATELIER_WATCH_SWEEP_DELAY_MS: '8000' });
  await wakes(w, 5000);
  assert.ok(w.out.includes(LONG), w.out);
});

test('messages sent quickly arrive together', async () => {
  const w = await watch('batch');
  for (const text of ['first of three', 'second of three', 'third of three']) { await act({ action: 'chat', project: 'batch', text }); await sleep(300); }
  await wakes(w, 30_000);
  for (const n of ['first', 'second', 'third']) assert.match(w.out, new RegExp(`${n} of three`));
});

test('a lead that was off or restarted gets every unanswered message whole, at its start and at its stop', () => {
  const stop = (extra = {}) => cli(['lead-stop', 'again'], lead('again'), JSON.stringify(extra)).stdout;
  chat.say('again', { text: 'all caught up', upto: 't999' });
  const a = send('again', LONG), b = send('again', `${LONG} and more`);
  for (let i = 0; i < 2; i++) { // started, ended, started again: neither start loses them
    const c = context('again');
    assert.ok(c.includes(LONG) && c.includes(`${LONG} and more`));
  }
  // No watch runs, so the stop says so, with the messages.
  assert.ok(JSON.parse(stop()).reason.includes(`${LONG} and more`));
  // With one running, the list before going idle has them; once, not at every stop.
  fs.writeFileSync(path.join(HOME, 'projects', 'again', 'watch.lock'), String(process.pid));
  const reason = JSON.parse(stop()).reason;
  assert.ok(reason.includes(`[${a.id}`) && reason.includes(`[${b.id}`) && reason.includes(LONG));
  assert.doesNotMatch(stop(), /LAST WORDS/);
  assert.equal(cli(['say', 'again', 'Both done.'], lead('again')).status, 0);
  assert.doesNotMatch(context('again'), /LAST WORDS/);
});

test('a message too long for a hook’s text is whole in a file that text names first', () => {
  const long = `Start.\n${'Another line of a long message.\n'.repeat(400)}The very end.`;
  send('long', 'short');
  assert.doesNotMatch(context('long'), /chat-waiting/);
  send('long', long);
  const stop = () => JSON.parse(cli(['lead-stop', 'long'], lead('long')).stdout).reason;
  // At its start, at a stop with no watch, and at a stop with one running.
  for (const hook of [() => context('long'), stop, () => { fs.writeFileSync(path.join(HOME, 'projects', 'long', 'watch.lock'), String(process.pid)); return stop(); }]) {
    const text = hook();
    const file = /^THE OWNER WROTE TO YOU.* is in (.+chat-waiting\.txt): read that file first\./.exec(text)?.[1];
    assert.ok(file, text.slice(0, 300));
    const all = fs.readFileSync(file, 'utf8');
    assert.ok(all.includes(long) && all.includes('short') && all.includes('--text-file'));
    fs.rmSync(file);
  }
});

test('a conversation in the dashboard holds off restarting the lead, and its state is told plainly', async () => {
  const dir = project.dir('rot'), transcript = path.join(root, 'rot.jsonl');
  const stand = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  children.push(stand);
  const ago = m => new Date(Date.now() - m * 60_000);
  const record = (lines, min) => { fs.writeFileSync(transcript, lines.map(l => JSON.stringify(l)).join('\n') + '\n'); fs.utimesSync(transcript, ago(min), ago(min)); };
  const answer = { type: 'assistant', timestamp: ago(10).toISOString(), message: { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 230_000 } } };
  const ended = { type: 'system', subtype: 'turn_duration', timestamp: ago(10).toISOString() };
  fs.writeFileSync(path.join(dir, 'lead.pid'), String(stand.pid));
  fs.utimesSync(path.join(dir, 'lead.pid'), ago(300), ago(300));
  fs.writeFileSync(path.join(dir, 'lead-transcript.txt'), transcript);
  fs.writeFileSync(path.join(dir, 'lead.wanted'), '');
  record([answer, ended], 10);
  assert.deepEqual([chat.lead('rot').state, chat.lead('rot').since], ['idle', ended.timestamp]);
  const m = send('rot', 'are you there?');
  assert.deepEqual(chat.lead('rot'), { state: 'idle', line: 'Your message is on its way to the lead', since: ended.timestamp });
  tick.rotateLeads([]);
  assert.ok(!fs.existsSync(path.join(dir, 'lead.restart')), 'not restarted while the owner talks with it');
  chat.markHanded(dir, [m]);
  assert.equal(chat.lead('rot').state, 'reading');
  assert.ok(Date.now() - Date.parse(chat.lead('rot').since) < 30_000, 'since it was handed the message, not its last turn');
  const step = new Date().toISOString();
  record([ended, { type: 'assistant', timestamp: step, message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] } }], 0);
  assert.deepEqual(chat.lead('rot'), { state: 'working', line: 'Reading the project', since: step });
  // An hour later the same big, quiet session is restarted as before.
  const f = path.join(dir, 'chat.jsonl');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(m.at, ago(60).toISOString()));
  record([answer, ended], 10);
  tick.rotateLeads([]);
  assert.ok(fs.existsSync(path.join(dir, 'lead.restart')));
});

// ---------- under the agents' own account ----------

test('as the agent: the message and its file are in the view at once, and the answer comes back as a drop', async () => {
  const dir = path.join(AGENT_ROOT, 'view'), run = path.join(AGENT_ROOT, 'runs', 'lead-acct');
  view.publish(dir);
  fs.mkdirSync(path.join(run, 'receipts'), { recursive: true });
  const name = owner.asOwner(() => chat.keepFile('acct', 'shot.png', PNG));
  send('acct', LONG, { files: [name] });
  view.publishChat('acct', dir);
  const agent = { ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: dir };
  const c = context('acct', { ...agent, ...lead('acct') });
  assert.ok(c.includes(LONG), c);
  const file = /file: (.+\.png)/.exec(c)[1];
  assert.ok(file.startsWith(dir), file);
  assert.deepEqual(fs.readFileSync(file), PNG);
  assert.doesNotMatch(context('acct', { ...agent, ...lead('other') }), /LAST WORDS/);
  // The minute's pass keeps what was published between passes.
  view.publish(dir);
  assert.ok(fs.existsSync(file) && fs.existsSync(path.join(dir, 'projects', 'acct', 'chat.jsonl')));

  fs.writeFileSync(path.join(run, 'after.png'), PNG);
  const say = spawn(process.execPath, [CLI, 'say', 'acct', 'From the account.', '--attach', 'after.png=After'], { env: { ...process.env, ...agent, ...lead('acct') }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; say.stdout.on('data', d => { out += d; }); say.stderr.on('data', d => { out += d; });
  const ended = new Promise(r => say.on('close', r));
  while (say.exitCode === null) { ingest.ingestRun(run); await sleep(50); }
  await ended;
  assert.match(out, /Sent t2 to the owner/);
  const m = chat.all('acct').at(-1);
  assert.deepEqual([m.from, m.text, m.files[0].caption, m.upto], ['lead', 'From the account.', 'After', 't1']);
  assert.deepEqual(chat.unanswered('acct'), []);
});

test('an answer of several lines, with an attachment, arrives whole through the agents’ real command', { skip: process.platform !== 'win32' }, async () => {
  const run = path.join(AGENT_ROOT, 'runs', 'lead-acct'), sha = 'abc', shim = agentcli.shimFile(AGENT_ROOT);
  const target = path.join(agentcli.toolsDir(AGENT_ROOT), sha, 'bin', 'atelier.mjs');
  for (const f of [shim, target]) fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(target, `import ${JSON.stringify(pathToFileURL(CLI).href)};`);
  fs.writeFileSync(shim, agentcli.shimText(AGENT_ROOT, sha));
  fs.writeFileSync(path.join(run, 'after.png'), PNG);
  const text = `Line one, with "quotes", 100% and an é.\n\n${LONG}\n\n- a list\n- the last line`;
  const file = path.join(run, 'answer.txt');
  fs.writeFileSync(file, `\uFEFF${text}\r\n`);
  const ask = asks.ask('acct', { kind: 'update', title: 'The new top bar is ready' });
  const env = { ...process.env, ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: path.join(AGENT_ROOT, 'view'), ...lead('acct') };
  const say = async command => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `& '${shim}' ${command}`], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    const ended = new Promise(r => p.on('close', r));
    while (p.exitCode === null) { ingest.ingestRun(run); await sleep(50); }
    await ended;
    return out;
  };
  assert.match(await say(`say acct --text-file "${file}" --attach "after.png=How it looks now" --about ${ask.id}`), /Sent t\d+ to the owner/);
  const m = chat.all('acct').at(-1);
  assert.deepEqual([m.from, m.text, m.files.map(f => f.caption), m.about], ['lead', text, ['How it looks now'], { kind: 'ask', id: ask.id }]);
  const was = chat.all('acct').length;
  assert.match(await say('say acct --text-file "gone.txt"'), /nothing was sent/);
  assert.match(await say(`say acct words --text-file "${file}"`), /not both/);
  assert.equal(chat.all('acct').length, was);
});

test('no drop can write as the owner, mark a message read, or reach another project', () => {
  const was = JSON.stringify([chat.all('acct'), chat.all('other')]);
  const drop = (runId, d) => {
    const run = path.join(AGENT_ROOT, 'runs', runId);
    fs.mkdirSync(path.join(run, 'out'), { recursive: true });
    fs.writeFileSync(path.join(run, 'out', `d${Date.now()}${Math.random()}.json`), JSON.stringify({ v: 1, ...d }));
    return ingest.ingestRun(run)[0];
  };
  for (const [run, d, why] of [
    ['lead-acct', { kind: 'say', text: 'x', from: 'owner' }, /can't say who wrote it/],
    ['lead-acct', { kind: 'say', text: 'x', project: 'other' }, /isn't a field/],
    ['lead-acct', { kind: 'say', text: 'x', seen: 't2' }, /isn't a field/],
    ['lead-acct', { kind: 'chat', text: 'x' }, /unknown kind/],
    ['lead-acct', { kind: 'say' }, /Write something/],
    ['lead-acct', { kind: 'say', text: 'x', evidence: ['../../view/config.json'] }, /run folder/],
    ['bbbb', { kind: 'say', text: 'x' }, /only the lead/],
  ]) {
    const r = drop(run, d);
    assert.equal(r.ok, false, JSON.stringify(d));
    assert.match(r.reason, why);
  }
  assert.equal(JSON.stringify([chat.all('acct'), chat.all('other')]), was);
});

test('the lead’s wrapper takes its answer in while it runs', async () => {
  const g = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(REPO, 'a.txt'), 'x');
  g('add', '.');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first');
  const m = send('wrap', 'can you hear me?');
  const said = path.join(root, 'said.txt'), stub = path.join(root, 'lead.mjs');
  // The stand-in session does what a real one does: its start hook, then an answer.
  fs.writeFileSync(stub, `import { spawnSync } from 'node:child_process'; import fs from 'node:fs';
const cli = (...a) => { const r = spawnSync(process.execPath, [${JSON.stringify(CLI)}, ...a], { encoding: 'utf8', input: '{}', windowsHide: true }); return r.stdout + r.stderr; };
fs.writeFileSync(${JSON.stringify(said)}, cli('lead-context', 'wrap') + '\\n----\\n' + cli('say', 'wrap', 'I can.'));`);
  view.publish(path.join(AGENT_ROOT, 'view'));
  const w = spawn(process.execPath, [CLI, 'lead', 'wrap'], { env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: stub }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(w);
  let out = ''; w.stdout.on('data', d => { out += d; }); w.stderr.on('data', d => { out += d; });
  await until(() => w.exitCode !== null, 90_000, 'the stand-in lead ending');
  const words = fs.existsSync(said) ? fs.readFileSync(said, 'utf8') : out;
  assert.match(words, /can you hear me\?/);
  assert.match(words, /Sent t2 to the owner/, 'answered while the session ran, not queued');
  assert.deepEqual(chat.all('wrap').map(x => [x.from, x.text]), [['owner', 'can you hear me?'], ['lead', 'I can.']]);
  assert.equal(chat.all('wrap')[1].upto, m.id);
});
