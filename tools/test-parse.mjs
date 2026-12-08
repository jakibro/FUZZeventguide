import { parseGig } from './parse.mjs';
const html = `<html><head><title>Search For Yeti - Dark So Soon Aotearoa Tour | UnderTheRadar</title></head><body>
<h2>When</h2><p>Thu May 8th, 2025</p><h2>Where</h2><p>Meow,</p><p>Wellington</p>
<div>Doors open</div><div>7:00pm</div><div>Gig starts</div><div>8:00pm</div><div>Entry</div><div>R18</div><div>Cover charge*</div><div>$20</div><div>*Guide only</div><div>Share This Gig</div>
<h3>Links</h3><ul><li><a href="https://meow.flicket.co.nz/events/b7755b78/reservation">meow.flicket.co.nz/event...</a></li><li><a href="https://searchforyeti.nz">searchforyeti.nz</a></li><li><a href="https://instagram.com/dropperband">instagram.com/dropperband</a></li></ul>
<h3>Tags</h3><div>alternative, pop, rock, Search For Yeti, Dropper, Persimmon</div><div>Subscribe/Follow Us</div></body></html>`;
const g = parseGig(html, 'https://www.undertheradar.co.nz/gig/95937/Voom.utr');
console.log(JSON.stringify(g, null, 1));
const ok = g.date === '2025-05-08' && g.venue === 'Meow' && g.city === 'Wellington' && g.doors === '7:00pm' && g.price === '$20' && g.ticket.includes('flicket') && g.ig.includes('dropperband') && g.acts[0] === 'Search For Yeti' && g.genres.includes('Rock');
console.log(ok ? 'PARSE OK' : 'PARSE FAIL'); process.exit(ok ? 0 : 1);
