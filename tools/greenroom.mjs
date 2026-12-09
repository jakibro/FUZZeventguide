/* FUZZ Greenroom: the permanent archive of NZ live music. Keeps every gig the scans have ever seen, even after it has been played.
   Facts only (who, where, when, genre, source) plus the address of the poster image and the source page (links, not copies). No bios or copied text.
   data/greenroom/gigs.json  = { "<src><id>": { d: date, v: venue, c: city, a: act, w: with, k: kind, g: genre, s: source, p: poster link, u: source page link, f: first seen, l: last seen } }
   data/greenroom/acts.json  = { "<act key>": { n: name, al: [other spellings], f: first gig, l: last gig, gigs: n, v: [venues], c: [cities], g: [genres] } }
   Usage: node tools/greenroom.mjs            (adds what is in guides/ now)
          node tools/greenroom.mjs --backfill (also replays the git history of guides/) */
import fs from 'node:fs'; import { execSync } from 'node:child_process';
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const key = (a) => String(a || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
const CITIES = [['Wellington', -41.29, 174.78], ['Auckland', -36.85, 174.76], ['Christchurch', -43.53, 172.64], ['Dunedin', -45.87, 170.5], ['Hamilton', -37.79, 175.28], ['Tauranga', -37.69, 176.17], ['Napier', -39.49, 176.91], ['Palmerston North', -40.35, 175.61], ['Nelson', -41.27, 173.28], ['Queenstown', -45.03, 168.66], ['Rotorua', -38.14, 176.25], ['New Plymouth', -39.06, 174.08], ['Whanganui', -39.93, 175.05], ['Invercargill', -46.41, 168.35], ['Whangarei', -35.73, 174.32], ['Gisborne', -38.66, 178.02]];
const cityOf = (la, lo) => { if (la == null || lo == null) return ''; let best = '', bd = 1e9; for (const [n, a, b] of CITIES) { const d = Math.hypot((la - a) * 111, (lo - b) * 89); if (d < bd) { bd = d; best = n; } } return bd < 45 ? best : ''; };
const today = new Date().toISOString().slice(0, 10);
const gigs = read('data/greenroom/gigs.json', {});
function ingest(text, seenOn) {
  let g; try { g = JSON.parse(text.slice(text.indexOf('.concat(') + 8, text.lastIndexOf(')')))[0]; } catch (e) { return 0; }
  let n = 0; const src = /eventfinda/i.test(g.src || '') ? 'e' : 'u';
  for (const x of g.gigs || []) {
    if (!x.id || !x.date || !x.act) continue; const k = src + x.id, v = (g.venues || {})[x.venue] || {};
    const r = gigs[k] || (gigs[k] = { f: seenOn });
    r.d = x.date; r.v = v.name || r.v || ''; r.c = cityOf(v.lat, v.lon) || r.c || ''; r.a = x.act; r.w = x.with || ''; r.k = x.kind || 'band'; if (x.genre || !r.g) r.g = x.genre || r.g || ''; r.s = src === 'e' ? 'Eventfinda' : 'UnderTheRadar';
    { const p = x.poster || x.img || ''; if (/^https:/.test(p)) r.p = p; const u = x.url || x.utr || ''; if (/^https:/.test(u)) r.u = u; }
    if (!r.l || r.l < seenOn) r.l = seenOn; if (r.f > seenOn) r.f = seenOn; n++;
  } return n;
}
if (process.argv.includes('--backfill')) {
  for (const f of ['guides/auto.js', 'guides/eventfinda.js']) {
    let commits = []; try { commits = execSync(`git log --reverse --format=%H%x09%cd --date=short -- ${f}`, { maxBuffer: 1e8 }).toString().trim().split('\n').map((l) => l.split('\t')); } catch (e) {}
    for (const [h, d] of commits) { try { ingest(execSync(`git show ${h}:${f}`, { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] }).toString(), d); } catch (e) {} }
  }
}
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { ingest(fs.readFileSync(f, 'utf8'), today); } catch (e) {} }
const acts = {};
for (const r of Object.values(gigs)) {
  if (r.k === 'festival' || r.k === 'other') continue;
  const k = key(r.a); if (!k) continue; const a = acts[k] || (acts[k] = { n: r.a, al: [], f: r.d, l: r.d, gigs: 0, v: [], c: [], g: [] });
  if (r.a !== a.n && !a.al.includes(r.a)) a.al.push(r.a); a.gigs++; if (r.d < a.f) a.f = r.d; if (r.d > a.l) a.l = r.d;
  if (r.v && !a.v.includes(r.v)) a.v.push(r.v); if (r.c && !a.c.includes(r.c)) a.c.push(r.c); for (const g of String(r.g || '').split(/\s*[·\/,]\s*/).filter(Boolean)) if (!a.g.includes(g) && a.g.length < 6) a.g.push(g);
}
fs.mkdirSync('data/greenroom', { recursive: true });
fs.writeFileSync('data/greenroom/gigs.json', JSON.stringify(gigs)); fs.writeFileSync('data/greenroom/acts.json', JSON.stringify(acts));
const V = new Set(Object.values(gigs).map((r) => r.v).filter(Boolean));
console.log('Greenroom:', Object.keys(gigs).length, 'gigs,', Object.keys(acts).length, 'acts,', V.size, 'venues on record');
