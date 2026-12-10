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

const h='<article class="eventlist-event eventlist-event--upcoming"><h1 class="eventlist-title"><a href="/events/xmas">Xmas Jam</a></h1><time class="event-date" datetime="2026-12-20">Dec 20</time><a href="https://events.humanitix.com/xmas">Tickets</a></article>';
console.log(JSON.stringify(blockEvents(h,'https://v.co.nz/events')));
console.log(JSON.stringify(icsEvents('BEGIN:VEVENT\nSUMMARY:Open Mic\nDTSTART:20261218T190000\nURL:https://v.co.nz/om\nEND:VEVENT','https://v.co.nz')));
console.log(JSON.stringify(sqsEvents({upcoming:[{title:'Band X',startDate:Date.parse('2026-12-19T07:00:00Z'),fullUrl:'/events/x',body:'<a href="https://www.moshtix.co.nz/x">buy</a>'}]},'https://v.co.nz/events')));
