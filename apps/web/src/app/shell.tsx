import {
  BookmarkSimpleIcon,
  CompassIcon,
  HouseIcon,
  MapTrifoldIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useNavigate } from 'react-router';
import { data, errorText, queryClient } from '../lib/data/client.js';
import { Button } from '../ui/button.js';
import { cx } from '../ui/cx.js';
import { Logo } from '../ui/logo.js';
import { Menu, MenuItem, MenuLabel } from '../ui/overlay.js';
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
  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '5rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative flex h-16 w-full items-center gap-2 px-4 md:h-20 md:px-8">
        <Link to="/" className="mr-4 rounded-full" aria-label="Snaptrip home">
          <Logo />
        </Link>
        <nav
          aria-label="Main"
          className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full bg-paper p-1 md:flex"
        >
          {LINKS.filter((l) => !l.mobileOnly).map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className={({ isActive }) =>
                cx(
                  'rounded-full px-5 py-2 font-semibold transition-colors',
                  isActive ? 'bg-ink text-white' : 'text-slate hover:text-ink',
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
      </header>
      <main id="main" className="flex-1 pb-28 md:pb-16">
        <Outlet />
      </main>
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
                <l.icon weight={isActive ? 'fill' : 'regular'} className="size-5.5" aria-hidden />
                <span className="text-xs">{l.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </TabDock>
    </div>
  );
}

/** Floating tab bar for phones. */
export function TabDock({ children, label = 'Sections' }: { children: ReactNode; label?: string }) {
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <div className="flex items-stretch gap-1 rounded-full bg-ink p-1.5 shadow-float">
        {children}
      </div>
    </nav>
  );
}
export const dockItem = (active: boolean) =>
  cx(
    'relative flex h-13 min-w-17 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2 font-semibold transition-colors duration-150 focus-visible:outline-white',
    active ? 'bg-white/18 text-white' : 'text-white/70 active:bg-white/10',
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
        'day-7 grid size-11 place-items-center rounded-full bg-tint text-sm font-semibold text-deep',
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

  if (isPending) return <span className="block size-11 rounded-full bg-well" />;
  if (!session) {
    return (
      <Button
        variant="secondary"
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
        <button type="button" className="hit rounded-full" aria-label="Account menu">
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
