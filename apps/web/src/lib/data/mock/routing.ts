import {
  allLegIds,
  deriveLegs,
  distanceKm,
  legId,
  resolveMode,
  SnaptripError,
  supportsMode,
  type EphemeralLiveContext,
  type Item,
  type KnownRegion,
  type LatLng,
  type LiveLeg,
  type RoutedMode,
  type TravelMode,
  type TripDocument,
} from '@snaptrip/shared';
import { AIRPORT_LOCATIONS, cityCentre, offsetNear, resolveLivePlace } from './places.js';

const SPEED_KMH: Record<RoutedMode, number> = {
  DRIVE: 24,
  TWO_WHEELER: 28,
  TRANSIT: 20,
  WALK: 4.6,
  BICYCLE: 13,
};

const FIXED_OVERHEAD_MIN: Record<RoutedMode, number> = {
  DRIVE: 4,
  TWO_WHEELER: 2,
  TRANSIT: 8,
  WALK: 0,
  BICYCLE: 0,
};

const MAX_LOCAL_STRAIGHT_KM = 60;

export function regionForCity(city: string | null | undefined): KnownRegion | null {
  if (!city) return null;
  const c = city.trim().toLowerCase();
  if (
    [
      'bali',
      'ubud',
      'jakarta',
      'yogyakarta',
      'bandung',
      'lombok',
      'labuan bajo',
      'surabaya',
      'semarang',
      'solo',
      'malang',
      'bromo',
      'lake toba',
      'samosir',
      'raja ampat',
      'waisai',
      'bogor',
      'medan',
    ].some((k) => c.includes(k))
  ) {
    return 'indonesia';
  }
  if (c.includes('singapore')) return 'singapore';
  if (['tokyo', 'kyoto', 'osaka'].some((k) => c.includes(k))) return 'japan';
  if (['seoul', 'busan'].some((k) => c.includes(k))) return 'south_korea';
  if (['paris', 'lyon'].some((k) => c.includes(k))) return 'france';
  return null;
}

function itemLocation(item: Item, side: 'from' | 'to', city: string | null): LatLng | null {
  if (item.type === 'flight' && item.flight) {
    const iata = side === 'from' ? item.flight.to : item.flight.from;
    return AIRPORT_LOCATIONS[iata] ?? cityCentre(city);
  }
  if (item.placeId) {
    return resolveLivePlace(item.placeId, city)?.location ?? null;
  }
  const centre = cityCentre(city);
  return centre ? offsetNear(centre, item.id) : null;
}

