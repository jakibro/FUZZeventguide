/* Spotify artist photos, exact artist-name match only. Needs GitHub secrets SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET (Spotify developer app; needs Premium).
   If a name matches more than one Spotify artist exactly it is skipped, so the wrong band never shows. Writes guides/spotifyimages.js (window.FUZZ_SPIMG) and data/spotify-cache.json. */
import fs from 'node:fs';
const ID = process.env.SPOTIFY_CLIENT_ID, SECRET = process.env.SPOTIFY_CLIENT_SECRET;
if (!ID || !SECRET) { console.log('Spotify: no credentials set, skipping'); process.exit(0); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const MAX_NEW = +process.env.SP_MAX || 400, HIT_DAYS = 45, MISS_DAYS = 21;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/spotify-cache.json', {});
const BF = (() => { try { return JSON.parse(fs.readFileSync('data/bill-fixes.json', 'utf8')); } catch (e) { return {}; } })(); /* names confirmed as two bands */
const acts = new Map(); const add = (n, d) => { if (BF[n] && BF[n].a) n = BF[n].a; const k = String(n || '').trim().toLowerCase(); if (k.length < 2 || k.length > 80 || /^(tba|tbc|to be announced)$/.test(k)) return; if (!acts.has(k) || acts.get(k) > (d || '9999')) acts.set(k, d || '9999'); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) if (x.kind !== 'festival' && (!x.date || x.date >= today)) add(x.act, x.date); } catch (e) {} }
for (const a of readJSON('tools/app-acts.json', [])) add(a, '9998');

let token = '', tokenAt = 0;
async function getToken() {
  if (token && Date.now() - tokenAt < 50 * 60e3) return token;
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(ID + ':' + SECRET).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
  if (!r.ok) throw new Error('Spotify refused the login (HTTP ' + r.status + '). Check the Client ID and Secret secrets.');
  token = (await r.json()).access_token; tokenAt = Date.now(); return token;
}
async function lookup(name) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch('https://api.spotify.com/v1/search?type=artist&limit=10&q=' + encodeURIComponent('artist:"' + name + '"'), { headers: { Authorization: 'Bearer ' + await getToken() } });
    if (r.status === 429) { const w = +r.headers.get('retry-after') || 30; if (w > 120) throw new Error('Spotify rate limit, try later'); await sleep(w * 1000 + 500); continue; }
    if (r.status === 403) throw new Error('Spotify refused the request (HTTP 403). The app may need Premium or extended access.');
    if (!r.ok) return undefined;
    const hits = ((await r.json()).artists || {}).items.filter((a) => pnorm(a.name) === pnorm(name));
    if (hits.length !== 1) return hits.length ? { ambiguous: true } : null; /* none: no photo. several: skip, never guess */
    const a = hits[0], im = (a.images || []).sort((x, y) => (y.width || 0) - (x.width || 0))[0];
    return im ? { i: (a.images.find((x) => x.width >= 300 && x.width <= 700) || im).url, u: a.external_urls && a.external_urls.spotify, n: a.name } : null;
  }
  return undefined;
}
const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => { const c = cache[pnorm(k)]; if (!c) return true; return (Date.now() - c.at) / 864e5 > (c.r && c.r.i ? HIT_DAYS : MISS_DAYS); });
console.log('acts known', acts.size, 'to look up', Math.min(due.length, MAX_NEW), 'of', due.length);
let n = 0, hits = 0;
for (const k of due) {
  if (n >= MAX_NEW) break; n++; await sleep(400);
  try { const r = await lookup(k); if (r === undefined) continue; cache[pnorm(k)] = { r, at: Date.now() }; if (r && r.i) hits++; }
  catch (e) { console.log('stopping:', e.message); if (/login/.test(e.message)) process.exitCode = 1; break; }
  if (n % 50 === 0) fs.writeFileSync('data/spotify-cache.json', JSON.stringify(cache));
}
fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('data/spotify-cache.json', JSON.stringify(cache));
const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.r && c.r.i) out[k] = c.r; }
fs.writeFileSync('guides/spotifyimages.js', '/* Written by tools/spotifyimages.mjs. Artist photos: Spotify. */\nwindow.FUZZ_SPIMG = Object.assign(window.FUZZ_SPIMG || {}, ' + JSON.stringify(out) + ');\n');
console.log('spotify: looked up', n, 'new photos', hits, 'acts with a photo', Object.keys(out).length, 'of', acts.size);
