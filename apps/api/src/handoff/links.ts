import {
  airportForCity,
  flyersOf,
  roomsOf,
  type EndpointOutput,
  type EndpointRegistry,
  type Item,
  type TripDocument,
} from '@snaptrip/shared';

type Links = EndpointOutput<(typeof EndpointRegistry)['handoff']['links']>;
type Link = Links[number];

const PAGES = {
  traveloka: {
    flight: 'https://www.traveloka.com/en-id/flight',
    stay: 'https://www.traveloka.com/en-id/hotel',
    other: 'https://www.traveloka.com/en-id/activities',
  },
  tiket: {
    flight: 'https://www.tiket.com/pesawat',
    stay: 'https://www.tiket.com/hotel',
    other: 'https://www.tiket.com/to-do',
  },
} as const;
const BOOKING = 'https://www.booking.com/searchresults.html';

const dash = (date: string) => date.split('-').map(Number).reverse().join('-');

/**
 * Where to book one stop. Addresses are built here, never by a model. Until someone has checked the
 * templates in a browser (`prefill` false), they lead to the search page of each site.
 */
export function bookingLinks(doc: TripDocument, item: Item, prefill: boolean): Links {
  const kind = item.type === 'flight' ? 'flight' : item.type === 'stay' ? 'stay' : 'other';
  const plain = (ota: 'traveloka' | 'tiket'): Link => ({
    ota,
    url: PAGES[ota][kind],
    prefilled: false,
  });
  if (kind === 'flight') {
    return (prefill && flightLinks(doc)) || [plain('traveloka'), plain('tiket')];
  }
  if (kind === 'other') return [plain('traveloka'), plain('tiket')];
  return [stayLink(doc, item, prefill), plain('traveloka'), plain('tiket')];
}

function flightLinks(doc: TripDocument): Links | null {
  const { brief } = doc;
  const dates = brief.dates.value;
  const from = airportForCity(brief.origin.value);
  const to = airportForCity(brief.destinations.value[0]);
  if (!dates || !from || !to) return null;
  const { adults, children, infants } = flyersOf(doc);
  const traveloka = new URL('https://www.traveloka.com/en-id/flight/fulltwosearch');
  traveloka.search = new URLSearchParams({
    ap: `${from}.${to}`,
    dt: `${dash(dates.startDate)}.${dash(dates.endDate)}`,
    ps: `${adults}.${children}.${infants}`,
    sc: 'ECONOMY',
  }).toString();
  const tiket = new URL('https://www.tiket.com/pesawat/search');
  tiket.search = new URLSearchParams({
    d: from,
    a: to,
    dType: 'AIRPORT',
    aType: 'AIRPORT',
    date: dates.startDate,
    ret_date: dates.endDate,
    adult: String(adults),
    child: String(children),
    infant: String(infants),
    class: 'economy',
  }).toString();
  return [
    { ota: 'traveloka', url: traveloka.toString(), prefilled: true },
    { ota: 'tiket', url: tiket.toString(), prefilled: true },
  ];
}

function stayLink(doc: TripDocument, item: Item, prefill: boolean): Link {
  const { brief } = doc;
  const place = brief.destinations.value[0];
  if (!prefill || !place) {
    return { ota: 'booking', url: 'https://www.booking.com/', prefilled: false };
  }
  const { adults, children } = brief.travelers.value;
  const [checkIn, checkOut] = [
    item.startDate ?? brief.dates.value?.startDate,
    item.endDate ?? brief.dates.value?.endDate,
  ];
  const url = new URL(BOOKING);
  url.search = new URLSearchParams({
    ss: place,
    ...(checkIn && checkOut && { checkin: checkIn, checkout: checkOut }),
    group_adults: String(adults),
    ...(children && { group_children: String(children) }),
    no_rooms: String(roomsOf(doc, item)),
    selected_currency: 'IDR',
  }).toString();
  return { ota: 'booking', url: url.toString(), prefilled: true };
}
