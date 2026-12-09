/* Eventfinda official API v2 (HTTP Basic auth, free key). Writes guides/eventfinda.js only, so it never clashes with the main scan.
   Needs env EVENTFINDA_USER and EVENTFINDA_PASS (GitHub secrets). Without them it exits quietly.
   Never sets a ticket link to an Eventfinda listing page (FUZZ never links to another gig guide). */
import fs from 'node:fs';
import { actFromTitle, norm, splitBill } from './parse.mjs';

const USER = process.env.EVENTFINDA_USER, PASS = process.env.EVENTFINDA_PASS, FIX = process.env.EF_FIXTURE;
if (!FIX && (!USER || !PASS)) { console.log('Eventfinda: no credentials set, skipping'); process.exit(0); }
const BASE = 'https://api.eventfinda.co.nz/v2/events.json', ROWS = 20, MAX_PAGES = +process.env.EF_MAX_PAGES || 150, DAYS = 100;
const FEST = /\b(festival|fest|fiesta|carnival|jamboree)\b/i;
const FEST_ACT = /\b(festival|fest|fiesta|carnival|jamboree)\b/i, NOT_FEST = /\b(film|movie|christmas|xmas|lights|floral|tree|parade|food|wine|beer|food truck|comedy|fashion|book|writers|science|garden|flower|art|craft|santa)\b/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inNZ = (la, lo) => la != null && lo != null && la < -34 && la > -48.5 && lo > 165.5 && lo < 179;
const NOT_MUSIC = /\b(comedy|stand-?up|workshop|conference|seminar|expo|exhibition|class|course|fundrais|quiz|kids|tasting|market|retreat|webinar|masterclass)\b/i;
const today = new Date().toISOString().slice(0, 10);
const end = new Date(Date.now() + DAYS * 864e5).toISOString().slice(0, 10);
const auth = USER ? 'Basic ' + Buffer.from(USER + ':' + PASS).toString('base64') : '';

async function page(offset, pass) {
  if (FIX) { const j = JSON.parse(fs.readFileSync(FIX, 'utf8')); return offset ? { events: [], '@attributes': j['@attributes'] } : j; }
  const q = new URLSearchParams({ rows: ROWS, offset, start_date: today, end_date: end, order: 'date', ...pass.q });
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(BASE + '?' + q, { headers: { Authorization: auth, 'User-Agent': 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/)' } });
      if (r.status === 401 || r.status === 403) throw new Error('Eventfinda refused our login (HTTP ' + r.status + ')');
      if (r.ok) return await r.json();
    } catch (e) { if (/refused/.test(e.message)) throw e; }
    await sleep(2000 * (t + 1));
  }
  return null;
}
const bestImg = (e) => {
  try {
    const list = (e.images && e.images.images) || [];
    for (const im of list) { const ts = (im.transforms && im.transforms.transforms) || []; const u = ts.filter((t) => /^https:/.test(t.url || '')).sort((a, b) => (b.width || 0) - (a.width || 0))[0]; if (u) return u.url; }
  } catch (x) {}
  return '';
};
const slug = (s) => norm(s).slice(0, 24) || 'v';

