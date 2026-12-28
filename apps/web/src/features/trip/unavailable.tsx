import { Link } from 'react-router';
import { errorCode, errorSentence } from '../../lib/data/client.js';
import { Button } from '../../ui/button.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { SignInFirst } from '../account/gate.js';

/** A trip that cannot be shown. A trip of someone else looks the same as one that never existed. */
export function TripUnavailable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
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
  );
}
