/* What the board shows: the real record of Tuesday visual (tuesday-opt-visual), written down by hand from Atelier's own
   Inbox answers, task cards and events, so the three versions can be compared on the same true story.
   No pictures live here: `pic` is only a name, and build.mjs adds the picture outside the repository.
   Times are UTC, "DDTHH:MM" in December 2026. The owner's words are quoted as typed, shortened with an ellipsis. */
window.BOARD = (() => {
  const at = (s) => Date.UTC(2026, 11, +s.slice(0, 2), +s.slice(3, 5), +s.slice(6, 8));

  /* Order is fixed for good: a new area goes at the end, a finished one stays where it is. */
  const areas = [
    { id: 'face', name: 'Face' },
    { id: 'hair', name: 'Hair' },
    { id: 'clothes', name: 'Clothes' },
    { id: 'light', name: 'Light' },
    { id: 'feelings', name: 'Feelings' },
    { id: 'movement', name: 'Movement' },
    { id: 'screen', name: 'On your screen' },
  ];

  /* type: v = a version of the design (the newest one is the current design), d = another direction,
     r = reference, q = what the owner decided. `from` says what it came out of; version C draws those as lines. */
  const items = [
    // Face
    { id: 'f-ref', area: 'face', type: 'r', t: '22T17:43', cap: "The look you're after" },
    { id: 'f-ref2', area: 'face', type: 'r', t: '22T16:49', cap: 'The same face, turned' },
    { id: 'f-haku', area: 'face', type: 'v', t: '20T14:02', cap: 'First anime Tuesday' },
    { id: 'f-redraw', area: 'face', type: 'v', t: '20T20:24', cap: 'Face redrawn', from: ['f-haku'] },
    { id: 'q-asset', area: 'face', type: 'q', t: '21T03:35', words: 'cant we pull an existing asset or model and upgrade from there?', from: ['f-redraw'] },
    { id: 'f-shibahu', area: 'face', type: 'v', t: '21T17:47', cap: "New start, on another artist's model", from: ['q-asset'] },
    { id: 'f-bolder', area: 'face', type: 'd', t: '22T15:11', cap: 'A stronger, older face', from: ['f-shibahu'], end: 'Not picked' },
    { id: 'f-r1', area: 'face', type: 'v', t: '22T19:47', cap: 'Round 1: new eyes and lashes', from: ['f-shibahu', 'f-ref'] },
    { id: 'f-r2', area: 'face', type: 'v', t: '23T04:16', cap: 'Round 2: eyes closer together', from: ['f-r1'] },
    { id: 'q-nose', area: 'face', type: 'q', t: '23T05:31', words: 'the shadows on either side of the nose is a bit squidward looking', from: ['f-r2'] },
    { id: 'f-r3', area: 'face', type: 'v', t: '23T11:02', cap: 'Round 3: a softer nose', from: ['q-nose'] },
    { id: 'f-r4', area: 'face', type: 'v', t: '23T15:09', cap: 'Round 4: slimmer cheeks', from: ['f-r3'] },
    { id: 'q-jaw', area: 'face', type: 'q', t: '23T15:35', words: 'its pointy with a thin jhaw… coppy the picture we are workiung from and try again', from: ['f-r4', 'f-ref'] },
    { id: 'f-r5', area: 'face', type: 'v', t: '23T18:59', cap: 'Round 5: a soft, rounded jaw', from: ['q-jaw'] },
    { id: 'f-turn', area: 'face', type: 'd', t: '23T18:58', cap: 'The same face, turned', from: ['f-r5'] },
    { id: 'q-better', area: 'face', type: 'q', t: '24T02:46', words: 'Great this is a lot better.', from: ['f-r5'] },
    { id: 'q-orange', area: 'face', type: 'q', t: '25T13:22', words: 'that lighting makes her look too orange and i still dont see depth', from: ['l-skin', 'f-r5'] },

    // Hair
    { id: 'h-ref', area: 'hair', type: 'r', t: '22T05:40', cap: 'The hair you bought, as sold' },
    { id: 'h-ref4', area: 'hair', type: 'r', t: '22T11:53', cap: 'Drawn from all four sides', from: ['h-full'] },
    { id: 'h-a', area: 'hair', type: 'd', t: '22T01:29', cap: 'A: soft and long', end: 'Your pick' },
    { id: 'h-b', area: 'hair', type: 'd', t: '22T01:28', cap: 'B: straight and sleek', end: 'Not picked' },
    { id: 'h-c', area: 'hair', type: 'd', t: '22T01:27', cap: 'C: high twin tails', end: 'Not picked' },
    { id: 'q-volume', area: 'hair', type: 'q', t: '22T05:13', words: 'Option A soft and long: but maybe a bit more volumous and mature loooking', from: ['h-a'] },
    { id: 'h-full', area: 'hair', type: 'v', t: '22T11:53', cap: 'Fuller and more grown-up', from: ['q-volume'] },
    { id: 'h-brown', area: 'hair', type: 'v', t: '22T17:35', cap: 'First long hair in 3D', from: ['h-full', 'h-ref'] },
    { id: 'h-black', area: 'hair', type: 'v', t: '22T19:47', cap: 'Black, bigger and higher', from: ['h-brown'] },
    { id: 'q-glassy', area: 'hair', type: 'q', t: '23T06:22', words: 'hair looks very glassy and too cheap looking… just looks stiff and flat', from: ['h-black'] },
    { id: 'h-curls', area: 'hair', type: 'd', t: '23T09:14', cap: 'Loose curls', from: ['q-glassy'], end: 'Not picked' },
    { id: 'q-revert', area: 'hair', type: 'q', t: '23T09:43', words: 'Start again from the hair as sold: yeah lets revert', from: ['h-curls', 'h-ref'] },
    { id: 'h-sold', area: 'hair', type: 'v', t: '23T12:29', cap: 'The hair as its maker sells it', from: ['q-revert'] },
    { id: 'q-twitch', area: 'hair', type: 'q', t: '24T14:31', words: "it's kind of twitchy at times… like it's trying to lock into place", from: ['h-sold'] },
    { id: 'h-sleeve', area: 'hair', type: 'd', t: '24T20:21', cap: 'Where her hair cut through the sleeve', from: ['h-sold'], end: 'Mended' },
    { id: 'q-tele', area: 'hair', type: 'q', t: '25T01:51', words: 'The slight teleportation of her strands is the worst part.', from: ['h-sleeve'] },
    { id: 'h-calm', area: 'hair', type: 'v', t: '25T01:53', cap: 'Settles in one smooth fall', from: ['q-twitch', 'h-sleeve'] },

    // Clothes
    { id: 'c-ref', area: 'clothes', type: 'r', t: '23T10:27', cap: 'The rose cardigan you liked' },
    { id: 'c-suit', area: 'clothes', type: 'r', t: '23T12:56', cap: 'A jacket that hangs like real cloth' },
    { id: 'c-a', area: 'clothes', type: 'd', t: '23T10:22', cap: 'Beige coat and shirt', end: 'Set aside' },
    { id: 'c-b', area: 'clothes', type: 'd', t: '23T10:23', cap: 'Cream blouse', end: 'Set aside' },
    { id: 'c-c', area: 'clothes', type: 'd', t: '23T10:26', cap: 'Pinstripe jacket', end: 'You like this one too' },
    { id: 'c-e', area: 'clothes', type: 'd', t: '23T10:24', cap: 'Pale knit', end: 'Set aside' },
    { id: 'c-f', area: 'clothes', type: 'd', t: '23T10:25', cap: 'Olive dress', end: 'Set aside' },
    { id: 'q-cd', area: 'clothes', type: 'q', t: '23T10:54', words: 'i like c and d most how about thoser two for now', from: ['c-c', 'c-ref'] },
    { id: 'c-r1', area: 'clothes', type: 'v', t: '23T15:02', cap: 'First cardigan', from: ['q-cd', 'c-ref', 'c-suit'] },
    { id: 'q-volum', area: 'clothes', type: 'q', t: '23T15:07', words: "It looks good for the most part, but it's not very voluminous.", from: ['c-r1'] },
    { id: 'c-r2', area: 'clothes', type: 'v', t: '24T19:40', cap: 'Second cardigan: a knit you can see', from: ['q-volum'] },
    { id: 'c-r2t', area: 'clothes', type: 'd', t: '24T19:39', cap: 'The second, turned', from: ['c-r2'] },
    { id: 'c-r2b', area: 'clothes', type: 'd', t: '24T19:38', cap: 'The second, from the side', from: ['c-r2'] },
    { id: 'c-knit', area: 'clothes', type: 'd', t: '25T07:54', cap: 'The knit, close up', from: ['c-r2', 'l-skin'] },
    { id: 'c-r3', area: 'clothes', type: 'v', t: '25T14:05', cap: 'Hangs and swings like soft wool', from: ['c-r2'] },

    // Light
    { id: 'l-today', area: 'light', type: 'v', t: '23T15:00', cap: 'Before: flat light' },
    { id: 'l-a', area: 'light', type: 'd', t: '24T00:29', cap: 'Light A', from: ['l-today'], end: 'Not picked' },
    { id: 'l-b', area: 'light', type: 'd', t: '24T00:31', cap: 'Light B: sculpted', from: ['l-today'], end: 'Your pick, then bettered' },
    { id: 'l-c', area: 'light', type: 'd', t: '24T00:30', cap: 'Light C', from: ['l-today'], end: 'Not picked' },
    { id: 'q-photo', area: 'light', type: 'q', t: '24T02:49', words: 'Can we make the shadows at least photorealistic?', from: ['l-b'] },
    { id: 'l-lamp', area: 'light', type: 'v', t: '25T03:13', cap: 'One true lamp, soft shadows', from: ['q-photo'] },
    { id: 'l-body', area: 'light', type: 'd', t: '25T03:12', cap: 'The same lamp, further back', from: ['l-lamp'] },
    { id: 'q-soft', area: 'light', type: 'q', t: '25T04:37', words: 'C as it is, soft', from: ['l-lamp'] },
    { id: 'l-skin', area: 'light', type: 'v', t: '25T07:54', cap: 'The lamp, with deeper skin', from: ['q-soft'] },
    { id: 'l-turn', area: 'light', type: 'd', t: '25T07:53', cap: 'The same light, turned', from: ['l-skin'] },

    // Feelings
    { id: 'e-first', area: 'feelings', type: 'v', t: '23T10:13', cap: 'First smile' },
    { id: 'q-two', area: 'feelings', type: 'q', t: '23T10:51', words: 'i also rate them 2/10 for all of them. need movement for all facial features and overall', from: ['e-first'] },
    { id: 'e-sm3', area: 'feelings', type: 'v', t: '23T21:22', cap: 'Round 3', from: ['q-two'] },
    { id: 'e-sm4', area: 'feelings', type: 'v', t: '24T01:44', cap: 'Round 4: stronger', from: ['e-sm3'] },
    { id: 'q-creepy', area: 'feelings', type: 'q', t: '24T02:46', words: 'Her mouth is distorting way too much. It looks very creepy.', from: ['e-sm4'] },
    { id: 'e-sm5', area: 'feelings', type: 'v', t: '24T07:03', cap: 'A calm mouth again', from: ['q-creepy', 'e-sm3'] },
    { id: 'e-smileb', area: 'feelings', type: 'd', t: '24T20:47', cap: 'B: medium', from: ['e-sm5'], end: 'Not picked' },
    { id: 'e-smilec', area: 'feelings', type: 'd', t: '24T20:46', cap: 'C: strong', from: ['e-sm5'], end: 'Not picked' },
    { id: 'q-gentle', area: 'feelings', type: 'q', t: '25T01:51', words: 'A: gentle', from: ['e-smileb', 'e-smilec', 'e-sm5'] },
    { id: 'e-smile', area: 'feelings', type: 'v', t: '25T01:52', cap: 'Her skin moves, gently', from: ['q-gentle'] },
    { id: 'e-sad', area: 'feelings', type: 'd', t: '24T20:45', cap: 'Sadness', from: ['e-smile'] },
    { id: 'e-shock', area: 'feelings', type: 'd', t: '24T20:44', cap: 'Shock', from: ['e-smile'] },
    { id: 'e-anger', area: 'feelings', type: 'd', t: '24T20:43', cap: 'Anger', from: ['e-smile'] },

    // Movement
    { id: 'q-frozen', area: 'movement', type: 'q', t: '24T02:47', words: "her hands are completely fixed… It almost looks like it's frozen in place in the air." },
    { id: 'm-1', area: 'movement', type: 'v', t: '24T14:31', cap: 'Reaching, first try', from: ['q-frozen'] },
    { id: 'm-3', area: 'movement', type: 'd', t: '24T17:23', cap: 'A small wave', from: ['m-2'] },
    { id: 'm-2', area: 'movement', type: 'v', t: '24T17:24', cap: 'Hair, face and body together', from: ['m-1'] },
    { id: 'q-good', area: 'movement', type: 'q', t: '25T08:01', words: "The changes are good. Let's get the other changes in as well and keep sending me updates.", from: ['m-2'] },
    { id: 'm-hand', area: 'movement', type: 'd', t: '25T14:03', cap: 'Her hand, close up', from: ['m-6'] },
    { id: 'm-4', area: 'movement', type: 'd', t: '25T14:02', cap: 'Reaching to the side', from: ['m-6'] },
    { id: 'm-6', area: 'movement', type: 'v', t: '25T14:04', cap: 'Reaching in the new cardigan', from: ['q-good', 'c-r3'] },

    // On your screen
    { id: 'p-a', area: 'screen', type: 'd', t: '23T11:20', cap: 'A: the margin', end: 'Your pick' },
    { id: 'p-b', area: 'screen', type: 'd', t: '23T11:19', cap: 'B: her wall', end: 'Not picked' },
    { id: 'p-c', area: 'screen', type: 'd', t: '23T11:18', cap: 'C: the other side', end: 'Not picked' },
    { id: 'q-realistic', area: 'screen', type: 'q', t: '23T11:45', words: 'can u polish A so taht its more an interative realistic experience more than some interface', from: ['p-a'] },
    { id: 'q-ledge', area: 'screen', type: 'q', t: '23T14:34', words: 'A: the ledge, arriving and leaving like C', from: ['q-realistic'] },
    { id: 'p-dark', area: 'screen', type: 'd', t: '23T18:09', cap: 'Over a dark window', from: ['p-see'] },
    { id: 'p-see', area: 'screen', type: 'v', t: '23T18:10', cap: 'Standing on your desktop', from: ['q-ledge'] },
    { id: 'p-phone', area: 'screen', type: 'd', t: '25T05:23', cap: 'On the phone, in the new light', from: ['l-lamp'] },
  ];

  /* Work: when somebody was really at it. `spans` are the true start and stop times; `gives` is what arrived. */
  const works = [
    { id: 'w-knit', area: 'clothes', title: 'A fuller cardigan with a knit you can see', spans: [['24T14:49', '24T18:57'], ['24T19:02', '24T19:40']], done: '24T19:40', gives: 'c-r2' },
    { id: 'w-cheek', area: 'feelings', title: 'Letting her cheeks and forehead show what she feels', spans: [['24T14:49', '24T16:55'], ['24T17:28', '24T17:36'], ['24T19:01', '24T19:49']], done: '24T19:49', gives: 'e-smileb' },
    { id: 'w-body', area: 'movement', title: 'Joining her hair, face and body into one Tuesday', spans: [['24T14:51', '24T17:24']], done: '24T17:24', gives: 'm-2' },
    { id: 'w-film', area: 'movement', title: 'Filming the newest everything together', spans: [['24T19:50', '24T22:30']], done: '24T22:30' },
    { id: 'w-settle', area: 'hair', title: 'Making her hair settle without a tremble', spans: [['24T20:23', '24T22:25'], ['24T22:30', '25T00:26']], done: '25T01:53', gives: 'h-calm' },
    { id: 'w-lamp', area: 'light', title: 'Casting true, soft shadows from one lamp', spans: [['25T00:41', '25T05:23']], done: '25T05:23', gives: 'l-lamp' },
    { id: 'w-blink', area: 'feelings', title: 'Keeping her lash line when she blinks in a smile', spans: [['25T01:54', '25T03:25']], done: '25T03:25' },
    { id: 'w-wool', area: 'clothes', title: 'Making the cardigan swing like soft wool', spans: [['25T01:54', '25T02:44'], ['25T07:58', '25T10:05'], ['25T12:54', '25T14:05']], done: '25T14:05', gives: 'c-r3' },
    { id: 'w-smile', area: 'feelings', title: 'Mending the skin under her eyes when she smiles', spans: [['25T03:26', '25T04:32']], done: '25T04:32' },
    { id: 'w-skin', area: 'light', title: 'Giving her face and skin some depth', spans: [['25T05:23', '25T07:54']], done: '25T07:54', gives: 'l-skin' },
    { id: 'w-freeze', area: 'movement', title: 'Curing the freeze and leap in her film', spans: [['25T05:30', '25T09:36']], done: '25T09:36' },
    { id: 'w-join', area: 'light', title: 'Putting the new light on the whole Tuesday', spans: [['25T09:38', '25T10:58'], ['25T12:54', '25T16:12']], done: '25T16:12' },
    { id: 'w-hide', area: 'screen', title: 'Checking she looks the same after hiding and coming back', spans: [['25T14:03', '25T14:58']], done: '25T14:58' },
    { id: 'w-hands', area: 'hair', title: 'Letting her hair rest on her hands and slide off', step: 'Checking how it moved before', spans: [['25T15:02', '99']], shows: 'h-calm2' },
    { id: 'w-form', area: 'face', title: "Bringing out her face's real shape, without the orange", step: 'Building a page to compare three', spans: [['25T16:13', '99']], shows: 'l-turn0' },
  ];
  /* Waiting its turn: real paused work. */
  const waiting = [
    { area: 'movement', title: 'Hands with weight and life', t: '25T07:16' },
    { area: 'feelings', title: 'Feelings in her whole body', t: '25T07:16' },
  ];

  /* The owner's notes on pictures. The words and pictures are real; the ring's place is this demo's, because
     Atelier can't pin a note to a picture yet. x and y are fractions of the picture. */
  const notes = [
    { id: 'n-jaw', pic: 'f-r4', area: 'face', x: 0.42, y: 0.72, t: '23T15:35', words: 'its pointy with a thin jhaw. looks strange', after: 'f-r5', back: '23T18:59', closed: '24T02:46' },
    { id: 'n-knit', pic: 'c-r1', area: 'clothes', x: 0.62, y: 0.6, t: '23T15:07', words: "it's not very voluminous. It doesn't look too textured", after: 'c-r2', back: '24T19:40' },
    { id: 'n-hair', pic: 'h-calm', area: 'hair', x: 0.33, y: 0.72, t: '25T01:54', words: 'The slight teleportation of her strands is the worst part.', work: 'w-hands' },
    { id: 'n-flat', pic: 'l-skin', area: 'light', x: 0.52, y: 0.66, t: '25T13:22', words: 'too orange and i still dont see depth', work: 'w-form' },
  ];
  /* For a new note: which later picture really answered this one, so a before and after can be shown. */
  const next = { 'f-r1': 'f-r2', 'f-r2': 'f-r3', 'f-r4': 'f-r5', 'c-r1': 'c-r2', 'c-r2': 'c-r3', 'l-today': 'l-lamp', 'l-lamp': 'l-skin', 'e-sm3': 'e-sm5', 'e-sm4': 'e-sm5' };

  /* The one sentence per area. It changes with the clock, like everything else. */
  const lines = {
    face: [['23T18:59', 'New jaw, copied from your picture'], ['24T02:46', 'You liked the new jaw'], ['25T16:13', 'Shaping her face']],
    hair: [['23T12:29', 'Learning to move'], ['24T20:23', 'Taking the tremble out'], ['25T01:53', 'Settles in one smooth fall'], ['25T15:02', 'Resting on her hands']],
    clothes: [['23T15:02', 'The first cardigan is on her'], ['24T14:49', 'Knitting a fuller cardigan'], ['24T19:40', 'The second cardigan is on her'], ['25T01:54', 'Making the wool swing'], ['25T02:44', 'The wool waits its turn'], ['25T07:58', 'Making the wool swing'], ['25T14:05', 'The wool now swings']],
    light: [['24T02:49', 'You asked for real shadows'], ['25T00:41', 'Building one true lamp'], ['25T04:37', 'You picked the soft lamp'], ['25T05:23', 'Giving her skin depth'], ['25T07:54', 'New lamp, deeper skin'], ['25T16:12', 'The new lamp is on all of her']],
    feelings: [['24T07:03', 'A calm mouth again'], ['24T14:49', 'Letting her cheeks move'], ['24T19:49', 'Three strengths to compare'], ['25T01:51', 'You picked gentle'], ['25T01:54', 'Tidying her smile'], ['25T04:32', 'Her smile is clean']],
    movement: [['24T02:47', 'You saw frozen hands'], ['24T14:51', 'Joining hair, face and body'], ['24T17:24', 'She moves as one'], ['25T05:30', 'Curing the freezes'], ['25T09:36', 'No more freezing; hands next']],
    screen: [['23T18:10', 'She stands on your desktop'], ['25T14:03', 'Checking she comes back the same'], ['25T14:58', 'Comes back looking the same']],
  };

  const conv = (o) => { for (const k of ['t', 'done', 'back', 'closed']) if (o[k]) o[k] = at(o[k]); };
  [items, notes, works, waiting].forEach((l) => l.forEach(conv));
  works.forEach((w) => { w.spans = w.spans.map(([a, b]) => [at(a), b === '99' ? Infinity : at(b)]); });
  for (const k in lines) lines[k] = lines[k].map(([t, s]) => [at(t), s]);
  return { name: 'Tuesday visual', areas, items, works, waiting, notes, next, lines, start: at('24T14:31'), end: at('25T16:18') };
})();
