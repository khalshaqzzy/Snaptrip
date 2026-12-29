import type { Item } from '@snaptrip/shared';
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { data } from '../../lib/data/client.js';
import { useDebounced } from '../../lib/hooks.js';
import { Input } from '../../ui/fields.js';
import { useTrip } from './context.js';

/** Looks places up on the server. The caller keeps only the id; Google's names are never stored. */
export function PlaceResults({
  query,
  onPick,
}: {
  query: string;
  onPick: (placeId: string, name: string) => void;
}) {
  const { id } = useTrip();
  const settled = useDebounced(query.trim(), 350);
  const places = useQuery({
    queryKey: ['places', id, settled],
    queryFn: () => data().travel.lookupPlaces({ tripId: id, query: settled }),
    enabled: settled.length >= 3,
    staleTime: 5 * 60_000,
    gcTime: 60_000,
  });
  if (settled.length < 3) return null;
  if (places.isPending) return <p className="text-sm text-slate">Searching</p>;
  if (places.isError) {
    return (
      <p className="text-sm text-slate">Places could not be searched. You can add one later.</p>
    );
  }
  if (!places.data.length) {
    return <p className="text-sm text-slate">No place found with that name</p>;
  }
  return (
    <div>
      <ul className="flex flex-col divide-y divide-rule overflow-hidden rounded-md ring-1 ring-rule">
        {places.data.slice(0, 4).map((p) => (
          <li key={p.placeId}>
            <button
              type="button"
              className="flex min-h-10 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-mist"
              onClick={() => onPick(p.placeId, p.displayName)}
            >
              <span className="font-medium">{p.displayName}</span>
              {p.address && <span className="text-xs text-slate">{p.address}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-slate">
        Places from <span translate="no">Google Maps</span>
      </p>
    </div>
  );
}

/** Ties a stop to a real place, which gives it a pin, rides and opening hours. */
export function PlaceSearch({ item }: { item: Item }) {
  const { edit } = useTrip();
  const [query, setQuery] = useState('');
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-mist p-2.5">
      <label className="flex flex-col gap-1.5 text-sm">
        {`Add its place to see it on the map, with ${item.type === 'stay' ? 'the rides to it' : 'rides and opening hours'}.`}
        <span className="relative">
          <MagnifyingGlassIcon
            aria-hidden
            className="absolute top-1/2 left-3 -translate-y-1/2 text-slate"
          />
          <Input
            className="h-9 pl-8.5"
            placeholder="Search for a place"
            value={query}
            onFocus={() => query === '' && setQuery(item.label)}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
      </label>
      <PlaceResults
        query={query}
        onPick={(placeId) =>
          edit(
            [{ type: 'update_item', itemId: item.id, patch: { placeId } }],
            `Place of ${item.label}`,
          )
        }
      />
    </div>
  );
}
