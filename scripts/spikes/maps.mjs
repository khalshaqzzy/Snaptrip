// Probes Routes v2 regional capability and minimal Places field masks. Prints status only.
const key = process.env.GOOGLE_MAPS_SERVER_API_KEY;
const post = async (url, mask, body) => {
  const t0 = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': key,
      'x-goog-fieldmask': mask,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, json: await res.json(), ms: (performance.now() - t0) | 0 };
};
const point = ([latitude, longitude]) => ({ location: { latLng: { latitude, longitude } } });
// Independently chosen public landmarks/coordinates.
const cities = {
  Jakarta: [
    [-6.1754, 106.8272],
    [-6.2251, 106.8],
  ],
  Bali: [
    [-8.7185, 115.1686],
    [-8.5069, 115.2625],
  ],
  Yogyakarta: [
    [-7.7926, 110.3658],
    [-7.752, 110.4915],
  ],
  Singapore: [
    [1.2834, 103.8607],
    [1.3521, 103.8198],
  ],
  Tokyo: [
    [35.6812, 139.7671],
    [35.6595, 139.7005],
  ],
  Seoul: [
    [37.5547, 126.9707],
    [37.5796, 126.977],
  ],
  Paris: [
    [48.8584, 2.2945],
    [48.8606, 2.3376],
  ],
};
const modes = ['DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK', 'BICYCLE'];
const departure = new Date(Date.now() + 7 * 864e5);
departure.setUTCHours(3, 0, 0, 0);

const rows = await Promise.all(
  Object.entries(cities).map(async ([city, [a, b]]) => {
    const cells = await Promise.all(
      modes.map(async (travelMode) => {
        const r = await post(
          'https://routes.googleapis.com/directions/v2:computeRoutes',
          'routes.duration',
          {
            origin: point(a),
            destination: point(b),
            travelMode,
            ...(travelMode === 'TRANSIT' && { departureTime: departure.toISOString() }),
          },
        );
        if (r.status !== 200) return `${travelMode}=HTTP${r.status}`;
        return `${travelMode}=${r.json.routes?.[0]?.duration ? 'yes' : 'EMPTY'}`;
      }),
    );
    return `${city}: ${cells.join(' ')}`;
  }),
);
console.log(rows.join('\n'));

const search = await post(
  'https://places.googleapis.com/v1/places:searchText',
  'places.id,places.location',
  { textQuery: 'temple in Ubud Bali', pageSize: 3 },
);
console.log(
  `Places searchText status=${search.status} results=${search.json.places?.length ?? 0} ${search.ms}ms`,
);
const id = search.json.places?.[0]?.id;
if (id) {
  const res = await fetch(`https://places.googleapis.com/v1/places/${id}`, {
    headers: {
      'x-goog-api-key': key,
      'x-goog-fieldmask': 'id,regularOpeningHours.periods,utcOffsetMinutes',
    },
  });
  const json = await res.json();
  console.log(
    `Places details status=${res.status} periods=${Boolean(json.regularOpeningHours?.periods)}`,
  );
}
