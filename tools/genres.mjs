/* Genres for every act, added on top of whatever the gig listing says. Apple Music comes first, Spotify only fills in extra (so Spotify can be switched off later). Sources (exact artist-name match only, never a guess):
   1. Apple Music / iTunes Search (primaryGenreName), free, same polite pace as the previews job.
   2. Spotify artist genres, only when SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET are set (prototype only: Spotify bans commercial use).
   Output: guides/genres.js (window.__FUZZ_GENRE = { "act lowercase": "Rock · Indie" }) and data/genre-cache.json. */
import fs from 'node:fs';
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const MAX = +process.env.GENRE_MAX || 400, HIT_DAYS = 90, MISS_DAYS = 21;
const cache = readJSON('data/genre-cache.json', {});
const BF = readJSON('data/bill-fixes.json', {});
const acts = new Map(); /* lowercase act -> soonest date */
const GENERIC = /^(live music|live show|dj|djs|dj night|dj set|club night|gig|music|band|bands|live)$/i;
const add = (name, date) => { if (BF[name] && BF[name].a) name = BF[name].a; const k = String(name || '').trim().toLowerCase(); if (k.length < 2 || k.length > 80 || /^(tba|tbc)$/.test(k)) return; const d = date || '9999'; if (!acts.has(k) || acts.get(k) > d) acts.set(k, d); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) {
  try { const s = fs.readFileSync(f, 'utf8'); for (const gd of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')'))))
    for (const g of gd.gigs || []) if (g.kind !== 'festival' && g.kind !== 'other' && (!g.date || g.date >= today)) add(g.act, g.date); } catch (e) { /* missing file */ }
}
console.log('acts:', acts.size);

const MAP = { 'singer/songwriter': 'Singer-songwriter', 'hip-hop/rap': 'Hip hop', 'r&b/soul': 'Soul/Funk', 'alternative': 'Alternative', 'electronic': 'Electronic', 'dance': 'Electronic · Dance', 'country': 'Country/Folk', 'folk': 'Country/Folk', 'metal': 'Metal', 'reggae': 'Reggae/Dub', 'punk': 'Punk/Hardcore', 'indie rock': 'Alternative · Indie', 'indie pop': 'Pop · Indie', 'k-pop': 'Pop', 'christian & gospel': 'Gospel', 'children\'s music': '', 'soundtrack': '', 'holiday': '' };
const tidy = (g) => { const k = String(g || '').trim().toLowerCase(); if (!k) return ''; if (k in MAP) return MAP[k]; return k.replace(/\b\w/g, (c) => c.toUpperCase()); };

let LINK = {};
async function itunes(act) {
  const r = await fetch('https://itunes.apple.com/search?media=music&entity=musicArtist&attribute=artistTerm&limit=10&country=NZ&term=' + encodeURIComponent(act), { headers: { 'User-Agent': UA } });
  if (r.status === 403 || r.status === 429) throw new Error('Apple said slow down (HTTP ' + r.status + ')');
  if (!r.ok) return undefined;
  const m = ((await r.json()).results || []).find((x) => pnorm(x.artistName) === pnorm(act) && x.primaryGenreName);
  if (m && m.artistLinkUrl) LINK.apple = String(m.artistLinkUrl).replace(/\?uo=\d+$/, '');
  return m ? tidy(m.primaryGenreName) : null;
}
let tok = null, tokAt = 0, spotifyOff = false;
async function spToken() {
  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) return null;
  if (tok && Date.now() - tokAt < 3000e3) return tok;
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(process.env.SPOTIFY_CLIENT_ID + ':' + process.env.SPOTIFY_CLIENT_SECRET).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
  if (!r.ok) return null; tok = (await r.json()).access_token; tokAt = Date.now(); return tok;
}
async function spotify(act) {
  if (spotifyOff) return undefined; /* undefined = not asked */
  const t = await spToken(); if (!t) return undefined;
  const r = await fetch('https://api.spotify.com/v1/search?type=artist&limit=10&q=' + encodeURIComponent('artist:"' + act + '"'), { headers: { Authorization: 'Bearer ' + t } });
  if (r.status === 429) { spotifyOff = true; console.log('Spotify said slow down: carrying on with Apple Music genres only for this run'); return undefined; }
  if (!r.ok) return null;
  const hits = ((await r.json()).artists || {}).items || []; const ex = hits.filter((x) => pnorm(x.name) === pnorm(act));
  if (ex.length !== 1) return null; /* two artists with that exact name: do not guess */
  if (ex[0].external_urls && ex[0].external_urls.spotify) LINK.spotify = ex[0].external_urls.spotify;
  return (ex[0].genres || []).slice(0, 2).map(tidy).filter(Boolean);
}
async function find(act) { /* { a: Apple genre, s: [Spotify genres] } or null */
  LINK = {};
  const a = await itunes(act); if (a === undefined) return undefined;
  await sleep(3300);
  const spr = await spotify(act).catch(() => undefined), sp = spr || [];
  return a || sp.length || spr === undefined ? { a: a || '', s: sp, sp: spr === undefined ? 0 : 1, al: LINK.apple || '', sl: LINK.spotify || '' } : null;
}
const combine = (c) => [...new Set([c.a, ...(c.s || [])].filter(Boolean).flatMap((g) => g.split(' \u00b7 ')))].slice(0, 4).join(' \u00b7 ');

const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => {
  const c = cache[pnorm(k)]; if (!c) return true; if (c.a && c.al === undefined) return true; const age = (Date.now() - c.at) / 864e5; if (process.env.SPOTIFY_CLIENT_ID && c.sp !== 1 && age > 0.5) return true; return age > (c.a || (c.s && c.s.length) ? HIT_DAYS : MISS_DAYS);
});
console.log('to look up this run:', Math.min(due.length, MAX), 'of', due.length, 'due');
function writeAll() {
  fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
  fs.writeFileSync('data/genre-cache.json', JSON.stringify(cache));
  const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; const g = c && combine(c); if (g) out[k] = g; }
  fs.writeFileSync('guides/genres.js', '/* Written by tools/genres.mjs. Genres from Apple Music (and Spotify in the prototype), exact artist name only. */\nwindow.__FUZZ_GENRE = Object.assign(window.__FUZZ_GENRE || {}, ' + JSON.stringify(out) + ');\n');
  const lk = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && (c.al || c.sl)) lk[k.toLowerCase()] = { apple: c.al || undefined, spotify: c.sl || undefined }; }
  fs.writeFileSync('guides/artistlinks.js', '/* Written by tools/genres.mjs. Apple Music / Spotify artist pages, exact name match only. */\nwindow.__FUZZ_ALINK = Object.assign(window.__FUZZ_ALINK || {}, ' + JSON.stringify(lk) + ');\n');
  return Object.keys(out).length;
}
const T0 = Date.now(), BUDGET = (+process.env.GENRE_MINUTES || 60) * 60e3;
let n = 0, hit = 0;
for (const k of due) {
  if (n >= MAX || Date.now() - T0 > BUDGET) break; n++; await sleep(3300);
  try { const g = await find(k); if (g === undefined) continue; cache[pnorm(k)] = { ...(g || {}), at: Date.now() }; if (g) hit++; }
  catch (e) { console.log('stopping:', e.message); break; }
  if (n % 50 === 0) writeAll();
}
console.log('genres: looked up', n, 'new', hit, 'acts with a genre', writeAll(), 'of', acts.size);
