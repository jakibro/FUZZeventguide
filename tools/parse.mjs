/* Parsing helpers for Under the Radar gig pages (kept separate so they can be tested without the network). */
export const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export const textLines = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, '\n').replace(/<style[\s\S]*?<\/style>/gi, '\n')
  .replace(/<\/?(p|div|br|li|ul|h\d|tr|td|section|article|span|a|dt|dd|label|strong|b)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
export const parseDate = (s) => { const m = /(?:[A-Za-z]{3,9}\s+)?([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(s || ''); if (!m) return null; const mo = MONTHS[m[1].toLowerCase()]; if (!mo) return null; return `${m[3]}-${String(mo).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`; };
const after = (L, label, stop) => { const i = L.findIndex((x) => x.toLowerCase() === label.toLowerCase()); if (i < 0) return null; const out = []; for (let j = i + 1; j < L.length && out.length < 4; j++) { if (stop.some((s) => L[j].toLowerCase().startsWith(s))) break; out.push(L[j]); } return out; };
export const TICKET_HOSTS = /(moshtix|flicket|eventfinda|ticketek|ticketmaster|iticket|humanitix|ticketebo|oztix|ticketfairy|eventbrite|ticketmaster|undertheradar\.co\.nz\/ticket|bigtix|ticketweb|dashticket|lemontree|tickettailor|ticketsrus|eventix|ticketbooth|bookme|ticketdirect|ticketpro|ticketmatic|ticketspace|ticketlink|seetickets|ticketline)/i;
export const classify = (u) => {
  let h; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return null; }
  if (/undertheradar\.co\.nz$/.test(h) && !/ticket/i.test(u)) return null;
  if (/instagram\.com$/.test(h)) return /undertheradar|utrnz/i.test(u) ? null : 'ig';
  if (/facebook\.com$|fb\.me$|fb\.com$/.test(h)) return /undertheradar|utrnz/i.test(u) ? null : 'fb';
  if (/spotify\.com$/.test(h)) return 'spotify';
  if (/bandcamp\.com$/.test(h)) return 'bandcamp';
  if (/music\.apple\.com$|itunes\.apple\.com$/.test(h)) return 'apple';
  if (/youtube\.com$|youtu\.be$/.test(h)) return 'youtube';
  if (TICKET_HOSTS.test(u)) return 'ticket';
  return 'web';
};
export const linksOf = (html) => {
  const i = html.search(/>\s*Links\s*</i); if (i < 0) return [];
  let seg = html.slice(i, i + 6000); const e = seg.search(/Subscribe\/Follow|>\s*Tags\s*<|Set Gig Reminders/i); if (e > 0) seg = seg.slice(0, e);
  const out = []; for (const m of seg.matchAll(/href="(https?:\/\/[^"]+)"/gi)) { const u = m[1].replace(/&amp;/g, '&'); if (!out.includes(u)) out.push(u); } return out;
};
const GENRES = new Set(['alternative', 'rock', 'pop', 'punk', 'metal', 'hardcore', 'indie', 'hip hop', 'hip-hop', 'electronic', 'dance', 'jazz', 'blues', 'folk', 'country', 'reggae', 'dub', 'ska', 'soul', 'funk', 'rnb', 'r&b', 'classical', 'experimental', 'ambient', 'techno', 'house', 'drum and bass', 'dnb', 'singer-songwriter', 'world', 'roots', 'covers', 'tribute', 'comedy', 'kids', 'festival', 'noise', 'psych', 'garage', 'goth', 'emo', 'shoegaze', 'lo-fi', 'acoustic', 'dj', 'electro', 'trance', 'latin', 'gospel', 'hard rock', 'heavy metal', 'death metal', 'black metal', 'post-punk', 'grunge']);
/* UTR prints the ticket link as plain text ("Tickets: https://...") with no anchor, so look through the page text for a ticketing URL too */
const textTicket = (L, html) => {
  const cands = [];
  for (const x of L) { if (/^tickets?\b|buy tickets|tickets?:/i.test(x)) for (const m of x.matchAll(/https?:\/\/[^\s"'<>)]+/g)) cands.push(m[0]); }
  for (const m of String(html).matchAll(/https?:\/\/[^\s"'<>)]+/g)) cands.push(m[0]);
  for (const u0 of cands) { const u = u0.replace(/&amp;/g, '&').replace(/[.,;]+$/, ''); if (TICKET_HOSTS.test(u) && !/undertheradar\.co\.nz(?!\/ticket)/i.test(u)) return u; }
  return '';
};
export const parseGig = (html, url) => {
  const L = textLines(html);
  const t = /<title>([^<]*)<\/title>/i.exec(html); const og = /property="og:title"\s+content="([^"]*)"/i.exec(html);
  let title = (og && og[1]) || (t && t[1]) || ''; title = title.replace(/\s*[|\-–]\s*(UnderTheRadar|Under The Radar).*$/i, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim();
  const wh = after(L, 'When', ['where']); const date = parseDate(wh && wh[0]);
  const wr = after(L, 'Where', ['doors', 'gig starts', 'entry', 'cover', 'share', 'info_outline']) || [];
  const wtxt = wr.join(' ').replace(/\s*,\s*/g, ', ').replace(/,\s*$/, ''); const parts = wtxt.split(',').map((x) => x.trim()).filter(Boolean);
  const venue = parts[0] || '', cparts = parts.slice(1).filter((x) => !/^(new zealand|nz|aotearoa)$/i.test(x)), city = cparts.length ? cparts[cparts.length - 1] : '';
  const g = (lab) => { const a = after(L, lab, ['doors', 'gig starts', 'entry', 'cover', 'share', 'gig information', 'when', 'where']); return a && a[0] ? a[0] : ''; };
  const doors = g('Doors open'), start = g('Gig starts'), entry = g('Entry');
  /* the event's own blurb: the Gig information text, else the page description */
  let desc = ''; { const gi = after(L, 'Gig information', ['tags', 'share', 'links', 'comments', 'when', 'where', 'doors', 'entry']); if (gi && gi.length) desc = gi.join(' ').replace(/\s+/g, ' ').trim(); if (!desc) { const od = /property="og:description"\s+content="([^"]*)"/i.exec(html) || /name="description"\s+content="([^"]*)"/i.exec(html); if (od) desc = od[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim(); } if (desc.length > 600) desc = desc.slice(0, 597).replace(/\s+\S*$/, '') + '...'; if (/^(see|find) .*under the radar/i.test(desc) || desc.length < 25) desc = ''; }
  let price = g('Cover charge*') || g('Cover charge'); if (!price) { const f = L.find((x) => /^FREE!?$/i.test(x)); if (f) price = 'Free'; }
  /* Tags: on the real page each tag is often its own line (alternative / punk / S.H.E / Marichiweu ...), so read every line until the footer, not just the first. */
  const ti = L.findIndex((x) => /^Tags$/i.test(x)); let tags = [];
  if (ti >= 0) { for (let i = ti + 1; i < Math.min(L.length, ti + 25); i++) { const x = L[i]; if (!x || (x.length > 40 && !(x.includes(',') && x.length < 200 && !/[.!?]\s/.test(x))) || /[!?]$/.test(x) || /^(subscribe|follow|share|links?|comments?|report|advertise|contact|about|privacy|terms|more|back to)/i.test(x)) break; tags.push(...x.split(',').map((y) => y.trim()).filter(Boolean)); } }
  const genres = tags.filter((x) => GENRES.has(x.toLowerCase()) || (x === x.toLowerCase() && x.length < 18)).map((x) => x.replace(/\b\w/g, (c) => c.toUpperCase()));
  const acts = tags.filter((x) => !(GENRES.has(x.toLowerCase()) || (x === x.toLowerCase() && x.length < 18)));
  const links = linksOf(html).map((u) => [classify(u), u]).filter((x) => x[0]);
  const pick = (k) => { const f = links.find((x) => x[0] === k); return f ? f[1] : ''; };
  const idm = /\/gig\/(\d+)\//.exec(url || ''); 
  return { id: idm ? idm[1] : '', title, desc, date, venue, city, doors, start, entry, price, genres, acts, ticket: pick('ticket') || textTicket(L, html), ig: pick('ig'), fb: pick('fb'), spotify: pick('spotify'), bandcamp: pick('bandcamp'), apple: pick('apple'), web: pick('web'), youtube: pick('youtube'), poster: ((/property="og:image"\s+content="([^"]+)"/i.exec(html) || [])[1] || '').replace(/&amp;/g, '&'), page: url };
};
export const actFromTitle = (title) => String(title || '').split(/\s+[-–—]\s+|\s*:\s+|\s+\(/)[0].replace(/^["'‘’“”]|["'‘’“”]$/g, '').replace(/\s*[(\[]?\s*(?:(?:live\s+)?dj\s*sets?|club\s+set|extended\s+set)\s*[)\]]?\s*$/i, '').trim();
export const norm = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');

/* A listing title often names several bands ("Alien Eye with Crying Practice"). The act is the headliner and the rest go in "with".
   Only unambiguous separators split: with, w/, wsg, feat/ft, plus, " + ", and a comma line-up. "&" and "and" are left alone because many bands have them in their name. */
const EVENTY = /\b(xmas|christmas|party|night|session|carols?|celebrate|album|tour|presents|pre[- ]?release|swap|market|evening|festival|birthday)\b/i;
import fs from 'node:fs';
/* tools/act-overrides.json: { "Exact listing title": { "act": "...", "with": "w/ ..." } }. Use it for bands with + or with in their name, or to force a split. */
let OVR = {}; try { OVR = JSON.parse(fs.readFileSync(new URL('./act-overrides.json', import.meta.url), 'utf8')); } catch (e) { /* none yet */ }
export function splitBill(raw) {
  let t = String(raw || '').replace(/\s*\|.*$/, '').replace(/\s+/g, ' ').trim();
  const ov = OVR[String(raw || '').trim()] || OVR[t]; if (ov) return { act: ov.act, with: ov.with || '' };
  const out = (a, rest) => ({ act: a.trim(), with: rest.length ? 'w/ ' + rest.slice(0, 4).join(', ') : '' });
  const tidy = (s) => s.replace(/^(special guests?|guests?)\s+/i, '').trim();
  const supports = (s) => tidy(s).split(/\s*,\s*|\s+\+\s+/).map((x) => tidy(x)).filter((x) => x.length > 1);
  const m = t.match(/^(.{2,60}?)\s+(?:with|w\/|wsg|feat\.?|ft\.?|featuring|plus|\+|supported by|supporting)\s+(.+)$/i);
  if (m) {
    const left = m[1].trim(), words = left.split(/\s+/).length;
    const plusName = /^\+$/.test(m[0].replace(/^.*?\s(\+|with|w\/|wsg|feat\.?|ft\.?|featuring|plus|supported by|supporting)\s.*$/i, '$1')) && words === 1 && /^the\s/i.test(m[2]); /* Florence + The Machine */
    if (words <= 5 && !EVENTY.test(left) && !plusName) { const rest = supports(m[2]); if (rest.length) return out(left, rest); }
  }
  const parts = t.split(/\s*,\s*/);
  if (parts.length >= 3 && parts.every((p) => p.split(/\s+/).length <= 7 && p.length > 1) && !EVENTY.test(t)) {
    const last = parts[parts.length - 1].replace(/^(and|&)\s+/i, '');
    const rest = [...parts.slice(1, -1), ...last.split(/\s+&\s+|\s+and\s+/i)].map((x) => x.trim()).filter(Boolean);
    return out(parts[0], rest);
  }
  return { act: t, with: '' };
}
