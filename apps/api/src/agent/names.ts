import type { Diagnostic, Offer } from '@snaptrip/shared';
import type { ShortNames } from '../runs/transcript.js';

/**
 * Short names for the things of a trip. Models copy "s12" without mistakes and a random id with
 * some, and a name that was never handed out cannot reach another trip. A stop keeps its name for as
 * long as the trip exists, and no name is ever given to a second thing.
 */
export class Names {
  private readonly ids = new Map<string, string>();
  private readonly names = new Map<string, string>();
  private readonly counts = new Map<string, number>();
  private readonly offers = new Map<string, Offer>();
  private readonly found = new Map<string, Diagnostic>();

  constructor(known: ShortNames | null = null) {
    for (const [name, id] of Object.entries(known?.ids ?? {})) {
      this.ids.set(name, id);
      this.names.set(name[0]! + id, name);
    }
    for (const [kind, count] of Object.entries(known?.counts ?? {})) this.counts.set(kind, count);
  }

  /** What the next message of this trip has to know. */
  stored(): ShortNames {
    return {
      ids: Object.fromEntries([...this.ids].filter(([name]) => /^[sopw]\d+$/.test(name))),
      counts: Object.fromEntries(this.counts),
    };
  }

  /** A name for something that is not an entity, such as a trial. */
  next(kind: string): string {
    const count = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, count);
    return `${kind}${count}`;
  }

  private name(kind: string, id: string): string {
    const known = this.names.get(kind + id);
    if (known) return known;
    const name = this.next(kind);
    this.names.set(kind + id, name);
    this.ids.set(name, id);
    return name;
  }

  stop(itemId: string): string {
    return this.name('s', itemId);
  }
  place(placeId: string): string {
    return this.name('p', placeId);
  }
  offer(offer: Offer): string {
    this.offers.set(offer.offerRef, offer);
    return this.name('o', offer.offerRef);
  }
  wish(id: string): string {
    return this.name('w', id);
  }
  finding(finding: Diagnostic): string {
    this.found.set(finding.id, finding);
    return this.name('f', finding.id);
  }

  /** The id behind a name, or undefined when nothing has that name. */
  id(name: string): string | undefined {
    return this.ids.get(name.trim().toLowerCase());
  }
  /** Only what `place` named: a stop is not a place, though it may have one. */
  placeOf(name: string): string | undefined {
    return /^p\d+$/i.test(name.trim()) ? this.id(name) : undefined;
  }
  offerOf(name: string): Offer | undefined {
    return this.offers.get(this.id(name) ?? '');
  }
  findingOf(name: string): Diagnostic | undefined {
    return this.found.get(this.id(name) ?? '');
  }
}
