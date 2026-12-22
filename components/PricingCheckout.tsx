"use client";

import { useId, useState, type ReactNode } from "react";
import { Plans, PlanCard, inline } from "./Layout";
import type { PageContent } from "@/lib/content";
import { TIERS } from "@/backend/plan-contract.mjs";
import type { SiteConfig } from "@/lib/site-config";
import type { NativeRouteProps } from "./native/registry";

/** What the owner's current platform set (lib/site-config.json) declares. */
type SellsFlag = "freeFirstLaunch" | "publicSalesAllowed";

/** What one tier's card shows. The owner's pages decide every word here. */
type TierCard = {
  id: string;
  name: string;
  price: ReactNode;
  cta: ReactNode;
  intro?: ReactNode;
};

/**
 * Which paid plans are for sale on this build.
 *
 * The platform wrote the selling fields into lib/site-config.json
 * (runtimeRequirements.requiresBilling, publicSalesAllowed, freeFirstLaunch):
 * this reads them and never rewrites them, so a plan the pages promise is
 * either sold here or not at all — it is never left as a placeholder.
 */
function sellingState(config: SiteConfig): { forSale: Set<string>; note: string } {
  const requirements = config.runtimeRequirements ?? null;
  const flag = (name: SellsFlag): boolean | undefined =>
    (requirements as unknown as Record<string, unknown> | null)?.[name] === true
      ? true
      : requirements && (config as unknown as Record<string, unknown>)[name] === false
        ? false
        : ((config as unknown as Record<string, unknown>)[name] as boolean | undefined);
  const sells = flag("publicSalesAllowed");
  const billing = requirements?.requiresBilling === true;
  const freeFirst = flag("freeFirstLaunch") === true;
  const forSale = new Set<string>();
  if (billing && sells !== false) {
    for (const id of ["creator-monthly", "creator-annual", "studio-monthly", "studio-annual"])
      forSale.add(id);
  }
  if (freeFirst) forSale.add("free");
  const note = sells === false
    ? "Sales are paused by the owner: the tiers below cannot be bought right now."
    : "";
  return { forSale, note };
}

/** The owner's current checkout host (origin from NEXT_PUBLIC_SITE_URL). */
function checkoutOrigin(): string {
  const fromEnv = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (fromEnv) {
    try {
      return new URL(fromEnv).origin;
    } catch {
      /* fall through to the page's own origin */
    }
  }
  return "";
}

/**
 * Every tier the pages show, with its own checkout link. The monthly and the
 * annual set are both in the HTML — the toggle only switches which set shows.
 */
const TIERS: TierCard[] = [
  {
    id: "creator-monthly",
    name: "Creator",
    price: <>
      <span className="ss-plan-price"><span className="ss-plan-price-main">$8.99</span> <span className="ss-plan-price-unit">/ month</span></span>
      <span className="ss-plan-price-sub">$1.99 for the first month, then $8.99 a month</span>
    </>,
    intro: "$1.99 first month for first-time customers, then $8.99 a month. Cancel any time from the billing portal.",
    cta: "Get Creator",
  },
  {
    id: "creator-annual",
    name: "Creator",
    price: <>
      <span className="ss-plan-price"><span className="ss-plan-price-main">$89.90</span> <span className="ss-plan-price-unit">/ year</span></span>
      <span className="ss-plan-price-sub">Average $7.49 a month, billed yearly</span>
    </>,
    intro: "One year of Creator for $89.90 (about $7.49 a month), billed yearly. Cancel any time from the billing portal.",
    cta: "Get Creator annual",
  },
  {
    id: "studio-monthly",
    name: "Studio",
    price: <>
      <span className="ss-plan-price"><span className="ss-plan-price-main">$24.99</span> <span className="ss-plan-price-unit">/ month</span></span>
      <span className="ss-plan-price-sub">Billed monthly</span>
    </>,
    intro: "$24.99 a month, billed monthly. Cancel any time from the billing portal.",
    cta: "Get Studio",
  },
  {
    id: "studio-annual",
    name: "Studio",
    price: <>
      <span className="ss-plan-price"><span className="ss-plan-price-main">$249.90</span> <span className="ss-plan-price-unit">/ year</span></span>
      <span className="ss-plan-price-sub">Average $20.83 a month, billed yearly</span>
    </>,
    intro: "One year of Studio for $249.90 (about $20.83 a month), billed yearly. Cancel any time from the billing portal.",
    cta: "Get Studio annual",
  },
];

