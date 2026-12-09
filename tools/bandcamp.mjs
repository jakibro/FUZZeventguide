/* Bandcamp links for acts. Bandcamp has no public API and its robots.txt disallows /search, so we do NOT crawl Bandcamp.
   Instead: MusicBrainz (open database, CC0) lists many artists' official Bandcamp pages. Rules:
   - the artist's name must match the act EXACTLY (ignoring case, "the", punctuation);
   - only one such artist, or exactly one of them in New Zealand; otherwise we skip (never guess a same-name band);
   - the Bandcamp link must be one MusicBrainz lists for that artist.
   Output: guides/bandcamp.js (window.__FUZZ_BC = { "act lowercase": "https://x.bandcamp.com" }), data/bandcamp-cache.json.
   Polite: one request a second, stops if MusicBrainz says slow down. */
import fs from 'node:fs';
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const MAX = +process.env.BC_MAX || 500, HIT_DAYS = 60, MISS_DAYS = 30;
const cache = readJSON('data/bandcamp-cache.json', {});
const BF = readJSON('data/bill-fixes.json', {});
const acts = new Map();
const add = (name, date) => { if (BF[name] && BF[name].a) name = BF[name].a; const k = String(name || '').trim().toLowerCase(); if (k.length < 2 || /^(tba|tbc|to be announced)$/.test(k) || k.length > 80) return; const d = date || '9999'; if (!acts.has(k) || acts.get(k) > d) acts.set(k, d); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) {
  try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')'))))
    if (g.kind !== 'festival' && (!g.date || g.date >= today)) add(g.act, g.date); } catch (e) { /* missing file */ }
}
for (const a of readJSON('tools/app-acts.json', [])) add(a, '9998');
console.log('acts known:', acts.size);

async function mb(path) {
  for (let tries = 0; tries < 4; tries++) {
    const r = await fetch('https://musicbrainz.org/ws/2/' + path, { headers: { 'User-Agent': UA } });
    if (r.status === 503 || r.status === 429) { await sleep(20000 * (tries + 1)); continue; } /* shared runner addresses get throttled: wait and try again */
    if (!r.ok) return undefined;
    return r.json();
  }
  throw new Error('MusicBrainz kept saying slow down');
}
const bcUrl = (u) => { try { const x = new URL(u); return /(^|\.)bandcamp\.com$/.test(x.hostname) && !/^(www\.)?bandcamp\.com$/.test(x.hostname) ? x.origin : null; } catch (e) { return null; } };

async function find(act) {
  const s = await mb('artist/?fmt=json&limit=10&query=' + encodeURIComponent('artist:"' + act.replace(/"/g, '') + '"'));
  if (s === undefined) return undefined;
  let hits = (s.artists || []).filter((x) => x.score >= 90 && (pnorm(x.name) === pnorm(act) || (x['sort-name'] && pnorm(x['sort-name']) === pnorm(act))));
  if (hits.length > 1) { const nz = hits.filter((x) => x.country === 'NZ' || (x.area && /new zealand/i.test(x.area.name))); hits = nz.length === 1 ? nz : []; }
  if (hits.length !== 1) return null;
  await sleep(2000);
  const d = await mb('artist/' + hits[0].id + '?fmt=json&inc=url-rels');
  if (d === undefined) return undefined;
  let bc = null; const so = {};
  for (const rel of d.relations || []) {
    const r = rel.url && rel.url.resource; if (!r) continue;
    const b = bcUrl(r); if (b && !bc) bc = b;
    try { const h = new URL(r).hostname.replace(/^www\./, '');
      if (/(^|\.)instagram\.com$/.test(h) && !so.ig) so.ig = r; else if (/(^|\.)facebook\.com$/.test(h) && !so.fb) so.fb = r;
      else if (h === 'open.spotify.com' && /\/artist\//.test(r) && !so.spotify) so.spotify = r; else if (/music\.apple\.com$/.test(h) && /\/artist\//.test(r) && !so.apple) so.apple = r; } catch (e) {}
  }
  return { u: bc, so };
}

const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => {
  const c = cache[pnorm(k)]; if (!c) return true; if (c.v !== 2) return true; const age = (Date.now() - c.at) / 864e5; return age > (c.u ? HIT_DAYS : MISS_DAYS);
});
console.log('to look up this run:', Math.min(due.length, MAX), 'of', due.length, 'due');
const T0 = Date.now(), BUDGET = (+process.env.BC_MINUTES || 50) * 60e3; /* end politely so the results get saved */
let n = 0, hit = 0;
for (const k of due) {
  if (n >= MAX || Date.now() - T0 > BUDGET) break; n++; await sleep(2000);
  try { const f = await find(k); if (f === undefined) continue; cache[pnorm(k)] = f ? { u: f.u, so: f.so, v: 2, at: Date.now() } : { u: null, v: 2, at: Date.now() }; if (f && f.u) hit++; }
  catch (e) { console.log('stopping:', e.message); break; }
  if (n % 25 === 0) writeAll();
}
function writeAll() {
fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('data/bandcamp-cache.json', JSON.stringify(cache));
const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.u) out[k] = c.u; }
fs.writeFileSync('guides/bandcamp.js', '/* Written by tools/bandcamp.mjs. Bandcamp pages listed on MusicBrainz, exact name match only. */\nwindow.__FUZZ_BC = Object.assign(window.__FUZZ_BC || {}, ' + JSON.stringify(out) + ');\n');
  const so = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.so && Object.keys(c.so).length) so[k.toLowerCase()] = c.so; }
  fs.writeFileSync('guides/sociallinks.js', '/* Written by tools/bandcamp.mjs. Links listed on MusicBrainz (open data), exact name match only. */\nwindow.__FUZZ_SOC = Object.assign(window.__FUZZ_SOC || {}, ' + JSON.stringify(so) + ');\n');
  return Object.keys(out).length;
}
console.log('bandcamp: looked up', n, 'new links', hit, 'acts with a link', writeAll(), 'of', acts.size);
