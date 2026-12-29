import {
  type ApprovalReason,
  type Offer,
  type Run,
  type RunEvent,
  type StoredReceipt,
} from '@snaptrip/shared';

type EventData<T extends RunEvent['type']> = Extract<RunEvent, { type: T }>['data'];
export type Step = EventData<'plan'>['steps'][number];
export interface ToolUse {
  id: string;
  tool: string;
  /** What it is doing, then what came out of it. */
  text: string;
  state: 'running' | 'ok' | 'degraded' | 'failed' | 'stopped';
  /** The step it was started for. */
  step: string | null;
}

export interface Turn {
  run: Run;
  seq: number;
  steps: Step[];
  tools: ToolUse[];
  text: string;
  /** The model did not answer, and this try comes next. */
  retry: { attempt: number; of: number } | null;
  question: EventData<'ask_user'> | null;
  offers: { offers: Offer[]; source: EventData<'flight_offers'>['source'] } | null;
  research: EventData<'research_citations'> | null;
  approvals: { id: string; reasons: ApprovalReason[]; receipt: StoredReceipt }[];
  receipt: StoredReceipt | null;
  /** The version of the trip that has its last change. */
  version: number;
  end: {
    status: 'completed' | 'stopped' | 'interrupted' | 'failed';
    message: string | null;
    suggestions: string[];
    /** The version of the trip it is about, where that is known. */
    version?: number | undefined;
    /** The same request can work the next time. */
    retry?: boolean;
  } | null;
  undone: { reverted: number; kept: number } | null;
}

export const newTurn = (run: Run): Turn => ({
  run,
  seq: 0,
  steps: [],
  tools: [],
  text: '',
  retry: null,
  question: null,
  offers: null,
  research: null,
  approvals: [],
  receipt: null,
  version: 0,
  end: null,
  undone: run.undone ?? null,
});

/** Several saved changes of one turn as one receipt. */
export function joinReceipts(a: StoredReceipt | null, b: StoredReceipt): StoredReceipt {
  if (!a) return b;
  const rows = new Map(a.changes.map((c) => [`${c.entity}:${c.id}`, c]));
  for (const c of b.changes) {
    const key = `${c.entity}:${c.id}`;
    const old = rows.get(key);
    if (old?.action === 'added' && c.action === 'removed') rows.delete(key);
    else {
      const value = c.value ?? old?.value;
      const from = old?.from ?? c.from;
      rows.set(key, {
        ...c,
        action: old?.action === 'added' ? 'added' : c.action,
        // From before the first save to after the last one.
        ...(from && { from }),
        ...(value && { value: { was: (old?.value ?? value).was, is: value.is } }),
      });
    }
  }
  return {
    changes: [...rows.values()],
    protectedIds: b.protectedIds,
    projectedDeltaIdr: a.projectedDeltaIdr + b.projectedDeltaIdr,
    paidDeltaIdr: a.paidDeltaIdr + b.paidDeltaIdr,
    ...(b.projectedIdr !== undefined && { projectedIdr: b.projectedIdr }),
    ...(b.stopsPerDay && { stopsPerDay: b.stopsPerDay }),
  };
}

const halted = (tools: readonly ToolUse[]) =>
  tools.map((t) => (t.state === 'running' ? { ...t, state: 'stopped' as const } : t));

