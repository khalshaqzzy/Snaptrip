import {
  isTerminal,
  type Approval,
  type Run,
  type RunEvent,
  type RunScope,
} from '@snaptrip/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { data, errorCode, errorText, newId, persist, queryClient } from '../../lib/data/client.js';
import { onSessionBack, useSessionEnded } from '../../app/session.js';
import { toast } from '../../ui/toast.js';
import {
  acceptTrip,
  changedByHandSince,
  notSaved,
  forgetEdit,
  lastByHand,
  rememberEdit,
  savedVersion,
  tripKey,
  useEdits,
} from './edits.js';
import { useCompose } from './ask.js';
import { changedStops } from './changes.js';
import { advance, isWorking, newTurn, type Turn } from './turns.js';

/**
 * The conversation with Koper. Each message starts a run on the server; its events are kept there and
 * replayed, so a reload, another tab or a lost connection rebuilds exactly the same conversation.
 */
// --- the conversation on screen ------------------------------------------------------------------

const PAGE = 10;
interface Conversation {
  turns: Turn[];
  /** Older messages that are not loaded yet. */
  earlier: Run[];
}
const key = (tripId: string) => ['conversation', tripId] as const;
const read = (tripId: string) => queryClient.getQueryData<Conversation>(key(tripId));
const write = (tripId: string, change: (c: Conversation) => Conversation) =>
  queryClient.setQueryData<Conversation>(key(tripId), (old) =>
    change(old ?? { turns: [], earlier: [] }),
  );
export const patchTurn = (tripId: string, runId: string, change: (t: Turn) => Turn) =>
  write(tripId, (c) => ({
    ...c,
    turns: c.turns.map((t) => (t.run.id === runId ? change(t) : t)),
  }));

async function replay(run: Run): Promise<Turn> {
  let turn = newTurn(run);
  if (run.status === 'running' || run.status === 'queued') return turn;
  for await (const event of data().runs.events({ runId: run.id, afterSeq: 0, ended: true })) {
    turn = advance(turn, event);
  }
  return turn;
}
async function loadConversation(tripId: string): Promise<Conversation> {
  const runs = await data().runs.list({ tripId });
  const loaded = await Promise.all(runs.slice(-PAGE).map(replay));
  // What was said and heard here while the list was on its way is newer than the list.
  const here = read(tripId)?.turns ?? [];
  const newer = here.filter((h) => !runs.some((r) => r.id === h.run.id));
  return {
    turns: [
      ...loaded.map((t) => {
        const known = here.find((h) => h.run.id === t.run.id && h.seq > t.seq);
        return known ? { ...known, run: t.run, undone: t.undone } : t;
      }),
      ...newer,
    ],
    earlier: runs.slice(0, -PAGE),
  };
}
export async function loadEarlier(tripId: string): Promise<void> {
  const { earlier } = read(tripId) ?? { earlier: [] };
  const turns = await Promise.all(earlier.slice(-PAGE).map(replay));
  write(tripId, (c) => ({ turns: [...turns, ...c.turns], earlier: earlier.slice(0, -PAGE) }));
}

const refresh = (...keys: string[][]) =>
  keys.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));

function react(tripId: string, event: RunEvent): void {
  if (event.type === 'ops.applied' || event.type === 'flight_offers') refresh([...tripKey(tripId)]);
  if (event.type === 'approval.requested') refresh(['approvals', tripId]);
  if (isTerminal(event)) {
    // Such as “Koper is already working on this trip”.
    if (wireOf(tripId).problem) setWire(tripId, { problem: null });
    refresh([...tripKey(tripId)], ['live', tripId], ['approvals', tripId], ['trips']);
    refresh(['remix-diff', tripId], ['wishes', tripId]);
    const turn = read(tripId)?.turns.find((t) => t.run.id === event.runId);
    if (turn && canUndo(turn)) {
      rememberEdit(tripId, turn.run.turnId, `Koper: ${turn.end?.message ?? 'its changes'}`, () =>
        undoTurn(tripId, turn),
      );
    }
  }
}
/** A change to the plan. A whole new plan is only taken back from its own message. */
const MOST_BACK = 6;
const canUndo = (turn: Turn) =>
  turn.receipt !== null &&
  turn.receipt.changes.length > 0 &&
  changedStops(turn.receipt) <= MOST_BACK;

