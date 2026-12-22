// Per-plan checkout labels: one entry per plan id in the pricing contract
// (backend/plan-contract.mjs PLAN_IDS), with the two billing periods the
// pricing page sells. `label` is the link's visible text, `sr` the accessible
// label with the amount and renewal stated (a crawler that follows the link
// opens a real payment session, so the link keeps its own pricing sentence in
// both places). `plan` is the tier id data-shipsite-checkout carries; the
// Worker maps it to the plan's price (unknown_plan / missing_price
// otherwise, never a guess).
export const SS_PLAN_ACTIONS: Record<string, Partial<Record<'month'|'year', {plan: string; label: string; sr: string}>>> = {
  creator: {
    month: {
      plan: 'creator-monthly',
      label: 'Get Creator — $1.99 first month, then $8.99/month',
      sr: 'Get Creator — $1.99 first month, then $8.99 per month',
    },
    year: {
      plan: 'creator-annual',
      label: 'Get Creator — $1.99 first month, then $89.90/year',
      sr: 'Get Creator — $1.99 first month, then $89.90 per year',
    },
  },
  studio: {
    month: { plan: 'studio-monthly', label: 'Get Studio — $24.99/month', sr: 'Get Studio — $24.99 per month' },
    year: { plan: 'studio-annual', label: 'Get Studio — $249.90/year', sr: 'Get Studio — $249.90 per year' },
  },
};

// Sizes a plan can be bought in. This product sells one size per plan, so
// there is no credit ladder and no data-shipsite-plan-option row on its
// pricing page; a ladder plan would list its sizes here and render them as
// rows inside the plan's column.
export const SS_PLAN_OPTIONS: Record<string, string[] | null> = {
  creator: null,
  studio: null,
};
