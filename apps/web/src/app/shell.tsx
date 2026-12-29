import {
  BookmarkSimpleIcon,
  CompassIcon,
  HouseIcon,
  MapTrifoldIcon,
  PlusIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useBlocker,
  useLocation,
  useMatch,
  useNavigate,
} from 'react-router';
import { data, errorText, queryClient } from '../lib/data/client.js';
import { useOnline } from '../lib/hooks.js';
import { closeTop, onOpened, somethingOpen } from '../ui/back.js';
import { Button } from '../ui/button.js';
import { cx } from '../ui/cx.js';
import { Logo } from '../ui/logo.js';
import { Menu, MenuItem, MenuLabel } from '../ui/overlay.js';
import { Offline } from '../ui/feedback.js';
import { ObjectLight } from '../ui/objects.js';
import { useSlider } from '../ui/slider.js';
import { Toaster, toast } from '../ui/toast.js';
import { askToSignIn, IntentResume, SignInDialog, useSession, useSessionEnded } from './session.js';
import { unsavedTrips } from './unsaved.js';
import { useNewVersion } from './version.js';

export function Root() {
  useNewVersion();
  return (
    <>
      <a
        href="#main"
        className="fixed top-2 left-2 z-70 -translate-y-20 rounded-full bg-ink px-4 py-2 font-semibold text-white focus:translate-y-0 [body:has(#main[inert])_&]:hidden"
      >
        Skip to content
      </a>
      <ObjectLight />
      <BackCloses />
      <Outlet />
      <IntentResume />
      <SignInDialog />
      <Toaster />
      <ScrollRestoration getKey={(l) => (l.pathname.startsWith('/trip/') ? l.pathname : l.key)} />
    </>
  );
}

/** Going back closes what lies over the page first, as an app does. */
function BackCloses() {
  const navigate = useNavigate();
  const location = useLocation();
  const here = useRef(location);
  useEffect(() => void (here.current = location), [location]);
  const blocker = useBlocker(
    useCallback(
      ({ historyAction }: { historyAction: string }) => historyAction === 'POP' && somethingOpen(),
      [],
    ),
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    blocker.reset();
    closeTop();
    // Going back twice at the same instant moves the address alone. The page follows it then.
    setTimeout(() => {
      const { pathname, search } = window.location;
      if (pathname !== here.current.pathname) void navigate(pathname + search, { replace: true });
    }, 300);
  }, [blocker, navigate]);
  // The first page here, from a link or after signing in, has somebody else's before it. Going back
  // from it cannot be held, so it gets an entry of its own.
  useEffect(
    () =>
      onOpened(() => {
        if (history.state?.idx) return;
        const state = { ...(location.state as object | null), held: true };
        void navigate(location, { state, preventScrollReset: true });
      }),
    [navigate, location],
  );
  return null;
}

const LINKS = [
  { to: '/', label: 'Home', icon: HouseIcon, mobileOnly: true },
  { to: '/explore', label: 'Explore', icon: CompassIcon },
  { to: '/trips', label: 'My trips', icon: MapTrifoldIcon },
  { to: '/saved', label: 'Saved', icon: BookmarkSimpleIcon },
];

