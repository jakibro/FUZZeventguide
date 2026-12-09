/* Apple Music 30-second previews for every act we know. Official iTunes Search service, exact artist-name match only.
   Own job, own output: guides/previews.js (window.__FUZZ_PREV, read by the app at start) and data/preview-cache.json.
   Polite: one lookup every 3.3 s (Apple allows about 20 a minute), stops at once if Apple says slow down. */
import fs from 'node:fs';

const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const MAX_NEW = +process.env.PV_MAX || 600, GAP = 3300, HIT_DAYS = 30, MISS_DAYS = 21;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/preview-cache.json', {});

/* every act: upcoming scanned gigs (soonest first), then the hand-entered ones */
const BF = (() => { try { return JSON.parse(fs.readFileSync('data/bill-fixes.json', 'utf8')); } catch (e) { return {}; } })(); /* names confirmed as two bands */
const acts = new Map(); /* lowercase act -> soonest date */
const add = (name, date) => { if (BF[name] && BF[name].a) name = BF[name].a; const k = String(name || '').trim().toLowerCase(); if (k.length < 2 || /^(tba|tbc|to be announced)$/.test(k) || k.length > 80) return; const d = date || '9999'; if (!acts.has(k) || acts.get(k) > d) acts.set(k, d); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) {
  try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')'))))
    for (const x of g.gigs || []) if (x.kind !== 'festival' && (!x.date || x.date >= today)) add(x.act, x.date); } catch (e) { /* missing file */ }
}
for (const a of readJSON('tools/app-acts.json', [])) add(a, '9998');
console.log('acts known:', acts.size);

/* names worth trying for one gig title: the title itself, then the band-looking pieces of it */
function candidates(act) {
  const out = [act]; const add = (x) => { x = String(x || '').replace(/^["'\s]+|["'\s]+$/g, '').trim(); if (x.length > 1 && !out.some((o) => pnorm(o) === pnorm(x))) out.push(x); };
  const base = act.replace(/\(.*?\)/g, ' ').replace(/\b(album release|single launch|farewell|reunion)\b.*$/i, '').replace(/\b(new year'?s? eve|nye|xmas|christmas)\b.*$/i, '').replace(/\b(live )?(at|@|in)\s+(the\s+)?[A-Z].*$/, '').replace(/\b(presents|tour|20\d\d|trio|quartet|duo|band|live)\b.*$/i, '');
  add(base);
  for (const part of act.split(/\s*(?:,|&|\band\b|\bwith\b|\bw\/|\+|\bfeat\.?|\bft\.?|\bplus\b)\s*/i)) if (part.length > 2) { add(part); add(part.replace(/\s+(at|@)\s+.*$/i, '')); }
  return out.slice(0, 4);
}
async function lookup1(act) {
  const r = await fetch('https://itunes.apple.com/search?media=music&entity=song&attribute=artistTerm&limit=25&country=NZ&term=' + encodeURIComponent(act), { headers: { 'User-Agent': UA } });
  if (r.status === 403 || r.status === 429) throw new Error('Apple said slow down (HTTP ' + r.status + ')');
  if (!r.ok) return undefined;
  const j = await r.json(); const m = (j.results || []).find((x) => pnorm(x.artistName) === pnorm(act) && x.previewUrl);
  return m ? { u: m.previewUrl, t: m.trackName, l: m.trackViewUrl, a: m.artistName } : null;
}

async function lookup(act) { /* try each candidate name; exact artist match only */
  for (const c of candidates(act)) { const r = await lookup1(c); if (r === undefined) return undefined; if (r) return r; if (c !== act) await sleep(GAP); }
  return null;
}

const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => {
  const c = cache[pnorm(k)]; if (!c) return true; if (!c.r && c.v !== 2) return true; const age = (Date.now() - c.at) / 864e5; return age > (c.r ? HIT_DAYS : MISS_DAYS);
});
console.log('to look up this run:', Math.min(due.length, MAX_NEW), 'of', due.length, 'due');
let n = 0, hits = 0;
for (const k of due) {
  if (n >= MAX_NEW) break; n++; await sleep(GAP);
  try { const r = await lookup(k); if (r === undefined) continue; cache[pnorm(k)] = { r, at: Date.now(), v: 2 }; if (r) hits++; }
  catch (e) { console.log('stopping:', e.message); break; }
  if (n % 50 === 0) writeAll(); /* keep progress, and publish what we have so far, if the run is cut off */
}
let nOut = 0;
function writeAll() {
fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('data/preview-cache.json', JSON.stringify(cache));
const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.r) out[k] = [c.r, 1]; }
  nOut = Object.keys(out).length;
fs.writeFileSync('guides/previews.js', '/* Written by tools/previews.mjs. Previews: Apple Music (iTunes Search). */\nwindow.__FUZZ_PREV = Object.assign(window.__FUZZ_PREV || {}, ' + JSON.stringify(out) + ');\n');
}
writeAll();
console.log('previews: looked up', n, 'new hits', hits, 'acts with a preview', nOut, 'of', acts.size);
