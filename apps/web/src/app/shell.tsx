import {
  BookmarkSimpleIcon,
  CompassIcon,
  HouseIcon,
  MapTrifoldIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useMatch, useNavigate } from 'react-router';
import { data, errorText, queryClient } from '../lib/data/client.js';
import { Button } from '../ui/button.js';
import { cx } from '../ui/cx.js';
import { Logo } from '../ui/logo.js';
import { Menu, MenuItem, MenuLabel } from '../ui/overlay.js';
import { ObjectLight } from '../ui/objects.js';
import { Toaster, toast } from '../ui/toast.js';
import { askToSignIn, IntentResume, SignInDialog, useSession } from './session.js';
import { unsavedTrips } from './unsaved.js';

export function Root() {
  return (
    <>
      <a
        href="#main"
        className="fixed top-2 left-2 z-70 -translate-y-20 rounded-full bg-ink px-4 py-2 font-semibold text-white focus:translate-y-0"
      >
        Skip to content
      </a>
      <ObjectLight />
      <Outlet />
      <IntentResume />
      <SignInDialog />
      <Toaster />
      <ScrollRestoration getKey={(l) => (l.pathname.startsWith('/trip/') ? l.pathname : l.key)} />
    </>
  );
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
  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '4.25rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="z-30 border-b border-ink/6 bg-mist/85 backdrop-blur-lg md:sticky md:top-0">
        <div className="page flex h-13 items-center md:h-15">
          <Link to="/" className="hit mr-5 flex rounded-full" aria-label="Snaptrip home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-0.5 md:flex">
            {LINKS.filter((l) => !l.mobileOnly).map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                className={({ isActive }) =>
                  cx(
                    'hit rounded-full px-3 py-1.5 font-medium transition-colors',
                    isActive ? 'bg-ink/7 text-ink' : 'text-slate hover:text-ink',
                  )
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto">
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="main" className="flex-1 overflow-x-clip pb-24 md:pb-16">
        <Outlet />
      </main>
      {!onStory && (
        <TabDock>
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === '/'}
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
export function TabDock({ children, label = 'Sections' }: { children: ReactNode; label?: string }) {
  return (
    <nav
      aria-label={label}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center bg-linear-to-t from-mist from-35% to-transparent px-4 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <div className="flex w-full max-w-78 items-stretch rounded-full bg-paper p-1 shadow-float pointer-events-auto">
        {children}
      </div>
    </nav>
  );
}
export const dockItem = (active: boolean) =>
  cx(
    'relative flex h-11 flex-1 flex-col items-center justify-center gap-px rounded-full font-medium transition-colors duration-150',
    active ? 'bg-ink text-white' : 'text-slate active:bg-well',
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
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => data().session.signOut({}),
    onSuccess: () => {
      unsavedTrips.clear();
      sessionStorage.removeItem('draft:prompt');
      queryClient.clear();
      queryClient.setQueryData(['session'], null);
      void navigate('/');
      toast('Signed out');
    },
    onError: (error) => toast({ message: errorText(error), tone: 'problem' }),
  });

  if (isPending) return <span className="block size-8.5 rounded-full bg-well" />;
  if (!session) {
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