/** Frame for every page except the trip workspace. */
export function BrowseLayout() {
  // A story has its own bar with the one thing to do there.
  const onStory = useMatch('/t/:slug') !== null;
  // Filling in a new trip ends with one button, which stands where the tabs would be.
  const onNew = useMatch('/new') !== null;
  const { data: session } = useSession();
  const { pathname } = useLocation();
  const online = useOnline();
  const nav = useSlider<HTMLElement>('[aria-current="page"]', [pathname]);
  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '4.25rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="z-30 border-b border-ink/6 bg-mist/85 backdrop-blur-lg md:sticky md:top-0">
        <div className="page flex h-13 items-center md:h-15">
          <Link
            to="/"
            viewTransition
            className="hit mr-5 flex rounded-full"
            aria-label="Snaptrip home"
          >
            <Logo />
          </Link>
          <nav
            ref={nav.row}
            aria-label="Main"
            className="relative isolate hidden items-center gap-0.5 md:flex"
          >
            <span
              ref={nav.pill}
              aria-hidden
              className="absolute inset-y-0 left-0 -z-10 rounded-full bg-ink/7 opacity-0 transition-[transform,width] duration-260 ease-settle"
            />
            {LINKS.filter((l) => !l.mobileOnly).map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                viewTransition
                className={({ isActive }) =>
                  cx(
                    'hit rounded-full px-3 py-1.5 font-medium transition-colors duration-150',
                    isActive ? 'text-ink' : 'text-slate hover:text-ink',
                  )
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2.5">
            {/* My trips has this button next to its title. */}
            {session && !onNew && pathname !== '/trips' && (
              <Button asChild size="sm" variant="secondary" className="max-md:hidden">
                <Link to="/new" viewTransition>
                  <PlusIcon weight="bold" />
                  New trip
                </Link>
              </Button>
            )}
            <AccountMenu />
          </div>
        </div>
      </header>
      {!online && (
        <div className="page pt-2.5">
          <Offline />
        </div>
      )}
      <main id="main" className="flex-1 overflow-x-clip pb-32 md:pb-16">
        <Outlet />
      </main>
      {!onStory && !onNew && (
        <TabDock active={pathname}>
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === '/'}
              viewTransition
              className={({ isActive }) => dockItem(isActive)}
            >
              {({ isActive }) => (
                <>
                  <l.icon weight={isActive ? 'fill' : 'regular'} className="size-5" aria-hidden />
                  <span className="text-2xs">{l.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </TabDock>
      )}
    </div>
  );
}

/** Floating tab bar for phones. */
export function TabDock({
  children,
  active,
  label = 'Sections',
}: {
  children: ReactNode;
  /** Changes with the chosen tab, which moves the pill. */
  active: string;
  label?: string;
}) {
  const { row, pill } = useSlider<HTMLDivElement>('[aria-current="page"], [aria-pressed="true"]', [
    active,
  ]);
  return (
    <nav
      aria-label={label}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center bg-linear-to-t from-mist from-35% to-transparent px-4 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <div
        ref={row}
        className="pointer-events-auto relative isolate flex w-full max-w-78 items-stretch rounded-full bg-paper p-1 shadow-float"
      >
        <span
          ref={pill}
          aria-hidden
          className="absolute inset-y-1 left-0 -z-10 rounded-full bg-ink opacity-0 transition-[transform,width] duration-280 ease-settle"
        />
        {children}
      </div>
    </nav>
  );
}
export const dockItem = (active: boolean) =>
  cx(
    'relative flex h-11 flex-1 flex-col items-center justify-center gap-px rounded-full font-medium transition-[color,transform] duration-150 ease-settle active:scale-95',
    active ? 'text-white' : 'text-slate active:bg-well',
  );

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden
      className={cx(
        'day-7 grid size-8.5 place-items-center rounded-full bg-tint text-xs font-semibold text-deep',
        className,
      )}
    >
      {initials}
    </span>
  );
}

export function AccountMenu() {
  const { data: session, isPending } = useSession();
  const ended = useSessionEnded();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => data().session.signOut({}),
    onSuccess: () => {
      unsavedTrips.clear();
      sessionStorage.removeItem('draft:prompt');
      sessionStorage.removeItem('draft:new-trip');
      queryClient.clear();
      queryClient.setQueryData(['session'], null);
      void navigate('/');
      toast('Signed out');
    },
    onError: (error) => toast({ message: errorText(error), tone: 'problem' }),
  });

  if (isPending) return <span className="block size-8.5 rounded-full bg-well" />;
  if (!session || ended) {
    return (
      <Button
        size="sm"
        onClick={() =>
          askToSignIn({
            title: 'Sign in to Snaptrip',
            next: 'Your trips and saved trips open on any device.',
          })
        }
      >
        Sign in
      </Button>
    );
  }
  return (
    <Menu
      trigger={
        <button type="button" className="hit rounded-full">
          <span className="sr-only">Account menu</span>
          <Avatar name={session.displayName} />
        </button>
      }
    >
      <MenuLabel>Signed in as {session.displayName}</MenuLabel>
      <MenuItem icon={<MapTrifoldIcon />} onSelect={() => void navigate('/trips')}>
        My trips
      </MenuItem>
      <MenuItem icon={<BookmarkSimpleIcon />} onSelect={() => void navigate('/saved')}>
        Saved trips
      </MenuItem>
      <MenuItem
        icon={<SignOutIcon />}
        onSelect={() => {
          const lost = unsavedTrips.size > 0;
          if (lost && !confirm('Some changes are not saved yet. Sign out and lose them?')) return;
          signOut.mutate();
        }}
      >
        Sign out
      </MenuItem>
    </Menu>
  );
}
