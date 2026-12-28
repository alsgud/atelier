// A project's areas (round 9, C-65; atelier/briefs/r9-areas-notes.md, piece 1): what each subject of the project map
// holds, and small copies of its pictures.
//
// Why it exists: the owner opens a subject and stands in it: the design now, the work under way, older pictures around
// it. The map already says which subject each thing is on, so an area is worked out from the map, not kept as a second
// list. And the map's "small" picture was usually the full file, so one screen of an area cost megabytes on the phone.
// Both are worked out by lib/project-map.mjs's refresh, in its child process, so reading stays instant.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readJson, writeJson, renameRetry } from './home.mjs';

export const SHOWN = 8; // pictures beside the current one; the rest are `older`
const WORDS = 7;
const AT_WORK = ['working', 'review'];

const newest = (a, b) => (b.t || 0) - (a.t || 0) || (a.id < b.id ? -1 : 1);
const seven = (s) => String(s || '').trim().split(/\s+/).slice(0, WORDS).join(' ').replace(/[\s,.;:—–-]+$/, '');

// A line made from a title. Cutting at the seventh word left real areas saying "Her boots made anew in clay: a", so a
// longer title goes back to its last natural break, or else loses the small words left hanging and says there is more.
// The line is always the start of the title, untouched. The lead's own words are only cut, by seven() above.
const SMALL_WORDS = new Set(('a an the and or nor but so if then than of in on at to for with from by as into onto over under about after before '
  + 'between without through via per vs that which who whose what how when where while because is are was were be '
  + 'its his her their our my your this these those each every no & +').split(' '));
