/** Trips with edits that have not reached the server, by id. */
export const unsavedTrips = new Set<string>();

addEventListener('beforeunload', (event) => {
  if (unsavedTrips.size) event.preventDefault();
});
