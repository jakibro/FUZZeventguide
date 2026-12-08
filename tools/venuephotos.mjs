/* Venue photos for the cards. Order: Google Places photo (the same photos Google Maps shows), then the venue's own website (og:image).
   Needs env GOOGLE_PLACES_KEY (Places API (New) enabled on a Google Cloud project). Without it only the website step can run, and only for venues whose site we already know.
   Writes guides/venuephotos.js = window.FUZZ_VPHOTO { normalisedVenueName: url } and caches in data/vphoto-cache.json. Never scrapes Google pages. */
import fs from 'node:fs';

const KEY = process.env.GOOGLE_PLACES_KEY, UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const norm = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const cache = readJSON('data/vphoto-cache.json', {});
const MAX_NEW = +process.env.VP_MAX || 250, RETRY_DAYS = 14;

/* every venue we know: guides written by the scans, plus known-venues and the app's own list (tools/app-venues.json, if present) */
const venues = new Map();
const add = (name, lat, lon, street, approx) => { if (!name) return; const k = norm(name); if (!k || venues.has(k)) return; venues.set(k, { name, lat, lon, street: street || '', approx }); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js', 'guides/current.js']) {
  try { const s = fs.readFileSync(f, 'utf8'); for (const m of s.matchAll(/\.concat\((\[[\s\S]*\])\);?\s*$/g)) for (const g of JSON.parse(m[1])) for (const v of Object.values(g.venues || {})) add(v.name, v.lat, v.lon, v.street); } catch (e) { /* file may not exist */ }
}
for (const v of Object.values(readJSON('tools/known-venues.json', {}))) add(v.name, v.lat, v.lon, v.street);
for (const v of readJSON('tools/app-venues.json', [])) add(v.name, v.lat, v.lon, v.street, true);
console.log('venues known:', venues.size);

async function places(v) {
  const body = { textQuery: `${v.name} ${v.street || ''} New Zealand`.trim(), maxResultCount: 1 };
  if (v.lat != null) body.locationBias = { circle: { center: { latitude: v.lat, longitude: v.lon }, radius: v.approx ? 7000 : 1500 } };
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'places.displayName,places.photos,places.websiteUri,places.location' }, body: JSON.stringify(body) });
  if (r.status === 403 || r.status === 400) throw new Error('Google refused the key or request (HTTP ' + r.status + '): ' + (await r.text()).slice(0, 200));
  if (!r.ok) return null;
  const p = ((await r.json()).places || [])[0]; if (!p) return null;
  /* the match has to be the same name, else we would show the wrong building */
  const dn = norm(p.displayName && p.displayName.text); const vn = norm(v.name);
  if (!(dn.includes(vn) || vn.includes(dn))) return { web: '', img: '', mismatch: dn };
  let img = '';
  if (p.photos && p.photos[0]) {
    const pr = await fetch(`https://places.googleapis.com/v1/${p.photos[0].name}/media?maxWidthPx=900&skipHttpRedirect=true&key=${KEY}`);
    if (pr.ok) { const j = await pr.json(); if (/^https:/.test(j.photoUri || '')) img = j.photoUri; }
  }
  return { img, web: p.websiteUri || '' };
}
async function og(u) {
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
    const r = await fetch(u, { headers: { 'User-Agent': UA }, signal: ac.signal, redirect: 'follow' }); clearTimeout(t);
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return '';
    const h = (await r.text()).slice(0, 200000);
    const m = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(h) || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(h);
    if (!m) return ''; const abs = new URL(m[1], r.url).href; return /^https:/.test(abs) ? abs : '';
  } catch (e) { return ''; }
}
async function robotsOK(u) {
  try { const o = new URL(u); const r = await fetch(o.origin + '/robots.txt', { headers: { 'User-Agent': UA } }); if (!r.ok) return true; const t = await r.text(); const blocks = t.split(/\n(?=user-agent:)/i); const mine = blocks.find((b) => /user-agent:\s*\*/i.test(b)); return !(mine && /^\s*disallow:\s*\/\s*$/im.test(mine)); } catch (e) { return true; }
}

let fresh = 0, fromPlaces = 0, fromWeb = 0;
for (const [k, v] of venues) {
  const c = cache[k]; if (c && (c.img || Date.now() - c.at < RETRY_DAYS * 864e5)) continue;
  if (!KEY && !(c && c.web)) continue;
  if (fresh >= MAX_NEW) break; fresh++;
  const rec = { at: Date.now(), img: '', web: c && c.web || '' };
  try {
    if (KEY) { await sleep(150); const p = await places(v); if (p) { rec.web = p.web || rec.web; if (p.img) { rec.img = p.img; rec.src = 'google'; fromPlaces++; } } }
    if (!rec.img && rec.web && await robotsOK(rec.web)) { await sleep(500); const o = await og(rec.web); if (o) { rec.img = o; rec.src = 'website'; fromWeb++; } }
  } catch (e) { console.log('stopping:', e.message); if (/refused/.test(e.message)) { process.exitCode = 1; break; } }
  cache[k] = rec;
}
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/vphoto-cache.json', JSON.stringify(cache));
const out = {}; for (const [k, c] of Object.entries(cache)) if (c.img) out[k] = c.img;
fs.writeFileSync('guides/venuephotos.js', '/* Written by tools/venuephotos.mjs. Photos: Google Places (attribution: Google Maps) and venues\' own websites. */\nwindow.FUZZ_VPHOTO = Object.assign(window.FUZZ_VPHOTO || {}, ' + JSON.stringify(out) + ');\n');
console.log('venue photos: looked up', fresh, '(google', fromPlaces + ', website', fromWeb + ') total with a photo', Object.keys(out).length, 'of', venues.size, KEY ? '' : '(no GOOGLE_PLACES_KEY set: websites only)');
