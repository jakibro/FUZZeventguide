/* "Nadia Reid and Mimi Gilbert": one band, or two? Instead of guessing from the word "and", ask real music databases.
   1. the whole name is a real artist (Apple Music, then MusicBrainz) -> one band, leave it.
   2. otherwise every part is a real artist -> two bands: first is the act, the rest go in "w/".
   Anything else is left alone. Writes data/bill-fixes.json and guides/billfixes.js (window.FUZZ_BILLFIX, read by the app). */
import fs from 'node:fs';
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const MAX = +process.env.BILL_MAX || 120;
const cache = readJSON('data/bill-cache.json', {}); /* name -> { yes: bool, at } */
const EVENTY = /\b(xmas|christmas|party|night|session|carols?|celebrate|album|tour|presents|pre[- ]?release|swap|market|evening|festival|birthday|brews|tunes|club|show|sale|special)\b/i;
const over = readJSON('tools/act-overrides.json', {});

const cands = new Set();
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) {
  if (x.kind === 'festival' || x.with || (x.date && x.date < today) || over[x.act]) continue;
  if (/\s(and|&)\s/i.test(x.act) && !EVENTY.test(x.act)) cands.add(x.act); } } catch (e) {} }
console.log('names with "and" / "&" to check:', cands.size);

let calls = 0;
async function appleHas(name) { /* exact artist name in Apple Music */
  const r = await fetch('https://itunes.apple.com/search?media=music&entity=musicArtist&limit=25&country=NZ&term=' + encodeURIComponent(name), { headers: { 'User-Agent': UA } });
  if (r.status === 403 || r.status === 429) throw new Error('Apple said slow down');
  if (!r.ok) return undefined;
  return ((await r.json()).results || []).some((x) => pnorm(x.artistName) === pnorm(name));
}
let mbTry = 0;
async function mbHas(name) { /* MusicBrainz, free, one request a second */
  const r = await fetch('https://musicbrainz.org/ws/2/artist/?fmt=json&limit=10&query=' + encodeURIComponent('artist:"' + name.replace(/"/g, '') + '"'), { headers: { 'User-Agent': UA } });
  if (r.status === 503 || r.status === 429) { if (!mbTry) { await sleep(30000); mbTry = 1; try { return await mbHas(name); } finally { mbTry = 0; } } throw new Error('MusicBrainz said slow down'); }
  if (!r.ok) return undefined;
  return ((await r.json()).artists || []).some((x) => x.score >= 90 && (pnorm(x.name) === pnorm(name) || (x['sort-name'] && pnorm(x['sort-name']) === pnorm(name))));
}
async function isArtist(name) {
  const k = pnorm(name), c = cache[k]; if (c && Date.now() - c.at < 60 * 864e5) return c.yes;
  calls++; let yes = await appleHas(name); await sleep(3300);
  if (yes === false) { yes = await mbHas(name); await sleep(1100); }
  if (yes === undefined) return undefined;
  cache[k] = { yes, at: Date.now() }; return yes;
}
const fixes = readJSON('data/bill-fixes.json', {});
let checked = 0;
try {
  for (const act of cands) {
    if (fixes[act] !== undefined || checked >= MAX) continue; checked++;
    const parts = act.split(/\s+(?:and|&)\s+/i).map((x) => x.trim()).filter(Boolean);
    if (parts.length !== 2 || parts.some((p) => p.split(/\s+/).length > 4 || p.length < 2)) { fixes[act] = null; continue; }
    const whole = await isArtist(act); if (whole === undefined) continue;
    if (whole) { fixes[act] = null; continue; }
    const a = await isArtist(parts[0]), b = a ? await isArtist(parts[1]) : false;
    if (a === undefined || b === undefined) continue;
    fixes[act] = a && b ? { a: parts[0], w: 'w/ ' + parts[1] } : null;
    if (a && b) console.log('two bands:', act, '=>', parts[0], '|', parts[1]);
  }
} catch (e) { console.log('stopping:', e.message); }
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/bill-cache.json', JSON.stringify(cache)); fs.writeFileSync('data/bill-fixes.json', JSON.stringify(fixes));
const out = {}; for (const [k, v] of Object.entries(fixes)) if (v) out[k.trim().toLowerCase()] = v;
fs.writeFileSync('guides/billfixes.js', '/* Written by tools/resolvebill.mjs: names confirmed as two bands by Apple Music / MusicBrainz. */\nwindow.FUZZ_BILLFIX = Object.assign(window.FUZZ_BILLFIX || {}, ' + JSON.stringify(out) + ');\n');
console.log('bill check: looked at', checked, 'split into two bands:', Object.keys(out).length);
