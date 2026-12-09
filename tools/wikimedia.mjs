/* Artist photos and short bios from Wikipedia + Wikimedia Commons (free to use, with credit).
   Photos: only files that live on Commons under CC BY, CC BY-SA, CC0 or public domain (no NC / ND, no fair-use files).
   Bios: the Wikipedia intro text is CC BY-SA, so every bio carries a link back to the article.
   Exact page title match only, and the page has to describe a band or musician. Writes guides/wikimedia.js (window.__FUZZ_WIKI) and data/wiki-cache.json. */
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/[^a-z0-9]+/g, '');
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const MAX = +process.env.WIKI_MAX || 500, MINUTES = +process.env.WIKI_MINUTES || 40, HIT_DAYS = 60, MISS_DAYS = 21;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/wiki-cache.json', {});
const BF = readJSON('data/bill-fixes.json', {});
const acts = new Map(); const add = (n, d) => { if (BF[n] && BF[n].a) n = BF[n].a; const k = String(n || '').trim().toLowerCase(); if (k.length < 2 || k.length > 80 || /^(tba|tbc|to be announced)$/.test(k)) return; if (!acts.has(k) || acts.get(k) > (d || '9999')) acts.set(k, d || '9999'); };
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) if (x.kind !== 'festival' && x.kind !== 'other' && (!x.date || x.date >= today)) add(x.act, x.date); } catch (e) {} }
for (const a of readJSON('tools/app-acts.json', [])) add(a, '9998');

async function api(host, params) {
  const u = 'https://' + host + '/w/api.php?format=json&formatversion=2&origin=*&' + new URLSearchParams(params);
  for (let t = 0; t < 3; t++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    if (r.status === 429 || r.status >= 500) { await sleep(5000 * (t + 1)); continue; }
    if (!r.ok) return null; return await r.json();
  }
  throw new Error('Wikipedia is not answering, stopping politely');
}
const MUSIC = /\b(band|musician|singer|songwriter|rapper|duo|trio|quartet|group|producer|dj|composer|guitarist|vocalist|record producer|musical)\b/i;
const FREE = /^(cc[ -]by(?:[ -]sa)?(?:[ -]\d(?:\.\d)?)?|cc0.*|public domain.*|pd.*)/i;
const clean = (h) => String(h || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

async function pageFor(act) {
  const titles = [act, act + ' (band)', act + ' (New Zealand band)', act + ' (musician)', act + ' (singer)', act + ' (rapper)', act + ' (group)'];
  for (const t of titles) {
    const j = await api('en.wikipedia.org', { action: 'query', titles: t, redirects: 1, prop: 'pageimages|extracts|description|pageprops', piprop: 'name', exintro: 1, explaintext: 1, exsentences: 3, ppprop: 'disambiguation' });
    await sleep(700);
    const p = j && j.query && j.query.pages && j.query.pages[0]; if (!p || p.missing || (p.pageprops && 'disambiguation' in p.pageprops)) continue;
    if (pnorm(p.title) !== pnorm(act)) continue; /* the page has to be about this exact name */
    const desc = (p.description || '') + ' ' + String(p.extract || '').slice(0, 300);
    if (!MUSIC.test(desc)) continue;
    return p;
  }
  return null;
}
async function commonsPhoto(file) {
  if (!file) return null;
  const j = await api('commons.wikimedia.org', { action: 'query', titles: 'File:' + file, prop: 'imageinfo', iiprop: 'url|extmetadata|mime', iiurlwidth: 800 });
  await sleep(700);
  const p = j && j.query && j.query.pages && j.query.pages[0]; const ii = p && !p.missing && p.imageinfo && p.imageinfo[0]; if (!ii) return null; /* not on Commons = a local fair-use file: never use */
  const m = ii.extmetadata || {}; const lic = clean(m.LicenseShortName && m.LicenseShortName.value);
  if (!FREE.test(lic) || /\b(nc|nd)\b/i.test(lic) || !/^image\/(jpeg|png|webp)/.test(ii.mime || '')) return null;
  return { i: ii.thumburl || ii.url, c: clean(m.Artist && m.Artist.value).slice(0, 90) || 'Unknown', l: lic, f: ii.descriptionurl };
}
async function find(act) {
  const p = await pageFor(act); if (!p) return null;
  const photo = await commonsPhoto(p.pageimage);
  const x = String(p.extract || '').trim();
  return { p: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')), t: p.title, ...(photo || {}), ...(x ? { x: x.slice(0, 420) } : {}) };
}
const due = [...acts.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k).filter((k) => { const c = cache[pnorm(k)]; if (!c) return true; return (Date.now() - c.at) / 864e5 > (c.r ? HIT_DAYS : MISS_DAYS); });
console.log('to look up this run:', Math.min(due.length, MAX), 'of', due.length, 'due');
function writeAll() {
  fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
  fs.writeFileSync('data/wiki-cache.json', JSON.stringify(cache));
  const out = {}; for (const k of acts.keys()) { const c = cache[pnorm(k)]; if (c && c.r) out[k] = c.r; }
  fs.writeFileSync('guides/wikimedia.js', '/* Written by tools/wikimedia.mjs. Wikipedia text (CC BY-SA) and Wikimedia Commons photos (free licences, credit required). Exact name match only. */\nwindow.__FUZZ_WIKI = Object.assign(window.__FUZZ_WIKI || {}, ' + JSON.stringify(out) + ');\n');
  return Object.keys(out).length;
}
const T0 = Date.now(); let n = 0, hit = 0;
for (const k of due) {
  if (n >= MAX || Date.now() - T0 > MINUTES * 60e3) break; n++;
  try { const r = await find(k); cache[pnorm(k)] = { r: r || 0, at: Date.now() }; if (r) hit++; }
  catch (e) { console.log('stopping:', e.message); break; }
  if (n % 25 === 0) writeAll();
}
console.log('wikimedia: looked up', n, 'pages found', hit, 'acts with a page', writeAll(), 'of', acts.size);
