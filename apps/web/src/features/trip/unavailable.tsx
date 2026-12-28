import { ArrowLeftIcon } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { AccountMenu } from '../../app/shell.js';
import { errorCode, errorSentence } from '../../lib/data/client.js';
import { Button } from '../../ui/button.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { SignInFirst } from '../account/gate.js';

/** A trip that cannot be shown. A trip of someone else looks the same as one that never existed. */
export function TripUnavailable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="min-h-dvh">
      {/* Someone who followed a link has no page to go back to, or is signed in with another account. */}
      <header className="border-b border-ink/6 bg-mist">
        <div className="page flex h-13 items-center gap-2 md:h-15">
          <Link
            to="/trips"
            viewTransition
            className="hit -ml-2 flex items-center gap-2 rounded-full px-2 py-1.5 font-medium hover:bg-ink/6"
          >
            <ArrowLeftIcon weight="bold" className="size-4.5" aria-hidden />
            My trips
          </Link>
          <div className="ml-auto">
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="main" className="page pt-6">
        {errorCode(error) === 'UNAUTHORIZED' ? (
          <SignInFirst title="Sign in to open this trip" text="You were signed out." />
        ) : errorCode(error) === 'NOT_FOUND' ? (
          <EmptyState
            art={<Koper mood="worried" className="size-16" />}
            title="This trip is not in your account"
            action={
              <Button asChild>
                <Link to="/trips">Open my trips</Link>
              </Button>
            }
          >
            It may have been deleted, or it belongs to another account.
          </EmptyState>
        ) : (
          <LoadFailed what="This trip" message={errorSentence(error)} onRetry={onRetry} />
        )}
      </main>
    </div>
  );
}
