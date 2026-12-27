import { Koper } from './koper.js';

export function Logo() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Koper className="size-7" />
      <span className="display translate-y-px text-xl">Snaptrip</span>
    </span>
  );
}
