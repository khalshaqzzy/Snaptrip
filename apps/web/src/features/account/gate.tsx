import type { ReactNode } from 'react';
import { GoogleMark, useSession, useSignIn } from '../../app/session.js';
import { Button } from '../../ui/button.js';
import { EmptyState, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';

/** Private pages for guests: says what is here and offers to sign in. */
export function SignedInOnly({
  title,
  text,
  children,
  loading = <RowsSkeleton />,
}: {
  title: string;
  text: string;
  children: ReactNode;
  /** The outline of the page behind it. */
  loading?: ReactNode;
}) {
  const { data: session, isPending } = useSession();
  const { signIn, busy } = useSignIn({ title, next: text });
  if (isPending) return loading;
  if (!session) {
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
  return children;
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
