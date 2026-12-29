import { CopyIcon } from '@phosphor-icons/react';
import type { IntentActionSchema, PendingIntent, Session } from '@snaptrip/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { create } from 'zustand';
import { data, errorCode, errorSentence, errorText, queryClient } from '../lib/data/client.js';
import { Button } from '../ui/button.js';
import { Notice } from '../ui/feedback.js';
import { Dialog } from '../ui/overlay.js';
import { toast } from '../ui/toast.js';
import { unsavedTrips } from './unsaved.js';

/** Google's own mark, on white as its brand rules ask. */
export function GoogleMark() {
  return (
    <span aria-hidden className="grid size-5.5 place-items-center rounded-full bg-white">
      <svg viewBox="0 0 18 18" className="size-3.5">
        <path
          fill="#4285F4"
          d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
        />
        <path
          fill="#34A853"
          d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z"
        />
        <path
          fill="#FBBC05"
          d="M3.96 10.71a5.4 5.4 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z"
        />
        <path
          fill="#EA4335"
          d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z"
        />
      </svg>
    </span>
  );
}

type IntentAction = z.input<typeof IntentActionSchema>;

interface GateRequest {
  /** What the traveler wanted to do, such as "Sign in to save this trip". */
  title: string;
  /** What happens right after signing in. */
  next: string;
  action?: IntentAction;
  /** Set when the request already exists, for example from a copied link. */
  intentId?: string;
  returnTo?: string;
  /** Runs as the page leaves for Google. */
  onLeave?: () => void;
}

const useGateStore = create<{ request: GateRequest | null }>(() => ({ request: null }));
export const askToSignIn = (request: GateRequest) => useGateStore.setState({ request });
const closeGate = () => useGateStore.setState({ request: null });

// --- who is here -----------------------------------------------------------------------------------

/**
 * A session can end while a page is open: after thirty days, or by signing out in another tab. The
 * page stays as it is then, because it can hold edits and a message that only this tab has. It says
 * that the traveler was signed out and offers the way back.
 */
const useEnded = create<{ ended: boolean }>(() => ({ ended: false }));
export const useSessionEnded = () => useEnded((s) => s.ended);

const known = () => queryClient.getQueryData<Session | null>(['session']);
/** After a request was refused. A guest who asks for something private has no session to lose. */
export function noteSessionEnded(): void {
  if (known()) useEnded.setState({ ended: true });
}

const backAgain = new Set<() => void>();
/** Runs when the traveler signed in again in another tab. */
export const onSessionBack = (run: () => void) => void backAgain.add(run);

export const sessionQuery = {
  queryKey: ['session'],
  queryFn: async () => {
    const before = known();
    const now = await data().session.get({});
    if (!before) return now;
    if (!now) {
      noteSessionEnded();
      return before;
    }
    // Nothing on this page belongs to the other account.
    if (now.userId !== before.userId) location.reload();
    else if (useEnded.getState().ended) {
      useEnded.setState({ ended: false });
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      for (const run of backAgain) run();
    }
    return now;
  },
};
const lookAgain = () => {
  if (document.visibilityState === 'visible' && useEnded.getState().ended) {
    // What was read a moment ago is the session that ended.
    void queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 }).catch(() => undefined);
  }
};
document.addEventListener('visibilitychange', lookAgain);
// Two windows side by side are both visible the whole time.
addEventListener('focus', lookAgain);

export function useSession() {
  return useQuery(sessionQuery);
}

/** Leaves for Google. Unsaved edits wait in this tab, so the browser needs no warning. */
function leaveFor(url: string, replace = false): void {
  unsavedTrips.clear();
  if (replace) location.replace(url);
  else location.assign(url);
}

/** Runs the action for a signed-in traveler, or explains why signing in is needed first. */
export function useGate(): (request: GateRequest, run: () => void) => void {
  const { data: session, isPending } = useSession();
  const ended = useSessionEnded();
  return (request, run) => {
    const decide = (known: Session | null) => (known && !ended ? run() : askToSignIn(request));
    // A quick press can come before the page knows who is here.
    if (isPending) {
      queryClient.fetchQuery(sessionQuery).then(decide, () => askToSignIn(request));
    } else decide(session ?? null);
  };
}

