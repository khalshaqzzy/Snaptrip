import { createBrowserRouter, isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '../ui/button.js';
import { EmptyState } from '../ui/feedback.js';
import { Koper } from '../ui/koper.js';
import { lookFor, TripSkeleton, tripInPath } from '../features/trip/opening.js';
import { BrowseLayout, Root } from './shell.js';

const page = <T,>(load: () => Promise<{ default: React.ComponentType<T> }>) => ({
  lazy: async () => ({ Component: (await load()).default as React.ComponentType }),
});

/** Built after the data provider, which may finish a sign-in redirect and change the address. */
export const createRouter = () =>
  createBrowserRouter([
    {
      element: <Root />,
      errorElement: <Broken />,
      hydrateFallbackElement: <Starting />,
      children: [
        {
          element: <BrowseLayout />,
          children: [
            {
              errorElement: <Broken />,
              children: [
                { index: true, ...page(() => import('../features/home/home.js')) },
                { path: 'new', ...page(() => import('../features/new/new.js')) },
                { path: 'explore', ...page(() => import('../features/explore/explore.js')) },
                {
                  path: 't/:slug',
                  loader: async ({ params }) => {
                    const { warmStory } = await import('../features/explore/queries.js');
                    await warmStory(params.slug!);
                    return null;
                  },
                  ...page(() => import('../features/story/story.js')),
                },
                { path: 'trips', ...page(() => import('../features/account/trips.js')) },
                { path: 'saved', ...page(() => import('../features/account/saved.js')) },
                { path: '*', element: <NotFound /> },
              ],
            },
          ],
        },
        {
          path: 'trip/:tripId',
          loader: async ({ params }) => {
            const { warmTrip } = await import('../features/trip/edits.js');
            await warmTrip(params.tripId!);
            return null;
          },
          ...page(() => import('../features/trip/trip.js')),
        },
        { path: 'trip/:tripId/publish', ...page(() => import('../features/publish/publish.js')) },
      ],
    },
  ]);

/** Only seen when the first page takes a moment, such as after signing in on a slow connection. */
function Starting() {
  // A trip is drawn as it will be, with the photo it had on the page before.
  const tripId = tripInPath();
  if (tripId) return <TripSkeleton />;
  lookFor(null);
  return (
    <div role="status" aria-label="Loading" className="grid min-h-dvh place-items-center">
      <Koper mood="busy" className="size-14 animate-fade [animation-delay:350ms]" />
    </div>
  );
}

export function NotFound() {
  return (
    <EmptyState
      title="This page does not exist"
      action={
        <>
          <Button asChild>
            <Link to="/explore">Explore trips</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/new">Plan a trip</Link>
          </Button>
        </>
      }
    >
      The link may be old or mistyped.
    </EmptyState>
  );
}

function Broken() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  return (
    <div className="px-4">
      <EmptyState
        title="This page hit a problem"
        action={
          <>
            <Button onClick={() => location.reload()}>Reload the page</Button>
            <Button asChild variant="secondary">
              <a href="/trips">My trips</a>
            </Button>
          </>
        }
      >
        Your saved trips are safe. Reload the page, or open another trip.
      </EmptyState>
    </div>
  );
}
