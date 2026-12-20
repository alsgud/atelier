// Sends the owner's note to a project's lead, the same path as the dashboard's Messages tab
// (asks.note). Exists so a lead can draft a note for another team and the owner sends it with one
// approval in the Inbox, instead of retyping it. Run only through the owner's approved --run.
// Usage: node atelier/scripts/owner-note.mjs <alias> <file with the note text>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [alias, file] = process.argv.slice(2);
if (!alias || !file) { console.error('usage: owner-note.mjs <alias> <note file>'); process.exit(2); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
process.env.ATELIER_NO_TICK = '1';
const asks = await import(pathToFileURL(path.join(root, 'lib', 'asks.mjs')).href);
const text = fs.readFileSync(path.resolve(file), 'utf8');
const a = asks.note(alias, text);
console.log(`sent ${a.id} to the ${alias} lead: ${a.title}`);
