import {
  itemsInDay,
  MAX_SETUP_DAYS,
  parseTripPrompt,
  type Item,
  type RunEvent,
  type TripDocument,
} from '@snaptrip/shared';
import type { Runtime } from '../core/runtime.js';
import type { Turn } from '../runs/turn.js';
import { freeDays } from './changes.js';

type Step = Extract<RunEvent, { type: 'plan' }>['data']['steps'][number];
type Status = Step['status'];

const QUESTION =
  /\?\s*$|^\s*(?:is|are|do|does|did|can|could|should|what|when|where|which|who|why|how|apa|apakah|berapa|kapan|di ?mana|siapa|kenapa|gimana|bagaimana)\b/i;
export const FIRST_STEP = 'Trip brief';
const CHECK = 'Check timing and budget';

/**
 * The steps the traveler sees. For a draft the server knows them itself: they follow from what is in
 * the plan, so they are right whatever the model says. "Day N" is a day of the route on the page.
 */
export class Progress {
  /** A draft: the steps come from the plan. */
  readonly isOurs: boolean;
  private readonly passed = new Set<string>();
  private last = '';
  private shown = false;

  /** Whether a first plan was announced, before anything was done. */
  get announced(): boolean {
    return this.shown;
  }

  /** Steps that were shown and are not finished. */
  get open(): string[] {
    const steps = JSON.parse(this.last || '[]') as { label: string; status: Status }[];
    return steps
      .filter((step) => step.status === 'active' || step.status === 'pending')
      .map((step) => step.label);
  }

  constructor(
    private readonly turn: Turn,
    private readonly runtime: Runtime,
    private readonly start: TripDocument,
    /** The draft before this message was cut short. */
    unfinished: boolean,
  ) {
    const goesOn = (turn.resumes || unfinished) && freeDays(start).length > 0;
    this.isOurs = turn.kind === 'remix' || isEmpty(start) || goesOn;
  }

  /** The first thing the page hears, before any model is asked. */
  async begin(): Promise<void> {
    if (!this.isOurs) return;
    if (this.turn.kind === 'remix' || !isEmpty(this.start)) return this.follow(this.start);
    // A question to an empty trip is not a draft, also when it names a place. When it is not clear,
    // the steps wait for the first change.
    const { prompt } = this.turn;
    const asked = parseTripPrompt(prompt, this.runtime.now().getTime());
    const facts = asked.days ?? asked.dates ?? asked.travelers ?? asked.budgetIdr;
    if (!asked.destination || (facts === null && QUESTION.test(prompt))) return;
    const days = this.start.days.length || Math.min(MAX_SETUP_DAYS, asked.days ?? 3);
    await this.emit(this.steps(this.start, days));
  }

  /** After an edit: what is in the plan now is done. */
  async follow(doc: TripDocument): Promise<void> {
    if (!this.isOurs || !doc.days.length) return;
    await this.emit(this.steps(doc, doc.days.length));
  }

  /** At the end nothing is left open. A day without a stop was left out, on purpose or not. */
  async finish(doc: TripDocument): Promise<void> {
    if (!this.shown || !this.isOurs) return;
    // It was no draft after all, or it needs an answer first.
    if (!Object.keys(doc.items).length) return this.emit([]);
    const steps = this.steps(doc, doc.days.length || 1);
    const free = freeDays(doc).map((day) => `Day ${day}`);
    await this.emit(
      steps.map((step) => ({
        ...step,
        status:
          step.label === CHECK ||
          // A day that only has a flight is as planned as it gets.
          (step.label.startsWith('Day ') && !free.includes(step.label)) ||
          (step.status === 'done' && !this.passed.has(step.label)) ||
          (this.turn.kind === 'remix' && !this.passed.has(step.label))
            ? 'done'
            : 'skipped',
      })),
    );
  }

  async show(steps: { label: string; status: Status }[]): Promise<void> {
    await this.emit(steps);
  }

  private steps(doc: TripDocument, days: number): { label: string; status: Status }[] {
    const ready = doc.days.length > 0 && doc.brief.destinations.value.length > 0;
    const items = Object.values(doc.items);
    const copied = this.turn.kind === 'remix';
    const filled = Array.from({ length: days }, (_, i) => {
      const day = doc.days[i];
      const visits = day ? itemsInDay(doc, day.id).filter(isVisit) : [];
      // A copy has its stops from the start. A day of it is done once each has a price for this group.
      return visits.length > 0 && (!copied || visits.every((item) => item.bookingId !== null));
    });
    const based =
      ready && (items.some((i) => i.type === 'stay') || (!copied && filled.some(Boolean)));
    const labels = [
      { label: copied ? 'Your dates and people' : FIRST_STEP, done: ready },
      { label: 'Travel and stay', done: based },
      ...filled.map((done, i) => {
        const label = `Day ${i + 1}`;
        // A day that only has a late landing stays empty while the next ones fill.
        const passed = !done && filled.slice(i + 1).some(Boolean);
        if (passed && freeDays(doc).includes(i + 1)) this.passed.add(label);
        else this.passed.delete(label);
        return { label, done: done || passed };
      }),
      { label: CHECK, done: false },
    ];
    const active = labels.findIndex((step) => !step.done);
    return labels.map(({ label, done }, i) => ({
      label,
      status: done ? 'done' : i === active ? 'active' : 'pending',
    }));
  }

  private async emit(steps: { label: string; status: Status }[]): Promise<void> {
    const next = JSON.stringify(steps);
    if (next === this.last) return;
    this.last = next;
    this.shown = true;
    await this.turn.emit({
      type: 'plan',
      data: {
        // A day keeps its id when the draft gets longer.
        steps: steps.map((step, i) => ({
          id: this.isOurs ? step.label.toLowerCase().replaceAll(' ', '-') : `step-${i + 1}`,
          ...step,
        })),
      },
    });
  }
}

export const isVisit = (item: Item): boolean => item.type === 'activity' || item.type === 'food';
export const isEmpty = (doc: TripDocument): boolean => !Object.values(doc.items).some(isVisit);
