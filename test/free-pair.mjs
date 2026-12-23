// Ports for tests that start a real dashboard. serve() needs a pair: p for the dashboard and p + 1 for agent pages.
// Tests used to take p from listen(0), which hands out ports from the range every other listen(0) and outgoing
// connection uses, so a test running beside this one could take p or p + 1 before serve() bound it. View links then
// came out null, the start never answered, or another test's server answered (unused-devices got 404 instead of 401
// on 23 Dec 2026). So: a random even p from 20000 to 29998, below that range, with both ports checked free.
import crypto from 'node:crypto';
import net from 'node:net';

const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });

export async function freePair() {
  for (;;) {
    const p = 20000 + 2 * crypto.randomInt(5000);
    if (await portFree(p) && await portFree(p + 1)) return p;
  }
}

// Wait for serve()'s server. Call it in the same turn as serve(): a port taken after the check above arrives as an
// 'error' event, and a wait for 'listening' alone would then never end.
export const started = server => new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  const failed = e => reject(new Error(`The test dashboard couldn't start: ${e.message}. Run the test again; if it repeats, see what holds that port.`));
  server.once('error', failed).once('listening', () => { server.off('error', failed); resolve(); });
});
