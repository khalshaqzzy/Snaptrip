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
  state: 'running' | 'ok' | 'degraded' | 'failed';
}

export interface Turn {
  run: Run;
  seq: number;
  steps: Step[];
  tools: ToolUse[];
  text: string;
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
  } | null;
  undone: { reverted: number; kept: number } | null;
}

export const newTurn = (run: Run): Turn => ({
  run,
  seq: 0,
  steps: [],
  tools: [],
  text: '',
  question: null,
  offers: null,
  research: null,
  approvals: [],
  receipt: null,
  version: 0,
  end: null,
  undone: null,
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
      rows.set(key, {
        ...c,
        action: old?.action === 'added' ? 'added' : c.action,
        // From before the first save to after the last one.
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

/** One event further. Pure, so a replay and a live stream always end in the same place. */
export function advance(turn: Turn, event: RunEvent): Turn {
  if (event.runId !== turn.run.id || event.seq <= turn.seq) return turn;
  const next = { ...turn, seq: event.seq };
  switch (event.type) {
    case 'plan':
      return { ...next, steps: event.data.steps };
    case 'tool.started': {
      const { callId: id, tool, label: text } = event.data;
      return { ...next, tools: [...turn.tools, { id, tool, text, state: 'running' }] };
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
    case 'text.delta':
      return { ...next, text: turn.text + event.data.text };
    case 'heartbeat':
      return next;
    case 'run.finished': {
      const { receipt, ...end } = event.data;
      return { ...next, receipt: receipt ?? turn.receipt, end };
    }
    case 'run.error':
      return {
        ...next,
        end: { status: 'failed', message: event.data.error.message, suggestions: [] },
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
  return turn.text ? 'Writing' : 'Thinking';
}

/** Days of a first plan that are still to come. */
export function daysToPlan(turn: Turn | null): ReadonlySet<number> {
  const open = turn?.steps.filter((s) => s.status === 'pending' || s.status === 'active') ?? [];
  return new Set(open.flatMap((s) => /^Day (\d+)$/.exec(s.label)?.slice(1).map(Number) ?? []));
}
