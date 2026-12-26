'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Plain-language notice for ?checkout=unavailable (checkout refused to a real
 * browser navigation) and ?checkout=cancelled / canceled (the buyer left Stripe's
 * page). Rendered inside <Suspense> so /pricing/ still statically renders.
 */
function CheckoutNoticeInner() {
  const params = useSearchParams();
  const state = params.get('checkout');
  const resumePlan = state === 'resume' ? params.get('plan') : null;
  const claimOrder = state === 'claim' ? params.get('order') : null;
  const claimSession = state === 'claim' ? params.get('session_id') : null;
  const [claimState, setClaimState] = useState<'working' | 'signed_out' | 'failed' | null>(null);

  // After the Google sign-in round trip, go on to the checkout the visitor
  // originally started (the same plan it carried in returnTo).
  useEffect(() => {
    if (!resumePlan) return;
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!cancelled && b?.signedIn) window.location.href = `/api/pay/checkout?plan=${encodeURIComponent(resumePlan)}`;
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [resumePlan]);

  // A guest order coming back after sign-in: finish the server-side readback
  // and grant (the same /api/pay/return the payment provider's redirect hits).
  useEffect(() => {
    if (!claimOrder || !claimSession) return;
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (cancelled) return;
        if (b?.signedIn) {
          setClaimState('working');
          window.location.href = `/api/pay/return?order=${encodeURIComponent(claimOrder)}&session_id=${encodeURIComponent(claimSession)}`;
        } else {
          setClaimState('signed_out');
        }
      })
      .catch(() => { if (!cancelled) setClaimState('failed'); });
    return () => { cancelled = true; };
  }, [claimOrder, claimSession]);

  if (resumePlan) return null;
  if (state === 'claim' && claimOrder && claimSession) {
    return (
      <div className="ss-checkout-notice" role="status">
        {claimState === 'working' ? (
          <p><strong>Checking your payment…</strong> One moment while we confirm it and open your plan.</p>
        ) : claimState === 'signed_out' || claimState === 'failed' ? (
          <p>
            <strong>Your payment needs confirming.</strong>{' '}
            {claimState === 'signed_out'
              ? 'Sign in with the account you want this plan on, and we will finish confirming it.'
              : 'Something went wrong checking it. Try the link again, or contact us if it keeps failing.'}
          </p>
        ) : null}
        <p><a href="/pricing/">Back to pricing</a></p>
      </div>
    );
  }
  if (state !== 'unavailable' && state !== 'cancelled' && state !== 'canceled') return null;
  return (
    <div className="ss-checkout-notice" role="status">
      <p>
        <strong>Online checkout is not open yet — coming soon.</strong>{' '}
        {state === 'unavailable'
          ? 'No charge was made, and no plan was bought.'
          : 'Your payment did not go through, no charge was made, and no plan was bought.'}
        {' '}You can keep using the free editor while paid plans open for purchase. See the{' '}
        <a href="/refund/">refund terms</a> for how refunds work once sales open.
      </p>
      <p>
        <a href="/">Open the free editor</a>
        {' · '}
        <a href="/pricing/">Back to pricing</a>
      </p>
    </div>
  );
}

export default function CheckoutNotice() {
  return (
    <Suspense fallback={null}>
      <CheckoutNoticeInner />
    </Suspense>
  );
}
