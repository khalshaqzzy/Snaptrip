import { Link } from 'react-router';
import { useTitle } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { CardSkeleton, TripCard } from '../explore/cards.js';
import { useFeed } from '../explore/queries.js';
import { Hero } from './hero.js';

export default function HomePage() {
  useTitle('Snaptrip');
  return (
    <>
      <Hero />
      <Starters />
    </>
  );
}

/** A few finished trips. Searching and filtering them belongs to Explore. */
function Starters() {
  const feed = useFeed({ sort: 'featured' });
  const trips = feed.data?.pages
    .flatMap((p) => p.entries)
    .filter((e) => e.kind === 'trip' && e.cover !== null)
    .slice(0, 4);
  // The page works without them, and Explore says what is wrong.
  if (feed.isError) return null;
  return (
    <section aria-labelledby="borrow" className="page pt-10 md:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id="borrow" className="display text-2xl">
            Or start from a trip that already works
          </h2>
          <p className="mt-0.5 text-slate">
            Open one, change the dates and budget, and it becomes yours.
          </p>
        </div>
        <Button asChild variant="secondary" className="max-sm:hidden">
          <Link to="/explore" viewTransition>
            See all trips
          </Link>
        </Button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3 md:mt-4.5 lg:grid-cols-4 lg:gap-3.5">
        {trips?.map((entry, i) => <TripCard key={entry.id} entry={entry} index={i} />) ??
          [0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
      </div>
      <Button asChild variant="secondary" size="lg" className="mt-3 w-full sm:hidden">
        <Link to="/explore" viewTransition>
          See all trips
        </Link>
      </Button>
    </section>
  );
}