interface Wire {
  /** Connection to a run that could not be restored. */
  lost: boolean;
  /** A message on its way, shown before the server has answered. */
  sending: { prompt: string } | null;
  /** Why the last message could not be sent. */
  problem: string | null;
  /** That was because of changes that were not saved, so it is over once they are. */
  unsaved?: boolean;
  /** The last run whose result this traveler has seen. */
  seen: string | null;
}
const QUIET: Wire = { lost: false, sending: null, problem: null, seen: null };
const useWire = create<Record<string, Wire>>(() => ({}));
const seenKey = (tripId: string) => `koper-seen:${tripId}`;
const wireOf = (tripId: string): Wire =>
  useWire.getState()[tripId] ?? { ...QUIET, seen: localStorage.getItem(seenKey(tripId)) };
const setWire = (tripId: string, change: Partial<Wire>) =>
  useWire.setState({ [tripId]: { ...wireOf(tripId), ...change } });

const following = new Map<string, AbortController>();
/** Stays with a run until it ends. Reconnects on its own and continues where it was. */
async function follow(tripId: string, runId: string): Promise<void> {
  // One that was left behind is still closing, so it does not count.
  if (following.get(runId)?.signal.aborted === false) return;
  const control = new AbortController();
  following.set(runId, control);
  setWire(tripId, { lost: false });
  try {
    const afterSeq = read(tripId)?.turns.find((t) => t.run.id === runId)?.seq ?? 0;
    const events = data().runs.events({ runId, afterSeq, signal: control.signal });
    for await (const event of events) {
      if (control.signal.aborted) return;
      patchTurn(tripId, runId, (t) => advance(t, event));
      react(tripId, event);
    }
  } catch (error) {
    if (control.signal.aborted) return;
    const code = errorCode(error);
    // The run or its trip is gone, so there is nothing to connect to. The page finds out which.
    if (code === 'NOT_FOUND' || code === 'GONE') {
      refresh([...tripKey(tripId)], [...key(tripId)]);
    } else setWire(tripId, { lost: true });
  } finally {
    if (following.get(runId) === control) following.delete(runId);
  }
}
export function reconnect(tripId: string): void {
  const last = read(tripId)?.turns.at(-1);
  if (last && isWorking(last)) void follow(tripId, last.run.id);
}
/** What was lost while the network, the page or the session was away comes back by itself. */
const reconnectAll = () => {
  for (const [tripId, wire] of Object.entries(useWire.getState())) if (wire.lost) reconnect(tripId);
};
addEventListener('online', reconnectAll);
// Two windows side by side are both visible all the time.
addEventListener('focus', reconnectAll);
document.addEventListener(
  'visibilitychange',
  () => document.visibilityState === 'visible' && reconnectAll(),
);
onSessionBack(reconnectAll);

/** Shows the messages this page does not have yet, and returns them. */
async function bringIn(tripId: string): Promise<Run[]> {
  const last = read(tripId)?.turns.at(-1);
  const runs = await data()
    .runs.list({ tripId })
    .catch(() => []);
  const missed = runs.slice(runs.findIndex((r) => r.id === last?.run.id) + 1);
  // Meanwhile a message can have been sent from here.
  if (!missed.length || read(tripId)?.turns.at(-1)?.run.id !== last?.run.id) return [];
  await queryClient.invalidateQueries({ queryKey: key(tripId) });
  return missed;
}
/**
 * Brings in what was said to Koper on another device or in another window. Says whether there was
 * something.
 */
export async function catchUp(tripId: string): Promise<boolean> {
  const last = read(tripId)?.turns.at(-1);
  if (!read(tripId) || (last && isWorking(last)) || wireOf(tripId).sending) return false;
  return (await bringIn(tripId)).length > 0;
}

function addRun(tripId: string, run: Run): void {
  write(tripId, (c) =>
    c.turns.some((t) => t.run.id === run.id) ? c : { ...c, turns: [...c.turns, newTurn(run)] },
  );
  void follow(tripId, run.id);
}

export interface Koper {
  turns: Turn[];
  earlier: number;
  loading: boolean;
  /** Why the conversation could not be read, or null. */
  failed: unknown;
  retryLoad: () => void;
  /** The run in progress, if any. */
  active: Turn | null;
  sending: Wire['sending'];
  problem: Wire['problem'];
  lost: boolean;
  /** A result that arrived while the conversation was closed. */
  unseen: Turn | null;
}

/** Whether what was said before is here, or could not be read. */
export const useConversationRead = (tripId: string) =>
  !useQuery({
    queryKey: key(tripId),
    queryFn: () => loadConversation(tripId),
    staleTime: Infinity,
  }).isPending;

