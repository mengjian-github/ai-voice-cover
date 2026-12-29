import {Container, inline, Faq, Plans, PlanCard} from '../Layout';
import type {ReactNode} from 'react';
import {SiteHeader, SiteFooter} from '../site/SiteChrome';
import CheckoutNotice from './CheckoutNotice';
import RestorePurchase from './RestorePurchase';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';

/**
 * Pricing: the free editor, and the paid tiers the owner sells. Both billing
 * sets (monthly and yearly cards) stay in the page's HTML; the toggle only
 * switches which set is visible. Every paid card carries its own checkout
 * link, matching the plan and offer exactly as the page states them.
 */
export default function PricingPage({config, content: c, route}: NativeRouteProps) {
  const u = uiStringsFor(config.language);
  const checkout = (plan: string, label: string) => (
    <a href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-product={plan} className="ss-primary">{label}</a>
  );
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main">
        <Container className="document pricing">
          <CheckoutNotice />
          <div className="doc-title">
            <h1>{c.h1}</h1>
            <p>{c.heroText}</p>
          </div>
          {c.sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              <p>{inline(s.body)}</p>
              {s.id === 'plans' ? (
              <Plans periods={{month: 'Monthly', year: 'Yearly'}}>
                <PlanCard
                  name={u.free}
                  price="$0"
                  period=""
                  billing={undefined}
                  terms={null}
                  features={['No account or card']}
                  action={<a className="ss-primary" href="/">{c.ctas?.[0]?.label ?? 'Open the free editor'}</a>}
                />
                <PlanCard
                  name="Creator"
                  price="$1.99"
                  period={<s>$8.99</s>}
                  billing="month"
                  featured
                  features={['30 uses per month', '30 enhanced 24-bit WAV exports per month', '10 local project slots']}
                  action={checkout('creator', 'Get Creator')}
                />
                <PlanCard
                  name="Creator"
                  price="$7.49"
                  period={<>/mo <span className="ss-plan-save">Save 17%</span></>}
                  billing="year"
                  terms="$7.49 a month equivalent, billed $89.90 yearly."
                  features={['30 uses per month', '30 enhanced 24-bit WAV exports per month', '10 local project slots']}
                  action={checkout('creator-year', 'Get Creator yearly')}
                />
                <PlanCard
                  name="Studio"
                  price="$24.99"
                  period="/month"
                  billing="month"
                  terms="$24.99/month."
                  features={['120 uses per month', '120 enhanced 24-bit WAV exports per month', 'Save 40 projects locally', 'Batch up to 8 exports at once']}
                  action={checkout('studio', 'Get Studio')}
                />
                <PlanCard
                  name="Studio"
                  price="$249.90"
                  period="/year"
                  billing="year"
                  terms="$20.83 a month equivalent, billed $249.90 yearly."
                  features={['120 uses per month', '120 enhanced 24-bit WAV exports per month', 'Save 40 projects locally', 'Batch up to 8 exports at once']}
                  action={checkout('studio-year', 'Get Studio yearly')}
                />
              </Plans>
              ) : null}
            </section>
          ))}
          {/* The three billing notes are one block, spaced like the sections above and below them,
              so no note sits in a room of its own between two sections. */}
          <div className="doc-notes">
            <p>
              <a href="/api/pay/portal" data-shipsite-billing-portal>Manage subscription</a> — open your billing portal to change or cancel your plan.
            </p>
            <RestorePurchase />
            <p>
              Subscriptions renew automatically unless you cancel in your account before renewal.
              Access continues through the paid period.{' '}
              <a href="/refund/">Cancellation and refund terms</a>
            </p>
          </div>
          {c.faq?.length ? (
            <section>
              <h2>{u.faq}</h2>
              <Faq items={c.faq} />
            </section>
          ) : null}
        </Container>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