/** Offers to sign in when a request was refused for want of a session. Says whether it was. */
export function askAfterRefusal(error: unknown, request: GateRequest): boolean {
  const refused = errorCode(error) === 'UNAUTHORIZED';
  if (refused) askToSignIn(request);
  return refused;
}

/** Google refuses to sign in inside the browsers built into social apps. */
export function isEmbeddedBrowser(userAgent = navigator.userAgent): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|BytedanceWebview|Twitter|MicroMessenger|; wv\)/i.test(
    userAgent,
  );
}

/** One press to Google, for pages that already say why. Social browsers get the dialog instead. */
export function useSignIn(request: GateRequest) {
  const go = useMutation({
    mutationFn: () =>
      data().session.signIn({
        returnTo: request.returnTo ?? location.pathname + location.search,
        intentId: null,
      }),
    onSuccess: ({ redirectUrl }) => leaveFor(redirectUrl),
    onError: (error) => toast({ message: errorText(error), tone: 'problem' }),
  });
  return {
    busy: go.isPending,
    signIn: () => (isEmbeddedBrowser() ? askToSignIn(request) : go.mutate()),
  };
}

export function SignInDialog() {
  const request = useGateStore((s) => s.request);
  const embedded = isEmbeddedBrowser();

  const prepare = async (r: GateRequest) => {
    if (r.intentId) return r.intentId;
    if (!r.action) return null;
    const { intentId } = await data().intents.create({ action: r.action });
    useGateStore.setState({ request: { ...r, intentId } });
    return intentId;
  };
  const signIn = useMutation({
    mutationFn: async (r: GateRequest) => {
      const intentId = await prepare(r);
      const returnTo = r.returnTo ?? location.pathname + location.search;
      return data().session.signIn({ returnTo, intentId });
    },
    onSuccess: ({ redirectUrl }, { onLeave, action }) => {
      onLeave?.();
      const { request } = useGateStore.getState();
      if (request?.intentId) sessionStorage.setItem(OWN_INTENT, request.intentId);
      if (action?.kind === 'plan_prompt') sessionStorage.setItem(ASKED, '1');
      // The form did its work. Going back to it would look as if the trip was lost.
      leaveFor(redirectUrl, action?.kind === 'plan_prompt' && location.pathname === '/new');
    },
  });
  const copyLink = useMutation({
    mutationFn: async (r: GateRequest) => {
      const intentId = await prepare(r);
      const link = intentId ? `${location.origin}/?intent=${intentId}` : location.href;
      await navigator.clipboard.writeText(link);
    },
    onSuccess: () => toast('Link copied. Paste it in your browser'),
  });
  const error = signIn.error ?? copyLink.error;

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (open) return;
        closeGate();
        signIn.reset();
        copyLink.reset();
      }}
      size="sm"
      title={request?.title ?? ''}
      description={request?.next ?? ''}
    >
      {request && (
        <div className="flex flex-col gap-3 pt-2">
          {embedded ? (
            <>
              <Notice title="Google does not allow sign-in inside this app">
                Copy the link and open it in Chrome or Safari. You will continue exactly here. You
                can also use “Open in browser” in this app’s menu.
              </Notice>
              <Button
                size="lg"
                busy={copyLink.isPending}
                icon={<CopyIcon weight="bold" />}
                onClick={() => copyLink.mutate(request)}
              >
                Copy link
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              className="md:h-9.5 md:text-base"
              busy={signIn.isPending}
              icon={<GoogleMark />}
              onClick={() => signIn.mutate(request)}
            >
              Continue with Google
            </Button>
          )}
          <Button size="lg" variant="quiet" className="md:hidden" onClick={closeGate}>
            Not now
          </Button>
          {error && (
            <Notice tone="stop" role="alert">
              {errorSentence(error)}
            </Notice>
          )}
        </div>
      )}
    </Dialog>
  );
}

const INTENT_TEXT: Record<IntentAction['kind'], { title: string; next: string }> = {
  plan_prompt: {
    title: 'Sign in to plan this trip',
    next: 'Your request is kept. Planning starts right after you sign in.',
  },
  remix: {
    title: 'Sign in to adapt this trip',
    next: 'Your choices are kept. The new trip opens right after you sign in.',
  },
  save: { title: 'Sign in to save this trip', next: 'It will be in your saved trips.' },
};
export const intentText = (kind: IntentAction['kind']) => INTENT_TEXT[kind];

