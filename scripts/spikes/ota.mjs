// Checks that pre-filled OTA search URLs resolve. Bot protection can still answer 403 to a script,
// so a browser check is required before a template counts as verified.
const urls = {
  'Traveloka flight':
    'https://www.traveloka.com/en-id/flight/fulltwosearch?ap=CGK.DPS&dt=12-2-2027.15-2-2027&ps=2.0.0&sc=ECONOMY',
  'tiket.com flight':
    'https://www.tiket.com/pesawat/search?d=CGK&a=DPS&dType=AIRPORT&aType=AIRPORT&date=2027-02-12&ret_date=2027-02-15&adult=2&child=0&infant=0&class=economy',
  'Booking.com stay':
    'https://www.booking.com/searchresults.html?ss=Ubud&checkin=2027-02-12&checkout=2027-02-15&group_adults=2&no_rooms=1&selected_currency=IDR',
  'Traveloka home': 'https://www.traveloka.com/en-id/flight',
  'tiket.com home': 'https://www.tiket.com/pesawat',
};
await Promise.all(
  Object.entries(urls).map(async ([name, url]) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const kept = new URL(r.url).search.length > 1;
      console.log(
        `${name}: HTTP ${r.status} redirected=${r.redirected} path=${new URL(r.url).pathname} queryKept=${kept}`,
      );
    } catch (e) {
      console.log(`${name}: FAIL ${e.message}`);
    }
  }),
);
