"use client";
// The pricing page's billing-period toggle: it only switches which set of plan
// cards is visible. Both the monthly and the annual cards are always in the
// page's HTML, so crawlers, QA and a no-JS visitor see every tier for sale.
import { useState } from "react";

export function BillingToggle({
  monthlyLabel = "Monthly",
  annualLabel = "Annual",
  monthly,
  annual,
}: {
  monthlyLabel?: string;
  annualLabel?: string;
  /** The monthly tier cards (all in the HTML either way). */
  monthly: React.ReactNode;
  /** The annual tier cards (all in the HTML either way). */
  annual: React.ReactNode;
}) {
  const [period, setPeriod] = useState<"monthly" | "annual">("monthly");
  return (
    <>
      <div className="billing-toggle" role="tablist" aria-label="Billing period">
        <button
          type="button"
          role="tab"
          aria-selected={period === "monthly"}
          onClick={() => setPeriod("monthly")}
        >
          {monthlyLabel}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={period === "annual"}
          onClick={() => setPeriod("annual")}
        >
          {annualLabel}
        </button>
      </div>
      <div className="billing-set" data-period="monthly" hidden={period !== "monthly"}>{monthly}</div>
      <div className="billing-set" data-period="annual" hidden={period !== "annual"}>{annual}</div>
    </>
  );
}
