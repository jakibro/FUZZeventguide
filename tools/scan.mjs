/* Nightly scan of the Under the Radar gig guide for all of NZ.
   Writes guides/auto.js (loaded by the app) and keeps caches in data/. Run by .github/workflows/gigs.yml on GitHub's servers. */
import fs from 'node:fs';
import { chromium } from 'playwright';
import { parseGig, actFromTitle, norm } from './parse.mjs';

const UA = 'FUZZ-prototype/1.0 (NZ live music map; https://jakibro.github.io/FUZZeventguide/)';
const BASE = 'https://www.undertheradar.co.nz';
const MAX_GIGS = +process.env.MAX_GIGS || 1200, MAX_DAYS = 100;
const REGIONS = ['Northland', 'Auckland', 'Waikato', 'Coromandel', 'Bay of Plenty', 'Gisborne', "Hawke's Bay", 'Hawkes Bay', 'Taranaki', 'Manawatu', 'Manawatu-Whanganui', 'Whanganui', 'Wairarapa', 'Wellington', 'Nelson', 'Tasman', 'Marlborough', 'West Coast', 'Canterbury', 'Christchurch', 'Otago', 'Central Otago', 'Queenstown', 'Dunedin', 'Southland', 'Stewart Island', 'Chatham Islands', 'Online'];
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const known = readJSON('tools/known-venues.json', {});
const vcache = readJSON('data/venue-cache.json', {}), bcache = readJSON('data/bio-cache.json', {});
const today = new Date().toISOString().slice(0, 10), horizon = new Date(Date.now() + MAX_DAYS * 864e5).toISOString().slice(0, 10);
const log = (...a) => console.log(...a);

