import { XIcon } from '@phosphor-icons/react';
import { IconButton } from '../../ui/button.js';
import { Koper } from '../../ui/koper.js';
import { setDesk } from './context.js';

/** Koper beside the plan on wide screens, over it on smaller ones. */
export function KoperPanel() {
  return (
    <aside aria-label="Koper" className="flex h-full flex-col bg-paper">
      <header className="flex h-13 items-center gap-2 border-b border-rule px-3 md:h-15">
        <Koper className="size-7" />
        <h2 className="flex-1 font-semibold">Koper</h2>
        <IconButton label="Close Koper" size="sm" onClick={() => setDesk({ koper: false })}>
          <XIcon weight="bold" />
        </IconButton>
      </header>
    </aside>
  );
}
