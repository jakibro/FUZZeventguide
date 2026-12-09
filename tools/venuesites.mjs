/* Website and contact email for each venue, from two legitimate places only:
   1. OpenStreetMap (via Nominatim, ODbL): the venue's own website / email tags, matched by name AND by being within ~400 m of the venue's pin.
   2. The venue's OWN website: its homepage and one contact page, only if robots.txt allows it. An email counts only if it is printed on that venue's page.
   Never searches Google, Facebook or Instagram, never guesses an address, never emails anyone. Results are for you to contact venues one at a time.
   Writes data/venue-sites.json: { "venue name lowercased": { name, web, webSrc, emails: [{ e, page }], at } } */
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const MAX = +process.env.VS_MAX || 400, MINUTES = +process.env.VS_MINUTES || 40, HIT_DAYS = 60, MISS_DAYS = 14;
const t0 = Date.now(), today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/venue-sites.json', {});
const ven = new Map();
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) { const n = {}; for (const x of g.gigs || []) { const v = (g.venues || {})[x.venue]; if (v && v.name) { const k = v.name.trim().toLowerCase(); const r = ven.get(k) || { name: v.name.trim(), lat: v.lat, lon: v.lon, gigs: 0 }; r.gigs++; ven.set(k, r); } } } } catch (e) { /* skip */ } }
const hav = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(((a + c) / 2) * r); return Math.hypot(x, y) * 6371000; };
const ageDays = (d) => (Date.parse(today) - Date.parse(d || '2000-01-01')) / 864e5;
const fetchText = async (u, ms = 12000) => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain' }, signal: ac.signal, redirect: 'follow' }); const ct = r.headers.get('content-type') || ''; return r.ok && /text|html/.test(ct) ? (await r.text()).slice(0, 600000) : null; } catch (e) { return null; } finally { clearTimeout(t); } };
function robotsAllows(txt, path) { if (txt == null) return true; let on = false, rules = []; for (const raw of txt.split(/\r?\n/)) { const l = raw.replace(/#.*/, '').trim(); const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(l); if (!m) continue; const k = m[1].toLowerCase(); if (k === 'user-agent') on = m[2].trim() === '*'; else if (on && (k === 'disallow' || k === 'allow')) rules.push([k, m[2].trim()]); } let best = null; for (const [k, p] of rules) { if (!p) continue; if (path.startsWith(p.replace(/\*.*$/, '')) && (!best || p.length >= best[1].length)) best = [k, p]; } return !best || best[0] === 'allow'; }
async function nom(q) { await sleep(1100); try { const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'json', limit: '6', extratags: '1', countrycodes: 'nz' }), { headers: { 'User-Agent': UA } }); return r.ok ? await r.json() : []; } catch (e) { return []; } }
const clean = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); if (!/^https?:$/.test(x.protocol) || !x.hostname.includes('.')) return ''; return x.origin + (x.pathname === '/' ? '' : x.pathname.replace(/\/$/, '')); } catch (e) { return ''; } };
const BAD_HOST = /(facebook|instagram|twitter|x\.com|tiktok|youtube|linktr\.ee|eventfinda|undertheradar|humanitix|ticketek|ticketmaster|moshtix|google|tripadvisor|wikipedia|wikidata|yelp|booking\.com|flicket|iticket)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const JUNK = /(^|[._-])(noreply|no-reply|donotreply|sentry|wixpress|example|test|user|name|email|you|your)([._-]|@)|\.(png|jpe?g|gif|webp|svg|css|js)$|@(sentry|wixpress|example|domain|email)\./i;
function emailsOf(html) { const txt = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '); const out = new Set(); for (const m of txt.matchAll(/mailto:([^"'?\s>]+)/gi)) { try { out.add(decodeURIComponent(m[1]).trim().toLowerCase()); } catch (e) { /* skip */ } } const plain = txt.replace(/<[^>]+>/g, ' ').replace(/\s*\[\s*at\s*\]\s*/gi, '@').replace(/&#64;|&commat;/g, '@'); for (const m of plain.matchAll(EMAIL)) out.add(m[0].toLowerCase()); return [...out].filter((e) => !JUNK.test(e) && e.length < 70); }
async function fromSite(web) {
  const base = new URL(web); const rob = await fetchText(base.origin + '/robots.txt', 8000);
  const ok = (p) => robotsAllows(rob, p); const found = []; const seen = new Set();
  const grab = async (u) => { const p = new URL(u).pathname || '/'; if (seen.has(u) || !ok(p)) return null; seen.add(u); await sleep(1500); const h = await fetchText(u); if (!h) return null; for (const e of emailsOf(h)) if (!found.some((x) => x.e === e)) found.push({ e, page: u }); return h; };
  const home = await grab(web.replace(/\/$/, '') || base.origin); if (!home) return found;
  if (!found.length) { const m = [...home.matchAll(/href=["']([^"'#]+)["']/gi)].map((x) => x[1]).find((h) => /contact|about|info|hire|book/i.test(h) && !/^(mailto|tel):/i.test(h)); if (m) { try { const u = new URL(m, web); if (u.origin === base.origin) await grab(u.href); } catch (e) { /* skip */ } } }
  const dom = base.hostname.replace(/^www\./, ''); found.sort((a, b) => (b.e.endsWith('@' + dom) ? 1 : 0) - (a.e.endsWith('@' + dom) ? 1 : 0) || (/^(info|hello|bookings?|events?|enquir|contact|admin|manager)/.test(b.e) ? 1 : 0) - (/^(info|hello|bookings?|events?|enquir|contact|admin|manager)/.test(a.e) ? 1 : 0)); return found.slice(0, 3);
}
const todo = [...ven.entries()].filter(([k]) => { const c = cache[k]; return !c || ageDays(c.at) > ((c.web || (c.emails || []).length) ? HIT_DAYS : MISS_DAYS); }).sort((a, b) => b[1].gigs - a[1].gigs).slice(0, MAX);
console.log('venues', ven.size, 'to look up', todo.length);
let n = 0, withWeb = 0, withEmail = 0;
for (const [k, v] of todo) {
  if ((Date.now() - t0) / 6e4 > MINUTES) { console.log('time limit reached, the rest next run'); break; }
  const rec = { name: v.name, web: '', webSrc: '', emails: [], at: today };
  try {
    const res = await nom(v.name + (v.lat != null ? '' : ', New Zealand'));
    const hit = res.find((x) => x.extratags && (v.lat == null || hav(+x.lat, +x.lon, v.lat, v.lon) < 400) && (x.extratags.website || x.extratags['contact:website'] || x.extratags.url || x.extratags.email || x.extratags['contact:email']));
    if (hit) { const x = hit.extratags, w = clean(x.website || x['contact:website'] || x.url || ''); if (w && !BAD_HOST.test(w)) { rec.web = w; rec.webSrc = 'OpenStreetMap'; } const oe = String(x.email || x['contact:email'] || '').split(/[;,]/)[0].trim().toLowerCase(); if (oe && !JUNK.test(oe)) rec.emails.push({ e: oe, page: 'OpenStreetMap' }); }
    if (rec.web) { const f = await fromSite(rec.web); for (const e of f) if (!rec.emails.some((y) => y.e === e.e)) rec.emails.push(e); rec.emails = rec.emails.slice(0, 3); }
  } catch (e) { console.log('skip', v.name, e.message); }
  cache[k] = rec; n++; if (rec.web) withWeb++; if (rec.emails.length) withEmail++;
  if (n % 20 === 0) fs.writeFileSync('data/venue-sites.json', JSON.stringify(cache, null, 1));
}
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/venue-sites.json', JSON.stringify(cache, null, 1));
console.log('looked up', n, '· websites found', withWeb, '· with an email on their page', withEmail);
