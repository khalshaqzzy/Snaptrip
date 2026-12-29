import { id, type Kit } from './kit.ts';

/** Takes back the last message that changed something, as the button under it does. */
export async function undoLast(kit: Kit, tripId: string): Promise<boolean> {
  const runs = await kit.call('GET', `/api/trips/${tripId}/runs`);
  for (const run of runs.reverse()) {
    if (run.undone) continue;
    const { rows } = await kit.db.query('SELECT 1 FROM trip_ops WHERE turn_id = $1 LIMIT 1', [
      run.turnId,
    ]);
    if (!rows.length) continue;
    await kit.call('POST', `/api/trips/${tripId}/undo/turn/${run.turnId}`, {
      clientMutationId: id('u'),
    });
    return true;
  }
  return false;
}
