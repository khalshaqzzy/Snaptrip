/** An answer of the flight search, in the shape its MCP server uses. */
export const kiwiAnswer = (body: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { isError: false, content: [{ type: 'text', text: JSON.stringify(body) }] },
});

export const kiwiDown = () => kiwiAnswer({ error: 'Search is unavailable', itineraries: [] });

const segment = (from: string, to: string, departs: string, arrives: string, number: string) => ({
  from,
  to,
  carrier: number.slice(0, 2),
  carrierName: `Airline ${number.slice(0, 2)}`,
  flightNumber: number.slice(2),
  departureTime: departs,
  arrivalTime: arrives,
});

/** Jakarta to Bali and back, on the dates of `plannedTrip`. */
export const itinerary = (price: number, number = 'QZ104', more: object = {}) => ({
  id: `kiwi-${number}`,
  price,
  bookingUrl: `https://www.kiwi.com/deep?flight=${number}`,
  baggage: { checkedBag: 0 },
  outbound: {
    segments: [segment('CGK', 'DPS', '2027-02-12T07:50:00', '2027-02-12T10:45:00', number)],
  },
  inbound: {
    segments: [segment('DPS', 'CGK', '2027-02-15T18:10:00', '2027-02-15T19:05:00', `${number}0`)],
  },
  ...more,
});

export const kiwiFares = (...itineraries: unknown[]) =>
  kiwiAnswer({ error: null, currency: 'IDR', itineraries, resultsCount: itineraries.length });
