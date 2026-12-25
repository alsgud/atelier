/* Made-up projects, in exactly the shape collect.mjs writes. Nobody's real work is in here.
   "Greengate" is big: a farm shop that packs and delivers vegetable boxes. "Birdsong" is small. */
const MAPS = (() => {
  const H = 36e5, now = Date.now(), t = (h) => now - h * H;
  const part = (id, name, area, at, is, stack, pieces, o = {}) => ({ id, name, area, at, is, stack, folders: [`src/${id}/`], files: 8 + name.length * 2, read: o.unread || !stack ? 0 : 8, unread: o.unread || 0, changed: t(o.quiet ?? 40), pieces, docs: (o.docs || []).map((d) => [d, `docs/${id}.md`]), decided: (o.decided || []).map((words, i) => ({ id: `R-${i + 1}`, words, t: t(90 + i * 200) })) });
  // states: [hours ago, state, why]; may: where its list allows it to work; at: [hours ago, where it saved work]
  const work = (id, role, short, states, may, at = [], why = '') => ({ id, role, title: short, short, why, states: states.map(([h, k, w = '']) => [t(h), k, w]), may, at: at.map(([h, on]) => [t(h), on]), last: at.length ? `Save: ${short.toLowerCase()}` : '' });
  const link = (a, b, n, say = '') => ({ a, b, n, say }), guess = (a, b, say) => ({ a, b, n: 0, say, unsure: true });
  const big = {
    name: 'Greengate', now, looked: t(5), ref: 'main', sha: 'sample', areas: [['shop', 'What people see'], ['order', 'Taking an order'], ['farm', 'Growing and packing'], ['back', 'Behind the scenes']],
    parts: [
      part('front', 'The shop', 'shop', [1, 1, 2], 'Where people choose their box and pay', 'plain web pages', ['Home page', 'Choosing a box', 'Basket', 'Your account'], { docs: ['How the shop looks'], decided: ['Show the season first, prices second.'] }),
      part('letters', 'Emails and texts', 'shop', [1, 3, 2], 'Tells people when their box is packed and on its way', 'a mail service', ['Packed today', 'On its way', 'Something is missing'], { quiet: 200 }),
      part('help', 'Help desk', 'shop', [1, 5, 2], 'Answers questions and swaps what someone can’t eat', 'Node', ['Swaps', 'Refunds', 'Common questions'], { quiet: 72 }),
      part('basket', 'Orders', 'order', [2, 1, 2], 'Holds each weekly order and its changes', 'Node, SQLite', ['Weekly orders', 'Skipped weeks', 'Changes before Tuesday'], { decided: ['Changes close on Tuesday at noon, never earlier.'] }),
      part('money', 'Payments', 'order', [2, 3, 2], 'Takes the money and sends the receipt', 'a card service', ['Card payments', 'Receipts', 'Failed payments'], { docs: ['When a payment fails'] }),
      part('route', 'Delivery routes', 'order', [2, 5, 2], 'Plans which van goes where, and when', 'Python, open maps', ['Planning the day', 'Van tracking', 'Closed roads'], { quiet: 20 }),
      part('fields', 'What’s ripe', 'farm', [3, 1, 3], 'Knows what each field will give this week', 'Python', ['Field notes', 'This week’s guess', 'Weather'], { docs: ['How the guess works'], decided: ['A wrong guess is fine. A hidden one is not.'] }),
      part('fill', 'Filling the boxes', 'farm', [4, 1, 3], 'Decides what goes in each box so nothing is wasted', 'Python', ['Choosing the mix', 'Allergies', 'Weights'], {}),
      part('stock', 'The cold room', 'farm', [3, 4, 3], 'Counts what is in store and what must go first', 'Node, SQLite', ['Counting in', 'Counting out', 'Use first'], { quiet: 300 }),
      part('print', 'Labels', 'farm', [4, 4, 3], 'Prints the name and the contents for every box', 'a label printer', ['Box labels', 'Crate labels'], { quiet: 500 }),
      part('run', 'Keeping it running', 'back', [1, 7, 1], 'Starting, updating and backups', 'Node', ['Updates', 'Backups']),
      part('maps', 'Map service', 'back', [2, 7, 1], 'Road maps from outside', 'open maps', ['Roads'], { quiet: 900 }),
      part('checks', 'Tests', 'back', [3, 7, 1], 'Shows that a change broke nothing', 'node:test', ['All the tests']),
      part('notes', 'Research and plans', 'back', [4, 7, 1], 'What was looked into and decided', '', ['Research', 'Plans']),
    ],
    tooling: ['run', 'checks', 'notes'],
    links: [link('front', 'basket', 22, 'puts the box you chose into it'), link('basket', 'money', 17, 'asks it to take the payment'), link('basket', 'fill', 14, 'gives it the week’s orders'), link('fill', 'fields', 13, 'asks what is ripe'), link('fill', 'stock', 11, 'takes from the store first'), link('basket', 'fields', 9, 'checks what can be promised'), link('route', 'basket', 8, 'reads who gets a box today'), link('fill', 'print', 6, 'sends each box’s contents'), link('help', 'basket', 6, 'swaps an item in an order'), link('route', 'letters', 5, 'says when a van leaves'), link('money', 'letters', 5, 'has receipts sent'), link('front', 'letters', 2), link('stock', 'fields', 2, 'tells it what came in'), link('checks', 'basket', 21), link('basket', 'run', 12), link('checks', 'fill', 9), link('money', 'run', 6), link('checks', 'run', 4),
      link('maps', 'route', 2), guess('route', 'maps', 'may ask it for closed roads')], // an import that says nothing about the guess: it must stay a guess
    unplaced: [], pictures: {},
    wants: { 'C-1': 'I can swap one vegetable without calling anyone', 'C-2': 'Nobody gets something they are allergic to', 'C-3': 'The van never waits for a box' },
    works: [
      work('aa11', 'frontend', 'Swapping one vegetable in the basket', [[25, 'waiting', 'queued'], [22, 'working'], [18, 'waiting', 'lead'], [3, 'working']], [['front', ['Basket']], ['basket', ['Changes before Tuesday']]], [[21, [['front', ['Basket']]]], [1.2, [['basket', ['Changes before Tuesday']], ['front', ['Basket']]]]], 'C-1'),
      work('bb22', 'backend', 'Keeping nuts away from two families', [[9, 'waiting', 'queued'], [6, 'working']], [['fill', ['Allergies']]], [[4, [['fill', ['Allergies']]]]], 'C-2'),
      work('cc33', 'builder', 'Fewer half-empty boxes', [[8, 'waiting', 'queued'], [2, 'working'], [0.4, 'review']], [['fill', ['Choosing the mix', 'Weights']]], [[1, [['fill', ['Choosing the mix']]]]]),
      work('dd44', 'backend', 'Trying a payment again next day', [[30, 'working'], [21, 'review'], [20, 'stuck', 'check'], [17, 'working'], [7, 'stuck', 'check']], [['money', ['Failed payments']]], [[24, [['money', ['Failed payments']]]]]),
      work('ee55', 'builder', 'Vans go round closed roads', [[24, 'waiting', 'queued'], [16, 'working'], [5.5, 'review'], [4, 'done']], [['route', ['Closed roads', 'Planning the day']]], [[12, [['route', ['Closed roads']]]]], 'C-3'),
      work('ff66', 'designer', 'A calmer home page', [[2.5, 'waiting', 'queued']], [['front', ['Home page']]]),
      work('gg77', 'researcher', 'Which weather guess is best?', [[23, 'waiting', 'queued'], [14, 'working'], [10, 'done']], [['notes', ['Research']]], [[11, [['notes', ['Research']]]]]),
      work('hh88', 'builder', 'Counting faster on Mondays', [[12, 'waiting', 'another']], [['stock', ['Counting in']]]),
      work('jj10', 'builder', 'Labels that survive the cold room', [[3, 'waiting', 'queued'], [0.5, 'working']], [['print', ['Box labels']]]), // nothing saved yet
      work('ii99','builder', 'Backups you can open', [[60, 'working'], [50, 'done']], [['run', ['Backups']]]),
    ],
  };
  const small = {
    name: 'Birdsong', now, looked: t(20), ref: 'main', sha: 'sample', areas: [['see', 'What you see'], ['know', 'Knowing the bird'], ['back', 'Behind the scenes']],
    parts: [
      part('app', 'The app', 'see', [1, 1, 6], 'Hold up your phone and see which bird it is', 'plain web pages', ['Listening', 'The bird’s page', 'Your list'], { decided: ['One big button. Nothing else on the first screen.'] }),
      part('ear', 'Listening', 'know', [2, 1, 6], 'Cleans up the sound and finds the song in it', 'Python', ['Wind and noise', 'Finding the song'], {}),
      part('name', 'Naming the bird', 'know', [3, 1, 6], 'Matches the song to a bird', 'a small model on the phone', ['The model', 'Look-alikes'], { quiet: 90 }),
      part('list', 'Bird facts', 'know', [4, 1, 6], 'Pictures and facts for each bird', 'a file of facts', ['Pictures', 'Facts'], { quiet: 400 }),
      part('checks', 'Tests', 'back', [1, 7, 1], 'Plays 200 recordings and counts the misses', 'pytest', ['Recordings'], { unread: 12 }),
    ],
    tooling: ['checks'], unplaced: [['src/night', 2]], wants: {}, pictures: {},
    links: [link('app', 'ear', 6, 'sends what the phone hears'), link('ear', 'name', 5, 'passes on the clean song'), link('name', 'list', 4, 'looks up the bird’s page'), link('app', 'list', 3, 'shows its pictures')],
    works: [
      work('kk10', 'ml', 'Two warblers that sound the same', [[26, 'working'], [12, 'done']], [['name', ['Look-alikes']]], [[15, [['name', ['Look-alikes']]]]]),
      work('ll20', 'builder', 'Hearing a song through wind', [[9, 'waiting', 'queued'], [2, 'working']], [['ear', ['Wind and noise']]], [[1, [['ear', ['Wind and noise']]]]]),
    ],
  };
  return [big, small];
})();
