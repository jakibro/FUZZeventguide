import { parseGig } from './parse.mjs';
const html = `<html><head><title>Fight For The Fire Fighters | UnderTheRadar</title></head><body>
<h2>When</h2><p>Wed Dec 9th, 2026</p><h2>Where</h2><p>Valhalla,</p><p>Wellington</p>
<div>Doors open</div><div>8:00pm</div><div>Entry</div><div>R18</div><div>Cover charge*</div><div>$10</div><div>Share This Gig</div>
<h3>Tags</h3><ul><li><a>alternative</a></li><li><a>art/noise</a></li><li><a>metal</a></li><li><a>punk/hardcore</a></li><li><a>rock</a></li><li><a>S.H.E</a></li><li><a>Marichiweu</a></li><li><a>Adoneye</a></li></ul><div>Subscribe/Follow Us</div></body></html>`;
const g = parseGig(html, 'https://www.undertheradar.co.nz/gig/105392/Fight-For-The-Fire-Fighters.utr');
console.log(JSON.stringify({ acts: g.acts, genres: g.genres }));
const ok = g.acts.join('|') === 'S.H.E|Marichiweu|Adoneye' && g.genres.length === 5;
console.log(ok ? 'LINES OK' : 'LINES FAIL'); process.exit(ok ? 0 : 1);