/* 1. collect gig links from the (JavaScript-built) gig guide, region by region */
async function collectLinks() {
  const found = new Map();
  const browser = await chromium.launch(); const page = await (await browser.newContext({ userAgent: UA })).newPage();
  const grab = async (tag) => {
    for (let i = 0; i < 25; i++) {
      const n0 = found.size;
      const hrefs = await page.$$eval('a[href*="/gig/"]', (as) => as.map((a) => a.href));
      hrefs.filter((h) => /\/gig\/\d+\//.test(h)).forEach((h) => found.set(h.split('#')[0], 1));
      const more = page.getByText(/load more|show more|more gigs/i).first(); if (await more.count().catch(() => 0)) { await more.click({ timeout: 2000 }).catch(() => {}); }
      await page.mouse.wheel(0, 6000); await sleep(900);
      if (found.size === n0 && i > 2) break;
    }
    log('  links after', tag, found.size);
  };
  await page.goto(BASE + '/utr/gig_guide', { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => log('goto', e.message));
  await sleep(2500); await grab('all');
  /* every region the guide offers: read them off the page itself, plus a full list of NZ regions as a backup */
  const fromPage = await page.evaluate(() => {
    const out = new Set();
    document.querySelectorAll('select option').forEach((o) => out.add(o.textContent.trim()));
    const el = [...document.querySelectorAll('a,button,li,option,span,div,label')].find((e) => e.children.length === 0 && /^(Canterbury|Wellington|Auckland)$/.test(e.textContent.trim()));
    if (el && el.parentElement) [...el.parentElement.children].forEach((c) => out.add(c.textContent.trim()));
    return [...out].filter((t) => t && t.length < 30);
  }).catch(() => []);
  const all = [...new Set([...fromPage, ...REGIONS])]; log('regions to try:', all.join(' | '));
  let done = 0;
  for (const r of all) {
    try {
      let el = page.getByText(r, { exact: true }).first();
      if (!(await el.count())) { const sel = page.locator('select').first(); if (await sel.count() && fromPage.includes(r)) { await sel.selectOption({ label: r }).catch(() => {}); await sleep(1800); await grab(r); done++; } else log('  region not on page:', r); continue; }
      await el.click({ timeout: 3000 }); await sleep(1800); await grab(r); done++;
    } catch (e) { log('  region skipped', r, '-', String(e.message).slice(0, 80)); }
  }
  log('regions scanned:', done);
  fs.mkdirSync('tools/debug', { recursive: true }); await page.screenshot({ path: 'tools/debug/guide.png', fullPage: false }).catch(() => {}); fs.writeFileSync('tools/debug/guide.html', await page.content().catch(() => ''));
  await browser.close(); return [...found.keys()];
}

/* 2. venues: known ones from the app, else look up on OpenStreetMap (cached, one request a second) */
const slug = (s) => norm(s).slice(0, 24) || 'v';
const knownKey = (name) => Object.keys(known).find((k) => norm(known[k].name) === norm(name));
async function venueFor(name, city) {
  const k = knownKey(name); if (k) return { key: k, known: true };
  const ck = norm(name) + '|' + norm(city); if (ck in vcache) return vcache[ck] ? { key: 'u-' + slug(name) + slug(city).slice(0, 4), v: vcache[ck] } : null;
  await sleep(1100);
  try {
    const q = encodeURIComponent(`${name}, ${city}, New Zealand`); const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1&addressdetails=1&countrycodes=nz`, { headers: { 'User-Agent': UA } });
    const j = r.ok ? await r.json() : []; if (j[0]) { const a = j[0].address || {}; vcache[ck] = { name, street: a.road || a.suburb || city, lat: +(+j[0].lat).toFixed(6), lon: +(+j[0].lon).toFixed(6) }; } else vcache[ck] = null;
  } catch (e) { return null; }
  return vcache[ck] ? { key: 'u-' + slug(name) + slug(city).slice(0, 4), v: vcache[ck] } : null;
}

/* 3. bios from Wikipedia, only when the page title is the act's exact name and it reads like a music act */
const MUSIC = /\b(band|musician|singer|songwriter|rapper|producer|duo|trio|group|DJ|guitarist|composer|album|record label|rock|punk|metal|pop|hip hop)\b/i;
async function bioFor(act) {
  const k = norm(act); if (k in bcache) return bcache[k];
  let out = null;
  for (const t of [act, act + ' (band)', act + ' (musician)', act + ' (singer)']) {
    try { await sleep(300); const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t.replace(/ /g, '_')), { headers: { 'User-Agent': UA } }); if (!r.ok) continue; const j = await r.json(); if (j.type === 'standard' && norm(String(j.title).replace(/\s*\(.*\)$/, '')) === k && MUSIC.test(j.extract || '')) { out = { text: String(j.extract).slice(0, 600), src: 'Wikipedia', url: j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page }; break; } } catch (e) { /* next */ }
  }
  bcache[k] = out; return out;
}

const links = await collectLinks(); log('gig links found:', links.length);
const gigs = [], venues = {}; let skipped = 0, bios = 0;
for (const url of links) {
  if (gigs.length >= MAX_GIGS) break;
  let html; try { await sleep(350); const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (!r.ok) { skipped++; continue; } html = await r.text(); } catch (e) { skipped++; continue; }
  const g = parseGig(html, url);
  if (!g.date || g.date < today || g.date > horizon || !g.venue) { skipped++; continue; }
  const vf = await venueFor(g.venue, g.city); if (!vf) { skipped++; continue; }
  if (!vf.known) venues[vf.key] = vf.v;
  const act = g.acts[0] || actFromTitle(g.title); if (!act) { skipped++; continue; }
  const rec = { id: g.id, date: g.date, venue: vf.key, act, with: g.acts.length > 1 ? 'w/ ' + g.acts.slice(1, 5).join(', ') : '', kind: /\b(dj|club night|party)\b/i.test(g.title) ? 'dj' : 'band', genre: g.genres.slice(0, 3).join(' · '), time: g.start || '', start: [g.doors && 'Doors ' + g.doors, g.start && 'Starts ' + g.start].filter(Boolean).join(' · ') || 'Time not listed', url: g.page };
  if (g.ticket) rec.utr = g.ticket; if (g.fb) rec.fb = g.fb; if (g.ig) rec.ig = g.ig; if (g.spotify) rec.spotify = g.spotify; if (g.apple) rec.apple = g.apple; if (g.price) rec.price = g.price; if (g.entry) rec.entry = g.entry;
  if (bios < 250) { const b = await bioFor(act); if (b) { rec.bio = b.text; rec.bioSrc = b.src; bios++; } }
  gigs.push(rec);
}
log('gigs kept:', gigs.length, 'skipped:', skipped, 'new venues:', Object.keys(venues).length, 'bios:', bios);
fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('data/venue-cache.json', JSON.stringify(vcache)); fs.writeFileSync('data/bio-cache.json', JSON.stringify(bcache));
if (gigs.length) {
  gigs.sort((a, b) => a.date.localeCompare(b.date));
  fs.writeFileSync('guides/auto.js', '/* Written by tools/scan.mjs (nightly). Gig data: Under the Radar (undertheradar.co.nz). Bios: Wikipedia. */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify({ src: 'Under the Radar', venues, gigs }) + ']);\n');
} else log('No gigs parsed, leaving guides/auto.js as it was.');
