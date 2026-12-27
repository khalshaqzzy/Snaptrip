import { cx } from './cx.js';

export interface TickSegment {
  key: string;
  label: string;
  value: number;
  /** Tailwind background class. */
  fill: string;
}

/**
 * Money as countable ticks. Every tick is worth the same, so paid, promised and free money can be
 * compared by eye. A part that is not zero always gets at least one tick. With a `limit`, a line
 * marks where the budget ended.
 */
export function TickBar({
  segments,
  max,
  limit,
  ticks = 40,
  label,
  className,
  rest = 'bg-ink/12',
  tall = false,
}: {
  segments: readonly TickSegment[];
  max: number;
  limit?: number | null;
  ticks?: number;
  label: string;
  className?: string;
  rest?: string;
  tall?: boolean;
}) {
  const total = Math.max(max, 1);
  const fills: string[] = [];
  let sum = 0;
  for (const s of segments) {
    if (s.value <= 0) continue;
    sum += s.value;
    const until = Math.min(ticks, Math.max(fills.length + 1, Math.round((sum / total) * ticks)));
    while (fills.length < until) fills.push(s.fill);
  }
  const limitTick = limit ? Math.round((limit / total) * ticks) : null;
  return (
    <div role="img" aria-label={label} className={className}>
      <div className={cx('flex w-full items-stretch gap-[3px]', tall ? 'h-14' : 'h-6')}>
        {Array.from({ length: ticks }, (_, i) => (
          <span
            key={i}
            className={cx(
              'relative min-w-0 flex-1 rounded-full transition-colors duration-300 ease-settle',
              fills[i] ?? rest,
              limitTick !== null && i >= limitTick && 'opacity-60',
            )}
          >
            {i === limitTick && (
              <span className="absolute -inset-y-2 -left-[3px] w-[3px] rounded-full bg-[#ff7a4d]" />
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