function transitDetails(
  city: string | null,
  durationMin: number,
  fromLabel: string,
  toLabel: string,
): Pick<LiveLeg, 'steps' | 'fare'> {
  const c = city?.trim().toLowerCase() ?? '';
  const walkStart = Math.max(2, Math.min(6, Math.round(durationMin * 0.2)));
  const walkEnd = Math.max(2, Math.min(6, Math.round(durationMin * 0.2)));
  const rideMin = Math.max(4, durationMin - walkStart - walkEnd);
  const stopCount = Math.max(2, Math.min(12, Math.round(rideMin / 3)));

  if (c.includes('singapore')) {
    return {
      steps: [
        {
          kind: 'walk',
          durationMin: walkStart,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'ride',
          durationMin: rideMin,
          line: 'Downtown Line',
          vehicle: 'MRT',
          fromStop: `${fromLabel.split(' ')[0]} MRT`,
          toStop: `${toLabel.split(' ')[0]} MRT`,
          headsign: 'Expo',
          stopCount,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'walk',
          durationMin: walkEnd,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
      ],
      fare: { amount: Number((1.4 + stopCount * 0.15).toFixed(2)), currency: 'SGD' },
    };
  }
  if (c.includes('jakarta')) {
    return {
      steps: [
        {
          kind: 'walk',
          durationMin: walkStart,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'ride',
          durationMin: rideMin,
          line: 'MRT North-South',
          vehicle: 'MRT',
          fromStop: 'Bundaran HI',
          toStop: 'Blok M',
          headsign: 'Lebak Bulus',
          stopCount,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'walk',
          durationMin: walkEnd,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
      ],
      fare: { amount: 7000, currency: 'IDR' },
    };
  }
  if (c.includes('seoul')) {
    return {
      steps: [
        {
          kind: 'walk',
          durationMin: walkStart,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'ride',
          durationMin: rideMin,
          line: 'Line 3',
          vehicle: 'Subway',
          fromStop: 'Gyeongbokgung',
          toStop: 'Chungmuro',
          headsign: 'Ogeum',
          stopCount,
          departureTime: null,
          arrivalTime: null,
        },
        {
          kind: 'walk',
          durationMin: walkEnd,
          line: null,
          vehicle: null,
          fromStop: null,
          toStop: null,
          headsign: null,
          stopCount: null,
          departureTime: null,
          arrivalTime: null,
        },
      ],
      fare: { amount: 1400, currency: 'KRW' },
    };
  }
  return { steps: [], fare: null };
}

export function computeLiveLeg(
  from: Item,
  to: Item,
  mode: TravelMode,
  city: string | null,
): LiveLeg {
  const betaNotice = mode === 'WALK' || mode === 'BICYCLE' || mode === 'TWO_WHEELER';
  if (mode === 'CUSTOM') {
    return {
      mode,
      status: 'unavailable',
      durationMin: null,
      distanceM: null,
      polyline: null,
      steps: [],
      fare: null,
      betaNotice: false,
      message: null,
    };
  }

  const region = regionForCity(city);
  if (supportsMode(region, mode) === false) {
    return {
      mode,
      status: 'unavailable',
      durationMin: null,
      distanceM: null,
      polyline: null,
      steps: [],
      fare: null,
      betaNotice,
      message: 'Live routing for this mode is not available in Snaptrip here',
    };
  }

  const fromLoc = itemLocation(from, 'from', city);
  const toLoc = itemLocation(to, 'to', city);
  if (!fromLoc || !toLoc) {
    return {
      mode,
      status: 'unavailable',
      durationMin: null,
      distanceM: null,
      polyline: null,
      steps: [],
      fare: null,
      betaNotice,
      message: 'Location is not known for one of these stops yet',
    };
  }

  const straightKm = distanceKm(fromLoc, toLoc);
  if (straightKm > MAX_LOCAL_STRAIGHT_KM) {
    return {
      mode,
      status: 'unavailable',
      durationMin: null,
      distanceM: null,
      polyline: null,
      steps: [],
      fare: null,
      betaNotice,
      message: 'These stops are over 60 km apart; add a flight or custom transfer',
    };
  }

  const distanceM = Math.max(150, Math.round(straightKm * 1000 * 1.35));
  const roadKm = distanceM / 1000;
  const durationMin = Math.max(
    1,
    Math.round((roadKm / SPEED_KMH[mode]) * 60 + FIXED_OVERHEAD_MIN[mode]),
  );
  const transit =
    mode === 'TRANSIT'
      ? transitDetails(city, durationMin, from.label, to.label)
      : { steps: [], fare: null };

  return {
    mode,
    status: 'ok',
    durationMin,
    distanceM,
    polyline: null,
    steps: transit.steps,
    fare: transit.fare,
    betaNotice,
    message: null,
  };
}

export function buildLiveContext(
  doc: TripDocument,
  now: string,
  checkingDayIds: string[] = [],
): EphemeralLiveContext {
  const city = doc.brief.destinations.value[0] ?? null;
  const live: EphemeralLiveContext = {
    now,
    places: {},
    legs: {},
    checkingDayIds: [...checkingDayIds],
  };

  const placeIds = [...new Set(Object.values(doc.items).flatMap((i) => i.placeId ?? []))];
  for (const id of placeIds) {
    const place = resolveLivePlace(id, city);
    if (place) live.places[id] = place;
  }

  for (const day of doc.days) {
    for (const leg of deriveLegs(doc, day)) {
      const fromLoc = itemLocation(leg.from, 'from', city);
      const toLoc = itemLocation(leg.to, 'to', city);
      const hintKm = fromLoc && toLoc ? distanceKm(fromLoc, toLoc) : null;
      const { mode } = resolveMode(doc, leg, { distanceKm: hintKm });
      live.legs[leg.id] = computeLiveLeg(leg.from, leg.to, mode, city);
    }
  }

  return live;
}

export function routeSingleLeg(
  doc: TripDocument,
  fromItemId: string,
  toItemId: string,
  mode: RoutedMode,
): LiveLeg {
  const from = doc.items[fromItemId];
  const to = doc.items[toItemId];
  if (!from || !to) throw new SnaptripError('NOT_FOUND', 'Stop not found');
  if (!allLegIds(doc).has(legId(fromItemId, toItemId))) {
    throw new SnaptripError('VALIDATION', 'These stops are not next to each other');
  }
  const city = doc.brief.destinations.value[0] ?? null;
  return computeLiveLeg(from, to, mode, city);
}