export function useKoper(tripId: string): Koper {
  const query = useQuery({
    queryKey: key(tripId),
    queryFn: () => loadConversation(tripId),
    staleTime: Infinity,
  });
  const stored = useWire((s) => s[tripId]);
  const ended = useSessionEnded();
  const { queue, clash } = useEdits(tripId);
  const unsaved = queue.length > 0 || clash !== null;
  const [first] = useState(() => wireOf(tripId));
  const wire = stored ?? first;
  const turns = useMemo(() => query.data?.turns ?? [], [query.data]);
  const last = turns.at(-1);
  const active = last && isWorking(last) ? last : null;
  const running = active?.run.id;
  useEffect(() => {
    if (running) void follow(tripId, running);
  }, [tripId, running]);
  useEffect(() => {
    const onBack = () => document.visibilityState === 'visible' && void catchUp(tripId);
    const events = [
      [document, 'visibilitychange'],
      [window, 'focus'],
      [window, 'online'],
    ] as const;
    for (const [target, name] of events) target.addEventListener(name, onBack);
    return () => {
      for (const [target, name] of events) target.removeEventListener(name, onBack);
    };
  }, [tripId]);
  // Leaving the trip ends the connection, not the run. Coming back continues after the last event.
  useEffect(
    () => () => {
      for (const t of read(tripId)?.turns ?? []) following.get(t.run.id)?.abort();
    },
    [tripId],
  );
  return {
    turns,
    earlier: query.data?.earlier.length ?? 0,
    loading: query.isPending,
    failed: query.error,
    retryLoad: () => void query.refetch(),
    active,
    sending: wire.sending,
    problem: wire.unsaved && !unsaved ? null : wire.problem,
    // Signed out it cannot connect, and the page says that instead.
    lost: wire.lost && active !== null && !ended,
    unseen: last && !active && wire.seen !== last.run.id ? last : null,
  };
}

export function markSeen(tripId: string, runId: string): void {
  if (wireOf(tripId).seen === runId) return;
  localStorage.setItem(seenKey(tripId), runId);
  setWire(tripId, { seen: runId });
}
/** A new trip whose first request was refused: the words wait in the message box, with the reason. */
export function startedWithout(tripId: string, prompt: string, error: unknown): void {
  useCompose.setState({ text: prompt, scope: null, send: false });
  setWire(tripId, { problem: errorText(error) });
  // On a phone the message box is not in view.
  toast({ message: errorText(error), tone: 'problem' });
}
export const clearProblem = (tripId: string) => setWire(tripId, { problem: null });

/** Runs a request that starts a run. The words stay on screen whatever happens. */
async function begin(tripId: string, prompt: string, start: () => Promise<Run>): Promise<boolean> {
  if (wireOf(tripId).sending) return false;
  setWire(tripId, { sending: { prompt }, problem: null, unsaved: false });
  try {
    // Koper has to see the plan the way it is on screen.
    const problem = await notSaved(tripId);
    if (problem) {
      setWire(tripId, { problem, unsaved: true });
      return false;
    }
    addRun(tripId, await start());
    return true;
  } catch (error) {
    const code = errorCode(error);
    // Signed out, the page says so and nothing more can be read.
    if (code === 'UNAUTHORIZED') return false;
    // It can have arrived without an answer, or another tab was faster. Either way Koper is at work,
    // and that must not stay out of sight.
    const missed = await bringIn(tripId);
    if (code !== 'CONFLICT' && missed.some((run) => run.prompt === prompt)) return true;
    setWire(tripId, { problem: errorText(error) });
    return false;
  } finally {
    setWire(tripId, { sending: null });
  }
}

/** Messages whose answer never came. The same words sent again keep their id, so they run once. */
const unanswered = new Map<string, { key: string; id: string }>();

/** Sends a message. A run in progress takes it in, or stops first when `stop` says so. */
export async function sendMessage(
  tripId: string,
  prompt: string,
  scope: RunScope | null = null,
  { stop = false } = {},
): Promise<boolean> {
  const last = read(tripId)?.turns.at(-1);
  const key = JSON.stringify([prompt, scope]);
  const before = unanswered.get(tripId);
  const clientRequestId = before?.key === key ? before.id : newId('ask');
  const sent = await begin(tripId, prompt, () => {
    unanswered.set(tripId, { key, id: clientRequestId });
    return persist(() =>
      last && isWorking(last)
        ? data().runs[stop ? 'stopAndSend' : 'steer']({
            runId: last.run.id,
            clientRequestId,
            prompt,
            scope,
          })
        : data().runs.start({ tripId, clientRequestId, prompt, scope }),
    );
  });
  if (sent) unanswered.delete(tripId);
  return sent;
}
export const resumeRun = (tripId: string, run: Run) =>
  begin(tripId, run.prompt, () => data().runs.resume({ runId: run.id }));
