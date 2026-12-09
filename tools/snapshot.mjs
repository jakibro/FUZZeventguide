/* Appends a count of what is in the data right now to data/activity-log.json, so Backstage can show what each action changed.
   Usage: node tools/snapshot.mjs "Scan Eventfinda" */
import fs from 'node:fs';
const name = process.argv[2] || 'unknown';
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
const gigsOf = (f) => { const s = read(f); try { const g = JSON.parse(s.slice(s.indexOf('.concat(') + 8, s.lastIndexOf(')')))[0]; return (g.gigs || []).filter((x) => !x.date || x.date >= today); } catch (e) { return []; } };
const mapSize = (f) => { const s = read(f); const m = /\|\|\s*\{\}\)?,\s*\{/.exec(s); if (!m) return 0; const i = m.index + m[0].length - 1; try { return Object.keys(JSON.parse(s.slice(i, s.lastIndexOf('}') + 1))).length; } catch (e) { return 0; } };
const a = gigsOf('guides/auto.js'), e = gigsOf('guides/eventfinda.js');
const c = {
  gigs_utr: a.length, gigs_eventfinda: e.length,
  with_ticket_link: [...a, ...e].filter((g) => g.utr).length,
  previews: mapSize('guides/previews.js'), genres: mapSize('guides/genres.js'), bandcamp: mapSize('guides/bandcamp.js'),
  social_links: mapSize('guides/sociallinks.js'), artist_links: mapSize('guides/artistlinks.js'),
  spotify_photos: mapSize('guides/spotifyimages.js'), wikipedia: mapSize('guides/wikimedia.js'), venue_photos: mapSize('guides/venuephotos.js')
};
let log = []; try { log = JSON.parse(read('data/activity-log.json') || '[]'); } catch (x) {}
log.push({ at: new Date().toISOString(), name, c }); log = log.slice(-150);
fs.mkdirSync('data', { recursive: true }); fs.writeFileSync('data/activity-log.json', JSON.stringify(log));
console.log('snapshot', name, JSON.stringify(c));