// "A" mid-title is a name ("Plan A"), and so is a word in capitals ("IT").
const dangles = (word, i) => {
  const bare = word.replace(/^[("'“‘[]+|[,.;:!?…)"'”’\]–-]+$/g, '');
  return SMALL_WORDS.has(bare.toLowerCase()) && (i === 0 || bare.slice(1) === bare.slice(1).toLowerCase()) && !(i > 0 && bare === 'A');
};
const headline = (s) => {
  const text = String(s || '').trim().replace(/\s+/g, ' ');
  // A dash is not a word, whether it stands alone or joins two of them.
  const words = [...text.matchAll(/[^\s—]+/g)].filter((w) => !/^[–-]+$/.test(w[0]));
  if (words.length <= WORDS) return text.replace(/[\s,.;:—–-]+$/, '');
  const end = (i) => words[i].index + words[i][0].length;
  // A break after word i: it ends in punctuation, or a dash comes before the next. The dot of "vs." is not one.
  const breaks = (i) => (/[,.;:–]$/.test(words[i][0]) && !/^(e\.g|i\.e|vs)\.$/i.test(words[i][0])) || /[—–]|(^| )-+( |$)/.test(text.slice(end(i), words[i + 1].index));
  let last = WORDS - 1;
  while (last >= 2 && !breaks(last)) last--;
  const broken = last >= 2;
  if (!broken) for (last = WORDS - 1; last > 0 && dangles(words[last][0], last); last--);
  const cut = text.slice(0, end(last)).replace(/[\s,.;:…—–-]+$/, '');
  return broken ? cut : `${cut}…`;
};
// Work being worked on first, then what is stuck, then the rest.
const rank = (n) => (AT_WORK.includes(n.state) ? 0 : n.state === 'stuck' ? 1 : 2);

// The areas, one per subject of the map, in the order the map has them.
//   nodes: the map's things. more: pictures the map doesn't draw. set: the lead's areas.json.
//   needs: ids of things that wait for the owner. clean: takes keys and folders out of the lead's words.
export function areasOf({ nodes, more = [], set, needs = new Set(), clean = (s) => s }) {
  const chosen = set && typeof set === 'object' && !Array.isArray(set) ? set : {};
  const subjects = nodes.filter((n) => n.main);
  const bySub = new Map(subjects.map((s) => [s.id, []]));
  for (const n of [...nodes, ...more]) if (!n.main) bySub.get(n.sub)?.push(n);
  let unknown = Object.keys(chosen).filter((id) => !bySub.has(id)).length;
  const areas = subjects.map(({ id }) => {
    const here = bySub.get(id), mine = chosen[id] || {};
    const pics = here.filter((n) => n.kind === 'pic').sort(newest);
    const picked = typeof mine.current === 'string' && mine.current ? pics.find((p) => p.id === mine.current) : null;
    if (mine.current && !picked) unknown++; // gone, or a picture of another subject: the newest stands in
    const current = picked || pics[0] || null;
    const rest = pics.filter((p) => p !== current).map((p) => p.id);
    const tasks = here.filter((n) => n.kind === 'task' && n.state !== 'done').sort((a, b) => rank(a) - rank(b) || newest(a, b));
    const said = typeof mine.line === 'string' ? seven(clean(mine.line)) : '';
    const latest = here.filter((n) => (n.kind === 'task' && n.state !== 'done') || (n.kind === 'idea' && n.open)).sort(newest)[0];
    return {
      id, line: said || headline(latest?.words), current: current?.id ?? null, pics: rest.slice(0, SHOWN), older: rest.slice(SHOWN),
      tasks: tasks.map((n) => n.id), waiting: here.filter((n) => needs.has(n.id)).sort(newest).map((n) => n.id),
    };
  });
  return { areas, unknown };
}

// ---------- small copies ----------
export const SMALL = 480;
// A source hardly wider than a copy would be, and light, is used as it is.
const ENOUGH = 540, HEAVY = 150 * 1024;
export const BATCH = 40; // copies made by one refresh; the next refresh carries on

// Windows has all it needs to resize a picture, so there is nothing to install. One start for the whole batch, because a
// start costs more than a copy. It reads [{ src, dst }] as JSON, dst without its ending, and answers "ok <n> <ending>" or
// "no <n>" for each. A JPEG that a phone saved sideways is turned the right way first (EXIF tag 274). A copy is a JPEG,
// several times smaller, unless parts of it are see-through: many screenshots carry that channel and never use it, so
// it is looked for in the pixels (every fourth one). No double quotes in here: it is one argument.
const RESIZE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$jobs = [Console]::In.ReadToEnd() | ConvertFrom-Json
$i = -1
foreach ($j in $jobs) {
  $i++
  $stream = $null; $img = $null; $bmp = $null; $g = $null
  try {
    $stream = New-Object IO.MemoryStream(,[IO.File]::ReadAllBytes($j.src))
    $img = [Drawing.Image]::FromStream($stream)
    if ($img.PropertyIdList -contains 274) {
      $turn = @{ 3 = 'Rotate180FlipNone'; 6 = 'Rotate90FlipNone'; 8 = 'Rotate270FlipNone' }[[int]$img.GetPropertyItem(274).Value[0]]
      if ($turn) { $img.RotateFlip($turn) }
    }
    $w = [Math]::Min(${SMALL}, $img.Width)
    $h = [Math]::Max(1, [int][Math]::Round($img.Height * $w / $img.Width))
    $bmp = New-Object Drawing.Bitmap($w, $h)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'
    $g.PixelOffsetMode = 'HighQuality'
    $wrap = New-Object Drawing.Imaging.ImageAttributes
    $wrap.SetWrapMode('TileFlipXY')
    $to = New-Object Drawing.Rectangle(0, 0, $w, $h)
    $g.DrawImage($img, $to, 0, 0, $img.Width, $img.Height, [Drawing.GraphicsUnit]::Pixel, $wrap)
    $clear = $false
    if ([Drawing.Image]::IsAlphaPixelFormat($img.PixelFormat)) {
      for ($y = 0; $y -lt $h -and -not $clear; $y += 4) { for ($x = 0; $x -lt $w; $x += 4) { if ($bmp.GetPixel($x, $y).A -lt 250) { $clear = $true; break } } }
    }
    $end = '.jpg'; if ($clear) { $end = '.png' }
    $part = $j.dst + $end + '.part'
    if ($clear) { $bmp.Save($part, [Drawing.Imaging.ImageFormat]::Png) }
    else {
      $codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
      $params = New-Object Drawing.Imaging.EncoderParameters(1)
      $params.Param[0] = New-Object Drawing.Imaging.EncoderParameter([Drawing.Imaging.Encoder]::Quality, [long]82)
      $bmp.Save($part, $codec, $params)
    }
    [Console]::Out.WriteLine('ok ' + $i + ' ' + $end)
  } catch { [Console]::Out.WriteLine('no ' + $i) }
  finally { if ($g) { $g.Dispose() }; if ($bmp) { $bmp.Dispose() }; if ($img) { $img.Dispose() }; if ($stream) { $stream.Dispose() } }
}
`;

// Returns a Map of the job's number to its copy's ending, or to null if that picture can't be copied; a job it never
// reached (cut off at the time limit) isn't in it. Null alone: the resizer itself couldn't run.
function resize(jobs) {
  // Letters outside plain ASCII go as \uXXXX, so no console's code page can bend a file's name.
  const input = JSON.stringify(jobs).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', RESIZE], { input, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const answers = [...String(r.stdout || '').matchAll(/^(?:ok (\d+) (\.jpg|\.png)|no (\d+))/gm)];
  if (jobs.length && !answers.length) return null;
  return new Map(answers.map((m) => [Number(m[1] ?? m[3]), m[2] || null]));
}

// The small copies in <dir>/small, listed in <dir>/copies.json.
//   wanted: [{ id, src, wide }], the ones to make first at the front. src: the full file. wide: its width in pixels.
// A copy is made once and again only when its source changes; one whose picture is no longer wanted is removed.
// Returns { files: { id: copy's path }, made, due: more to do on a later refresh }. A picture that can't be copied is
// left out of `files`, so the full file is used, and it isn't tried again until it changes.
export function smallCopies(dir, wanted, { limit = BATCH, run = resize } = {}) {
  const index = path.join(dir, 'copies.json'), folder = path.join(dir, 'small');
  const had = readJson(index, {}), kept = {}, files = {}, jobs = [];
  let due = false;
  for (const { id, src, wide } of wanted) {
    if (/\.gif$/i.test(src)) continue; // a copy of a GIF would stop it moving
    let st; try { st = fs.statSync(src); } catch { continue; }
    if (!(wide > ENOUGH || st.size > HEAVY)) continue;
    const stamp = `${src}|${st.mtimeMs}|${st.size}`, old = had[id];
    if (old?.stamp === stamp && (old.file === null || fs.existsSync(path.join(folder, old.file)))) {
      kept[id] = old;
      if (old.file) files[id] = path.join(folder, old.file);
    } else if (jobs.length < limit) {
      const name = crypto.createHash('sha1').update(stamp).digest('hex').slice(0, 20);
      jobs.push({ id, stamp, name, src, dst: path.join(folder, name) });
    } else due = true;
  }
  let made = 0;
  if (jobs.length) {
    fs.mkdirSync(folder, { recursive: true });
    const ok = run(jobs.map(({ src, dst }) => ({ src, dst })));
    // The resizer couldn't run at all: nothing is written off, and nothing asks to be tried again at once.
    if (!ok) due = false;
    else jobs.forEach((j, i) => {
      // Never reached: not written off, and made on a later refresh.
      if (!ok.has(i)) { due = true; return; }
      let file = null;
      const end = ok.get(i);
      if (end) try { renameRetry(`${j.dst}${end}.part`, j.dst + end); file = j.name + end; made++; } catch { /* the full file is used */ }
      kept[j.id] = { stamp: j.stamp, file };
      if (file) files[j.id] = j.dst + end;
    });
  }
  // Whatever nothing points at goes: copies of pictures that left, of sources that changed, and half-written ones.
  const used = new Set(Object.values(kept).map((k) => k.file));
  let there = []; try { there = fs.readdirSync(folder); } catch { /* none made yet */ }
  for (const f of there) if (!used.has(f)) try { fs.rmSync(path.join(folder, f), { force: true }); } catch { /* next time */ }
  if (JSON.stringify(kept) !== JSON.stringify(had)) writeJson(index, kept);
  return { files, made, due };
}
