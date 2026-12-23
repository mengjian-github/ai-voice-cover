import {Cards, Container, inline, Faq} from '../Layout';
import {SiteHeader, SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';

/** Pricing: the free editor today; paid tiers stay informational "Coming soon" cards (free-first launch: nothing to buy, no sign-in). */
export default function PricingPage({config, content: c, route}: NativeRouteProps) {
  const u = uiStringsFor(config.language);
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
              {s.items?.length ? (
                <div className="rates ss-stack">
                  <article className="free-rate">
                    <h3>{u.free}</h3>
                    <p>{inline(s.body)}</p>
                    {c.ctas?.map((a) => (
                      <a key={a.href} className="ss-primary" href={a.href}>{a.label}</a>
                    ))}
                  </article>
                  <Cards>
                    {[0, 2].map((start) => (
                      <article key={start}>
                        {s.items?.slice(start, start + 2).map((i) => (
                          <div key={i.title}>
                            <h3>{i.title}</h3>
                            <p>{inline(i.body)}</p>
                            {(() => {
                              const plan = i.title.toLowerCase().replace(/\s*\((yearly|annual)\)/, (m, k) => k === 'yearly' ? '-year' : '-year').replace(/[^a-z-]/g, '');
                              const tier = plan === 'creator' || plan === 'creator-year' || plan === 'studio' || plan === 'studio-year' ? plan : null;
                              const href = `/api/pay/checkout?plan=${tier ?? plan}`;
                              const label = `Get ${i.title.split(' ')[0]} — ${i.body.split('.')[0]}`;
                              return tier
                                ? <a className="ss-primary" href={href} data-shipsite-checkout data-product={tier} data-plan={tier} data-period={tier.endsWith('-year') ? 'year' : 'month'} data-amount={tier === 'creator' ? '8.99' : tier === 'creator-year' ? '89.90' : tier === 'studio' ? '24.99' : '249.90'}>{label}</a>
                                : <a className="ss-primary" href={href} data-shipsite-checkout data-product={plan}>{label}</a>;
                            })()}
                          </div>
                        ))}
                      </article>
                    ))}
                  </Cards>
                </div>
              ) : (
                <p>{inline(s.body)}</p>
              )}
            </section>
          ))}
          <p>
            There’s no charge or subscription to cancel today. When paid plans open,
            subscriptions will renew automatically unless you cancel in your account before renewal.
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
