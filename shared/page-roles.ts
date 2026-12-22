/**
 * Page roles: how a page that sells presents what it sells.
 *
 * A pricing page that lists tiers side by side shows one checkout link per
 * tier for sale. A credit-ladder page (its sizes are rows of one ladder, not
 * separate cards) instead shows ONE checkout link per column, and each size is
 * a selectable row inside that column (data-shipsite-plan-option). CREDIT_LADDER_PAGE_RULE
 * is the shared contract for the latter; every ladder column uses it so the
 * rows and the single buying control never drift apart.
 */
export const CREDIT_LADDER_PAGE_RULE = {
  /** The page role this rule describes. */
  role: "credit-ladder",
  /** Each size of the ladder is one selectable row of its column. */
  row: {
    selector: "[data-shipsite-plan-option]",
    attributes: {
      "data-shipsite-plan-option": "<tier id>",
      "data-product": "<tier id>",
    },
  },
  /**
   * Exactly one checkout link per column; it buys the selected row's tier,
   * so its plan id follows the selection instead of being hard-coded per row.
   */
  checkout: {
    selector: "[data-shipsite-checkout]",
    href: "/api/pay/checkout?plan=<selected tier id>",
    attributes: { "data-shipsite-checkout": "", "data-product": "<selected tier id>" },
  },
  /** Rows replace any "Coming soon" placeholder for a size the site sells. */
  noPlaceholders: true,
} as const;

/** True when a page's content marks it as a credit ladder (sizes of one ladder). */
export function isCreditLadderPage(content: unknown): boolean {
  if (!content || typeof content !== "object") return false;
  const c = content as { pageRole?: unknown; sizes?: unknown };
  return c.pageRole === CREDIT_LADDER_PAGE_RULE.role || Array.isArray(c.sizes);
}
