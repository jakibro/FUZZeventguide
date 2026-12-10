/* Turns hand-typed weekly gig guides (data/hand-guides/*.json, e.g. read off a printed poster) into guides/hand.js for the map.
   Venues already in the other guides reuse their pin; new ones are looked up on OpenStreetMap (Nominatim, cached, within 30 km of the city). No pin found = gig left out and listed in the log.
   Gigs at a venue on a date the scanned guides already cover are skipped, so nothing doubles up. Plain code, no AI. */
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const UA = 'FUZZ-prototype/1.0 (https://jakibro.github.io/FUZZeventguide/; jakibro on GitHub)';
const norm = (x) => String(x || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const vc = readJSON('data/venue-cache.json', {});
const hav = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(((a + c) / 2) * r); return Math.hypot(x, y) * 6371; };
const nom = async (q) => { await sleep(1100); try { const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'json', limit: '5', addressdetails: '1', countrycodes: 'nz' }), { headers: { 'User-Agent': UA } }); return r.ok ? await r.json() : []; } catch (e) { return []; } };
/* venues + dates already covered by the scanned guides */
const known = new Map(), have = new Set();
for (const f of ['guides/auto.js', 'guides/eventfinda.js']) { try { const s = fs.readFileSync(f, 'utf8'); for (const g of JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))) for (const x of g.gigs || []) { const v = (g.venues || {})[x.venue]; if (v && v.name && v.lat != null) { known.set(norm(v.name), v); have.add(norm(v.name) + '|' + x.date); } } } catch (e) { /* skip */ } }
const outV = {}, outG = []; const log = { skippedDup: 0, noPin: new Set(), kept: 0 };
for (const f of fs.readdirSync('data/hand-guides').filter((x) => x.endsWith('.json')).sort()) {
  const G = readJSON('data/hand-guides/' + f, null); if (!G) continue; const city = G.city || '';
  let cc = null; if (city) { const ck = 'city|' + norm(city); if (vc[ck]) cc = vc[ck]; else { const j = await nom(city + ', New Zealand'); if (j[0]) { cc = [+j[0].lat, +j[0].lon]; vc[ck] = cc; } } }
  const pin = {};
  for (const [name, h] of Object.entries(G.venues || {})) {
    const kv = known.get(norm(name)); if (kv) { pin[name] = { name: kv.name, street: kv.street, lat: kv.lat, lon: kv.lon }; continue; }
    const ck = 'hand|' + norm(name) + '|' + norm(city); if (vc[ck]) { pin[name] = vc[ck]; continue; }
    for (const q of [h.street ? `${name}, ${h.street}, ${city}, New Zealand` : '', `${name}, ${city}, New Zealand`, `${name} ${city}`, h.street ? `${h.street}, ${city}, New Zealand` : ''].filter(Boolean)) {
      const j = await nom(q), ok = j.find((x) => !cc || hav(cc[0], cc[1], +x.lat, +x.lon) < 30);
      if (ok) { const a = ok.address || {}; vc[ck] = { name, street: h.street || a.road || a.suburb || city, lat: +(+ok.lat).toFixed(6), lon: +(+ok.lon).toFixed(6) }; pin[name] = vc[ck]; break; }
    }
    if (!pin[name]) log.noPin.add(name);
  }
  for (const g of G.gigs || []) {
    if (g.date < today) continue; const p = pin[g.venue]; if (!p) continue;
    if (have.has(norm(p.name) + '|' + g.date)) { log.skippedDup++; continue; }
    const vk = 'hv-' + norm(p.name).slice(0, 20) + norm(city).slice(0, 4); outV[vk] = { name: p.name, street: p.street, lat: p.lat, lon: p.lon };
    const id = 'hg' + [...(vk + g.date + norm(g.act))].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
    const rec = { id, date: g.date, venue: vk, act: g.act, with: g.with && g.with.length ? 'w/ ' + g.with.join(', ') : '', kind: g.kind || 'band', genre: g.genre || '', time: g.time || '', start: g.time ? 'Starts ' + g.time : 'Time not listed', url: '', src: G.src };
    if (g.ev) rec.ev = g.ev; if (g.with && g.with.length) rec.lineup = [g.act, ...g.with]; outG.push(rec); log.kept++;
  }
}
fs.writeFileSync('data/venue-cache.json', JSON.stringify(vc));
fs.writeFileSync('guides/hand.js', "/* Written by tools/handguide.mjs from data/hand-guides/*.json (hand-typed weekly guides). */\nwindow.FUZZ_GUIDES = (window.FUZZ_GUIDES || []).concat([" + JSON.stringify({ src: 'Hand-typed guides', venues: outV, gigs: outG }) + "]);\n");
console.log('gigs kept', log.kept, '· already covered', log.skippedDup, '· venues with no pin:', [...log.noPin].join(', ') || 'none');
