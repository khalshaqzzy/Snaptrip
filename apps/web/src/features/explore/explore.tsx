import { useTitle } from '../../lib/hooks.js';
import { Feed, FeedFilterBar, useFeedFilters } from './feed.js';

export default function ExplorePage() {
  useTitle('Explore trips');
  const state = useFeedFilters();
  return (
    <div className="px-4 pt-4 md:px-8 md:pt-6">
      <h1 className="display mb-5 text-3xl md:text-4xl">Borrow a trip, make it yours</h1>
      <FeedFilterBar state={state} />
      <div className="mt-6">
        <Feed state={state} />
      </div>
    </div>
  );
}
