import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { allLegIds, deriveLegs, type Item, type LatLng } from '@snaptrip/shared';
import {
  ArrowSquareOutIcon,
  CrosshairSimpleIcon,
  MinusIcon,
  PlusIcon,
} from '@phosphor-icons/react';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { minutes, plural } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayStrip } from '../../ui/day.js';
import { Koper } from '../../ui/koper.js';
import { Obj, objectFor, ObjTile } from '../../ui/objects.js';
import { numbered, setDesk, showItem, stripDays, useDesk, useTrip } from './context.js';
import { MODES } from '../../lib/modes.js';
import { mapsLink, placeMapsLink, placeName, ridesOfDay, unsettled } from './rides.js';

const KEY = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_API_KEY;
const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID;
const LINE = ['#2672dd', '#568f0e', '#d43a85', '#a07400', '#0b8a74', '#cf5518', '#7850cf'];

interface Pin {
  item: Item;
  at: LatLng;
  day: number;
  number: number | undefined;
}

function usePins(): { pins: Pin[]; missing: Item[]; day: number } {
  const { doc, live } = useTrip();
  const chosen = useDesk((s) => s.day);
  const day = Math.min(Math.max(chosen, 1), Math.max(1, doc.days.length));
  return useMemo(() => {
    const all = doc.days.flatMap((d, i) => numbered(doc, d.id).map((s) => ({ ...s, day: i + 1 })));
    const pins = all.flatMap(({ item, number, day: n }) => {
      const at = item.placeId ? live.places[item.placeId]?.location : null;
      return at ? [{ item, at, day: n, number }] : [];
    });
    const missing = all
      .filter(({ item, day: n }) => n === day && !item.placeId)
      .map(({ item }) => item)
      .filter((i) => i.type === 'activity' || i.type === 'food' || i.type === 'stay');
    return { pins, missing, day };
  }, [doc, live, day]);
}

interface MapProps {
  full?: boolean;
  /** Height of the map. The list that replaces it is as high as its rows. */
  size: string;
  className?: string;
}

/** Google's markers can throw while a refused map is taken down. The plan must not go with it. */
class MapGuard extends Component<{ instead: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    return this.state.broken ? this.props.instead : this.props.children;
  }
}

/** The day on Google's map. Falls back to a plain list of rides when the map cannot load. */
export function TripMap(props: MapProps) {
  return (
    <MapGuard instead={<MapFallback className={props.className} />}>
      <LiveMap {...props} />
    </MapGuard>
  );
}

function LiveMap({ full = false, size, className }: MapProps) {
  const [failed, setFailed] = useState(!KEY || !MAP_ID);
  if (failed || !KEY || !MAP_ID) return <MapFallback className={className} />;
  return (
    <section
      aria-label="Map"
      className={cx(
        // Google writes into the lower corners, which a rounder one would cut.
        'relative overflow-hidden rounded-t-2xl rounded-b-sm bg-well shadow-card',
        size,
        className,
      )}
    >
      <APIProvider apiKey={KEY}>
        <Loaded full={full} mapId={MAP_ID} onFail={() => setFailed(true)} />
      </APIProvider>
    </section>
  );
}

interface Waiting {
  idle?: boolean;
  /** There are places, and where they are is on its way. */
  loading?: boolean;
  /** There are places, but Google did not say where they are. */
  unknown?: boolean;
}

function says({ idle, loading, unknown }: Waiting): string {
  if (loading) return 'Finding your stops on the map';
  if (!idle) return 'The map fills in as stops get their place';
  return unknown
    ? 'These stops have no location on the map yet'
    : 'Stops with a place show up here';
}

/** Holds the place of the map while nothing on it has a place yet. */
export function MapSoon({ idle = false, loading = false, unknown = false }: Waiting) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-well px-6 text-center">
      <Obj name="map" className="size-16" />
      <p className="max-w-56 text-sm font-medium text-slate">{says({ idle, loading, unknown })}</p>
    </div>
  );
}

/** Goes away slowly, after the map behind it has moved to where the stops are. */
function Fading({ on, children }: { on: boolean; children: ReactNode }) {
  const [here, setHere] = useState(on);
  if (on && !here) setHere(true);
  useEffect(() => {
    if (on || !here) return;
    const timer = setTimeout(() => setHere(false), 900);
    return () => clearTimeout(timer);
  }, [on, here]);
  if (!here) return null;
  return (
    <div
      className={cx(
        'pointer-events-none absolute inset-0 transition-opacity delay-400 duration-420',
        !on && 'opacity-0',
      )}
    >
      {children}
    </div>
  );
}

