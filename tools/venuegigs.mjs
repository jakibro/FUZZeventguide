/* Gigs listed on each venue's OWN website, read from the structured event data (schema.org JSON-LD) the venue publishes for search engines,
   plus the ticketing links on those pages. Plain code, no AI. Only the venue's homepage and a few listing pages (what's on, events, gigs ...),
   only where robots.txt allows, one request every ~1.5 s per site. Never logs in, never copies posters or photos.
   Websites come from: data/venue-manual.json (typed by you in Backstage) first, then data/venue-sites.json.
   Writes data/venue-gigs.json (everything found, for Backstage) and guides/venuegigs.js (new gigs for the map, source "Venue website"). */
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const MINUTES = +process.env.VG_MINUTES || 50, MAXDAYS = 540, POOL = 4;
const t0 = Date.now(), today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const horizon = new Date(Date.parse(today) + MAXDAYS * 864e5).toISOString().slice(0, 10);
const M = readJSON('data/venue-manual.json', {}), VS = readJSON('data/venue-sites.json', {});
const TICKET = /(^|\.)(eventfinda\.co\.nz|undertheradar\.co\.nz|humanitix\.com|ticketek\.co\.nz|ticketmaster\.co\.nz|moshtix\.co\.nz|flicket\.co\.nz|iticket\.co\.nz|eventbrite\.[a-z.]+|oztix\.com\.au|ticketmaster\.com|ticketfairy\.com|tickettailor\.com|ticketspace\.co\.nz|dashticketing\.co\.nz|billetto\.[a-z.]+|ticketsearch\.com|ticketsauce\.com|lemonade\.co\.nz|eventix\.[a-z.]+|ticketebo\.[a-z.]+|trybooking\.com|ticketbooth\.co\.nz|bookme\.co\.nz|stickytickets\.[a-z.]+|ticketfairy\.com|universe\.com|dice\.fm|resident-advisor\.net|ra\.co|bandsintown\.com|songkick\.com)$/i;
const norm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const fetchText = async (u, ms = 12000) => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); try { const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain' }, signal: ac.signal, redirect: 'follow' }); if (!r.ok) return null; const ct = r.headers.get('content-type') || ''; if (!/text|html|xml/i.test(ct) && u.indexOf('robots') < 0) return null; return (await r.text()).slice(0, 1500000); } catch (e) { return null; } finally { clearTimeout(t); } };
function robotsAllows(txt, path) { if (txt == null) return true; let on = false, rules = []; for (const raw of txt.split(/\r?\n/)) { const l = raw.replace(/#.*/, '').trim(); const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(l); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'user-agent') on = v === '*' || /fuzz/i.test(v); else if (on && (k === 'disallow' || k === 'allow') && v) rules.push([k, v]); } let best = null; for (const [k, v] of rules) { const re = new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')); if (re.test(path) && (!best || v.length >= best[1].length)) best = [k, v]; } return !best || best[0] === 'allow'; }
const LISTING = /(whats?-?on|events?|gigs?|shows?|calendar|live-?music|tickets?|programme|program|schedule|upcoming)/i;
const walk = (n, out) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach((x) => walk(x, out)); return; } const t = [].concat(n['@type'] || []); if (t.some((x) => /Event$/.test(String(x)))) out.push(n); for (const k of Object.keys(n)) if (k !== '@type') walk(n[k], out); };
const txt = (x) => String(Array.isArray(x) ? x[0] : x || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const abs = (u, base) => { if (!u) return ''; try { return new URL(u, base).href; } catch (e) { return ''; } };
const isTicket = (u) => { try { return TICKET.test(new URL(u).hostname); } catch (e) { return false; } };

const mkEv = (name, sd, url, ticket, perf, desc, page) => {
  const date = /^\d{4}-\d{2}-\d{2}/.test(sd) ? sd.slice(0, 10) : ''; name = txt(name); if (!date || date < today || date > horizon || !name || name.length < 3) return null;
  const tm = /[T ](\d{2}):(\d{2})/.exec(sd); let time = ''; if (tm && !(tm[1] === '00' && tm[2] === '00')) { let h = +tm[1]; const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; time = h + (tm[2] !== '00' ? ':' + tm[2] : '') + ap; }
  const u = url ? abs(url, page) : '', t = ticket ? abs(ticket, page) : '';
  return { name, date, time, url: u || page, ticket: t && isTicket(t) ? t : (u && isTicket(u) ? u : t), perf: perf || [], desc: txt(desc).slice(0, 600) };
};
const nzDate = (ms) => new Date(+ms).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' }) + 'T' + new Date(+ms).toLocaleTimeString('en-GB', { timeZone: 'Pacific/Auckland', hour12: false }).slice(0, 5);
/* Squarespace: the page's own events collection also comes as JSON when you add ?format=json (only if robots.txt allows it) */
function sqsEvents(j, page) { const arr = [...(j.upcoming || []), ...(j.items || [])]; return arr.map((i) => { const body = String(i.body || '') + String(i.excerpt || ''); const tk = [...body.matchAll(/href=["']([^"']+)["']/gi)].map((m) => abs(m[1], page)).find((u) => u && isTicket(u)) || ''; return mkEv(i.title, i.startDate ? nzDate(i.startDate) : '', i.fullUrl, tk, [], body, page); }).filter(Boolean); }
/* Squarespace / generic server-rendered lists: each <article> holding a heading and a <time datetime> */
function blockEvents(html, page) {
  const out = []; for (const m of html.matchAll(/<(article|li|div)\b[^>]*class=["'][^"']*(event|gig|show)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)) {
    const b = m[3]; if (b.length > 6000) continue; const t = /<time[^>]*datetime=["']([^"']+)["']/i.exec(b); if (!t) continue; const h = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(b); if (!h) continue;
    const a = /<a[^>]+href=["']([^"']+)["']/i.exec(h[1]) || /<a[^>]+href=["']([^"']+)["']/i.exec(b), tk = [...b.matchAll(/href=["']([^"']+)["']/gi)].map((x) => abs(x[1], page)).find((u) => u && isTicket(u)) || '';
    const e = mkEv(h[1], t[1], a ? a[1] : '', tk, [], '', page); if (e) out.push(e);
  } return out;
}
/* iCal feeds some sites publish for their calendar */
function icsEvents(txtI, page) { const out = []; for (const b of txtI.split('BEGIN:VEVENT').slice(1)) { const f = (k) => { const m = new RegExp('^' + k + '[^:\\r\\n]*:(.*(?:\\r?\\n[ \\t].*)*)', 'mi').exec(b); return m ? m[1].replace(/\r?\n[ \t]/g, '').replace(/\\n/g, ' ').replace(/\\,/g, ',').trim() : ''; }; const d = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(f('DTSTART')); if (!d) continue; const e = mkEv(f('SUMMARY'), d[1] + '-' + d[2] + '-' + d[3] + (d[4] ? 'T' + d[4] + ':' + d[5] : ''), f('URL'), '', [], f('DESCRIPTION'), page); if (e) out.push(e); } return out; }
/* WordPress "The Events Calendar" plugin REST feed */
function tribeEvents(j, page) { return (j.events || []).map((e) => mkEv(e.title, String(e.start_date || '').replace(' ', 'T'), e.url, e.website, [], e.description, page)).filter(Boolean); }
const platformOf = (h) => /static1\.squarespace|squarespace\.com|sqs-/i.test(h) ? 'Squarespace' : /wp-content|wp-json/i.test(h) ? 'WordPress' : /wixstatic|wix\.com/i.test(h) ? 'Wix' : /shopify/i.test(h) ? 'Shopify' : /webflow/i.test(h) ? 'Webflow' : /weebly/i.test(h) ? 'Weebly' : '';
function eventsOf(html, page) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { let j; try { j = JSON.parse(m[1].trim()); } catch (e) { continue; } walk(j, out); }
  return out.map((e) => {
    const sd = String(e.startDate || ''), date = /^\d{4}-\d{2}-\d{2}/.test(sd) ? sd.slice(0, 10) : ''; if (!date || date < today || date > horizon) return null;
    if (/Cancel/i.test(String(e.eventStatus || ''))) return null;
    const tm = /T(\d{2}):(\d{2})/.exec(sd); let time = ''; if (tm && !(tm[1] === '00' && tm[2] === '00')) { let h = +tm[1]; const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; time = h + (tm[2] !== '00' ? ':' + tm[2] : '') + ap; }
    const offers = [].concat(e.offers || []), ou = offers.map((o) => abs(o && o.url, page)).find(Boolean) || '', eu = abs(e.url, page);
    const perf = [].concat(e.performer || e.performers || []).map((p) => txt(p && p.name ? p.name : p)).filter(Boolean).slice(0, 12);
    const name = txt(e.name); if (!name || name.length < 3) return null;
    const ticket = [ou, eu].find((u) => u && isTicket(u)) || '';
    return { name, date, time, url: eu || page, ticket: ticket || (ou && ou !== eu ? ou : ''), perf, desc: txt(e.description).slice(0, 600) };
  }).filter(Boolean);
}
async function readVenue(web) {
  const base = new URL(web), res = { pages: [], events: [], ticketHosts: [], platform: '', how: [] }, seen = new Set();
  const rob = await fetchText(base.origin + '/robots.txt', 8000), ok = (u) => { const x = new URL(u); return robotsAllows(rob, x.pathname + x.search); };
  const get = async (u) => { if (seen.has(u) || !ok(u)) return null; seen.add(u); await sleep(1500); const h = await fetchText(u); if (!h) return null; res.pages.push(u); return h; };
  const home = await get(web); if (!home) { res.how.push('homepage blocked or unreachable'); return res; }
  res.platform = platformOf(home);
  const pageHtml = [[web, home]];
  const links = [...new Set([...home.matchAll(/href=["']([^"'#]+)["']/gi)].map((x) => abs(x[1], web)).filter((u) => u && new URL(u).origin === base.origin && LISTING.test(new URL(u).pathname) && !/\.(jpe?g|png|pdf|gif|webp)$/i.test(u)))].slice(0, 4);
  for (const u of links) { const h = await get(u); if (h) pageHtml.push([u, h]); }
  const ev = []; const th = new Set();
  for (const [u, h] of pageHtml) {
    const a = eventsOf(h, u); if (a.length) res.how.push('structured data'); ev.push(...a);
    const b = blockEvents(h, u); if (b.length) res.how.push('event list on page'); ev.push(...b);
    for (const m of h.matchAll(/href=["']([^"']+)["']/gi)) { const x = abs(m[1], u); if (x && isTicket(x)) th.add(new URL(x).hostname.replace(/^www\./, '')); }
    for (const m of h.matchAll(/href=["']([^"']+\.ics[^"']*|webcal:[^"']+)["']/gi)) { const x = abs(m[1].replace(/^webcal:/i, 'https:'), u); if (x && !seen.has(x) && ok(x)) { seen.add(x); await sleep(1500); const t = await fetchText(x); if (t && /BEGIN:VEVENT/.test(t)) { const c = icsEvents(t, u); if (c.length) res.how.push('calendar feed'); ev.push(...c); } } }
  }
  if (!ev.length && (res.platform === 'Squarespace' || links.length)) for (const u of links.filter((x) => !/\?/.test(x)).slice(0, 3)) {
    const ju = u + '?format=json'; if (!ok(ju)) { res.how.push('json feed not allowed by robots.txt'); continue; } await sleep(1500); const t = await fetchText(ju); if (!t || t[0] !== '{') continue; try { const c = sqsEvents(JSON.parse(t), u); if (c.length) { res.how.push('Squarespace feed'); ev.push(...c); break; } } catch (e) { /* skip */ }
  }
  if (!ev.length && (res.platform === 'WordPress' || /tribe-events/i.test(home))) { const tu = base.origin + '/wp-json/tribe/events/v1/events?per_page=50&start_date=' + today; if (ok(tu)) { await sleep(1500); const t = await fetchText(tu); try { const c = tribeEvents(JSON.parse(t), web); if (c.length) { res.how.push('WordPress events feed'); ev.push(...c); } } catch (e) { /* skip */ } } }
  if (!ev.length) res.how.push(links.length ? 'listing page has no readable events (probably loaded by script, an image, or a Facebook embed)' : 'no events page found from the homepage');
  res.ticketHosts = [...th].slice(0, 6); res.how = [...new Set(res.how)];
  const seenE = new Set(); res.events = ev.filter((e) => { const k = e.date + norm(e.name); if (seenE.has(k)) return false; seenE.add(k); return true; }).slice(0, 80);
  return res;
}
/* venues + their coordinates from the existing guides (needed to put a pin down) */
const ven = new Map(), have = new Set();
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) { const v = (g.venues || {})[x.venue]; if (v && v.name) { const k = v.name.trim().toLowerCase(); if (!ven.has(k)) ven.set(k, { name: v.name.trim(), lat: v.lat, lon: v.lon, street: v.street || '' }); have.add(norm(v.name) + '|' + x.date); } } } catch (e) { /* skip */ } }
const sites = []; const seenW = new Set();
for (const [k, v] of Object.entries(VS)) { const m = M[k] || {}, web = m.web || v.web; if (!web || seenW.has(web)) continue; seenW.add(web); sites.push({ k, name: v.name || m.name || k, city: v.city || '', web: /^https?:/i.test(web) ? web : 'https://' + web, manual: !!m.web }); }
for (const [k, m] of Object.entries(M)) { if (VS[k] || !m.web || seenW.has(m.web)) continue; seenW.add(m.web); sites.push({ k, name: m.name || k.split('|')[0], city: m.city || '', web: /^https?:/i.test(m.web) ? m.web : 'https://' + m.web, manual: true }); }
sites.sort((a, b) => (b.manual - a.manual));
console.log('venue websites to read:', sites.length);
const out = readJSON('data/venue-gigs.json', { venues: {} }); out.venues = out.venues || {};
let idx = 0, done = 0, found = 0, ticketed = 0;
async function worker() { while (idx < sites.length) { if ((Date.now() - t0) / 6e4 > MINUTES) return; const s = sites[idx++]; try { const r = await readVenue(s.web); out.venues[s.k] = { name: s.name, city: s.city, web: s.web, at: today, pages: r.pages.length, platform: r.platform, how: r.how, ticketHosts: r.ticketHosts, events: r.events }; found += r.events.length; ticketed += r.events.filter((e) => e.ticket).length; } catch (e) { out.venues[s.k] = { name: s.name, city: s.city, web: s.web, at: today, error: String(e.message).slice(0, 80), events: [] }; } done++; if (done % 20 === 0) fs.writeFileSync('data/venue-gigs.json', JSON.stringify(out)); } }
await Promise.all(Array.from({ length: POOL }, worker));
out.at = today; fs.writeFileSync('data/venue-gigs.json', JSON.stringify(out));
/* new gigs for the map: only structured events not already in the other guides */
const gigs = [], venues = {}; let dup = 0;
for (const [k, v] of Object.entries(out.venues)) {
  const vm = ven.get(String(v.name || '').toLowerCase()); if (!vm || vm.lat == null) continue; const vk = 'vw-' + norm(v.name).slice(0, 20) + norm(v.city).slice(0, 4);
  for (const e of v.events || []) {
    if (e.date < today || have.has(norm(v.name) + '|' + e.date)) { dup++; continue; }
    venues[vk] = { name: vm.name, street: vm.street, lat: vm.lat, lon: vm.lon };
    const id = 'vw' + [...(vk + e.date + norm(e.name))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
    const act = e.perf[0] || e.name, rest = e.perf.slice(1);
    const g = { id, date: e.date, venue: vk, act, with: rest.length ? 'w/ ' + rest.slice(0, 5).join(', ') : '', kind: 'band', genre: '', time: e.time, start: e.time ? 'Starts ' + e.time : 'Time not listed', url: e.url, src: 'Venue website', ev: e.name };
    if (e.ticket) g.utr = e.ticket; if (e.desc) g.desc = e.desc; if (e.perf.length) g.lineup = e.perf; gigs.push(g);
  }
}
fs.mkdirSync('guides', { recursive: true });
fs.writeFileSync('guides/venuegigs.js', '/* Written by tools/venuegigs.mjs. Gigs listed on venues\' own websites (schema.org event data). */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([' + JSON.stringify({ src: 'Venue website', venues, gigs }) + ']);\n');
console.log('read', done, 'of', sites.length, 'sites · events found', found, '· with a ticket link', ticketed, '· new gigs for the map', gigs.length, '· already known', dup);
