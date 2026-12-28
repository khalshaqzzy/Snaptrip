import { useTitle } from '../../lib/hooks.js';
import { Feed, FeedFilterBar, useFeedFilters } from './feed.js';

export default function ExplorePage() {
  useTitle('Explore trips');
  const state = useFeedFilters();
  return (
    <div className="page pt-4 md:pt-7">
      <h1 className="display text-3xl">Explore trips</h1>
      <p className="mt-0.5 text-slate">
        Open one, change the dates and budget, and it becomes yours.
      </p>
      <FeedFilterBar state={state} />
      <Feed state={state} />
    </div>
  );
}