function Loaded({ full, mapId, onFail }: { full: boolean; mapId: string; onFail: () => void }) {
  const status = useApiLoadingStatus();
  const { settling, checking, doc, live } = useTrip();
  const { pins, missing, day } = usePins();
  const open = useDesk((s) => s.open);
  const chosen = open ? doc.items[open] : undefined;
  const mine = pins.filter((p) => p.day === day);
  // A day without a place shows where the trip is at that time, not the whole world.
  const nearest = [...pins].sort((a, b) => Math.abs(a.day - day) - Math.abs(b.day - day))[0]?.day;
  const shownPins = mine.length ? mine : pins.filter((p) => p.day === nearest);
  const center = shownPins[0]?.at ?? { lat: -2.5, lng: 117.5 };
  const placed = Object.values(doc.items).some((i) => i.placeId && i.dayId);
  const waiting: Waiting = { idle: !settling, loading: checking && placed, unknown: placed };
  // While it fades it goes on saying what it said, so the last thing read is not a false alarm.
  const [shown, setShown] = useState(waiting);
  if (!pins.length && says(shown) !== says(waiting)) setShown(waiting);
  useEffect(() => {
    if (status === 'FAILED') onFail();
  }, [status]);
  // Google calls this for a refused key or a used up quota, after the map itself has loaded.
  useEffect(() => {
    Object.assign(window, { gm_authFailure: onFail });
    return () => void Reflect.deleteProperty(window, 'gm_authFailure');
  }, []);
  return (
    <>
      <GoogleMap
        mapId={mapId}
        defaultCenter={center}
        defaultZoom={pins.length ? 12 : 4}
        disableDefaultUI
        clickableIcons={false}
        gestureHandling={full ? 'greedy' : 'cooperative'}
        onClick={() => setDesk({ open: null })}
        style={{ width: '100%', height: '100%' }}
        className="absolute inset-0 size-full"
      >
        {pins.map((p) => (
          <StopPin key={p.item.id} pin={p} active={p.day === day} full={full} />
        ))}
        <DayLine day={day} pins={mine} />
        <Camera day={day} pins={shownPins} empty={!pins.length} />
      </GoogleMap>
      {/* Until the first stop has a place there is only a continent to see. */}
      <Fading on={!pins.length}>
        <MapSoon {...shown} />
      </Fading>
      <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-col items-start gap-2 *:pointer-events-auto">
        {full && doc.days.length > 1 && (
          <div className={cx(dayClass(day), 'tinted w-full rounded-lg px-1 shadow-float')}>
            <DayStrip
              value={day}
              days={stripDays(doc).filter((d) => d.number > 0)}
              onChange={(next) => setDesk({ day: next, open: null })}
            />
          </div>
        )}
        {missing.length > 0 && (
          <button
            type="button"
            className="hit rounded-full bg-paper px-3 py-1.5 text-xs font-semibold shadow-float hover:bg-mist"
            onClick={() => showItem(doc, missing[0]!.id)}
          >
            {missing.length === 1
              ? `Set a place for ${missing[0]!.label}`
              : `Set a place for ${plural(missing.length, 'stop')}`}
          </button>
        )}
      </div>
      {full && chosen && (
        <div
          className={cx(
            dayClass(day),
            'absolute right-14 bottom-7 left-2.5 flex animate-pop items-center gap-1 rounded-xl bg-paper p-1.5 shadow-float',
          )}
        >
          <button
            type="button"
            onClick={() => showItem(doc, chosen.id)}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg pr-1.5 text-left transition-colors hover:bg-mist"
          >
            <ObjTile name={objectFor(chosen.label, chosen.type)} className="size-10 rounded-md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{chosen.label}</span>
              <span className="block text-xs text-slate">{chosen.startTime ?? 'No time yet'}</span>
            </span>
            <span className="shrink-0 text-sm font-semibold text-signal">Show in plan</span>
          </button>
          <a
            href={placeMapsLink(
              doc,
              chosen,
              chosen.placeId ? live.places[chosen.placeId]?.displayName : null,
            )}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${chosen.label} in Google Maps`}
            title="Open in Google Maps"
            className="hit grid size-9 shrink-0 place-items-center rounded-lg text-slate transition-colors hover:bg-mist hover:text-ink"
          >
            <ArrowSquareOutIcon weight="bold" className="size-4.5" aria-hidden />
          </a>
        </div>
      )}
    </>
  );
}

function StopPin({ pin, active, full }: { pin: Pin; active: boolean; full: boolean }) {
  const { item, at, day, number } = pin;
  const open = useDesk((s) => s.open === item.id);
  const hinted = useDesk((s) => s.hint === item.id);
  const strong = open || hinted;
  return (
    <AdvancedMarker
      position={at}
      title={active ? item.label : `Day ${day}: ${item.label}`}
      zIndex={strong ? 30 : active ? 20 : 1}
      onClick={() => {
        const next = open ? null : item.id;
        setDesk({ day, open: next });
        if (next && !full) {
          requestAnimationFrame(() =>
            document.getElementById(`stop-${item.id}`)?.scrollIntoView({ block: 'nearest' }),
          );
        }
      }}
      onMouseEnter={() => setDesk({ hint: item.id })}
      onMouseLeave={() => setDesk({ hint: null })}
    >
      <span className={cx(dayClass(day), 'relative block translate-y-1/2')}>
        {!active ? (
          <span className="block size-3 rounded-full bg-line opacity-70 ring-2 ring-white transition-transform duration-150 ease-settle hover:scale-125" />
        ) : strong ? (
          <span className="flex origin-bottom animate-pop items-center gap-2 rounded-xl bg-paper p-1 pr-3 shadow-float">
            <ObjTile name={objectFor(item.label, item.type)} className="size-9 rounded-md" />
            <span className="max-w-40 leading-4">
              <span className="line-clamp-2 text-sm font-semibold">{item.label}</span>
              {item.startTime && <span className="text-xs text-slate">{item.startTime}</span>}
            </span>
          </span>
        ) : number === undefined ? (
          <span className="grid size-8 place-items-center rounded-full bg-paper shadow-float ring-2 ring-deep transition-transform duration-150 ease-settle hover:scale-110">
            <Obj name={objectFor(item.label, item.type)} className="size-5.5" />
          </span>
        ) : (
          <span className="grid size-7.5 place-items-center rounded-full bg-deep text-sm font-semibold text-white shadow-float ring-2 ring-white transition-transform duration-150 ease-settle hover:scale-110">
            {number}
          </span>
        )}
      </span>
    </AdvancedMarker>
  );
}

/** The day's route in its colour. Without a road path it joins the stops in order, dashed. */
function DayLine({ day, pins }: { day: number; pins: readonly Pin[] }) {
  const map = useMap();
  const geometry = useMapsLibrary('geometry');
  const { doc, live } = useTrip();
  const d = doc.days[day - 1];
  const paths = useMemo<{ path: (google.maps.LatLng | LatLng)[]; road: boolean }[]>(() => {
    if (!d) return [];
    const at = new Map(pins.map((p) => [p.item.id, p.at]));
    const known = allLegIds(doc);
    return deriveLegs(doc, d).flatMap<{ path: (google.maps.LatLng | LatLng)[]; road: boolean }>(
      (leg) => {
        const route = live.legs[leg.id];
        if (!known.has(leg.id)) return [];
        if (route?.polyline && geometry) {
          return [{ path: geometry.encoding.decodePath(route.polyline), road: true }];
        }
        const [a, b] = [at.get(leg.from.id), at.get(leg.to.id)];
        return a && b ? [{ path: [a, b], road: false }] : [];
      },
    );
  }, [d, doc, live, pins, geometry]);
  useEffect(() => {
    if (!map) return;
    const color = LINE[(day - 1) % 7]!;
    const lines = paths.map(
      ({ path, road }) =>
        new google.maps.Polyline({
          map,
          path,
          clickable: false,
          strokeColor: color,
          strokeWeight: 4,
          strokeOpacity: road ? 0.9 : 0,
          ...(!road && {
            icons: [
              {
                icon: {
                  path: 'M 0,-1 0,1',
                  strokeOpacity: 0.85,
                  strokeWeight: 3,
                  strokeColor: color,
                  scale: 2.2,
                },
                offset: '0',
                repeat: '11px',
              },
            ],
          }),
        }),
    );
    return () => lines.forEach((l) => l.setMap(null));
  }, [map, paths, day]);
  return null;
}

/** Frames the day when the day changes. Your own panning stops that until you ask for it again. */
function Camera({ day, pins, empty }: { day: number; pins: readonly Pin[]; empty: boolean }) {
  const map = useMap();
  const [free, setFree] = useState(false);
  const freeRef = useRef(false);
  freeRef.current = free;
  const latest = useRef(pins);
  latest.current = pins;
  const where = pins.map((p) => `${p.at.lat},${p.at.lng}`).join('|');

  const frame = () => {
    const list = latest.current;
    if (!map || !list.length) return;
    const div = map.getDiv();
    if (div.offsetWidth === 0 || div.offsetHeight === 0) return;
    const bounds = new google.maps.LatLngBounds();
    for (const p of list) bounds.extend(p.at);
    if (list.length === 1) {
      map.panTo(list[0]!.at);
      map.setZoom(14);
    } else map.fitBounds(bounds, { top: 64, bottom: 56, left: 48, right: 48 });
  };
  useEffect(() => {
    setFree(false);
    freeRef.current = false;
    frame();
    // A new day or a changed place reframes; hovering and selecting never do.
  }, [map, day]);
  useEffect(() => {
    if (!freeRef.current) frame();
  }, [map, where]);
  // Re-measure and re-frame when the map returns from `hidden` or resizes (e.g. Koper drawer toggle).
  useEffect(() => {
    if (!map) return;
    const div = map.getDiv();
    let prevW = div.offsetWidth;
    let prevH = div.offsetHeight;
    let raf = 0;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const revealed = (prevW === 0 || prevH === 0) && w > 0 && h > 0;
      const resized = w > 0 && h > 0 && (Math.abs(w - prevW) >= 8 || Math.abs(h - prevH) >= 8);
      prevW = w;
      prevH = h;
      if (!revealed && !resized) return;
      google.maps.event.trigger(map, 'resize');
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!freeRef.current) frame();
      });
    });
    observer.observe(div);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('dragstart', () => setFree(true));
    return () => listener.remove();
  }, [map]);

  const zoom = (by: number) => {
    setFree(true);
    map?.setZoom((map.getZoom() ?? 12) + by);
  };
  if (empty) return null;
  return (
    <div className="absolute right-2.5 bottom-7 z-10 flex animate-fade flex-col items-end gap-1.5">
      {free && (
        <Button
          size="sm"
          icon={<CrosshairSimpleIcon weight="bold" />}
          onClick={() => {
            setFree(false);
            frame();
          }}
        >
          Recenter
        </Button>
      )}
      <div className="flex flex-col rounded-full bg-paper shadow-float">
        <IconButton label="Zoom in" onClick={() => zoom(1)}>
          <PlusIcon weight="bold" />
        </IconButton>
        <IconButton label="Zoom out" onClick={() => zoom(-1)}>
          <MinusIcon weight="bold" />
        </IconButton>
      </div>
    </div>
  );
}

function MapFallback({ className }: { className?: string | undefined }) {
  const { doc, live, checking, settling } = useTrip();
  const { day } = usePins();
  const d = doc.days[day - 1];
  const known = d ? ridesOfDay(doc, live, d.id, checking) : [];
  const rides = settling ? known.map(unsettled) : known;
  return (
    <section
      aria-label="Rides without a map"
      className={cx(
        dayClass(day),
        'overflow-y-auto rounded-2xl bg-paper p-4 shadow-card',
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <Koper mood="worried" className="size-10 shrink-0" />
        <div>
          <h2 className="display text-lg">The map is not available</h2>
          <p className="text-sm text-slate">Your plan still works. Open any ride in Google Maps.</p>
        </div>
      </div>
      <ul className="mt-3 flex flex-col divide-y divide-rule">
        {rides.map((r) => (
          <li key={r.leg.id} className="flex items-center gap-2.5 py-2">
            <Obj name={MODES[r.mode].object} className="size-6 shrink-0" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="block truncate font-medium">
                {placeName(r.leg.from)} to {placeName(r.leg.to)}
              </span>
              <span className="text-slate">
                {r.minutes === null
                  ? r.updating
                    ? 'Finding the route'
                    : 'Travel time not known'
                  : `${minutes(r.minutes)} ${MODES[r.mode].by}`}
              </span>
            </span>
            <a
              href={mapsLink(doc, r.leg, r.mode)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open the ride to ${placeName(r.leg.to)} in Google Maps`}
              className="hit grid size-8 shrink-0 place-items-center rounded-full bg-well hover:bg-rule"
            >
              <ArrowSquareOutIcon />
            </a>
          </li>
        ))}
      </ul>
      {rides.length > 0 && (
        <p className="mt-2 text-xs text-slate">
          Travel times from <span translate="no">Google Maps</span>
        </p>
      )}
    </section>
  );
}
