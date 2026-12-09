/* Appends a count of what is in the data right now to data/activity-log.json, so Backstage can show what each action changed.
   Usage: node tools/snapshot.mjs "Scan Eventfinda" */
import fs from 'node:fs';
const name = process.argv[2] || 'unknown';
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const gigsOf = (f) => { const s = read(f); try { const g = JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))[0]; return (g.gigs || []).filter((x) => !x.date || x.date >= today); } catch (e) { return []; } };
const mapSize = (f) => { const s = read(f); const m = /\|\|\s*\{\}\)?,\s*\{/.exec(s); if (!m) return 0; const i = m.index + m[0].length - 1; try { return Object.keys(JSON.parse(s.slice(i, s.lastIndexOf('}') + 1))).length; } catch (e) { return 0; } };
const a = gigsOf('guides/auto.js'), e = gigsOf('guides/eventfinda.js');
/* all-time ledger: every gig id ever seen, with the day we first saw it. data/gig-ledger.json = { id: [firstSeen, source, gigDate] } */
const allOf = (f) => { const s = read(f); try { const g = JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))[0]; return g.gigs || []; } catch (x) { return []; } };
let ledger = {}; try { ledger = JSON.parse(read('data/gig-ledger.json') || '{}'); } catch (x) {}
const todayStr = new Date().toISOString().slice(0, 10);
for (const [f, src] of [['guides/auto.js', 'u'], ['guides/eventfinda.js', 'e']]) for (const g of allOf(f)) { const k = src + (g.id || ''); if (g.id && !ledger[k]) ledger[k] = [todayStr, src, g.date || '']; }
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/gig-ledger.json', JSON.stringify(ledger));
const L2 = Object.values(ledger);
const c = {
  gigs_utr: a.length, gigs_eventfinda: e.length, ever_utr: L2.filter((x) => x[1] === 'u').length, ever_eventfinda: L2.filter((x) => x[1] === 'e').length,
  with_ticket_link: [...a, ...e].filter((g) => g.utr).length,
  previews: mapSize('guides/previews.js'), genres: mapSize('guides/genres.js'), bandcamp: mapSize('guides/bandcamp.js'),
  social_links: mapSize('guides/sociallinks.js'), social_links2: mapSize('guides/sociallinks2.js'), artist_links: mapSize('guides/artistlinks.js'),
  spotify_photos: mapSize('guides/spotifyimages.js'), wikipedia: mapSize('guides/wikimedia.js'), venue_photos: mapSize('guides/venuephotos.js')
};
let log = []; try { log = JSON.parse(read('data/activity-log.json') || '[]'); } catch (x) {}
log.push({ at: new Date().toISOString(), name, c }); log = log.slice(-150);
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/activity-log.json', JSON.stringify(log));
console.log('snapshot', name, JSON.stringify(c));