export const adaptApproval = (tripId: string, approvalId: string) =>
  begin(tripId, 'Work around it', () => data().approvals.adapt({ approvalId })).then((ok) => {
    refresh(['approvals', tripId]);
    return ok;
  });

/** Whether the request arrived. The run itself says when it has stopped. */
export async function stopRun(runId: string): Promise<boolean> {
  try {
    await persist(() => data().runs.stop({ runId }));
    return true;
  } catch (error) {
    toast({ message: errorText(error), tone: 'problem' });
    return false;
  }
}

const UNDO =
  /^(?:(?:eh|oh|no|wait|ga|gak|nggak)[\s,]+)*(?:please |tolong )?(?:undo|revert|cancel(?= (?:that|it|this|the last|your))|batal(?:kan|in)|balik(?:in|kan)|kembali(?:in|kan)|(?:ga|gak|nggak|enggak|tidak) ?jadi|take (?:it|that) back)(?:[\s,]+(?:that|it|this|please|(?:yang )?tadi|itu|aja|saja|deh|dong|ya|balik(?:in|kan)|kembalikan|the last (?:change|one)|(?:your|the) (?:last )?changes?))*[.!]?$/i;
export const asksToUndo = (prompt: string) => UNDO.test(prompt.trim());
/**
 * What a message like "undo that" is about: the last change, by hand or by Koper, while it can still
 * be taken back. A question in between changed nothing, so it does not count.
 */
export function toUndo(
  tripId: string,
  prompt: string,
  approvals: readonly Approval[] = [],
): { turn: Turn; whole: boolean } | 'by hand' | null {
  if (!asksToUndo(prompt)) return null;
  const turns = read(tripId)?.turns ?? [];
  if (isWorking(turns.at(-1))) return null;
  // What the traveler approved belongs to the answer that proposed it.
  const approved = (t: Turn) =>
    t.approvals.some((x) => approvals.some((a) => a.id === x.id && a.status === 'approved'));
  const last = turns.findLast((t) => t.receipt?.changes.length || approved(t));
  const byHand = lastByHand(tripId);
  if (byHand !== null && (!last || byHand > Date.parse(last.run.createdAt))) return 'by hand';
  if (!last || last.undone) return null;
  return { turn: last, whole: last.receipt !== null && changedStops(last.receipt) > MOST_BACK };
}

/** Whether the last change was made by hand where this window cannot take it back. */
export function changedElsewhere(tripId: string): Promise<boolean> {
  const turns = read(tripId)?.turns ?? [];
  return changedByHandSince(
    tripId,
    Math.max(0, ...turns.map((t) => Math.max(t.version, t.end?.version ?? 0))),
  );
}

/** Undos whose answer never came. Asked again they keep their id, so the first answer still counts. */
const undoing = new Map<string, string>();

/** Takes back what is left of a turn. Whatever the traveler changed since stays. */
export async function undoTurn(tripId: string, turn: Turn, quiet = false): Promise<void> {
  try {
    await savedVersion(tripId);
    const { turnId } = turn.run;
    const clientMutationId = undoing.get(turnId) ?? newId('undo');
    undoing.set(turnId, clientMutationId);
    const { trip, revertedCount, keptCount } = await persist(() =>
      data().trips.undoTurn({ tripId, turnId, clientMutationId }),
    );
    undoing.delete(turnId);
    acceptTrip(trip);
    patchTurn(tripId, turn.run.id, (t) => ({
      ...t,
      undone: { reverted: revertedCount, kept: keptCount },
    }));
    forgetEdit(tripId, turn.run.turnId);
    // Next to the message itself, the message says so.
    if (quiet) return refresh(['trips']);
    toast({
      message: revertedCount
        ? `Undid: ${turn.end?.message ?? 'what Koper changed'}`
        : 'Nothing left to undo',
      ...(!revertedCount && { tone: 'info' as const }),
      key: 'trip',
    });
    refresh(['trips']);
  } catch (error) {
    toast({ message: errorText(error), tone: 'problem' });
  }
}
