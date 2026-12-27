'use client';
import {useState} from 'react';

/**
 * Visible "bought before?" action for guest sales: a signed-in account asks the
 * Worker to match its verified Google email against the provider's customers
 * server-side; a signed-out visitor is sent through Google sign-in first and
 * comes back here. A return URL alone never grants anything.
 */
export default function RestorePurchase() {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    setNote('');
    try {
      const res = await fetch('/api/pay/restore', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
      if (res.status === 401) {
        const back = encodeURIComponent('/pricing/');
        window.location.href = `/api/auth/google/start?returnTo=${back}&return_to=${back}`;
        return;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setNote(data.restored === false ? 'Your plan is already active on this account.' : `Plan restored: ${String(data.tier).replace(/-/g, ' ')}.`);
      } else if (res.status === 404) {
        setNote('No previous purchase was found for this account.');
      } else {
        setNote('Restore is unavailable right now. Please try again later.');
      }
    } catch {
      setNote('Restore is unavailable right now. Please try again later.');
    }
    setBusy(false);
  }
  return (
    <p className="ss-restore">
      <button type="button" data-shipsite-restore-purchase className="ss-secondary" onClick={restore} disabled={busy}>
        Bought before? Restore your purchase
      </button>
      {note ? <span role="status">{note}</span> : null}
    </p>
  );
}
