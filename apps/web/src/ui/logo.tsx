import { Koper } from './koper.js';

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <Koper className="size-9" />
      <span className="display text-2xl">Snaptrip</span>
    </span>
  );
}
