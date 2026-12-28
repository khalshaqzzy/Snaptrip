import { CopyIcon } from '@phosphor-icons/react';
import type { IntentActionSchema, Session } from '@snaptrip/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { create } from 'zustand';
import { data, errorCode, errorText, queryClient } from '../lib/data/client.js';
import { Button } from '../ui/button.js';
import { Notice } from '../ui/feedback.js';
import { Dialog } from '../ui/overlay.js';
import { toast } from '../ui/toast.js';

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

export const sessionQuery = { queryKey: ['session'], queryFn: () => data().session.get({}) };
export function useSession() {
  return useQuery(sessionQuery);
}

/** Runs the action for a signed-in traveler, or explains why signing in is needed first. */
export function useGate(): (request: GateRequest, run: () => void) => void {
  const { data: session, isPending } = useSession();
  return (request, run) => {
    const decide = (known: Session | null) => (known ? run() : askToSignIn(request));
    // A quick press can come before the page knows who is here.
    if (isPending) {
      queryClient.fetchQuery(sessionQuery).then(decide, () => askToSignIn(request));
    } else decide(session ?? null);
  };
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
    onSuccess: ({ redirectUrl }) => location.assign(redirectUrl),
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
      if (action?.kind === 'plan_prompt') sessionStorage.setItem(ASKED, '1');
      // The form did its work. Going back to it would look as if the trip was lost.
      if (action?.kind === 'plan_prompt' && location.pathname === '/new')
        location.replace(redirectUrl);
      else location.assign(redirectUrl);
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
              {errorText(error)}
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

const ASKED = 'asked-before-sign-in';
/** The request became a trip, so the form behind it must not make a second one. */
function forgetDrafts() {
  for (const key of ['draft:prompt', 'draft:new-trip']) sessionStorage.removeItem(key);
}

/** Picks up a request that came back from Google or from a link opened in another browser. */
export function IntentResume() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: session, isSuccess } = useSession();
  const intentId = params.get('intent');
  const cancelled = params.get('signin') === 'cancelled';

  // Google leads straight to the trip that was made of the request, or back to the form.
  useEffect(() => {
    if (sessionStorage.getItem(ASKED) && location.pathname.startsWith('/trip/')) forgetDrafts();
    sessionStorage.removeItem(ASKED);
  }, []);

  useEffect(() => {
    if (!isSuccess || (!intentId && !cancelled)) return;
    const clean = new URLSearchParams(params);
    clean.delete('intent');
    clean.delete('signin');
    setParams(clean, { replace: true });
    if (cancelled) {
      toast({ message: 'Sign-in was cancelled. Nothing you entered is lost', tone: 'info' });
      return;
    }
    void resumeIntent(intentId!, session ?? null, (path) => void navigate(path, { replace: true }));
  }, [isSuccess, intentId, cancelled, session, params, setParams, navigate]);
  return null;
}

async function resumeIntent(intentId: string, session: Session | null, go: (path: string) => void) {
  try {
    if (session) {
      const { resultTripId, action } = await data().intents.claim({ intentId });
      if (action.kind === 'plan_prompt') forgetDrafts();
      if (resultTripId) go(`/trip/${resultTripId}`);
      else if (action.kind === 'save') go(`/t/${action.slug}`);
      return;
    }
    const { action } = await data().intents.get({ intentId });
    askToSignIn({ ...INTENT_TEXT[action.kind], action, intentId });
  } catch (error) {
    toast({
      message:
        errorCode(error) === 'GONE'
          ? 'This link has expired. Start again from here'
          : errorText(error),
      tone: 'problem',
    });
  }
}

/** Forgets the signed-in traveler after a request was refused. */
export function noteSessionEnded(): void {
  queryClient.setQueryData(['session'], null);
}
