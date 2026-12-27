import { CopyIcon, GoogleLogoIcon } from '@phosphor-icons/react';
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
}

const useGateStore = create<{ request: GateRequest | null }>(() => ({ request: null }));
export const askToSignIn = (request: GateRequest) => useGateStore.setState({ request });
const closeGate = () => useGateStore.setState({ request: null });

export function useSession() {
  return useQuery({ queryKey: ['session'], queryFn: () => data().session.get({}) });
}

/** Runs the action for a signed-in traveler, or explains why signing in is needed first. */
export function useGate(): (request: GateRequest, run: () => void) => void {
  const { data: session } = useSession();
  return (request, run) => (session ? run() : askToSignIn(request));
}

/** Google refuses to sign in inside the browsers built into social apps. */
export function isEmbeddedBrowser(userAgent = navigator.userAgent): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|BytedanceWebview|Twitter|MicroMessenger|; wv\)/i.test(
    userAgent,
  );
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
    onSuccess: ({ redirectUrl }) => location.assign(redirectUrl),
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
              busy={signIn.isPending}
              icon={<GoogleLogoIcon weight="bold" />}
              onClick={() => signIn.mutate(request)}
            >
              Continue with Google
            </Button>
          )}
          <Button size="lg" variant="quiet" onClick={closeGate}>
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

/** Picks up a request that came back from Google or from a link opened in another browser. */
export function IntentResume() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: session, isSuccess } = useSession();
  const intentId = params.get('intent');
  const cancelled = params.get('signin') === 'cancelled';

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
