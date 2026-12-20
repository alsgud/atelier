// A throwaway passkey trial (R-23 stage 1, step 4): before the real Face ID sign-in is built, the owner opens one page
// on their iPhone at the PC's tailscale https name, taps Register, then Sign in, in Safari and in a home-screen app.
// The research (atelier/research/owner-action-protection.md, "What's still unknown", rows 1-2) found only one
// third-party report that this works on a ts.net name, and home-screen passkey bugs are reported, so we test first.
//
// The checks are the real ones, lib/webauthn.mjs. Credentials live in this process's memory only: nothing is written
// to ~/.atelier or anywhere else, and stopping the server forgets them. It listens on 127.0.0.1 only; the phone
// reaches it through `tailscale serve`, which passkey-trial.ps1 sets up and takes down.
//
//   node atelier/scripts/passkey-trial.mjs --host <pc>.<tailnet>.ts.net --port 4790 [--https-port 4790]
//
// rp id is --host; the origin the phone must report is https://<host>:<https-port> (no port when it is 443).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newChallenge, verifyRegistration, verifyAssertion } from '../../lib/webauthn.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHALLENGE_MS = 5 * 60 * 1000;
const MAX_BODY = 64 * 1024;

// The trial as a request handler, so the test can drive it over real HTTP without the command line.
export function trialServer({ host, httpsPort = 443 }) {
  const rpId = host;
  const origin = httpsPort === 443 ? `https://${host}` : `https://${host}:${httpsPort}`;
  const credentials = new Map(); // credentialId -> { credentialId, spki, name, at }
  const challenges = new Map(); // challenge -> { kind, expires }
  const page = fs.readFileSync(path.join(HERE, 'passkey-trial.html'), 'utf8');
  let users = 0;

  const issue = (kind, name) => {
    const now = Date.now();
    for (const [c, v] of challenges) if (v.expires < now) challenges.delete(c);
    const c = newChallenge();
    challenges.set(c, { kind, name, expires: now + CHALLENGE_MS });
    return c;
  };
  // A challenge counts once, for the step it was issued for, and only while fresh.
  const take = (c, kind) => {
    const v = typeof c === 'string' ? challenges.get(c) : null;
    if (v) challenges.delete(c);
    return v && v.kind === kind && v.expires >= Date.now() ? v : null;
  };
  const stale = 'That request is too old or was already used. Tap the button again.';

  const routes = {
    'GET /health': () => ({ trial: 'passkey', rpId, origin, passkeys: credentials.size }),
    'POST /api/register/start': () => {
      users += 1;
      const name = `Atelier passkey trial ${users}`;
      return {
        challenge: issue('create', name), rpId,
        user: { id: Buffer.from(`trial-${Date.now()}-${users}`).toString('base64url'), name },
      };
    },
    'POST /api/register/finish': body => {
      const issued = take(body?.challenge, 'create');
      if (!issued) return { ok: false, reason: stale };
      const r = verifyRegistration({ credential: body.credential, rpId, origin, challenge: body.challenge });
      if (!r.ok) return r;
      const { name } = issued;
      credentials.set(r.credentialId, { credentialId: r.credentialId, spki: r.spki, name, at: new Date().toISOString() });
      return { ok: true, name, passkeys: credentials.size };
    },
    'POST /api/signin/start': () => ({ challenge: issue('get'), rpId, passkeys: credentials.size }),
    'POST /api/signin/finish': body => {
      if (!take(body?.challenge, 'get')) return { ok: false, reason: stale };
      const id = body?.credential?.rawId ?? body?.credential?.id;
      const stored = credentials.get(id);
      if (!stored) {
        return { ok: false, reason: credentials.size
          ? 'The phone used a passkey this trial did not register (perhaps one from an earlier run). Tap Register first, then Sign in with that one.'
          : 'No passkey is registered in this run yet. Tap Register first.' };
      }
      const r = verifyAssertion({ credential: body.credential, stored, rpId, origin, challenge: body.challenge });
      return r.ok ? { ok: true, name: stored.name, flags: r.flags } : r;
    },
  };

  const send = (res, status, type, data) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(data);
  };
  const json = (res, status, obj) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(obj));

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', page);
    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') {
      return send(res, 200, 'application/manifest+json', JSON.stringify({
        name: 'Passkey trial', short_name: 'Passkey trial', start_url: '/', display: 'standalone',
        background_color: '#0f1115', theme_color: '#0f1115',
      }));
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return json(res, 404, { ok: false, reason: 'There is nothing at this address. Open the trial page itself.' });
    if (req.method === 'GET') return json(res, 200, route());
    let size = 0; const parts = [];
    req.on('data', d => { size += d.length; if (size <= MAX_BODY) parts.push(d); });
    req.on('end', () => {
      if (size > MAX_BODY) return json(res, 413, { ok: false, reason: 'The phone sent far more than a passkey reply. Try again.' });
      let body = {};
      if (size) { try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { body = null; } }
      if (!body || typeof body !== 'object') return json(res, 400, { ok: false, reason: 'The phone sent a reply that could not be read. Try again.' });
      const out = route(body);
      json(res, out.ok === false ? 400 : 200, out);
    });
  });
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const host = arg('host');
  const port = Number(arg('port', 4790));
  const httpsPort = Number(arg('https-port', port));
  if (!host || !/^[a-z0-9.-]+$/i.test(host)) {
    console.error('Give the PC\'s tailscale name: --host <pc>.<tailnet>.ts.net (passkey-trial.ps1 does this for you).');
    process.exit(2);
  }
  const server = trialServer({ host, httpsPort });
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use on this PC. Pick another with -Port.` : `The trial server stopped: ${e.message}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`passkey trial listening on 127.0.0.1:${port} for https://${host}${httpsPort === 443 ? '' : `:${httpsPort}`}`);
  });
}
