import { useTitle } from '../../lib/hooks.js';
import { Feed, FeedFilterBar, useFeedFilters } from '../explore/feed.js';
import { Hero } from './hero.js';

export default function HomePage() {
  useTitle('Snaptrip');
  const state = useFeedFilters();
  return (
    <>
      <Hero />
      <section aria-labelledby="borrow" className="px-4 pt-14 md:px-8 md:pt-20">
        <h2 id="borrow" className="display mb-5 text-3xl md:text-4xl">
          Or borrow a trip and make it yours
        </h2>
        <FeedFilterBar state={state} />
        <div className="mt-6">
          <Feed state={state} />
        </div>
      </section>
    </>
  );
}
