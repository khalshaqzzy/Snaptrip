import { useEffect } from 'react';
import {
  createBrowserRouter,
  isRouteErrorResponse,
  Link,
  useNavigate,
  useRouteError,
} from 'react-router';
import { Button } from '../ui/button.js';
import { EmptyState } from '../ui/feedback.js';
import { Koper } from '../ui/koper.js';
import { lookFor, TripSkeleton, tripInPath } from '../features/trip/opening.js';
import { BrowseLayout, Root } from './shell.js';
import { isOutdated } from './version.js';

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

/** A part of the app that could not be fetched, in the words of each browser. */
const NOT_FETCHED = /dynamically imported module|importing a module script|unable to preload/i;

function Broken() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  if (error instanceof Error && NOT_FETCHED.test(error.message)) return <NotReached />;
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

/** The page itself never arrived. Reloading without a connection would only end at the browser's error. */
function NotReached() {
  const navigate = useNavigate();
  useEffect(() => {
    const again = () => location.reload();
    // A release replaces the parts of the app. What is missing here is in the new one.
    void isOutdated().then((outdated) => outdated && again());
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, []);
  const offline = !navigator.onLine;
  return (
    <div className="px-4">
      <EmptyState
        title={offline ? 'You are offline' : 'This page could not be loaded'}
        action={
          <>
            {!offline && <Button onClick={() => location.reload()}>Try again</Button>}
            {history.state?.idx > 0 && (
              <Button variant={offline ? 'primary' : 'secondary'} onClick={() => void navigate(-1)}>
                Go back
              </Button>
            )}
          </>
        }
      >
        {offline
          ? 'This page opens by itself once you are connected again.'
          : 'Snaptrip could not be reached. Your saved trips are safe.'}
      </EmptyState>
    </div>
  );
}