/** One tier's call to action: its own checkout link when it is for sale. */
function TierCta({
  card,
  forSale,
  origin,
  className,
  headingId,
}: {
  card: TierCard;
  forSale: boolean;
  origin: string;
  className: string;
  headingId: string;
}) {
  const label = `${card.cta} — ${card.id.includes("annual") ? "annual" : "monthly"} ${card.name}`;
  if (!forSale) {
    return <span className="ss-plan-action"><button type="button" className={className} aria-describedby={headingId} disabled>Coming soon</button></span>;
  }
  return (
    <span className="ss-plan-action">
      <a
        className={className}
        aria-describedby={headingId}
        href={`${origin}/api/pay/checkout?plan=${encodeURIComponent(card.id)}`}
        data-shipsite-checkout=""
        data-product={card.id}
        aria-label={label}
      >
        {card.cta}
      </a>
    </span>
  );
}

/** The free tier's call to action (its own checkout link when offered free first). */
function FreeCta({ forSale, origin }: { forSale: boolean; origin: string }) {
  if (!forSale) {
    return <span className="ss-plan-action"><span className="ss-plan-action-note">Free tools stay free — no card needed.</span></span>;
  }
  return (
    <span className="ss-plan-action">
      <a
        className="ss-plan-action-link"
        href={`${origin}/api/pay/checkout?plan=free`}
        data-shipsite-checkout=""
        data-product="free"
        aria-label="Start free — $0, no card"
      >
        Start free
      </a>
    </span>
  );
}

/** The site's own CSS for this grid (app/frame.css has no plan rows yet). */
const GRID_CSS = `
.ss-plans-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: stretch;
}
@media (max-width: 900px) {
  .ss-plans-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .ss-plans-grid { grid-template-columns: 1fr; }
}
.ss-plans-grid .ss-plan-card { height: 100%; }
.ss-plans-grid .ss-plan-action { display: block; margin-top: auto; }
.ss-plans-grid .ss-plan-note { margin: 0.75rem 0 0; font-size: 0.85rem; opacity: 0.7; }
`;

/**
 * The pricing grid the pages show: the monthly and the annual set both live in
 * the HTML (the toggle switches which set shows), each paid tier carrying its
 * own checkout link with data-shipsite-checkout and data-product.
 */
export function PricingGrid({
  content,
  headingId,
  config,
  annualDefault = false,
}: {
  content: PageContent;
  headingId: string;
  config: SiteConfig;
  annualDefault?: boolean;
}) {
  const [annual, setAnnual] = useState(annualDefault);
  const { forSale, note } = sellingState(config);
  const origin = checkoutOrigin();
  const body = (content.sections?.[0]?.body ?? []) as { p?: string; h3?: string; list?: string[] }[];

  const tier = (id: string, card: TierCard) => ({
    name: card.name,
    price: card.price,
    intro: card.intro,
    action: (
      <TierCta
        card={card}
        forSale={forSale.has(card.id)}
        origin={origin}
        className="ss-plan-action-link"
        headingId={headingId}
      />
    ),
    headingId,
  });

  return (
    <>
      <div className="ss-billing-switch" role="group" aria-label="Billing period">
        <button
          type="button"
          className={!annual ? "is-on" : undefined}
          aria-pressed={!annual}
          onClick={() => setAnnual(false)}
        >
          Monthly
        </button>
        <button
          type="button"
          className={annual ? "is-on" : undefined}
          aria-pressed={annual}
          onClick={() => setAnnual(true)}
        >
          Annual
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {annual ? "Annual prices shown." : "Monthly prices shown."}
      </p>

      {/* Monthly set: always in the HTML. */}
      <div className={"ss-plans-wrap" + (annual ? " is-hidden" : "")}>
        <Plans>
          <PlanCard
            headingId={headingId}
            name="Free"
            price={<span className="ss-plan-price"><span className="ss-plan-price-main">$0</span></span>}
            intro="Free to use, no card needed."
            action={<FreeCta forSale={forSale.has("free")} origin={origin} />}
          />
          <PlanCard {...tier("studio-monthly", TIERS[2])} />
        </Plans>
      </div>

      {/* Annual set: always in the HTML. */}
      <div className={"ss-plans-wrap" + (annual ? "" : " is-hidden")}>
        <Plans>
          <PlanCard
            headingId={headingId}
            name="Free"
            price={<span className="ss-plan-price"><span className="ss-plan-price-main">$0</span></span>}
            intro="Free to use, no card needed."
            action={<FreeCta forSale={forSale.has("free")} origin={origin} />}
          />
          <PlanCard {...tier("studio-annual", TIERS[3])} />
        </Plans>
      </div>

      {note ? <p className="ss-plan-note">{note}</p> : null}

      {/* How it reads (from the page's own first section). */}
      <div className="ss-how">
        {body.map((block, i) =>
          block.h3 ? <h3 key={i}>{block.h3}</h3> : null,
        )}
        <ul>
          {body.flatMap((block, i) =>
            (block.list ?? []).map((item, j) => <li key={`${i}-${j}`}>{item}</li>),
          )}
        </ul>
        {body.map((block, i) => (block.p ? <p key={`p-${i}`}>{inline(block.p)}</p> : null))}
      </div>
    </>
  );
}
