import { cx } from './cx.js';

export type KoperMood = 'ready' | 'busy' | 'happy' | 'asking' | 'worried';

const MOUTH: Record<KoperMood, string> = {
  ready: 'M43 65q7 6 14 0',
  busy: 'M45 66q5 3 10 0',
  happy: 'M39 62q11 15 22 0',
  asking: 'M46 67a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  worried: 'M42 69q8-7 16 0',
};

/**
 * Koper, the suitcase that packs the trip. Its face is a status light for the assistant: working,
 * done, waiting for an answer, or something does not fit.
 */
export function Koper({ mood = 'ready', className }: { mood?: KoperMood; className?: string }) {
  return (
    <svg
      viewBox="0 0 100 104"
      className={cx(mood === 'busy' && 'animate-hop', className)}
      aria-hidden
      focusable="false"
    >
      <g filter="url(#object-light)">
        <path
          d="M36 26V14a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v12"
          fill="none"
          stroke="#4a2417"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <rect x="22" y="90" width="13" height="11" rx="4" fill="#4a2417" />
        <rect x="65" y="90" width="13" height="11" rx="4" fill="#4a2417" />
        <rect x="6" y="22" width="88" height="72" rx="22" fill="var(--koper, #ff7a4d)" />
        <path d="M6 76h88a22 22 0 0 1-22 18H28A22 22 0 0 1 6 76z" fill="#e85f33" />
        <path d="M20 23.5v69M80 23.5v69" stroke="#ffb08f" strokeWidth="5" />
      </g>
      <g className={cx(mood === 'busy' && 'animate-look')} style={{ transformOrigin: '50px 50px' }}>
        <rect x="35" y="42" width="8" height="13" rx="4" fill="#2b303b" />
        <rect x="57" y="42" width="8" height="13" rx="4" fill="#2b303b" />
      </g>
      {mood === 'worried' && (
        <path d="m33 37 9-3M67 37l-9-3" stroke="#2b303b" strokeWidth="4" strokeLinecap="round" />
      )}
      <path
        d={MOUTH[mood]}
        fill={mood === 'happy' || mood === 'asking' ? '#2b303b' : 'none'}
        stroke="#2b303b"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
