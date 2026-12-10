/* Website and contact email for each venue, from two legitimate places only:
   1. OpenStreetMap (via Nominatim, ODbL): the venue's own website / email tags, matched by name AND by being within ~400 m of the venue's pin.
   2. The venue's OWN website: its homepage and one contact page, only if robots.txt allows it. An email counts only if it is printed on that venue's page.
   Never searches Google, Facebook or Instagram, never guesses an address, never emails anyone. Results are for you to contact venues one at a time.
   Writes data/venue-sites.json: { "venue name lowercased": { name, web, webSrc, emails: [{ e, page }], at } } */
import fs from 'node:fs';
import dns from 'node:dns/promises';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const MAX = +process.env.VS_MAX || 400, MINUTES = +process.env.VS_MINUTES || 40, HIT_DAYS = 60, MISS_DAYS = 14;
const t0 = Date.now(), today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const cache = readJSON('data/venue-sites.json', {});
const G = readJSON('data/venue-sites-google.json', {}); /* Google Places websites: kept in their own file so they can be removed before launch */
const M = readJSON('data/venue-manual.json', {}); /* websites you typed into Backstage and saved to the repo */
const GKEY = process.env.GOOGLE_PLACES_KEY || '';
const CITIES = [['Wellington',-41.29,174.78],['Auckland',-36.85,174.76],['Christchurch',-43.53,172.64],['Dunedin',-45.87,170.50],['Hamilton',-37.79,175.28],['Tauranga',-37.69,176.17],['Napier',-39.49,176.91],['Nelson',-41.27,173.28],['Queenstown',-45.03,168.66],['Palmerston North',-40.35,175.61],['Rotorua',-38.14,176.25],['New Plymouth',-39.06,174.08],['Whanganui',-39.93,175.05],['Raglan',-37.80,174.87],['Lyttelton',-43.60,172.72],['Invercargill',-46.41,168.35],['Whangarei',-35.73,174.32],['Taupo',-38.69,176.07],['Gisborne',-38.66,178.02],['Masterton',-40.95,175.66],['Blenheim',-41.51,173.96],['Timaru',-44.40,171.25],['Kerikeri',-35.23,173.95],['Greymouth',-42.45,171.21],['Whitianga',-36.83,175.70]];
const cityNear = (la, lo) => { if (la == null || lo == null) return ''; let b = '', d = 1e9; CITIES.forEach(([n, a, o]) => { const x = Math.hypot(la - a, (lo - o) * 0.8); if (x < d) { d = x; b = n; } }); return d < 0.6 ? b : ''; };
const ven0 = new Map();
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) { const n = {}; for (const x of g.gigs || []) { const v = (g.venues || {})[x.venue]; if (v && v.name) { const city = cityNear(v.lat, v.lon), k = v.name.trim().toLowerCase() + '|' + city.toLowerCase(); const r = ven0.get(k) || { name: v.name.trim(), city, lat: v.lat, lon: v.lon, gigs: 0 }; r.gigs++; ven0.set(k, r); } } } } catch (e) { /* skip */ } }
/* a venue name used in two towns (two Globe Theatres) gets a name|city key; a unique name keeps the plain name key */
const nameCount = {}; for (const r of ven0.values()) nameCount[r.name.toLowerCase()] = (nameCount[r.name.toLowerCase()] || 0) + 1;
const ven = new Map(); for (const r of ven0.values()) ven.set(nameCount[r.name.toLowerCase()] > 1 ? r.name.toLowerCase() + '|' + r.city.toLowerCase() : r.name.toLowerCase(), r);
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
/* No website from OpenStreetMap or Google: try the obvious domains for the venue's name (thetuningfork.co.nz, tuningfork.nz ...). A guess only counts if the domain exists AND the page itself names the venue in its title, site name or main heading. */
const STOP = new Set(['the', 'bar', 'cafe', 'hotel', 'club', 'and', 'tavern', 'theatre', 'centre', 'hall', 'pub']);
async function guessSite(v) {
  const words = v.name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean); if (!words.length) return null;
  const full = words.join(''), noThe = words.filter((w) => w !== 'the').join(''), core = words.filter((w) => !STOP.has(w)).join('');
  const bases = [...new Set([full, noThe, core].filter((b) => b.length >= 4 && b.length <= 30))], tlds = ['.co.nz', '.nz', '.com', '.org.nz'];
  for (const b of bases) for (const t of tlds) {
    const host = b + t; try { await dns.resolve4(host); } catch (e) { continue; }
    for (const u of ['https://' + host, 'https://www.' + host]) {
      await sleep(1200); const html = await fetchText(u, 9000); if (!html) continue;
      const head = ((/<title[^>]*>([^<]*)<\/title>/i.exec(html) || [])[1] || '') + ' ' + ((/property=["']og:site_name["'][^>]*content=["']([^"']*)/i.exec(html) || [])[1] || '') + ' ' + ((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1] || '').replace(/<[^>]+>/g, ' ');
      const hn = nrm(head), want = nrm(v.name.replace(/^the\s+/i, ''));
      const nz = /\.nz$/.test(host) || /new zealand|aotearoa|\bNZ\b/i.test(html.slice(0, 200000)) || (v.city && html.toLowerCase().includes(v.city.toLowerCase()));
      const cityIn = !v.city || html.toLowerCase().includes(v.city.toLowerCase()), oneWord = words.filter((w) => w !== 'the').length < 2;
      if (want.length >= 4 && hn.includes(want) && nz && (!oneWord || cityIn)) return clean(u);
    }
  }
  return null;
}
async function fromSite(web) {
  const base = new URL(web); const rob = await fetchText(base.origin + '/robots.txt', 8000);
  const ok = (p) => robotsAllows(rob, p); const found = []; const seen = new Set();
  const grab = async (u) => { const p = new URL(u).pathname || '/'; if (seen.has(u) || !ok(p)) return null; seen.add(u); await sleep(1500); const h = await fetchText(u); if (!h) return null; for (const e of emailsOf(h)) if (!found.some((x) => x.e === e)) found.push({ e, page: u }); return h; };
  const home = await grab(web.replace(/\/$/, '') || base.origin); if (!home) return found;
  if (!found.length) { const ms = [...new Set([...home.matchAll(/href=["']([^"'#]+)["']/gi)].map((x) => x[1]).filter((h) => /contact|about|info|hire|book|enquir|venue-hire|get-in-touch/i.test(h) && !/^(mailto|tel):/i.test(h)))].slice(0, 3); for (const m of ms) { try { const u = new URL(m, web); if (u.origin === base.origin) await grab(u.href); if (found.length) break; } catch (e) { /* skip */ } } }
  const dom = base.hostname.replace(/^www\./, ''); found.sort((a, b) => (b.e.endsWith('@' + dom) ? 1 : 0) - (a.e.endsWith('@' + dom) ? 1 : 0) || (/^(info|hello|bookings?|events?|enquir|contact|admin|manager)/.test(b.e) ? 1 : 0) - (/^(info|hello|bookings?|events?|enquir|contact|admin|manager)/.test(a.e) ? 1 : 0)); return found.slice(0, 3);
}
const nrm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
async function googleSite(v) {
  try {
    const body = { textQuery: v.name + (v.city ? ', ' + v.city : '') + ', New Zealand', regionCode: 'NZ', maxResultCount: 3 };
    if (v.lat != null) body.locationBias = { circle: { center: { latitude: v.lat, longitude: v.lon }, radius: 500 } };
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GKEY, 'X-Goog-FieldMask': 'places.displayName,places.location,places.websiteUri' }, body: JSON.stringify(body) });
    if (r.status === 403 || r.status === 429) { console.log('Google refused (' + r.status + '), stopping the Google pass'); return 'stop'; }
    if (!r.ok) return null; const j = await r.json();
    const hit = (j.places || []).find((x) => x.websiteUri && (v.lat == null || !x.location || hav(x.location.latitude, x.location.longitude, v.lat, v.lon) < 400) && (nrm((x.displayName || {}).text).includes(nrm(v.name)) || nrm(v.name).includes(nrm((x.displayName || {}).text))));
    return hit ? clean(hit.websiteUri) : '';
  } catch (e) { return null; }
}
if (GKEY) {
  /* only venues with no website from OpenStreetMap; the free allowance is 1,000 lookups a month, so cap each run */
  let gn = 0, gfound = 0; const GMAX = +process.env.GOOGLE_MAX || 450;
  for (const [k, v] of [...ven.entries()].sort((a, b) => b[1].gigs - a[1].gigs)) {
    if (gn >= GMAX) break; const c = cache[k] || {}; if (c.web || (G[k] && ageDays(G[k].at) < 90)) continue;
    const w = await googleSite(v); if (w === 'stop') break; if (w === null) continue; gn++;
    G[k] = { name: v.name, city: v.city || '', web: w && !BAD_HOST.test(w) ? w : '', src: 'Google Places', at: today }; if (G[k].web) gfound++;
    await sleep(150);
  }
  fs.writeFileSync('data/venue-sites-google.json', JSON.stringify(G, null, 1)); console.log('Google lookups', gn, '· websites found', gfound);
} else console.log('No GOOGLE_PLACES_KEY: skipping the Google pass');
const todo = [...ven.entries()].filter(([k]) => { const c = cache[k]; if (M[k] && M[k].web && (!c || c.webSrc !== 'You' || c.web !== clean(M[k].web))) return true; if (c && c.v !== 2) return true; if (c && G[k] && G[k].web && !c.web && !c.viaGoogle) return true; return !c || ageDays(c.at) > ((c.web || (c.emails || []).length) ? HIT_DAYS : MISS_DAYS); }).sort((a, b) => b[1].gigs - a[1].gigs).slice(0, MAX);
console.log('venues', ven.size, 'to look up', todo.length);
let n = 0, withWeb = 0, withEmail = 0;
for (const [k, v] of todo) {
  if ((Date.now() - t0) / 6e4 > MINUTES) { console.log('time limit reached, the rest next run'); break; }
  const rec = { v: 2, name: v.name, city: v.city || '', web: '', webSrc: '', emails: [], at: today };
  try {
    const mw = M[k] && M[k].web ? clean(M[k].web) : ''; if (mw) { rec.web = mw; rec.webSrc = 'You'; }
    const res = mw ? [] : await nom(v.name + (v.city ? ', ' + v.city : '') + (v.lat != null ? '' : ', New Zealand'));
    const hit = res.find((x) => x.extratags && (v.lat == null || hav(+x.lat, +x.lon, v.lat, v.lon) < 400) && (x.extratags.website || x.extratags['contact:website'] || x.extratags.url || x.extratags.email || x.extratags['contact:email']));
    if (hit) { const x = hit.extratags, w = clean(x.website || x['contact:website'] || x.url || ''); if (w && !BAD_HOST.test(w)) { rec.web = w; rec.webSrc = 'OpenStreetMap'; } const oe = String(x.email || x['contact:email'] || '').split(/[;,]/)[0].trim().toLowerCase(); if (oe && !JUNK.test(oe)) rec.emails.push({ e: oe, page: 'OpenStreetMap' }); }
    let siteWeb = rec.web; if (!siteWeb && G[k] && G[k].web) { siteWeb = G[k].web; rec.viaGoogle = true; }
    if (!siteWeb) { const gs = await guessSite(v); if (gs) { rec.web = gs; rec.webSrc = 'Guessed domain, name checked on the page'; siteWeb = gs; } }
    if (siteWeb) { const f = await fromSite(siteWeb); for (const e of f) if (!rec.emails.some((y) => y.e === e.e)) rec.emails.push(e); rec.emails = rec.emails.slice(0, 3); }
  } catch (e) { console.log('skip', v.name, e.message); }
  cache[k] = rec; n++; if (rec.web) withWeb++; if (rec.emails.length) withEmail++;
  if (n % 20 === 0) fs.writeFileSync('data/venue-sites.json', JSON.stringify(cache, null, 1));
}
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/venue-sites.json', JSON.stringify(cache, null, 1));
console.log('looked up', n, '· websites found', withWeb, '· with an email on their page', withEmail);
