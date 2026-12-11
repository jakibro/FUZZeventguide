/* Reads public event data (JSON-LD) from NZ ticketing sites that allow it in their robots.txt, merges it into guides/auto.js, and writes data/source-report.json saying what worked.
   Polite by design: our own user-agent, 1.5 s between requests, robots.txt obeyed, capped per site. A site that disallows us is skipped, never worked around. */
import fs from 'node:fs';
import { eventsFromHtml, robotsAllows, sitemapsOf, locsOf } from './jsonld.mjs';
import { actFromTitle, norm, splitBill } from './parse.mjs';

const UA = 'FUZZ-prototype/1.0 (NZ live music map; https://jakibro.github.io/FUZZeventguide/)';
const SITES = [
  { id: 'moshtix', host: 'https://www.moshtix.co.nz', path: /\/v2\/event|\/event\// },
  { id: 'ticketek', host: 'https://premier.ticketek.co.nz', alt: ['https://www.ticketek.co.nz'], path: /\/shows\/|\/event|\/artist/ },
  { id: 'flicket', host: 'https://www.flicket.co.nz', path: /\/events?\// },
  { id: 'iticket', host: 'https://www.iticket.co.nz', path: /\/events?\// },
  { id: 'humanitix', host: 'https://events.humanitix.com', alt: ['https://humanitix.com'], path: /\/[a-z0-9-]{4,}$/i },
  { id: 'ticketmaster', host: 'https://www.ticketmaster.co.nz', path: /\/event\// },
  { id: 'eventfinda', host: 'https://www.eventfinda.co.nz', path: /\/\d{4}\/|\/concerts-gigs\// },
  { id: 'ticketfairy', host: 'https://www.ticketfairy.com', path: /\/event\// },
];
const MAX_PAGES = +process.env.MAX_PAGES || 150, MAX_DAYS = 540, GAP = 1500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const FEST = /\b(festival|fest|fiesta|carnival|jamboree)\b/i;
const log = (...a) => console.log(...a);
const known = readJSON('tools/known-venues.json', {}), vcache = readJSON('data/venue-cache.json', {});
const today = new Date().toISOString().slice(0, 10), horizon = new Date(Date.now() + MAX_DAYS * 864e5).toISOString().slice(0, 10);
const fetchText = async (u, ms = 12000) => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xml,text/plain' }, signal: ac.signal, redirect: 'follow' }); return r.ok ? await r.text() : null; } catch (e) { return null; } finally { clearTimeout(t); } };
const slug = (s) => norm(s).slice(0, 24) || 'v';
const CITY_TAIL = /\s*[-–,(]?\s*\b(Wellington|Auckland|Christchurch|Dunedin|Hamilton|Tauranga|Nelson|Queenstown|Napier|Hastings|Palmerston North|Rotorua|Whangarei|Whangārei|Invercargill|New Plymouth|Lyttelton|Raglan|Wanaka|Wānaka|Gisborne|Whanganui|Taupō|Taupo)\)?\s*$/i;
const cleanAct = (a) => { const t = String(a || '').trim(), c = t.replace(CITY_TAIL, '').trim(); return c.length >= 2 && c !== t && t.split(/\s+/).length > 1 ? c : t; };
const MUSICISH = /\b(live|gig|band|concert|album|ep launch|single launch|tour|sessions?|jam|open mic|orchestra|choir|quartet|trio|duo|dj|rave|club night|music|sound|acoustic|symphony|opera|recital|karaoke|songwriter|vinyl|record launch)\b/i;
const NOT_MUSIC = /\b(comedy|stand-?up|workshop|conference|seminar|expo|exhibition|class|course|fundrais|quiz|kids|tour of|tasting|market|retreat|webinar|masterclass|yoga|speed dating)\b/i;
const inNZ = (la, lo) => la != null && lo != null && la < -34 && la > -48.5 && lo > 165.5 && lo < 179;
const nzParts = (iso) => { const d = new Date(iso); if (isNaN(d)) return null; const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d).reduce((o, p) => (o[p.type] = p.value, o), {}); return { date: `${f.year}-${f.month}-${f.day}`, time: `${f.hour}:${f.minute}${String(f.dayPeriod).toLowerCase()}` }; };
const hav = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(((a + c) / 2) * r); return Math.hypot(x, y) * 6371; };
async function nom(q, n, cc = 'nz') { await sleep(1100); try { const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=${n}&addressdetails=1&countrycodes=${cc}`, { headers: { 'User-Agent': UA } }); return r.ok ? await r.json() : []; } catch (e) { return []; } }
async function venueFor(e) {
  const name = e.venue; if (!name) return null;
  const k = Object.keys(known).find((x) => norm(known[x].name) === norm(name)); if (k) return { key: k, known: true };
  const key = 't-' + slug(name) + slug(e.city || '').slice(0, 4), ck = norm(name) + '|' + norm(e.city || '');
  if (vcache[ck]) return { key, v: vcache[ck] };
  if (inNZ(e.lat, e.lon)) { vcache[ck] = { name, street: e.street || e.city || '', lat: +e.lat.toFixed(6), lon: +e.lon.toFixed(6) }; return { key, v: vcache[ck] }; }
  let cc = null; if (e.city) { const j = await nom(e.city + ', New Zealand', 1); if (j[0]) cc = [+j[0].lat, +j[0].lon]; }
  for (const q of [`${name}, ${e.city || ''}, New Zealand`, `${name} ${e.city || ''}`]) { const j = await nom(q, 5); const ok = j.find((x) => !cc || hav(cc[0], cc[1], +x.lat, +x.lon) < 30); if (ok) { vcache[ck] = { name, street: (ok.address && (ok.address.road || ok.address.suburb)) || e.city || '', lat: +(+ok.lat).toFixed(6), lon: +(+ok.lon).toFixed(6) }; return { key, v: vcache[ck] }; } }
  return null;
}

/* Melbourne (back pocket): events within ~60 km of the CBD are kept in guides/melbourne.js, which the app does not load yet. */
const MEL = [-37.8136, 144.9631];
const isMel = (e) => (e.lat != null && e.lon != null) ? hav(MEL[0], MEL[1], e.lat, e.lon) < 60 : /\bmelbourne\b|\bvictoria\b|\bvic\b/i.test([e.city, e.region, e.state, e.street].filter(Boolean).join(' '));
async function melVenue(e) {
  const name = e.venue; if (!name) return null;
  const key = 'm-' + slug(name), ck = 'mel|' + norm(name);
  if (vcache[ck]) return { key, v: vcache[ck] };
  if (e.lat != null && hav(MEL[0], MEL[1], e.lat, e.lon) < 60) { vcache[ck] = { name, street: e.street || e.city || 'Melbourne', lat: +e.lat.toFixed(6), lon: +e.lon.toFixed(6) }; return { key, v: vcache[ck] }; }
  for (const q of [`${name}, ${e.street || ''}, ${e.city || 'Melbourne'}, Victoria, Australia`, `${name}, Melbourne`]) { const j = await nom(q, 5, 'au'); const ok = j.find((x) => hav(MEL[0], MEL[1], +x.lat, +x.lon) < 60); if (ok) { vcache[ck] = { name, street: (ok.address && (ok.address.road || ok.address.suburb)) || e.city || 'Melbourne', lat: +(+ok.lat).toFixed(6), lon: +(+ok.lon).toFixed(6) }; return { key, v: vcache[ck] }; } }
  return null;
}
const mf = 'guides/melbourne.js'; let mel = { src: 'Melbourne (not live)', city: 'Melbourne', venues: {}, gigs: [] };
try { const s = fs.readFileSync(mf, 'utf8'); const g = JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))[0]; if (g && Array.isArray(g.gigs)) mel = g; } catch (e) { /* first run */ }

/* collect event page URLs for one site from its sitemaps */
async function urlsFor(site, report) {
  const hosts = [site.host, ...(site.alt || [])]; let base = null, robots = null;
  for (const h of hosts) { robots = await fetchText(h + '/robots.txt'); if (robots != null) { base = h; break; } await sleep(GAP); }
  if (!base) { report.robots = 'unreachable'; return []; }
  if (!robotsAllows(robots, '/')) { report.robots = 'blocked (whole site)'; return []; }
  report.robots = 'ok';
  const maps = sitemapsOf(robots); if (!maps.length) maps.push(base + '/sitemap.xml');
  const urls = new Set(), seen = new Set(); const queue = maps.slice(0, 6);
  while (queue.length && urls.size < MAX_PAGES * 6 && seen.size < 25) {
    const m = queue.shift(); if (seen.has(m)) continue; seen.add(m); await sleep(GAP);
    const xml = await fetchText(m, 20000); if (!xml) continue;
    for (const loc of locsOf(xml)) { if (/\.xml(\.gz)?(\?|$)/i.test(loc)) { if (/event|show|concert|gig|music|sitemap/i.test(loc)) queue.push(loc); } else { try { const p = new URL(loc).pathname; if (site.path.test(p) && robotsAllows(robots, p)) urls.add(loc); } catch (e) { /* skip */ } } }
  }
  report.sitemapUrls = urls.size;
  /* sitemaps list oldest first on many sites: shuffle so every night samples differently */
  return [...urls].sort(() => Math.random() - 0.5).slice(0, MAX_PAGES);
}

const gf = 'guides/auto.js'; let guide = { src: 'Under the Radar', venues: {}, gigs: [] };
try { const s = fs.readFileSync(gf, 'utf8'); const i = s.indexOf('.concat(') + 8, j = s.lastIndexOf(')'); const g = JSON.parse(s.slice(i, j))[0]; if (g && Array.isArray(g.gigs)) guide = g; } catch (e) { log('no existing guide to merge into'); }
const reports = []; let added = 0, linked = 0;
for (const site of SITES) {
  const rep = { site: site.id, robots: '', sitemapUrls: 0, pages: 0, events: 0, kept: 0, linked: 0, kinds: { band: 0, dj: 0, festival: 0, other: 0 }, dropped: { date: 0, cancelled: 0, notMusic: 0, notNZ: 0, noName: 0, noVenue: 0, duplicate: 0 } }; reports.push(rep);
  try {
    const urls = await urlsFor(site, rep); log(site.id, rep.robots, 'urls', urls.length);
    for (const u of urls) {
      await sleep(GAP); const html = await fetchText(u); if (!html) continue; rep.pages++;
      for (const e of eventsFromHtml(html, u)) {
        rep.events++;
        const np = nzParts(e.start); if (!np || np.date < today || np.date > horizon) { rep.dropped.date++; continue; }
        if (/cancel|postpone/i.test(e.status)) { rep.dropped.cancelled++; continue; }
        const inMel = isMel(e);
        if (!inMel && e.lat != null && !inNZ(e.lat, e.lon)) { rep.dropped.notNZ++; continue; }
        /* what kind of listing is it? festival and music acts get their own pins; anything else that is not on the exclude list goes to the Events tab (kind 'other') under its full event name */
        const isFest = FEST.test(e.name), musicish = !!e.performers.length || MUSICISH.test(e.name), isDj = /\b(dj|club night|party)\b/i.test(e.name);
        const notMus = NOT_MUSIC.test(e.name) && !e.performers.length; if (notMus) rep.dropped.notMusic++; /* not dropped: goes to the Events tab */
        const kind = isFest ? 'festival' : musicish && !notMus ? (isDj ? 'dj' : 'band') : 'other';
        const act0 = kind === 'other' || kind === 'festival' ? String(e.name || '').replace(/\s+/g, ' ').trim() : cleanAct((e.performers[0] || actFromTitle(e.name) || e.name || '').replace(/\s+/g, ' ').trim()); if (!act0 || act0.length > 80) { rep.dropped.noName++; continue; }
        const sb = kind === 'other' || kind === 'festival' ? { act: act0, with: '' } : splitBill(act0), act = sb.act;
        const G = inMel ? mel : guide;
        const vf = inMel ? await melVenue(e) : await venueFor(e); if (!vf) { if (inMel) { rep.melNoVenue = (rep.melNoVenue || 0) + 1; continue; } rep.dropped.noVenue++; if (!e.venue) rep.dropped.noVenueName = (rep.dropped.noVenueName || 0) + 1; else { rep.dropped.geocodeFail = (rep.dropped.geocodeFail || 0) + 1; { const fv = (rep.failedVenues = rep.failedVenues || {}), fk = e.venue + ' | ' + (e.city || '') + ' | ' + (e.region || e.state || e.country || ''); fv[fk] = (fv[fk] || 0) + 1; } } continue; }
        const dup = G.gigs.find((g) => g.date === np.date && g.venue === vf.key && (norm(g.act).includes(norm(act)) || norm(act).includes(norm(g.act))));
        if (dup) { rep.dropped.duplicate++; if (!dup.utr && e.url) { dup.utr = e.url; rep.linked++; linked++; } if (!dup.img && e.image && /^https:/.test(e.image)) dup.img = e.image; continue; }
        if (!vf.known) G.venues[vf.key] = vf.v;
        const rec = { id: 'tx' + site.id.slice(0, 3) + norm(act).slice(0, 12) + np.date.replace(/-/g, '') + vf.key.slice(0, 6), date: np.date, venue: vf.key, act, with: e.performers.length > 1 ? 'w/ ' + e.performers.slice(1, 5).join(', ') : sb.with, kind, genre: '', time: np.time, start: np.time, utr: e.url, src: site.id };
        { const en = String(e.name || '').replace(/\s+/g, ' ').trim(); if (en && norm(en) !== norm(act)) rec.ev = en; if (e.desc && e.desc.length >= 25) rec.desc = e.desc; if (e.performers.length > 1) rec.lineup = e.performers.slice(0, 12); } if (e.free) rec.entry = 'free'; else if (e.price) rec.price = '$' + e.price; if (e.image && /^https:/.test(e.image)) rec.img = e.image;
        if (inMel) { rec.city = 'Melbourne'; mel.gigs.push(rec); rep.melbourne = (rep.melbourne || 0) + 1; continue; }
        guide.gigs.push(rec); rep.free = (rep.free || 0) + (e.free ? 1 : 0); rep.kept++; rep.kinds[kind]++; added++;
      }
    }
  } catch (err) { rep.error = String(err.message || err).slice(0, 120); }
  log(site.id, JSON.stringify(rep));
}
fs.mkdirSync('data', { recursive: true });
mel.gigs = mel.gigs.filter((g) => g.date >= today).sort((a, b) => a.date.localeCompare(b.date));
fs.writeFileSync(mf, '/* Written by tools/sources.mjs. Melbourne gigs kept for later: NOT loaded by the app yet. */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify(mel) + ']);\n');
fs.writeFileSync('data/source-report.json', JSON.stringify({ at: new Date().toISOString(), sites: reports }, null, 1));
fs.writeFileSync('data/venue-cache.json', JSON.stringify(vcache));
if (added || linked) { guide.gigs.sort((a, b) => a.date.localeCompare(b.date)); guide.src = 'Gig guides and ticketing sites'; fs.writeFileSync(gf, '/* Written by tools/scan.mjs and tools/sources.mjs (nightly). Gig data: Under the Radar and public event data from NZ ticketing sites that allow it. Bios: Wikipedia. */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify(guide) + ']);\n'); }
log('ticketing sites: new gigs', added, 'ticket links added to existing gigs', linked);
