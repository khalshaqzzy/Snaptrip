import {
  applyOps,
  undo as undoIn,
  type Change,
  type MutationResult,
  type Stamp,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { onSessionBack, sessionQuery } from '../../app/session.js';
import { unsavedTrips } from '../../app/unsaved.js';
import {
  data,
  errorCode,
  errorSentence,
  errorText,
  newId,
  persist,
  queryClient,
} from '../../lib/data/client.js';
import { dropToast, toast } from '../../ui/toast.js';
import { lookFor } from './opening.js';

/**
 * Direct edits. The page shows the saved trip plus every edit still on its way, applied by the same
 * engine as the server, so an edit is visible at once and cannot be lost by a slow connection.
 */
export interface Edit {
  id: string;
  ops: TripOp[];
  /** What it did, for the undo message: "Moved Lunch". */
  label: string;
  /** When it was made, to tell it from what Koper did before or after it. */
  at?: number;
  /** It was sent, so it can be saved although no answer came. */
  sent?: true;
}
interface Saved {
  id: string;
  label: string;
  at: number;
  undo?: () => Promise<void>;
  /** What it changed, so taking it back shows at once. */
  changes?: Change[];
  /** Id of an undo whose answer never came. Asked again it is the same one. */
  undoId?: string;
}
type Clash = Extract<MutationResult, { status: 'conflict' }>['conflicts'];

interface TripEdits {
  queue: Edit[];
  sending: boolean;
  /** Why the last attempt failed. The edits stay in the queue. */
  failure: { reason: string; signIn: boolean } | null;
  clash: { edit: Edit; conflicts: Clash } | null;
  /** Saved changes of this tab, newest last. Koper's bring their own way back. */
  history: Saved[];
  undoing: boolean;
}
const EMPTY: TripEdits = {
  queue: [],
  sending: false,
  failure: null,
  clash: null,
  history: [],
  undoing: false,
};
const storageKey = (tripId: string) => `unsaved:${tripId}`;
const clashKey = (tripId: string) => `clash:${tripId}`;

const useEditStore = create<Record<string, TripEdits>>(() => ({}));

function stateOf(tripId: string): TripEdits {
  const known = useEditStore.getState()[tripId];
  if (known) return known;
  let queue: Edit[] = [];
  let clash: TripEdits['clash'] = null;
  try {
    queue = JSON.parse(sessionStorage.getItem(storageKey(tripId)) ?? '[]') as Edit[];
    clash = JSON.parse(sessionStorage.getItem(clashKey(tripId)) ?? 'null') as TripEdits['clash'];
  } catch {
    // An unreadable entry cannot be recovered.
  }
  const fresh = { ...EMPTY, queue, clash };
  if (queue.length || clash) unsavedTrips.add(tripId);
  useEditStore.setState({ [tripId]: fresh });
  return fresh;
}
function patch(tripId: string, change: Partial<TripEdits>): void {
  const next = { ...stateOf(tripId), ...change };
  useEditStore.setState({ [tripId]: next });
  // A change that waits for the traveler's choice is not saved either.
  if (next.queue.length || next.clash) unsavedTrips.add(tripId);
  else unsavedTrips.delete(tripId);
  if (next.clash) sessionStorage.setItem(clashKey(tripId), JSON.stringify(next.clash));
  else sessionStorage.removeItem(clashKey(tripId));
  if (!change.queue) return;
  if (next.queue.length) {
    sessionStorage.setItem(storageKey(tripId), JSON.stringify(next.queue));
  } else sessionStorage.removeItem(storageKey(tripId));
}

export const tripKey = (tripId: string) => ['trip', tripId] as const;
const savedDoc = (tripId: string) => queryClient.getQueryData<TripDocument>(tripKey(tripId));

/** The newest version that came out of something done in this window. */
const ours = new Map<string, number>();

/** Takes a trip from the answer to something done here, unless a newer one is already here. */
export function acceptTrip(trip: TripDocument, isOurs = true): void {
  if (isOurs) ours.set(trip.id, Math.max(ours.get(trip.id) ?? 0, trip.version));
  queryClient.setQueryData<TripDocument>(tripKey(trip.id), (old) =>
    old && old.version > trip.version ? old : trip,
  );
}

function withEdit(doc: TripDocument, edit: Edit) {
  let day = 0;
  return applyOps(doc, edit.ops, {
    actor: 'user',
    mutationId: edit.id,
    baseVersion: doc.version,
    now: new Date().toISOString(),
    newId: () => `new-${edit.id}-${day++}`,
  });
}
function replay(doc: TripDocument, queue: readonly Edit[]): TripDocument {
  return queue.reduce((current, edit) => {
    const result = withEdit(current, edit);
    return result.status === 'applied' ? result.doc : current;
  }, doc);
}

const tripQuery = (tripId: string) => ({
  queryKey: tripKey(tripId),
  queryFn: async () => {
    const trip = await data().trips.get({ tripId });
    // An answer that was on its way while an edit was saved is already out of date.
    const known = savedDoc(tripId);
    return known && known.version > trip.version ? known : trip;
  },
});
export const useTripQuery = (tripId: string) =>
  // Somebody who comes back to this tab may have changed the trip in another one, or on their phone.
  useQuery({ ...tripQuery(tripId), refetchOnMount: 'always', refetchOnWindowFocus: 'always' });

/** Whether something was changed by hand after `known`, and not from this window. */
export async function changedByHandSince(tripId: string, known: number): Promise<boolean> {
  await queryClient.fetchQuery({ ...tripQuery(tripId), staleTime: 0 }).catch(() => undefined);
  const trip = savedDoc(tripId);
  if (!trip) return false;
  const stamps = [
    ...Object.values(trip.brief).map((b) => b.stamp),
    ...[trip.items, trip.bookings, trip.legs]
      .flatMap((all) => Object.values<{ stamps: Record<string, Stamp> }>(all))
      .flatMap((e) => Object.values(e.stamps)),
    ...trip.days.flatMap((d) => Object.values(d.stamps)),
    ...Object.values(trip.tombstones).map((t) => t.stamp),
  ];
  const last = Math.max(0, ...stamps.filter((s) => s.actor === 'user').map((s) => s.rev));
  return last > Math.max(known, ours.get(tripId) ?? 0);
}

/**
 * Gets the trip before its page opens, so the photo that was pressed can grow into it. A slow
 * connection waits on the page itself, where it can be seen.
 */
export function warmTrip(tripId: string): Promise<unknown> {
  const look = lookFor(tripId);
  if (look?.photo) queryClient.setQueryData(['place-photo', look.place], look.photo);
  return Promise.race([
    Promise.all([
      queryClient.prefetchQuery(sessionQuery),
      queryClient.prefetchQuery(tripQuery(tripId)).then(() => {
        const trip = savedDoc(tripId);
        // Not waited for, but on its way while the page opens.
        if (trip) void queryClient.prefetchQuery(liveQuery(tripId, trip.version));
      }),
    ]),
    new Promise((resolve) => setTimeout(resolve, 600)),
  ]);
}

/** Routes, opening hours and the rest that is looked up for a version of the trip. */
export const liveQuery = (tripId: string, version: number) => ({
  queryKey: ['live', tripId, version] as const,
  queryFn: () => data().trips.getLiveContext({ tripId }),
  staleTime: 10 * 60_000,
  gcTime: 60_000,
});

export function useEdits(tripId: string): TripEdits {
  return useEditStore((s) => s[tripId]) ?? stateOf(tripId);
}

/** The trip as the traveler left it, saved or not. */
export function useShownTrip(tripId: string, saved: TripDocument | undefined) {
  const { queue } = useEdits(tripId);
  const loaded = saved !== undefined;
  // Edits kept from before a reload or a sign-in go out as soon as the trip is back.
  useEffect(() => {
    if (loaded) void send(tripId);
  }, [tripId, loaded]);
  return useMemo(() => (saved ? replay(saved, queue) : undefined), [saved, queue]);
}

/** Applies an edit now and saves it. Returns false when the trip does not allow it. */
export function edit(tripId: string, ops: TripOp[], label: string): boolean {
  const saved = savedDoc(tripId);
  if (!saved || !ops.length) return false;
  const { queue } = stateOf(tripId);
  const entry: Edit = { id: newId('edit'), ops, label, at: Date.now() };
  const result = withEdit(replay(saved, queue), entry);
  if (result.status !== 'applied') {
    if (result.status === 'error') toast({ message: result.error.message, tone: 'problem' });
    return false;
  }
  patch(tripId, { queue: [...queue, entry] });
  // What was said about the change before this one no longer holds.
  dropToast('trip');
  const takeBack = undoLast(tripId);
  for (const notice of result.notices) {
    if (notice.kind === 'PARKED') {
      const names = notice.itemIds.map((id) => result.doc.items[id]?.label);
      toast({
        message:
          names.length === 1
            ? `${names[0]} moved to Ideas`
            : `${names.length} stops moved to Ideas`,
        tone: 'info',
        key: 'trip',
        action: { label: 'Undo', run: () => void takeBack() },
      });
    }
    if (notice.kind === 'LEG_RESET') {
      toast({
        message: 'A ride you chose was reset, because its stops are no longer next to each other',
        tone: 'info',
        key: 'notice',
      });
    }
  }
  void send(tripId);
  return true;
}

/** Days added by an unsaved edit get their final ids from the server. */
function renameDays(queue: Edit[], shown: TripDocument, saved: TripDocument): Edit[] {
  let text = JSON.stringify(queue);
  for (const day of shown.days) {
    const real = saved.days.find((d) => d.date === day.date);
    if (real && real.id !== day.id) text = text.replaceAll(day.id, real.id);
  }
  return JSON.parse(text) as Edit[];
}

async function send(tripId: string): Promise<void> {
  const start = stateOf(tripId);
  // A change made while another is taken back waits for the version that comes out of it.
  if (start.sending || start.undoing || start.clash || !start.queue.length) return;
  patch(tripId, { sending: true });
  try {
    for (;;) {
      const saved = savedDoc(tripId);
      const entry = stateOf(tripId).queue[0];
      if (!saved || !entry) break;
      // Without a connection it goes nowhere, so it can still be taken back here.
      if (!entry.sent && navigator.onLine) {
        const [, ...rest] = stateOf(tripId).queue;
        patch(tripId, { queue: [{ ...entry, sent: true }, ...rest] });
      }
      const result = await persist(() =>
        data().trips.applyOps({
          tripId,
          clientMutationId: entry.id,
          baseVersion: saved.version,
          ops: entry.ops,
        }),
      );
      if (result.status === 'conflict') {
        acceptTrip(result.trip, false);
        const rest = stateOf(tripId).queue.slice(1);
        patch(tripId, { queue: rest, clash: { edit: entry, conflicts: result.conflicts } });
        // In place of what was said when it was made. The choice stands at the top of the page.
        toast({
          message: `${entry.label}: also changed in another window`,
          tone: 'problem',
          key: 'trip',
          action: { label: 'Choose', run: () => scrollTo({ top: 0, behavior: 'smooth' }) },
        });
        break;
      }
      if (result.status === 'error') {
        toast({
          message: `${entry.label} was not saved. ${result.error.message}`,
          tone: 'problem',
          key: 'trip',
        });
        patch(tripId, { queue: stateOf(tripId).queue.slice(1) });
        void queryClient.invalidateQueries({ queryKey: tripKey(tripId) });
        continue;
      }
      const shown = withEdit(saved, entry);
      acceptTrip(result.trip);
      const { queue, history } = stateOf(tripId);
      const rest = queue.slice(1);
      patch(tripId, {
        queue: shown.status === 'applied' ? renameDays(rest, shown.doc, result.trip) : rest,
        history: [
          ...history,
          {
            id: entry.id,
            label: entry.label,
            at: entry.at ?? 0,
            ...(shown.status === 'applied' && { changes: shown.changes }),
          },
        ].slice(-50),
        failure: null,
      });
    }
    patch(tripId, { sending: false });
    void queryClient.invalidateQueries({ queryKey: ['trips'] });
  } catch (error) {
    const code = errorCode(error);
    if (code === 'NOT_FOUND') {
      // Deleted in another tab. There is nothing left to save these to, and the page says so.
      patch(tripId, { sending: false, queue: [], failure: null });
      void queryClient.invalidateQueries({ queryKey: tripKey(tripId) });
      return;
    }
    if (code === 'VALIDATION') {
      // Sent again it would be refused again, and hold up every edit after it.
      const [refused, ...rest] = stateOf(tripId).queue;
      patch(tripId, { sending: false, queue: rest });
      toast({
        message: `${refused!.label} was not saved. ${errorText(error)}`,
        tone: 'problem',
        key: 'trip',
      });
      void queryClient.invalidateQueries({ queryKey: tripKey(tripId) });
      void send(tripId);
      return;
    }
    patch(tripId, {
      sending: false,
      failure: {
        signIn: code === 'UNAUTHORIZED',
        reason: code ? errorSentence(error) : 'Snaptrip could not be reached.',
      },
    });
  }
}
export const retrySaving = (tripId: string) => {
  patch(tripId, { failure: null });
  void send(tripId);
};
const sendAll = () => {
  for (const [id, s] of Object.entries(useEditStore.getState()))
    if (s.queue.length) retrySaving(id);
};
addEventListener('online', sendAll);
onSessionBack(sendAll);

/** Another tab of the same traveler changed the same thing first. */
export function settleClash(tripId: string, keep: 'mine' | 'theirs'): void {
  const { clash, queue } = stateOf(tripId);
  if (!clash) return;
  dropToast('trip');
  patch(tripId, {
    clash: null,
    queue: keep === 'mine' ? [{ ...clash.edit, id: newId('edit') }, ...queue] : queue,
  });
  void send(tripId);
}

/** The trip with the change that waits for a choice, to show what it would do. */
export function withClash(doc: TripDocument, clash: NonNullable<TripEdits['clash']>): TripDocument {
  const result = withEdit(doc, clash.edit);
  return result.status === 'applied' ? result.doc : doc;
}

const idle = (tripId: string) =>
  new Promise<void>((resolve) => {
    const done = (s: TripEdits) => !s.sending;
    if (done(stateOf(tripId))) return resolve();
    const stop = useEditStore.subscribe((all) => {
      if (!all[tripId] || done(all[tripId])) {
        stop();
        resolve();
      }
    });
  });

/** The trip without that change, or null when it is not that simple. */
function undoneHere(doc: TripDocument, id: string, changes: Change[]): TripDocument | null {
  try {
    const result = undoIn(
      doc,
      changes,
      { kind: 'mutation', mutationId: id },
      { mutationId: newId('undo'), newId: () => newId('day') },
    );
    return result.reverted.length ? result.doc : null;
  } catch {
    return null;
  }
}

const lastChange = (tripId: string) => {
  const { queue, history } = stateOf(tripId);
  return queue.at(-1) ?? history.at(-1);
};
/** For the button of a message: takes back the change it is about, and never another one. */
export function undoLast(tripId: string): () => Promise<void> {
  const id = lastChange(tripId)?.id;
  return () => undo(tripId, id);
}

/** Takes back the last change, whoever made it. With `only`, nothing but that one. */
export async function undo(tripId: string, only?: string): Promise<void> {
  if (stateOf(tripId).undoing) return;
  if (stateOf(tripId).clash) {
    // The change that waits is the last one. What was saved before it is not what is meant.
    scrollTo({ top: 0, behavior: 'smooth' });
    toast({ message: 'Choose first which of the two changes counts', tone: 'info', key: 'trip' });
    return;
  }
  patch(tripId, { undoing: true });
  try {
    await idle(tripId);
    const { queue, history } = stateOf(tripId);
    if (only !== undefined && lastChange(tripId)?.id !== only) {
      toast({ message: 'Nothing to undo. It was changed again since', tone: 'info', key: 'trip' });
      return;
    }
    const unsent = queue.at(-1);
    if (unsent) {
      if (unsent.sent) {
        // No answer came, and it can be saved all the same. The server knows.
        try {
          const { trip } = await persist(() =>
            data().trips.undoMutation({
              tripId,
              mutationId: unsent.id,
              clientMutationId: `undo-${unsent.id}`,
            }),
          );
          acceptTrip(trip);
        } catch (error) {
          if (errorCode(error) !== 'NOT_FOUND') throw error;
        }
      }
      patch(tripId, { queue: stateOf(tripId).queue.slice(0, -1), failure: null });
      toast({ message: `Undid: ${unsent.label}`, key: 'trip' });
      return;
    }
    const last = history.at(-1);
    if (!last) return;
    if (last.undo) return await last.undo();
    const said = (some: boolean) =>
      toast(
        some
          ? { message: `Undid: ${last.label}`, key: 'trip' }
          : { message: 'Nothing to undo. It was changed again since', tone: 'info', key: 'trip' },
      );
    // The page goes back at once, by the same engine as the server, which has the last word.
    const before = savedDoc(tripId);
    const guess = before && last.changes && undoneHere(before, last.id, last.changes);
    if (guess) {
      queryClient.setQueryData(tripKey(tripId), guess);
      // Closing the page now would keep the change.
      unsavedTrips.add(tripId);
      said(true);
    }
    const clientMutationId = last.undoId ?? newId('undo');
    patch(tripId, {
      history: stateOf(tripId).history.map((h) =>
        h.id === last.id ? { ...h, undoId: clientMutationId } : h,
      ),
    });
    try {
      const result = await persist(() =>
        data().trips.undoMutation({ tripId, mutationId: last.id, clientMutationId }),
      );
      acceptTrip(result.trip);
      patch(tripId, { history: stateOf(tripId).history.filter((h) => h.id !== last.id) });
      if (!guess || !result.revertedCount) said(result.revertedCount > 0);
    } catch (error) {
      if (guess && savedDoc(tripId) === guess) queryClient.setQueryData(tripKey(tripId), before);
      // It can have arrived all the same.
      void queryClient.invalidateQueries({ queryKey: tripKey(tripId) });
      throw error;
    }
  } catch (error) {
    // In place of “Undid”, which was said too soon.
    toast({ message: errorText(error), tone: 'problem', key: 'trip' });
  } finally {
    patch(tripId, { undoing: false });
    const { queue, clash } = stateOf(tripId);
    if (!queue.length && !clash) unsavedTrips.delete(tripId);
    void send(tripId);
  }
}

/** When the last change was made by hand, or null when Koper made it or there is none. */
export function lastByHand(tripId: string): number | null {
  const { queue, history } = stateOf(tripId);
  const last = queue.at(-1) ?? history.at(-1);
  return last && !('undo' in last) ? (last.at ?? 0) : null;
}

/** Lets the traveler undo something another endpoint saved, such as a confirmed booking. */
export function rememberEdit(
  tripId: string,
  id: string,
  label: string,
  undo?: () => Promise<void>,
): void {
  patch(tripId, {
    history: [...stateOf(tripId).history, { id, label, at: Date.now(), ...(undo && { undo }) }],
  });
}
export const forgetEdit = (tripId: string, id: string) =>
  patch(tripId, { history: stateOf(tripId).history.filter((h) => h.id !== id) });
/** Tries once more to save what is left. Says what the traveler has to do first, or null. */
export async function notSaved(tripId: string): Promise<string | null> {
  await idle(tripId);
  if (stateOf(tripId).queue.length) {
    retrySaving(tripId);
    await idle(tripId);
  }
  const { queue, clash } = stateOf(tripId);
  if (clash)
    return 'One of your changes clashes with a newer one. Choose in the plan which to keep, then send this again';
  return queue.length
    ? 'Your last changes are not saved yet. Save them first, then send this again'
    : null;
}
/** Resolves once nothing is on its way, so a request can rely on the saved version. */
export async function savedVersion(tripId: string): Promise<number> {
  await idle(tripId);
  return savedDoc(tripId)?.version ?? 0;
}
