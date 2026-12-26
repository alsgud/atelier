/* One made-up project, in the shape the dashboard's server already sends (GET /api/overview, /api/project/<alias>,
   /api/activity/<alias>). The same data feeds today's real pages and the tidied ones, so before and after are an honest
   comparison. The tasks are the ones on the map's own sample (../map/sample.js), so a task and its place agree.
   Fields the server doesn't send yet are marked NEW. Nobody's real work is in here. */
const SAMPLE = (() => {
  const M = 6e4, H = 36e5, D = 864e5, now = Date.now();
  const t = h => new Date(now - h * H).toISOString();
  const date = d => new Date(now + d * D).toISOString().slice(0, 10);
  const A = 'greengate';

  // place: where the work is on the map [part id, name]. for: the checklist line it serves. short: the lead's own few words.
  const task = (id, role, title, status, h, o = {}) => ({ id, role, title, status, updated: t(h), reason: '', iteration: 2, iterations: 6, criteria: '', cost: 3.2, liveCost: 0, liveTokens: 0, ...o });
  const open = [
    task('aa11', 'frontend', 'Swapping one vegetable in the basket', 'running', 0.05, { eta: { low: 10, high: 25 }, criteria: 'AC-2', place: ['basket', 'Orders'], for: 'C-11' }),
    task('bb22', 'backend', 'Keeping nuts away from two families', 'running', 0.1, { eta: { low: 20, high: 40 }, criteria: 'AC-3', place: ['fill', 'Filling the boxes'], for: 'C-12' }),
    task('cc33', 'builder', 'Fewer half-empty boxes', 'review', 0.3, { place: ['fill', 'Filling the boxes'], for: 'C-13' }),
    task('jj10', 'builder', 'Labels that survive the cold room', 'running', 0.2, { eta: { low: 30, high: 60 }, place: ['print', 'Labels'] }),
    task('dd44', 'backend', 'Trying a payment again next day', 'stalled', 7, { reason: 'its check has failed three times in a row', criteria: 'AC-5', place: ['money', 'Payments'], for: 'C-14' }),
    task('ff66', 'designer', 'A calmer home page', 'queued', 2.5, { place: ['front', 'The shop'], for: 'C-15' }),
    task('hh88', 'builder', 'Counting faster on Mondays', 'paused', 12, { reason: 'waits until the cold room has its new shelves', place: ['stock', 'The cold room'] }),
  ];
  const DONE = [['ee55', 'builder', 'Vans go round closed roads', 4, 'route', 'Delivery routes', 'C-10'], ['gg77', 'researcher', 'Which weather guess is best?', 10, 'notes', 'Research and plans'], ['ii99', 'builder', 'Backups you can open', 50, 'run', 'Keeping it running']];
  const older = ['Basket keeps your box when you close the page', 'One page for your account', 'Photos of this week’s vegetables', 'Allergies asked once, remembered', 'Weigh each crate as it comes in', 'Van list sorted by street', 'Text when the box is ten minutes away', 'Pause your box while on holiday', 'Recipes that match the box', 'Refund a missing item in one tap', 'Label printer finds itself', 'First forecast from field notes', 'Card payments', 'Basket on the phone', 'Cold room counts by scanner', 'Order cut-off on Tuesday evening', 'Sign in with a code', 'Farm pages, one per field', 'Prices with and without delivery', 'Leave the box with a neighbour', 'Weekly email with what is ripe', 'Two box sizes', 'Nightly backup', 'Shop opens in under a second'];
  const roles = ['frontend', 'builder', 'backend', 'designer'];
  const spots = [['front', 'The shop'], ['basket', 'Orders'], ['stock', 'The cold room'], ['route', 'Delivery routes'], ['letters', 'Emails and texts']];
  const finished = [...DONE.map(([id, r, ti, h, p, n, f]) => task(id, r, ti, 'done', h, { place: [p, n], for: f })),
    ...Array.from({ length: 61 }, (_, i) => task(`q${String(i + 10)}`, roles[i % 4], older[i % older.length] + (i >= older.length ? `, part ${1 + Math.floor(i / older.length)}` : ''), 'done', 70 + i * 17, { place: spots[i % 5] }))];
  const dropped = [task('w101', 'builder', 'Postcards in every box', 'failed', 120, { reason: 'cancelled by the lead: you chose emails instead' }), task('w102', 'backend', 'Our own road maps', 'failed', 300, { reason: 'cancelled by the lead: replaced by the map service' }), task('w103', 'builder', 'Counting by camera', 'failed', 410, { reason: 'the camera can’t see into the crates' })];

  const crit = (id, statement, status, h, o = {}) => ({ id, statement, status, level: 'owner', kind: 'owner', history: h ? [{ at: t(h), status }] : [], ...o });
  const criteria = [
    crit('AC-1', 'I can order a box on my phone in under a minute', 'accepted', 310),
    crit('AC-2', 'I can swap one vegetable without calling anyone', 'pending', 0),
    crit('AC-3', 'Nobody gets something they are allergic to', 'pending', 0),
    crit('AC-4', 'The van never waits for a box', 'accepted', 52),
    crit('AC-5', 'A failed payment never costs anyone their box', 'fail', 7),
    crit('AC-6', 'On Monday I see what each field will give this week', 'accepted', 205),
    crit('AC-7', 'The shop shows the season first, prices second', 'pending', 0),
    crit('AC-8', 'I can see in one place which boxes are late', 'draft', 3),
    ...[['Every price adds up to the cent', 'pass'], ['A full order goes through from start to finish', 'pass'], ['Nut-free boxes never touch a nut crate', 'pass'], ['A failed payment is tried again the next day', 'fail'], ['Shop opens in under a second on a slow phone', 'pass'], ['Labels print without a network', 'pass'], ['The forecast is never older than a day', 'pass'], ['Backups can be read back', 'pass'], ['Signing in needs a fresh code', 'pass']].map(([s, st], i) => crit(`AC-${20 + i}`, s, st, 8 + i * 9, { level: 'team', kind: 'check' })),
  ];

  const round = {
    n: 5, goal: 'Everyone gets a box they can eat, and can change it themselves', by: date(2), finish: date(16), cost: 180, spent: 112, status: 'active',
    items: [
      { id: 'C-10', text: 'The van takes another road when one is closed', status: 'ready' },
      { id: 'C-11', text: 'Swap one vegetable from the basket, until Tuesday evening', status: 'open' },
      { id: 'C-12', text: 'Two families with nut allergies get boxes packed apart', status: 'open' },
      { id: 'C-13', text: 'No more half-empty boxes', status: 'sent-back', feedback: 'better, but the small box still looks sad' },
      { id: 'C-14', text: 'A failed payment is tried again the next day', status: 'open' },
      { id: 'C-15', text: 'A calmer home page', status: 'open' },
      { id: 'C-8', text: 'A text when the van is ten minutes away', status: 'accepted' },
      { id: 'C-9', text: 'Pause your box while you’re on holiday', status: 'accepted' },
      { id: 'C-16', text: 'Gift cards', status: 'moved' },
    ],
    outside: [{ id: 'jj10', title: 'Labels that survive the cold room', cost: 3.2, why: 'they peeled off this morning and boxes went to the wrong door' }],
  };

  const ask = (id, kind, title, h, o = {}) => ({ id, kind, title, from: 'lead', at: t(h), body: '', status: 'answered', thread: [], files: [], options: [], ...o });
  const you = (h, text, verdict) => ({ from: 'owner', at: t(h), text, ...(verdict && { verdict }) }), lead = (h, text) => ({ from: 'lead', at: t(h), text });
  const asks = [
    ask('A-41', 'question', 'May the shop send a text on Sunday evenings?', 1.2, { status: 'open', body: 'The van list is final on Sunday at 6. A text then would save about ten calls on Monday morning. Some people may not want texts on a Sunday.', options: ['Yes, on Sundays', 'Monday at 8 instead'], recommend: 'Monday at 8 instead' }),
    ask('A-40', 'update', 'Closed roads are in: the van goes round them', 4, { status: 'seen', body: 'Tried on three real closures from last month. The longest detour was six minutes.', thread: [you(3.8, '', 'seen')] }),
    ask('A-38', 'feedback', 'Try the new basket', 27, { body: 'Swapping works in the basket. Is it clear what you can swap?', thread: [you(26, 'clear, but show what it costs before I tap'), lead(25, 'Done. The price now shows on each vegetable.')] }),
    ask('A-36', 'question', 'Which day should ordering close?', 75, { options: ['Monday', 'Tuesday evening'], recommend: 'Tuesday evening', thread: [you(74, 'Tuesday evening')] }),
    ask('A-35', 'note', 'the home page is too busy, I just want to see what is ripe', 98, { from: 'owner', body: 'the home page is too busy, I just want to see what is ripe', status: 'replied', thread: [lead(97, 'Added to this round as “A calmer home page”.')] }),
    ask('A-33', 'approval', 'Pay for a mail service, $15 a month', 146, { thread: [you(145, 'ok', 'approve')] }),
    ask('A-31', 'approval', 'Move orders to the new database on Saturday night', 190, { thread: [you(189, 'not on a Saturday, do Sunday', 'decline'), lead(188, 'Moved to Sunday 10 pm.')] }),
    ask('A-28', 'question', 'Show prices with or without delivery?', 260, { options: ['With', 'Without'], recommend: 'With', thread: [you(259, 'With')] }),
  ];

  const find = (id, headline, severity, status, o = {}) => ({ id, headline, claim: headline, severity, status, reversibility: 'easy', impact: '', expected: '', observed: '', evidence: '', ...o });
  const findings = [
    find('F-3', 'Prices rounded differently in the basket and on the receipt', 'low', 'fixed', { impact: 'People see two prices a cent apart.' }),
    find('F-5', 'The allergy question can be skipped', 'high', 'fixed', { impact: 'Someone could get a box they can’t eat.', ownerNote: 'must never be skippable' }),
    find('F-6', 'The farm pages open slowly', 'low', 'dismissed', { ownerNote: 'fine for now' }),
    find('F-8', 'Field notes can be older than the forecast says', 'medium', 'sent-to-lead', { impact: 'The forecast looks fresher than it is.' }),
    find('F-9', 'Anyone with an old link can see a delivery address', 'high', 'open', { reversibility: 'hard', impact: 'A link from last month still shows the name and address of the person who got that box.', expected: 'Only the person who ordered sees their address.', observed: 'Links in the delivery text never stop working.', evidence: '`src/letters/link.js:41` makes a link without an end date.' }),
  ];

  const ev = (h, type, msg, id = A, k = '') => ({ ts: t(h), id, type, msg, k, project: A });
  const events = [
    ev(0.3, 'review-started', 'round 1', 'cc33'), ev(1.2, 'ask', 'A-41 question: May the shop send a text on Sunday evenings?'), ev(2.6, 'audit', '1 finding for you, 1 sent to the lead', A), ev(3, 'criterion-draft', 'AC-8: I can see in one place which boxes are late'), ev(4, 'done', 'finished', 'ee55', 'done'),
    ev(5.5, 'review-started', 'round 2', 'ee55'), ev(7, 'stalled', 'its check has failed three times in a row', 'dd44', 'needs'), ev(10, 'done', 'finished', 'gg77', 'done'), ev(16, 'started', 'builder', 'ee55'), ev(22, 'started', 'frontend', 'aa11'), ev(26, 'answered', 'Try the new basket'), ev(30, 'started', 'backend', 'dd44'), ev(50, 'done', 'finished', 'ii99', 'done'), ev(52, 'criterion-accept', 'AC-4: The van never waits for a box', A, 'done'), ev(60, 'started', 'builder', 'ii99'),
  ];

  const long = (title, paras) => `# ${title}\n\n${paras.join('\n\n')}`;
  const docs = {
    charter: long('Greengate', ['## What we’re making', 'A shop where people near the farm order a box of what is ripe this week, and get it without having to call anyone.', '## What good looks like', '- Ordering takes under a minute on a phone.\n- Nobody ever gets something they are allergic to.\n- The van never waits for a box.\n- The season comes first, the price second.', '## Out of bounds', '- No other farms, no marketplace.\n- Never sell or share anyone’s address.', '## What “wrong” looks like', '- Someone has to phone us to change a box.\n- A box goes out half empty.']),
    brief: long('Brief', ['## Who it is for', 'About 240 households within fifteen kilometres. Most order on a phone, in the evening.', '## What they do today', 'They phone on Monday. Two people write it down. One in twelve boxes has a mistake in it.', '## What changes', 'They choose and change their own box. The farm sees one list.']),
    spec: long('Spec', ['## Ordering', 'A box has a size and a season. One vegetable can be swapped for another of the same weight, until Tuesday at 6 pm.', '## Allergies', 'Asked once, before the first order. A box for someone with an allergy is packed first, on a clean table.', '## Payments', 'Taken on Wednesday. One that fails is tried again on Thursday, and the box still goes out.']),
    design: '', plan: long('What comes next', ['- Finish round 5.', '- Then: gift cards, and one list of late boxes.', '- Later: let people choose a delivery hour.']),
    ledger: long('What the lead decided', ['- **Thu** Pack nut-free boxes first instead of buying a second table. Easy to undo.', '- **Wed** Use the map service’s closures instead of asking drivers.', '- **Mon** Split “Payments” in two so each half can be checked alone.']), rulings: '',
  };
  const rulings = [['R-1', 'Show the season first, prices second.', 290], ['R-2', 'One big button on the first screen, nothing else.', 270], ['R-3', 'A wrong guess is fine. A hidden one is not.', 210], ['R-4', 'The allergy question can never be skipped.', 160], ['R-5', 'Ordering closes on Tuesday evening.', 74], ['R-6', 'Always show what a swap costs before I tap.', 26]].map(([n, text, h]) => ({ n, text, note: `${t(h).slice(0, 10)} · you` }));
  const gate = (h, who = 'you') => ({ status: 'approved', at: t(h), quote: who === 'you' ? 'good' : 'Delegated to the lead: fine' });
  const messages = [['frontend', 'backend', 'question', 'Does a swap change the weight of the box?', 6], ['backend', 'frontend', 'discovery', 'It can, by up to 200 grams. The total is in the basket reply.', 5.6], ['reviewer', 'lead', 'discovery', 'Two tasks touch the same price table this week.', 20]].map(([fromRole, to, type, text, h]) => ({ fromRole, from: fromRole, to, type, text, at: t(h) }));

  const ag = (id, role, state, step, o = {}) => ({ id, kind: 'task', role, who: role, state, what: open.find(x => x.id === id)?.title || '', step, lastAt: t(0.05), href: `#/t/${id}`, ...o });
  const agents = [
    { kind: 'lead', role: 'lead', who: 'lead', state: 'working', what: 'Planning the next line', step: 'Planning the next line', lastAt: t(0.02), href: '' },
    ag('aa11', 'frontend', 'working', 'Showing the new price next to each swap'), ag('bb22', 'backend', 'working', 'Packing the two nut-free boxes first, on a clean table'),
    ag('jj10', 'builder', 'working', 'Printing twenty test labels and freezing them', { lastAt: t(0.4) }), ag('cc33', 'builder', 'reviewing', 'Checking the small box against forty real orders', { kind: 'reviewer', reviewingFor: 'cc33' }),
    { kind: 'role', role: 'designer', who: 'designer', state: 'idle', step: '', href: '' }, { kind: 'auditor', role: 'auditor', who: 'auditor', state: 'idle', step: '', href: '' },
  ];
  const roster = [['lead', ['plans, decides, hands out work'], 'opus'], ['designer', ['design/'], 'opus'], ['frontend', ['src/front/', 'src/basket/'], 'sonnet'], ['backend', ['src/fill/', 'src/money/', 'src/stock/'], 'sonnet'], ['builder', ['src/route/', 'src/print/'], 'sonnet'], ['reviewer', [], 'opus'], ['auditor', [], 'opus']].map(([role, owns, model]) => ({ role, owns, model }));

  const project = {
    alias: A, name: 'Greengate', repo: 'C:\\Projects\\greengate', phase: 'build', trust: 'standard', reporting: 'daily', autonomy: 'merge', suite: 'npm test', ownerGates: ['brief', 'design'], summaryStyle: 'plain', reviewer: { model: 'opus' },
    charter: { approvedAt: t(330), quote: 'yes, this is the shop I want', tampered: false }, gates: { brief: gate(328), spec: gate(320, 'lead'), design: gate(300), contracts: gate(295, 'lead') }, roster,
    tasks: [...open, ...finished, ...dropped], budget: { day: 100, task: 15, today: { spent: 41.2 }, total: { spent: 684.4, tasks: 511, lead: 142, audits: 31.4 } }, criteria, findings, hit: { judged: 7, confirmed: 6 },
    metrics: { approvals: 34, overrules: 2 }, suggestion: { dial: 'trust', to: 'loose', ready: false, why: '7/10 approvals and 0 overrule(s) (max 1) since the last change' },
    lastAudit: { at: t(2.6) }, auditMode: 'lead', github: { ok: true }, closed: null, lead: { running: true }, leadModel: '', parallel: 4, team: { agents, working: 4, paced: 0, quiet: 0, duty: 7, needs: 0 },
    docs, rulings, messages, checklist: round, asks, events, reviews: { design: { doc: long('Design', ['## The feel', 'A market stall in the morning: calm, a little wet, nothing shouting.', '## The first screen', 'What is ripe, one big button.']), open: '/design', files: 24, merged: true, viewPort: 0 }, contracts: { doc: long('Contracts', ['What the parts promise each other: the basket always says the weight and the price of a swap.']), files: 3, merged: true } },
  };
  const q = (key, kind, title, needs, h, o = {}) => ({ key, kind, title, needs, at: t(h), project: A, id: key.split(':').at(-1), ...o });
  const queue = [
    q('finding:F-9', 'finding', findings[4].headline, true, 2.6, { finding: findings[4], ...findings[4], status: 'open', kind: 'finding', id: 'F-9' }),
    q('ask:greengate:A-41', 'ask', asks[0].title, false, 1.2, { ask: asks[0] }),
    q('checklist:C-10', 'checklist-item', 'The van takes another road when one is closed', false, 4, { round, item: round.items[0] }),
    q('criterion:AC-8', 'criterion', criteria[7].statement, false, 3, { id: 'AC-8', status: 'draft', statement: criteria[7].statement }),
  ];

  // The states the brief asks for: busy (above), quiet, something is wrong, just started.
  const copy = x => JSON.parse(JSON.stringify(x));
  function build(state = 'busy') {
    const p = copy(project); let Q = copy(queue);
    if (state === 'quiet') {
      p.tasks = p.tasks.filter(x => !open.some(o => o.id === x.id)).concat(open.map(x => ({ ...copy(x), status: 'done', reason: '', eta: null })));
      p.team.agents = p.team.agents.map(x => ({ ...x, state: 'idle', step: '', id: x.kind === 'lead' ? undefined : x.id })).filter(x => !x.id); p.team.working = 0;
      p.checklist.items.forEach(i => { if (i.status !== 'moved') { i.status = 'accepted'; delete i.feedback; } }); Object.assign(p.checklist, { status: 'done', spent: 171, outside: [] });
      p.criteria.forEach(c => { if (c.status !== 'accepted' && c.id !== 'AC-7') { c.status = c.level === 'team' ? 'pass' : 'accepted'; c.history = [{ at: t(20), status: c.status }]; } });
      p.findings.forEach(f => { if (f.status !== 'dismissed') f.status = 'fixed'; }); p.asks[0] = { ...p.asks[0], status: 'answered', thread: [you(20, 'Monday at 8 instead')] };
      p.budget.today.spent = 6.4; Q = [];
    }
    if (state === 'wrong') {
      p.charter.tampered = true; p.github = { problem: 'the sign-in to GitHub has expired' }; p.budget.today = { spent: 100, over: true };
      p.tasks.find(x => x.id === 'bb22').status = 'stalled'; Object.assign(p.tasks.find(x => x.id === 'bb22'), { reason: 'the packing list and the allergy list disagree', eta: null });
      p.tasks.find(x => x.id === 'jj10').status = 'queued'; p.team.agents = p.team.agents.filter(x => !['bb22', 'jj10'].includes(x.id)); p.team.working = 3;
      Q = [q('budget', 'budget', 'Today’s budget is used up', true, 0.4, { spent: 100, limit: 100, split: { tasks: [], lead: 22, audits: 9 } }), q('charter', 'charter-tampered', 'Your charter changed after you approved it', true, 1, { changes: [], changedAt: t(1) }), q('github', 'github', 'Work isn’t reaching GitHub', true, 2, { problem: 'the sign-in to GitHub has expired' }), ...Q];
    }
    if (state === 'new') Object.assign(p, { phase: 'brief', charter: null, gates: {}, tasks: [], criteria: [], findings: [], lastAudit: null, checklist: null, asks: [], messages: [], rulings: [], parallel: null, reviews: {},
      events: [{ ts: t(0.2), id: A, type: 'project', msg: 'created', k: '', project: A }], docs: { ...Object.fromEntries(Object.keys(docs).map(k => [k, ''])) }, budget: { day: 100, task: 15, today: { spent: 0.8 }, total: { spent: 0.8, tasks: 0, lead: 0.8, audits: 0 } }, metrics: { approvals: 0, overrules: 0 }, hit: { judged: 0, confirmed: 0 }, suggestion: null, suite: '',
      team: { agents: [{ ...agents[0], what: 'Reading your description', step: 'Reading your description' }], working: 1, paced: 0, quiet: 0, duty: 1, needs: 0 } }), Q = [];

    // The one summary, counted as lib/dashboard.mjs summarize() counts it.
    const met = c => ['pass', 'accepted'].includes(c.status), live = p.criteria.filter(c => c.status !== 'draft'), mine = live.filter(c => c.level === 'owner'), checks = live.filter(c => c.level !== 'owner');
    const tasks = {}; for (const x of p.tasks) { const s = x.status === 'failed' && /cancelled/.test(x.reason) ? 'cancelled' : x.status; tasks[s] = (tasks[s] || 0) + 1; }
    const S = { waiting: Q.length, needsNow: Q.filter(x => x.needs).length, working: p.team.working, paced: 0, quiet: 0, onDuty: 7, agentsNeed: 0, spentToday: p.budget.today.spent, dayLimit: 100, atLimit: !!p.budget.today.over, spentTotal: p.budget.total.spent, split: { tasks: p.budget.total.tasks, lead: p.budget.total.lead, audits: p.budget.total.audits },
      outcomes: { met: mine.filter(met).length, of: mine.length }, checks: { passing: checks.filter(met).length, of: checks.length }, tasks, tasksOpen: p.tasks.filter(x => !['done', 'failed'].includes(x.status)).length, findingsOpen: p.findings.filter(f => f.status === 'open').length, asksOpen: p.asks.filter(a => a.status === 'open').length, lead: true };
    const other = (alias, working) => ({ p: { ...copy(project), alias, tasks: [], criteria: [], events: [], checklist: null, team: { agents: [], working }, lead: { running: !!working } }, s: { ...S, waiting: 0, needsNow: 0, working, tasks: {}, tasksOpen: 0, spentToday: working * 4, atLimit: false, lead: !!working } });
    const others = [other('birdsong', 1), other('lantern', 0)], plan = { fiveHour: { used: 18, resetsAt: now / 1000 + 7200 }, sevenDay: { used: 46, resetsAt: now / 1000 + 3.4 * 86400 }, savedAt: now / 1000 - 60 };
    const { docs: d_, rulings: r_, messages: m_, reviews: v_, checklist: c_, asks: a_, ...lite } = p;
    const overview = { projects: [lite, ...others.map(o => o.p)], queue: Q, summary: { waiting: Q.length, needsNow: S.needsNow, working: S.working + 1, paced: 0, quiet: 0, onDuty: 8, agentsNeed: 0, spentToday: S.spentToday + 4, atLimit: S.atLimit ? [A] : [], decidedToday: 3, plan, projects: { [A]: S, ...Object.fromEntries(others.map(o => [o.p.alias, o.s])) } },
      atelierToday: { tokens: 4.1e6, liveTokens: 0 }, decidedToday: 3, looseTasks: [], limits: {}, agentsAtOnce: { pc: 9, each: 3 }, pace: { enabled: true, fiveHour: 0, sevenDay: 75, spread: true, holdingUntil: null, holdingWhy: [] }, agentAccount: null, events: [], passkeys: [], version: 'sample' };
    return { overview, project: p, activity: { project: A, since: now - 3 * D, events: p.events.map(e => ({ ...e, task: p.tasks.find(x => x.id === e.id)?.title || null })) } };
  }
  return { build, alias: A };
})();
if (typeof module !== 'undefined') module.exports = SAMPLE;
