/* Reading the public, machine-readable event data (JSON-LD) that ticketing pages publish for search engines. Pure functions, tested without the network. */
const UNESC = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
export function jsonLdBlocks(html) {
  const out = []; const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(html))) { try { out.push(JSON.parse(m[1].trim())); } catch (e) { /* skip bad block */ } }
  return out;
}
const flat = (x, acc = []) => { if (!x) return acc; if (Array.isArray(x)) { x.forEach((y) => flat(y, acc)); return acc; } if (typeof x === 'object') { acc.push(x); if (x['@graph']) flat(x['@graph'], acc); } return acc; };
const isEvent = (o) => { const t = [].concat(o['@type'] || []).join(' '); return /Event|Festival/i.test(t) && o.startDate; };
const first = (v) => (Array.isArray(v) ? v[0] : v);
export function eventsFromHtml(html, pageUrl) {
  const evs = flat(jsonLdBlocks(html)).filter(isEvent), out = [];
  for (const e of evs) {
    const loc = first(e.location) || {}, addr = loc.address || {}, geo = loc.geo || {};
    const offers = [].concat(e.offers || []).filter(Boolean), off = offers[0] || {};
    const img = first(e.image); const performers = [].concat(e.performer || []).map((p) => (p && p.name) || p).filter((n) => typeof n === 'string');
    out.push({
      name: UNESC(e.name), start: String(e.startDate), url: (typeof e.url === 'string' && e.url) || (off.url) || pageUrl,
      venue: UNESC(loc.name || ''), street: UNESC(typeof addr === 'string' ? addr : (addr.streetAddress || '')), city: UNESC(typeof addr === 'string' ? '' : (addr.addressLocality || addr.addressRegion || '')),
      lat: geo.latitude != null ? +geo.latitude : null, lon: geo.longitude != null ? +geo.longitude : null,
      image: typeof img === 'string' ? img : (img && img.url) || '', performers: performers.map(UNESC), price: off.price != null ? String(off.price) : '', free: off.price === 0 || off.price === '0',
      status: String(e.eventStatus || ''), desc: UNESC(e.description || '').slice(0, 400),
    });
  }
  return out;
}
/* robots.txt: is this path allowed for our user-agent? (longest matching rule wins; Allow beats Disallow on a tie) */
export function robotsAllows(txt, path, agent = 'FUZZ-prototype') {
  const groups = []; let cur = null;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim(); if (!l) continue; const i = l.indexOf(':'); if (i < 0) continue;
    const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim();
    if (k === 'user-agent') { if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); }
    else if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push([k, v]);
  }
  const me = agent.toLowerCase(); let g = groups.find((x) => x.agents.some((a) => a !== '*' && me.includes(a))) || groups.find((x) => x.agents.includes('*'));
  if (!g) return true; let best = null;
  for (const [k, v] of g.rules) { if (!v) continue; const re = new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')); if (re.test(path) && (!best || v.length > best[1].length || (v.length === best[1].length && k === 'allow'))) best = [k, v]; }
  return !best || best[0] === 'allow';
}
export const sitemapsOf = (txt) => [...String(txt || '').matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
export const locsOf = (xml) => [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