const guide = { src: 'Eventfinda', venues: {}, gigs: [] };
/* music category only: a festival pin means a music festival, so pie fests, film festivals and Christmas lights stay off the map */
const PASSES = [{ q: { category_slug: 'concerts-gig-guide' } }];
const ids = new Set();
for (const pass of PASSES) {
let seen = 0, total = Infinity;
for (let p = 0; p < MAX_PAGES && seen < total; p++) {
  const j = await page(p * ROWS, pass); if (!j) { console.log('Eventfinda: page', p, 'failed, stopping'); break; }
  total = +(j['@attributes'] && j['@attributes'].count) || total; const evs = j.events || []; if (!evs.length) break; seen += evs.length;
  for (const e of evs) {
    if (ids.has(e.id)) continue; ids.add(e.id);
    if (pass.fest && !FEST.test(e.name || '')) continue; /* the festival search also matches descriptions: only names that say festival count */
    if (e.is_cancelled || /cancel|postpone/i.test(e.name || '')) continue; if (NOT_MUSIC.test(e.name || '')) continue;
    const m = String(e.datetime_start || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/); if (!m || m[1] < today || m[1] > end) continue;
    const la = e.point && +e.point.lat, lo = e.point && +e.point.lng; if (!inNZ(la, lo)) continue;
    const vname = ((e.location && e.location.name) || String(e.address || '').split(',')[0] || '').trim(); if (!vname) continue;
    const isFest = FEST.test(e.name || '') && FEST_ACT.test(e.name || '') ; /* a festival is the event itself, not each act playing at it */
    if (FEST.test(e.name || '') && NOT_FEST.test(e.name || '')) continue;
    const act0 = (isFest ? String(e.name).split(/\s+[:|]\s+|\s+-\s+/)[0] : (actFromTitle(e.name) || e.name || '')).replace(/\s+/g, ' ').trim(); if (!act0 || act0.length > 80) continue;
    const sb = isFest ? { act: act0, with: '' } : splitBill(act0), act = sb.act;
    const vk = 'ef-' + (e.location && e.location.id ? e.location.id : slug(vname));
    guide.venues[vk] = { name: vname, street: String(e.address || e.location_summary || '').trim(), lat: +la.toFixed(6), lon: +lo.toFixed(6) };
    const rec = { id: 'ef' + e.id, date: m[1], venue: vk, act, with: sb.with, kind: isFest ? 'festival' : /\b(dj|club night|party)\b/i.test(e.name) ? 'dj' : 'band', genre: '', time: m[2], start: m[2], src: 'eventfinda' };
    { const en = String(e.name || '').replace(/\s+/g, ' ').trim(); if (en && norm(en) !== norm(act)) rec.ev = en; const d = String(e.description || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim(); if (d.length >= 25) rec.desc = d.length > 600 ? d.slice(0, 597).replace(/\s+\S*$/, '') + '...' : d; }
    if (e.url) rec.utr = String(e.url); if (e.is_free) rec.entry = 'free'; const img = bestImg(e); if (img) rec.img = img;
    if (isFest && guide.gigs.some((g) => g.kind === 'festival' && norm(g.act) === norm(act) && g.venue === vk)) continue;
    guide.gigs.push(rec);
  }
  await sleep(300);
}
}
/* drop ones the main scan already has (same day, same venue name, similar act) */
try {
  const s = fs.readFileSync('guides/auto.js', 'utf8'); const a = JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))[0];
  const have = (a.gigs || []).map((g) => [g.date, norm(g.act), norm((a.venues[g.venue] || {}).name || '')]);
  const before = guide.gigs.length;
  guide.gigs = guide.gigs.filter((g) => { const vn = norm(guide.venues[g.venue].name), an = norm(g.act); return !have.some(([d, ac, v]) => d === g.date && (ac.includes(an) || an.includes(ac)) && (!v || !vn || v.includes(vn) || vn.includes(v))); });
  console.log('Eventfinda: dropped', before - guide.gigs.length, 'already in the main scan');
} catch (e) {}
const used = new Set(guide.gigs.map((g) => g.venue)); for (const k of Object.keys(guide.venues)) if (!used.has(k)) delete guide.venues[k];
guide.gigs.sort((a, b) => a.date.localeCompare(b.date));
if (guide.gigs.length) fs.writeFileSync('guides/eventfinda.js', '/* Written by tools/eventfinda.mjs (Eventfinda API v2). */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify(guide) + ']);\n');
console.log('Eventfinda: gigs', guide.gigs.length, '(festivals', guide.gigs.filter((g) => g.kind === 'festival').length + '), venues', Object.keys(guide.venues).length, 'events seen', ids.size);
