import {Container, inline, Faq, Plans, PlanCard} from '../Layout';
import {SiteHeader, SiteFooter} from '../site/SiteChrome';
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
  const checkout = (plan: string, label: string, offer?: string) => (
    <a href={`/api/pay/checkout?plan=${plan}${offer ? `&offer=${offer}` : ''}`} data-shipsite-checkout data-product={plan} {...(offer ? {'data-offer': offer} : {})} className="ss-primary">{label}</a>
  );
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main">
        <Container className="document pricing">
          <div className="doc-title">
            <h1>{c.h1}</h1>
            <p>{c.heroText}</p>
          </div>
          {c.sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              <p>{inline(s.body)}</p>
              <Plans periods={{month: u.monthly ?? 'Monthly', year: u.yearly ?? 'Yearly'}}>
                <PlanCard
                  name={u.free}
                  price="$0"
                  period=""
                  billing={undefined}
                  terms={null}
                  features={[s.body]}
                  action={<a className="ss-primary" href="/">{c.ctas?.[0]?.label ?? 'Open the free editor'}</a>}
                />
                <PlanCard
                  name="Creator"
                  price="$8.99"
                  period="/month"
                  billing="month"
                  featured
                  terms="$1.99 for the first month for first-time customers, then $8.99/month."
                  features={['30 uses per month', '30 enhanced 24-bit WAV exports per month', '10 local project slots']}
                  action={checkout('creator-monthly', 'Get Creator', 'creator-first-month')}
                />
                <PlanCard
                  name="Creator"
                  price="$89.90"
                  period="/year"
                  billing="year"
                  terms="$7.49 a month equivalent, billed $89.90 yearly."
                  features={['30 uses per month', '30 enhanced 24-bit WAV exports per month', '10 local project slots']}
                  action={checkout('creator-annual', 'Get Creator yearly')}
                />
                <PlanCard
                  name="Studio"
                  price="$24.99"
                  period="/month"
                  billing="month"
                  terms="$24.99/month."
                  features={['120 uses per month', '120 enhanced 24-bit WAV exports per month', 'Save 40 projects locally', 'Batch up to 8 exports at once']}
                  action={checkout('studio-monthly', 'Get Studio')}
                />
                <PlanCard
                  name="Studio"
                  price="$249.90"
                  period="/year"
                  billing="year"
                  terms="$20.83 a month equivalent, billed $249.90 yearly."
                  features={['120 uses per month', '120 enhanced 24-bit WAV exports per month', 'Save 40 projects locally', 'Batch up to 8 exports at once']}
                  action={checkout('studio-annual', 'Get Studio yearly')}
                />
              </Plans>
            </section>
          ))}
          <p>
            Subscriptions renew automatically unless you cancel in your account before renewal.
            Access continues through the paid period.{' '}
            <a href="/refund/">Cancellation and refund terms</a>
          </p>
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
