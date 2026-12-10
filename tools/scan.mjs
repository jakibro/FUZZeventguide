/* Nightly scan of the Under the Radar gig guide for all of NZ.
   Writes guides/auto.js (loaded by the app) and keeps caches in data/. Run by .github/workflows/gigs.yml on GitHub's servers. */
import fs from 'node:fs';
import { chromium } from 'playwright';
import { parseGig, actFromTitle, norm, splitBill } from './parse.mjs';

const UA = 'FUZZ-prototype/1.0 (NZ live music map; https://jakibro.github.io/FUZZeventguide/)';
const BASE = 'https://www.undertheradar.co.nz';
const MAX_GIGS = +process.env.MAX_GIGS || 1200, MAX_DAYS = 540;
const REGIONS = ['Northland', 'Auckland', 'Waikato', 'Coromandel', 'Bay of Plenty', 'Gisborne', "Hawke's Bay", 'Hawkes Bay', 'Taranaki', 'Manawatu', 'Manawatu-Whanganui', 'Whanganui', 'Wairarapa', 'Wellington', 'Nelson', 'Tasman', 'Marlborough', 'West Coast', 'Canterbury', 'Christchurch', 'Otago', 'Central Otago', 'Queenstown', 'Dunedin', 'Southland', 'Stewart Island', 'Chatham Islands', 'Online'];
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const known = readJSON('tools/known-venues.json', {});
const vcache = readJSON('data/venue-cache.json', {}), bcache = readJSON('data/bio-cache.json', {});
const today = new Date().toISOString().slice(0, 10), horizon = new Date(Date.now() + MAX_DAYS * 864e5).toISOString().slice(0, 10);
const FEST = /\b(festival|fest|fiesta|carnival|jamboree)\b/i;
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
  const sel0 = page.locator('select').first();
  for (const r of all) {
    if (/^choose/i.test(r)) continue;
    const before = found.size;
    try {
      /* 1) the page's own region dropdown, 2) the region's own page, 3) a visible link with that name */
      if (await sel0.count() && fromPage.includes(r) && await sel0.selectOption({ label: r }, { timeout: 4000 }).then(() => true).catch(() => false)) { await sleep(2200); await grab(r); }
      if (found.size === before) { await page.goto(BASE + '/utr/gigRegion/' + encodeURIComponent(r), { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}); await sleep(1500); await grab(r + ' (page)'); }
      if (found.size === before) { const el = page.getByText(r, { exact: true }).locator('visible=true').first(); if (await el.count()) { await el.click({ timeout: 3000 }); await sleep(1800); await grab(r + ' (link)'); } }
      if (found.size > before) done++; else log('  region gave nothing new:', r);
    } catch (e) { log('  region skipped', r, '-', String(e.message).slice(0, 80)); }
    if (!(await sel0.count())) await page.goto(BASE + '/utr/gig_guide', { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  }
  log('regions scanned:', done);
  fs.mkdirSync('tools/debug', { recursive: true }); await page.screenshot({ path: 'tools/debug/guide.png', fullPage: false }).catch(() => {}); fs.writeFileSync('tools/debug/guide.html', await page.content().catch(() => ''));
  await browser.close(); return [...found.keys()];
}

/* 2. venues: known ones from the app, else look up on OpenStreetMap (cached, one request a second) */
const slug = (s) => norm(s).slice(0, 24) || 'v';
const knownKey = (name) => Object.keys(known).find((k) => norm(known[k].name) === norm(name));
const hav = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(((a + c) / 2) * r); return Math.hypot(x, y) * 6371; };
async function nom(q, n) {
  await sleep(1100);
  try { const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=${n}&addressdetails=1&countrycodes=nz`, { headers: { 'User-Agent': UA } }); return r.ok ? await r.json() : []; } catch (e) { return []; }
}
/* a venue only gets a pin when OpenStreetMap finds it within 30 km of the town the guide names; no match means no pin (better than a pin in the wrong place) */
async function cityCentre(city) {
  const k = 'city|' + norm(city); if (vcache[k]) return vcache[k];
  const j = await nom(city + ', New Zealand', 1); if (!j[0]) return null; vcache[k] = [+j[0].lat, +j[0].lon]; return vcache[k];
}
/* the guide lists Cuba St Tavern gigs as just "Cuba Street" (the street, not a venue) */
const VENUE_ALIAS = { 'cubastreet|wellington': 'Cuba St Tavern' };
async function venueFor(name, city) {
  name = VENUE_ALIAS[norm(name) + '|' + norm(city)] || name;
  const k = knownKey(name); if (k) return { key: k, known: true };
  const ck = norm(name) + '|' + norm(city); const key = 'u-' + slug(name) + slug(city).slice(0, 4);
  if (vcache[ck]) return { key, v: vcache[ck] };
  const cc = city ? await cityCentre(city) : null;
  for (const q of [`${name}, ${city}, New Zealand`, `${name} ${city}`, name]) {
    const j = await nom(q, 5);
    const ok = j.find((x) => !cc || hav(cc[0], cc[1], +x.lat, +x.lon) < 30);
    if (ok) { const a = ok.address || {}; vcache[ck] = { name, street: a.road || a.suburb || city, lat: +(+ok.lat).toFixed(6), lon: +(+ok.lon).toFixed(6) }; return { key, v: vcache[ck] }; }
  }
  return null;
}

/* 3. bios from Wikipedia, only when the page title is the act's exact name and it reads like a music act */
const MUSIC = /\b(band|musician|singer|songwriter|rapper|producer|duo|trio|group|DJ|guitarist|composer|album|record label|rock|punk|metal|pop|hip hop)\b/i;
async function bioFor(act) {
  const k = norm(act); if (k in bcache && (bcache[k] === null || bcache[k].v === 2)) return bcache[k];
  let out = null;
  for (const t of [act, act + ' (band)', act + ' (musician)', act + ' (singer)']) {
    try { await sleep(300); const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t.replace(/ /g, '_')), { headers: { 'User-Agent': UA } }); if (!r.ok) continue; const j = await r.json(); if (j.type === 'standard' && norm(String(j.title).replace(/\s*\(.*\)$/, '')) === k && MUSIC.test(j.extract || '')) { out = { v: 2, img: j.thumbnail && j.thumbnail.source ? j.thumbnail.source : '', text: String(j.extract).slice(0, 600), src: 'Wikipedia', url: j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page }; break; } } catch (e) { /* next */ }
  }
  bcache[k] = out; return out;
}


/* photos from free sources: Wikipedia (exact title), Deezer public artist search (exact name), Wikipedia for venues (exact title, must read like a venue) */
const icache = readJSON('data/img-cache.json', {});
async function deezerImg(act) {
  const k = 'dz|' + norm(act); if (k in icache) return icache[k];
  let out = ''; await sleep(250);
  try { const r = await fetch('https://api.deezer.com/search/artist?q=' + encodeURIComponent(act) + '&limit=5', { headers: { 'User-Agent': UA } }); const j = r.ok ? await r.json() : {}; const m = (j.data || []).find((x) => norm(x.name) === norm(act) && x.picture_big && !/\/images\/artist\/\//.test(x.picture_big)); out = m ? m.picture_big : ''; } catch (e) { /* none */ }
  icache[k] = out; return out;
}

/* the act's own Bandcamp or website: its social-preview image is the right person by definition */
async function ogImage(u) {
  const k = 'og|' + u; if (k in icache) return icache[k];
  let out = ''; await sleep(400);
  try { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000); const r = await fetch(u, { headers: { 'User-Agent': UA }, signal: ac.signal, redirect: 'follow' }); clearTimeout(t); if (r.ok && /html/i.test(r.headers.get('content-type') || '')) { const h = (await r.text()).slice(0, 200000); const m = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(h) || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(h); if (m && /^https:\/\//.test(m[1])) out = m[1].replace(/&amp;/g, '&'); } } catch (e) { /* none */ }
  icache[k] = out; return out;
}

/* UTR titles sometimes end with the city ("The Pharcyde Wellington"): drop it so the act is just the act */
const CITY_TAIL = /\s*[-–,(]?\s*\b(Wellington|Auckland|Christchurch|Dunedin|Hamilton|Tauranga|Nelson|Queenstown|Napier|Hastings|Palmerston North|Rotorua|Whangarei|Whangārei|Invercargill|New Plymouth|Lyttelton|Raglan|Wanaka|Wānaka|Gisborne|Whanganui|Taupō|Taupo)\)?\s*$/i;
/* UTR titles often end with " - Venue, City": an event name keeps everything before that */
const eventName = (title, venue, city) => { const t = String(title || '').trim(), m = /^(.*?)\s+[-\u2013\u2014]\s+([^-\u2013\u2014]+)$/.exec(t); if (!m) return cleanAct(t); const tail = pnorm(m[2]); const hit = (venue && pnorm(venue).length >= 3 && tail.includes(pnorm(venue))) || (city && pnorm(city).length >= 3 && tail.includes(pnorm(city))); return hit && m[1].trim().length >= 3 ? cleanAct(m[1].trim()) : cleanAct(t); };
const cleanAct = (a) => { const t = String(a || '').trim(), c = t.replace(CITY_TAIL, '').trim(); return c.length >= 2 && c !== t && t.split(/\s+/).length > 1 ? c : t; };
const pnorm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
async function applePrev(act) {
  const k = 'ap|' + pnorm(act); if (k in icache) return icache[k];
  let out = null; await sleep(3300);
  try { const r = await fetch('https://itunes.apple.com/search?media=music&entity=song&attribute=artistTerm&limit=25&country=NZ&term=' + encodeURIComponent(act), { headers: { 'User-Agent': UA } }); const j = r.ok ? await r.json() : {}; const m = (j.results || []).find((x) => pnorm(x.artistName) === pnorm(act) && x.previewUrl); out = m ? { u: m.previewUrl, t: m.trackName, l: m.trackViewUrl, a: m.artistName } : null; } catch (e) { return null; }
  icache[k] = out; return out;
}
const VENUEWORD = /\b(venue|theatre|theater|bar|pub|hall|club|hotel|arena|centre|center|stadium|nightclub|cafe|restaurant|church|cathedral|gallery|concert|auditorium|tavern)\b/i;
async function venueImg(name) {
  const k = 'vn|' + norm(name); if (k in icache) return icache[k];
  let out = ''; await sleep(300);
  try { const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(name.replace(/ /g, '_')), { headers: { 'User-Agent': UA } }); const j = r.ok ? await r.json() : {}; if (j.type === 'standard' && norm(String(j.title).replace(/\s*\(.*\)$/, '')) === norm(name) && VENUEWORD.test(j.extract || '') && j.thumbnail) out = j.thumbnail.source; } catch (e) { /* none */ }
  icache[k] = out; return out;
}

const links = await collectLinks(); log('gig links found:', links.length);
const gigs = [], venues = {}, review = []; let skipped = 0, bios = 0, pvN = 0;
const decisions = readJSON('data/review-decisions.json', {}); /* answers you gave in Backstage: { gigId: { act, with, kind } } */
const EVENTISH = /\b(fight|benefit|fundrais\w*|night|party|showcase|battle|launch|presents|celebration|tribute|fest|social|session|jam|open mic|market|gala|carols?|xmas|christmas)\b/i;
for (const url of links) {
  if (gigs.length >= MAX_GIGS) break;
  let html; try { await sleep(350); const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (!r.ok) { skipped++; continue; } html = await r.text(); } catch (e) { skipped++; continue; }
  const g = parseGig(html, url);
  if (!g.date || g.date < today || g.date > horizon || !g.venue) { skipped++; continue; }
  const vf = await venueFor(g.venue, g.city); if (!vf) { skipped++; continue; }
  if (!vf.known) venues[vf.key] = vf.v;
  const act0 = cleanAct(g.acts[0] || actFromTitle(g.title)); if (!act0) { skipped++; continue; }
  const tagActs = [...new Set(g.acts)].filter((a) => pnorm(a).length >= 2);
  const titleN = pnorm(g.title), titleHasAct = tagActs.some((a) => pnorm(a).length >= 3 && titleN.includes(pnorm(a)));
  const isFest = FEST.test(g.title);
  /* what is this listing? festival, a named event with a line-up, or a normal gig */
  let shape = 'gig', why = '';
  if (isFest) shape = 'festival';
  else if (tagActs.length >= 3 && !titleHasAct) shape = 'event';
  else if (tagActs.length === 2 && !titleHasAct) { shape = 'event'; why = 'Event name used as the headline with only two acts listed'; }
  else if (tagActs.length === 1 && !titleHasAct && pnorm(g.title) !== pnorm(tagActs[0])) why = 'The title does not name the one act that is tagged';
  else if (!tagActs.length && EVENTISH.test(g.title)) why = 'Looks like an event name but no line-up was found';
  const sb = splitBill(act0), act = sb.act; /* "A with B" is two bands: A is the act, B goes in with */
  const rec = { id: g.id, date: g.date, venue: vf.key, act, with: g.acts.length > 1 ? 'w/ ' + g.acts.slice(1, 5).join(', ') : sb.with, kind: FEST.test(g.title) ? 'festival' : /\b(dj|club night|party)\b/i.test(g.title) ? 'dj' : 'band', genre: g.genres.slice(0, 3).join(' · '), time: g.start || '', start: [g.doors && 'Doors ' + g.doors, g.start && 'Starts ' + g.start].filter(Boolean).join(' · ') || 'Time not listed', url: g.page };
  if (shape === 'festival') { rec.act = eventName(g.title, g.venue, g.city); rec.with = ''; rec.kind = 'festival'; if (tagActs.length) rec.lineup = tagActs.slice(0, 12); }
  else if (shape === 'event') { rec.act = eventName(g.title, g.venue, g.city); rec.with = 'w/ ' + tagActs.slice(0, 6).join(', '); rec.kind = 'other'; rec.event = 1; rec.lineup = tagActs.slice(0, 12); }
  /* every pin carries the event name and its blurb; act stays the headliner and with/lineup the rest of the bill */
  { const en = eventName(g.title, g.venue, g.city); if (en && pnorm(en).length >= 3) rec.ev = en; if (g.desc) rec.desc = g.desc; if (rec.with && !rec.lineup) rec.lineup = [rec.act, ...rec.with.replace(/^w\/\s*/, '').split(/,\s*/)].filter(Boolean).slice(0, 12); }
  { const d = decisions[g.id]; if (d) { if (d.act) rec.act = d.act; if (d.with != null) rec.with = d.with; if (Array.isArray(d.lineup)) { const hl = rec.act; rec.lineup = [...(hl ? [hl] : []), ...d.lineup].slice(0, 12); } if (d.kind) rec.kind = d.kind; if (d.ev != null) { if (d.ev) rec.ev = d.ev; else delete rec.ev; } if (d.desc != null) { if (d.desc) rec.desc = d.desc; else delete rec.desc; } rec.reviewed = 1; why = ''; } }
  if (why) review.push({ id: g.id, url, date: g.date, venue: g.venue, title: g.title, reason: why, ev: rec.ev || '', desc: rec.desc || '', shows: rec.act, with: rec.with, tags: tagActs.slice(0, 8), kind: rec.kind });
  if (g.ticket) rec.utr = g.ticket; if (g.fb) rec.fb = g.fb; if (g.ig) rec.ig = g.ig; if (g.spotify) rec.spotify = g.spotify; if (g.apple) rec.apple = g.apple; if (g.price) rec.price = g.price; if (g.entry) rec.entry = g.entry;
  const isAct = rec.kind !== 'other' && rec.kind !== 'festival'; /* event and festival names are not artists: no bio, photo or preview lookups for them */
  if (isAct && bios < 250) { const b = await bioFor(act); if (b) { rec.bio = b.text; rec.bioSrc = b.src; if (b.img) rec.img = b.img; bios++; } }
  if (isAct && !rec.img) { for (const u of [g.bandcamp, g.web]) { if (!u || rec.img) continue; const o = await ogImage(u); if (o) rec.img = o; } }
  if (isAct && !rec.img) { const d = await deezerImg(act); if (d) rec.img = d; }
  if (g.poster) rec.poster = g.poster;
  if (isAct) { const pv = await applePrev(act); if (pv) { rec.pv = pv; pvN++; } }
  { const vi = await venueImg(g.venue); if (vi) rec.vimg = vi; }
  gigs.push(rec);
}
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/review-queue.json', JSON.stringify({ made: new Date().toISOString(), items: review }, null, 1)); log('needs your review:', review.length);
log('apple previews attached:', pvN, 'of', gigs.length); log('gigs kept:', gigs.length, 'skipped:', skipped, 'new venues:', Object.keys(venues).length, 'bios:', bios);
fs.mkdirSync('data', { recursive: true }); fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('data/venue-cache.json', JSON.stringify(vcache)); fs.writeFileSync('data/bio-cache.json', JSON.stringify(bcache)); fs.writeFileSync('data/img-cache.json', JSON.stringify(icache));
if (gigs.length) {
  /* keep gigs an earlier scan found that this one missed (the guide's pages load unevenly), until their date passes */
  try {
    const old = fs.readFileSync('guides/auto.js', 'utf8'); const og = JSON.parse(old.slice(old.indexOf('.concat(') + 8, old.lastIndexOf(')')))[0] || {};
    const have = new Set(gigs.map((g) => g.id)); let kept = 0;
    for (const g of og.gigs || []) { if (g.src || have.has(g.id) || !g.date || g.date < today) continue; const v = (og.venues || {})[g.venue]; if (!venues[g.venue] && v) venues[g.venue] = v; if (!venues[g.venue] && !v && !(g.venue in known)) continue; gigs.push(g); kept++; }
    log('kept from earlier scans (not re-found tonight):', kept);
  } catch (e) { /* first run */ }
  gigs.sort((a, b) => a.date.localeCompare(b.date));
  fs.writeFileSync('guides/auto.js', '/* Written by tools/scan.mjs (nightly). Gig data: Under the Radar (undertheradar.co.nz). Bios: Wikipedia. */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify({ src: 'Under the Radar', venues, gigs }) + ']);\n');
} else log('No gigs parsed, leaving guides/auto.js as it was.');