const OTHER_TEXT: Record<IntentAction['kind'], { title: string; next: string; go: string }> = {
  plan_prompt: {
    title: 'Plan this trip here?',
    next: 'The trip will be added to',
    go: 'Start planning',
  },
  remix: {
    title: 'Make this copy here?',
    next: 'The new trip will be added to',
    go: 'Make a copy',
  },
  save: {
    title: 'Save this trip here?',
    next: 'It will be added to the saved trips of',
    go: 'Save',
  },
};

/** The request that went to Google from this tab. */
const OWN_INTENT = 'own-intent';
const ASKED = 'asked-before-sign-in';
/** The request became a trip, so the form behind it must not make a second one. */
function forgetDrafts() {
  for (const key of ['draft:prompt', 'draft:new-trip']) sessionStorage.removeItem(key);
}

/** Picks up a request that came back from Google or from a link opened in another browser. */
export function IntentResume() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const go = useCallback(
    (path: string | null) => path && void navigate(path, { replace: true }),
    [navigate],
  );
  const { data: session, isSuccess } = useSession();
  const intentId = params.get('intent');
  const outcome = params.get('signin');
  const [other, setOther] = useState<PendingIntent | null>(null);

  // Google leads straight to the trip that was made of the request, or back to the form.
  useEffect(() => {
    if (sessionStorage.getItem(ASKED) && location.pathname.startsWith('/trip/')) forgetDrafts();
    sessionStorage.removeItem(ASKED);
  }, []);

  useEffect(() => {
    if (!isSuccess || (!intentId && !outcome)) return;
    const clean = new URLSearchParams(params);
    clean.delete('intent');
    clean.delete('signin');
    setParams(clean, { replace: true });
    if (outcome === 'cancelled') {
      toast({ message: 'Sign-in was cancelled. Nothing you entered is lost', tone: 'info' });
    } else if (outcome) {
      toast({
        message: 'Sign-in did not finish. Nothing you entered is lost. Try again',
        tone: 'problem',
      });
    }
    if (!intentId) return;
    const resume = async () => {
      if (session && sessionStorage.getItem(OWN_INTENT) === intentId) {
        go(await claimIntent(intentId));
        return;
      }
      const intent = await data().intents.get({ intentId });
      if (session) setOther(intent);
      else askToSignIn({ ...INTENT_TEXT[intent.action.kind], action: intent.action, intentId });
    };
    resume().catch(refused);
  }, [isSuccess, intentId, outcome, session, params, setParams, go]);

  const claim = useMutation({
    mutationFn: (intent: PendingIntent) => claimIntent(intent.intentId),
    onSuccess: (path) => {
      setOther(null);
      go(path);
    },
    onError: (error) => {
      setOther(null);
      refused(error);
    },
  });
  // Whoever is signed in here already did not ask for it on this device, or not as this account.
  const text = other && OTHER_TEXT[other.action.kind];
  return (
    <Dialog
      open={other !== null}
      onOpenChange={(open) => !open && setOther(null)}
      size="sm"
      title={text?.title ?? ''}
      description={other?.action.kind === 'plan_prompt' ? `“${other.action.prompt}”` : ''}
    >
      <p className="pt-1 text-slate">
        This link was made in another browser. {text?.next} the account you use here.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={() => setOther(null)}>
          Not now
        </Button>
        <Button busy={claim.isPending} onClick={() => claim.mutate(other!)}>
          {text?.go}
        </Button>
      </div>
    </Dialog>
  );
}

const refused = (error: unknown) => toast({ message: errorText(error), tone: 'problem' });

/** Does what was asked before signing in, and says where that leads. */
async function claimIntent(intentId: string): Promise<string | null> {
  const { resultTripId, action } = await data().intents.claim({ intentId });
  if (action.kind === 'plan_prompt') forgetDrafts();
  if (action.kind === 'save') {
    void queryClient.invalidateQueries({ queryKey: ['saves'] });
    void queryClient.invalidateQueries({ queryKey: ['feed'] });
  }
  if (resultTripId) return `/trip/${resultTripId}`;
  return action.kind === 'save' ? `/t/${action.slug}` : null;
}
