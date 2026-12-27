import { useTitle } from '../../lib/hooks.js';
import { Feed, FeedFilterBar, useFeedFilters } from '../explore/feed.js';
import { Hero } from './hero.js';

export default function HomePage() {
  useTitle('Snaptrip');
  const state = useFeedFilters();
  return (
    <>
      <Hero />
      <section aria-labelledby="borrow" className="page pt-10 md:pt-16">
        <h2 id="borrow" className="display text-2xl">
          Or start from a trip that already works
        </h2>
        <p className="mt-0.5 text-slate">
          Open one, change the dates and budget, and it becomes yours.
        </p>
        <FeedFilterBar state={state} />
        <Feed state={state} />
      </section>
    </>
  );
}