/** One event further. Pure, so a replay and a live stream always end in the same place. */
export function advance(turn: Turn, event: RunEvent): Turn {
  if (event.runId !== turn.run.id || event.seq <= turn.seq) return turn;
  // Whatever comes next says that the model is there again. A heartbeat only says that we are.
  const retry = event.type === 'heartbeat' ? turn.retry : null;
  const next = { ...turn, seq: event.seq, retry };
  switch (event.type) {
    case 'plan':
      return { ...next, steps: event.data.steps };
    case 'tool.started': {
      const { callId: id, tool, label: text } = event.data;
      const step = turn.steps.find((s) => s.status === 'active')?.id ?? null;
      return { ...next, tools: [...turn.tools, { id, tool, text, state: 'running', step }] };
    }
    case 'tool.finished': {
      const { callId, outcome, summary } = event.data;
      return {
        ...next,
        tools: turn.tools.map((t) =>
          t.id === callId ? { ...t, state: outcome, text: summary } : t,
        ),
      };
    }
    case 'ops.applied':
      return {
        ...next,
        receipt: joinReceipts(turn.receipt, event.data.receipt),
        version: event.data.version,
      };
    case 'approval.requested': {
      const { approvalId: id, reasons, receipt } = event.data;
      return { ...next, approvals: [...turn.approvals, { id, reasons, receipt }] };
    }
    case 'ask_user':
      return { ...next, question: event.data };
    case 'flight_offers':
      return { ...next, offers: event.data };
    case 'research_citations':
      return { ...next, research: event.data };
    case 'retrying': {
      const { state, attempt, of } = event.data;
      return { ...next, retry: state === 'waiting' ? { attempt, of } : null };
    }
    case 'text.delta':
      return { ...next, text: turn.text + event.data.text };
    case 'heartbeat':
      return next;
    case 'run.finished': {
      const { receipt, ...end } = event.data;
      // What was still being looked up when it ended will not come any more.
      return { ...next, tools: halted(turn.tools), receipt: receipt ?? turn.receipt, end };
    }
    case 'run.error':
      return {
        ...next,
        tools: halted(turn.tools),
        end: {
          status: 'failed',
          message: event.data.error.message,
          suggestions: [],
          retry: event.data.retryable,
        },
      };
  }
}

export const isWorking = (turn: Turn | undefined) => turn !== undefined && turn.end === null;

/** What Koper is doing right now, in a few words. */
export function activity(turn: Turn): string {
  const tool = turn.tools.findLast((t) => t.state === 'running');
  if (tool) return tool.text;
  const step = turn.steps.find((s) => s.status === 'active');
  if (step) return /^day \d/i.test(step.label) ? `Planning ${step.label}` : step.label;
  return turn.text || turn.steps.length ? 'Writing the summary' : 'Thinking';
}

const DAY_STEP = /^Day (\d+)$/;
export type StepState = 'done' | 'active' | 'pending' | 'skipped' | 'stopped' | 'failed';
/** A step on Koper's route: one thing to do, one day, or several days that need no row each. */
export interface RouteRow {
  id: string;
  label: string;
  state: StepState;
  /** First and last day it stands for. */
  days: [from: number, to: number] | null;
  tools: ToolUse[];
}

/** Up to a week every day has a row. A longer trip shows the days around the one being planned. */
const MOST_DAYS = 7;

/** The plan of a run as rows. Whatever was under way when it ended early says so. */
export function routeOf({ steps, tools, end }: Pick<Turn, 'steps' | 'tools' | 'end'>): RouteRow[] {
  const early = end !== null && end.status !== 'completed';
  const stateOf = ({ status }: Step): StepState =>
    early && status === 'active'
      ? end.status === 'failed'
        ? 'failed'
        : 'stopped'
      : early && status === 'pending'
        ? 'skipped'
        : status;
  const rows = steps.map((s): RouteRow => {
    const day = DAY_STEP.exec(s.label);
    return {
      id: s.id,
      label: s.label,
      state: stateOf(s),
      days: day && [Number(day[1]), Number(day[1])],
      tools: tools.filter((t) => t.step === s.id),
    };
  });
  const days = rows.filter((r) => r.days);
  if (days.length <= MOST_DAYS) return rows;
  const at = days.findIndex((r) => r.state !== 'done');
  // The day under way, the one before it and the one after.
  const near = new Set(at < 0 ? [] : days.slice(Math.max(0, at - 1), at + 2));
  const out: RouteRow[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (row.days && !near.has(row) && last?.days && last.state === row.state && !near.has(last)) {
      const from = last.days[0];
      const to = row.days[1];
      out[out.length - 1] = { ...last, days: [from, to], label: `Days ${from} to ${to}` };
    } else out.push(row);
  }
  return out;
}

/** Whether a run plans the days one by one, as a first plan does. */
export const daysIn = (turn: Turn) => turn.steps.some((s) => DAY_STEP.test(s.label));

/** Days of a first plan that are still to come. */
export function daysToPlan(turn: Turn | null): ReadonlySet<number> {
  const open = turn?.steps.filter((s) => s.status === 'pending' || s.status === 'active') ?? [];
  return new Set(open.flatMap((s) => /^Day (\d+)$/.exec(s.label)?.slice(1).map(Number) ?? []));
}
