/* Weekly gig guide data. Add a week by adding gigs here (or a new file next to this one and a script tag for it).
   Each gig: id (unique), date 'YYYY-MM-DD', venue (an existing venue key, or one defined under venues), act, with, kind ('band' | 'dj' | 'other'), genre,
   optional: time, start, utr (ticket link), url, fb.
   New venues: venues: { key: { name, street, lat, lon } }
   Example:
   { src: 'The Image gig guide #322',
     venues: { exv: { name: 'Example Venue', street: 'Cuba St', lat: -41.2935, lon: 174.7745 } },
     gigs: [ { id: 'exv-wed', date: '2026-12-16', venue: 'exv', act: 'Example Act', with: 'w/ Support', kind: 'band', genre: 'Indie', utr: 'https://...' } ] } */
window.FUZZ_GUIDES = [];
