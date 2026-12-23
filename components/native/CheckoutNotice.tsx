'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Plain-language notice for ?checkout=unavailable (checkout refused to a real
 * browser navigation) and ?checkout=cancelled / canceled (the buyer left Stripe's
 * page). Rendered inside <Suspense> so /pricing/ still statically renders.
 */
function CheckoutNoticeInner() {
  const params = useSearchParams();
  const state = params.get('checkout');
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
