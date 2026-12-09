/* Instagram / Facebook / Spotify / Apple Music / Bandcamp links for each act, from two legitimate places:
   1. Wikidata (open data, CC0): exact name match on an item described as a band or musician, then its Instagram, Facebook, Spotify, Apple Music and Bandcamp IDs.
   2. The act's OWN official website (listed on Wikidata): read its homepage for links to its own social pages, if the site's robots.txt allows it.
   Never searches Instagram or Facebook, never guesses. If a name matches more than one item and we cannot tell which, it is skipped.
   Writes guides/sociallinks2.js (window.__FUZZ_SOC2) and data/social-cache.json. */
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/[^a-z0-9]+/g, '');
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const MAX = +process.env.SOC_MAX || 600, MINUTES = +process.env.SOC_MINUTES || 40, HIT_DAYS = 45, MISS_DAYS = 14;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/social-cache.json', {});
const BF = readJSON('data/bill-fixes.json', {});
const acts = new Map(); const add = (n, d) => { if (BF[n] && BF[n].a) n = BF[n].a; const k = String(n || '').trim().toLowerCase(); if (k.length < 2 || k.length > 80 || /^(tba|tbc|to be announced)$/.test(k)) return; if (!acts.has(k) || acts.get(k) > (d || '9999')) acts.set(k, d || '9999'); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) if (x.kind !== 'festival' && x.kind !== 'other' && (!x.date || x.date >= today)) add(x.act, x.date); } catch (e) {} }
for (const a of readJSON('tools/app-acts.json', [])) add(a, '9998');

async function wd(params) {
  const u = 'https://www.wikidata.org/w/api.php?format=json&origin=*&' + new URLSearchParams(params);
  for (let t = 0; t < 3; t++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    if (r.status === 429 || r.status >= 500) { await sleep(5000 * (t + 1)); continue; }
    if (!r.ok) return null; return await r.json();
  }
  throw new Error('Wikidata is not answering, stopping politely');
}
const MUSIC = /\b(band|musician|singer|songwriter|rapper|duo|trio|quartet|group|producer|dj|composer|guitarist|vocalist|musical|artist)\b/i;
const claim = (e, p) => { const c = e.claims && e.claims[p]; const v = c && c.filter((x) => x.rank !== 'deprecated')[0]; return v && v.mainsnak && v.mainsnak.datavalue ? v.mainsnak.datavalue.value : null; };
const okHandle = (h) => /^[A-Za-z0-9._-]{1,60}$/.test(h || '');

async function fromWikidata(act) {
  const s = await wd({ action: 'wbsearchentities', search: act, language: 'en', type: 'item', limit: 8 }); await sleep(900);
  const hits = ((s && s.search) || []).filter((x) => pnorm(x.label) === pnorm(act) && MUSIC.test(x.description || ''));
  if (!hits.length) return null;
  let pick = hits.length === 1 ? hits[0] : (hits.filter((x) => /new zealand|aotearoa/i.test(x.description || '')).length === 1 ? hits.find((x) => /new zealand|aotearoa/i.test(x.description || '')) : null);
  if (!pick) return null;
  const j = await wd({ action: 'wbgetentities', ids: pick.id, props: 'claims', languages: 'en' }); await sleep(900);
  const e = j && j.entities && j.entities[pick.id]; if (!e) return null;
  const out = { id: pick.id };
  const ig = claim(e, 'P2003'), fb = claim(e, 'P2013'), sp = claim(e, 'P1902'), ap = claim(e, 'P2850'), bc = claim(e, 'P3283'), web = claim(e, 'P856');
  if (typeof ig === 'string' && okHandle(ig)) out.ig = 'https://www.instagram.com/' + ig + '/';
  if (typeof fb === 'string' && okHandle(fb)) out.fb = 'https://www.facebook.com/' + fb;
  if (typeof sp === 'string' && /^[A-Za-z0-9]{22}$/.test(sp)) out.spotify = 'https://open.spotify.com/artist/' + sp;
  if (typeof ap === 'string' && /^\d{4,12}$/.test(ap)) out.apple = 'https://music.apple.com/nz/artist/' + ap;
  if (typeof bc === 'string' && /^[a-z0-9-]{2,40}$/i.test(bc)) out.bandcamp = 'https://' + bc + '.bandcamp.com';
  if (typeof web === 'string' && /^https:\/\//.test(web)) out.web = web;
  return out;
}
const SKIP = /(sharer|share\.php|intent|\/p\/|\/reel|\/explore|\/accounts|\/tr\?|plugins|dialog|\/events\/|\/groups\/|\/hashtag|\/watch)/i;
async function fromSite(url) {
  try {
    const o = new URL(url);
    const rb = await fetch(o.origin + '/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    if (/user-agent:\s*\*[\s\S]*?disallow:\s*\/\s*$/im.test(rb.split(/\n\s*\n/).find((b) => /user-agent:\s*\*/i.test(b)) || '')) return {};
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000), redirect: 'follow' }); if (!r.ok) return {};
    const html = (await r.text()).slice(0, 400000), out = {};
    for (const m of html.matchAll(/href=["'](https?:\/\/(?:www\.)?(instagram|facebook)\.com\/[^"'#?\s]+)/gi)) { const u = m[1].replace(/\/$/, ''); if (SKIP.test(u)) continue; const k = m[2].toLowerCase() === 'instagram' ? 'ig' : 'fb'; if (!out[k]) out[k] = u + (k === 'ig' ? '/' : ''); }
    return out;
  } catch (e) { return {}; }
}
async function find(act) {
  const w = await fromWikidata(act); if (!w) return null;
  const out = { ...w, src: 'wikidata' };
  if (w.web && (!w.ig || !w.fb)) { const s = await fromSite(w.web); await sleep(1000); for (const k of ['ig', 'fb']) if (!out[k] && s[k]) { out[k] = s[k]; out.src = 'wikidata+site'; } }
  const has = out.ig || out.fb || out.spotify || out.apple || out.bandcamp || out.web; return has ? out : null;
}
const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => { const c = cache[pnorm(k)]; if (!c) return true; return (Date.now() - c.at) / 864e5 > (c.r ? HIT_DAYS : MISS_DAYS); });
console.log('to look up this run:', Math.min(due.length, MAX), 'of', due.length, 'due');
function writeAll() {
  fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
  fs.writeFileSync('data/social-cache.json', JSON.stringify(cache));
  const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.r) { const { id, ...rest } = c.r; out[k] = rest; } }
  fs.writeFileSync('guides/sociallinks2.js', '/* Written by tools/sociallinks.mjs. Social links from Wikidata (CC0) and the act\'s own official website, exact name match only. */\nwindow.__FUZZ_SOC2 = Object.assign(window.__FUZZ_SOC2 || {}, ' + JSON.stringify(out) + ');\n');
  return Object.keys(out).length;
}
const T0 = Date.now(); let n = 0, hit = 0, ig = 0, fb = 0;
for (const k of due) {
  if (n >= MAX || Date.now() - T0 > MINUTES * 60e3) break; n++;
  try { const r = await find(k); cache[pnorm(k)] = { r: r || 0, at: Date.now() }; if (r) { hit++; if (r.ig) ig++; if (r.fb) fb++; } }
  catch (e) { console.log('stopping:', e.message); break; }
  if (n % 25 === 0) writeAll();
}
console.log('social links: looked up', n, 'acts found', hit, '(instagram', ig + ', facebook', fb + '), acts with any link in total', writeAll(), 'of', acts.size);
