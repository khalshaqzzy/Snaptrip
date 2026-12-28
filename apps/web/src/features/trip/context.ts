import {
  computeLedger,
  diagnoseTrip,
  emptyLiveContext,
  itemsInDay,
  type Diagnostic,
  type EphemeralLiveContext,
  type Item,
  type ItemType,
  type Ledger,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createContext, use, useMemo, useRef } from 'react';
import { create } from 'zustand';
import { dayOfMonth, weekday } from '../../lib/format.js';
import { useDebounced, useNow, useOnline } from '../../lib/hooks.js';
import type { StripDay } from '../../ui/day.js';
import { edit, liveQuery, useEdits } from './edits.js';
import { dayNumber } from './when.js';

export type View = 'plan' | 'map' | 'budget';

interface Desk {
  view: View;
  /** Day on screen, counted from 1. 0 shows stops without a day. */
  day: number;
  /** Stop with its details open; the map marks it too. */
  open: string | null;
  /** Stop under the pointer or focus, in the list or on the map. */
  hint: string | null;
  /** Stops Koper just changed, marked for a moment. */
  fresh: readonly string[];
  /** Koper's panel: beside the plan on wide screens, over it on phones. */
  koper: boolean;
  dialog: Dialogs | null;
}
export type Dialogs =
  /** With `dates`, the form starts with those instead of the ones of the trip. */
  | { kind: 'brief'; dates?: { startDate: string; endDate: string } }
  | { kind: 'add'; dayId: string | null; type?: ItemType }
  | { kind: 'ride'; legId: string }
  | { kind: 'flights'; again?: boolean }
  | { kind: 'remix' }
  /** Booking sites for a flight or stay; `fresh` right after it was chosen. */
  | { kind: 'book'; itemId: string; fresh?: true }
  | { kind: 'booked'; itemId: string; checkId?: string }
  | { kind: 'stays'; itemId: string }
  | { kind: 'proof'; proofId?: string; itemId?: string };

/** What is on screen. Nothing here is saved. */
export const useDesk = create<Desk>(() => ({
  view: 'plan',
  day: 1,
  open: null,
  hint: null,
  fresh: [],
  koper: false,
  dialog: null,
}));
export const setDesk = useDesk.setState;
export const openDialog = (dialog: Dialogs) => setDesk({ dialog });
export const closeDialog = () => setDesk({ dialog: null });

export interface Trip {
  id: string;
  doc: TripDocument;
  live: EphemeralLiveContext;
  /** Routes and hours are being fetched for the latest change. */
  checking: boolean;
  liveFailed: boolean;
  findings: Diagnostic[];
  ledger: Ledger;
  /** Days Koper is about to fill, by number. */
  planning: ReadonlySet<number>;
  /** A first plan is not finished, so what does not fit yet is not a problem yet. */
  settling: boolean;
  edit: (ops: TripOp[], label: string) => boolean;
}
export const TripContext = createContext<Trip | null>(null);
export function useTrip(): Trip {
  const trip = use(TripContext);
  if (!trip) throw new Error('useTrip needs a TripContext');
  return trip;
}

const EMPTY_LIVE = emptyLiveContext('2000-01-01T00:00:00Z');

/** Adds live routes, opening hours and findings to a trip document. */
export function useTripModel(
  id: string,
  doc: TripDocument,
  savedVersion: number,
  planning: ReadonlySet<number>,
  settling: boolean,
): Trip {
  // Routes are asked for once the edits have settled.
  const version = useDebounced(savedVersion, 700);
  const query = useQuery({
    ...liveQuery(id, version),
    placeholderData: keepPreviousData,
  });
  const online = useOnline();
  const { failure, clash } = useEdits(id);
  const stuck = !online || failure !== null || clash !== null;
  const now = useNow();
  const fetched = query.data;
  // A ride that was known a moment ago still is after an undo. In memory only, and checked again.
  const rides = useRef<EphemeralLiveContext['legs']>({});
  const live = useMemo(() => {
    const latest = fetched ?? EMPTY_LIVE;
    rides.current = { ...rides.current, ...latest.legs };
    return { ...latest, legs: rides.current, now: new Date(now).toISOString() };
  }, [fetched, now]);
  return useMemo(
    () => ({
      id,
      doc,
      live,
      // Without a connection, or with edits that could not be saved, nothing is on its way.
      checking:
        !stuck && (query.isFetching || version !== savedVersion || doc.version !== savedVersion),
      liveFailed: query.isError,
      // A trip without a stop has nothing that could go wrong yet.
      findings: settling || !Object.keys(doc.items).length ? [] : diagnoseTrip(doc, live),
      ledger: computeLedger(doc),
      planning,
      settling,
      edit: (ops, label) => edit(id, ops, label),
    }),
    [
      id,
      doc,
      live,
      stuck,
      query.isFetching,
      query.isError,
      version,
      savedVersion,
      planning,
      settling,
    ],
  );
}

/** Stops of a day as the map counts them. Notes, flights and the stay carry no number. */
const UNCOUNTED = new Set<Item['type']>(['note', 'flight', 'stay']);
export function numbered(
  doc: TripDocument,
  dayId: string | null,
): { item: Item; number?: number }[] {
  let n = 0;
  return itemsInDay(doc, dayId).map((item) =>
    UNCOUNTED.has(item.type) || dayId === null ? { item } : { item, number: ++n },
  );
}

const alertOf = (findings: readonly Diagnostic[]): StripDay['alert'] =>
  findings.some((f) => f.severity === 'error')
    ? 'stop'
    : findings.some((f) => f.severity === 'warning')
      ? 'warn'
      : null;

/** Every day for the day strip, and the stops without one at the end. */
export function stripDays(
  doc: TripDocument,
  planning?: ReadonlySet<number>,
  findings: readonly Diagnostic[] = [],
): StripDay[] {
  const parked = itemsInDay(doc, null).length;
  return [
    ...doc.days.map((d, i) => ({
      number: i + 1,
      weekday: weekday(d.date),
      date: dayOfMonth(d.date),
      stops: itemsInDay(doc, d.id).filter((s) => s.type !== 'note').length,
      busy: planning?.has(i + 1) ?? false,
      alert: alertOf(findings.filter((f) => f.dayId === d.id)),
    })),
    ...(parked ? [{ number: 0, weekday: 'Ideas', date: String(parked), stops: 0 }] : []),
  ];
}

/** Shows a stop wherever it is and opens its details. Koper stays open where both fit. */
export function showItem(doc: TripDocument, itemId: string): void {
  const item = doc.items[itemId];
  if (!item) return;
  setDesk((s) => ({
    view: 'plan',
    koper: s.koper && matchMedia('(min-width: 64rem)').matches,
    day: dayNumber(doc, item.dayId),
    open: itemId,
  }));
  requestAnimationFrame(() =>
    document.getElementById(`stop-${itemId}`)?.scrollIntoView({ block: 'center' }),
  );
}
