import type { ComponentType, ReactNode } from 'react';
import { GoogleMark, useSession, useSessionEnded, useSignIn } from '../../app/session.js';
import { errorSentence } from '../../lib/data/client.js';
import { Button } from '../../ui/button.js';
import { EmptyState, LoadFailed, Notice, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';

/** Private pages for guests: says what is here and offers to sign in. */
export function SignedInOnly({
  title,
  text,
  keep = false,
  children,
  loading = <RowsSkeleton />,
  guest: Guest = SignInFirst,
}: {
  title: string;
  text: string;
  /** The page holds work of the traveler, so it stays when the session ends and says so itself. */
  keep?: boolean;
  children: ReactNode;
  /** The outline of the page behind it. */
  loading?: ReactNode;
  /** The invitation to sign in, for pages without the usual bar around them. */
  guest?: ComponentType<{ title: string; text: string }>;
}) {
  const { data: session, isPending, isError, error, refetch } = useSession();
  const ended = useSessionEnded();
  if (isPending) return loading;
  // Not knowing who is here is no reason to ask a signed-in traveler to sign in.
  if (isError && !session) {
    return (
      <div className="page pt-4">
        <LoadFailed
          what="Your account"
          message={errorSentence(error)}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }
  if (!session || (ended && !keep)) return <Guest title={title} text={text} />;
  return children;
}

export function SignInFirst({ title, text }: { title: string; text: string }) {
  const { signIn, busy } = useSignIn({ title, next: text });
  return (
    <EmptyState
      art={<Koper className="size-16" />}
      title={title}
      action={
        <Button size="lg" className="pl-3.5" busy={busy} icon={<GoogleMark />} onClick={signIn}>
          Continue with Google
        </Button>
      }
    >
      {text}
    </EmptyState>
  );
}

/** Stands on a page that stays after the session ended. */
export function SignedOut({ children, className }: { children: ReactNode; className?: string }) {
  const { signIn, busy } = useSignIn({
    title: 'Sign in to carry on',
    next: 'You come back to this page.',
  });
  return (
    <Notice
      tone="warn"
      role="alert"
      title="You were signed out"
      {...(className && { className })}
      action={
        <Button size="sm" busy={busy} icon={<GoogleMark />} onClick={signIn}>
          Continue with Google
        </Button>
      }
    >
      {children}
    </Notice>
  );
}

export function RowsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="mt-4 flex flex-col gap-2.5">
      <Skeleton className="h-36 rounded-2xl" />
      <Skeleton className="h-17 rounded-xl" />
      <Skeleton className="h-17 rounded-xl" />
    </div>
  );
}
