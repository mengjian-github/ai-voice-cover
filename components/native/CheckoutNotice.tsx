'use client';

import { Suspense, useEffect } from 'react';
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

  if (resumePlan) return null;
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
