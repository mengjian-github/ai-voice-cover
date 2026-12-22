import {Cards,Container,inline,Faq} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {BillingToggle} from './BillingToggle';
import {uiStringsFor} from '@/lib/ui-strings';
import {isCreditLadderPage} from '@/shared/page-roles';
import type {NativeRouteProps} from './registry';

// One checkout link per tier for sale. The tier id is the payment contract's
// plan id, and the Worker charges exactly the amount the card states.
type Tier = { title: string; body: string; plan: string | null; cta: string };

const TIERS: Record<string, Tier> = {
  creator_monthly: { title: 'Creator', body: '$1.99 for the first month for first-time customers, then $8.99/month. Both billing options include 30 uses and 30 enhanced 24-bit WAV exports per month, plus 10 local project slots.', plan: 'creator', cta: 'Get Creator — $1.99 first month, then $8.99/month' },
  creator_annual: { title: 'Creator (yearly)', body: '$7.49 a month equivalent, billed $89.90 yearly.', plan: 'creator-year', cta: 'Get Creator yearly — $89.90 a year' },
  studio_monthly: { title: 'Studio', body: '$24.99/month. Save 40 projects locally and batch up to 8 exports at once. Monthly limits on either billing option: 120 uses and 120 enhanced 24-bit WAV exports.', plan: 'studio', cta: 'Get Studio — $24.99/month' },
  studio_annual: { title: 'Studio (yearly)', body: '$20.83 a month equivalent, billed $249.90 yearly.', plan: 'studio-year', cta: 'Get Studio yearly — $249.90 a year' },
};

function PlanCard({ tier }: { tier: Tier }) {
  return (
    <article>
      <h3>{tier.title}</h3>
      <p><strong>{tier.body.split(' ')[0]}</strong>{tier.body.slice(tier.body.indexOf(' '))}</p>
      {tier.plan
        ? <a className="ss-primary" href={`/api/pay/checkout?plan=${tier.plan}`} data-shipsite-checkout="true" data-product={tier.plan}>{tier.cta}</a>
        : null}
    </article>
  );
}

export default function PricingPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const plansSection=c.sections.find(s=>s.id==='plans');
 const ladder=isCreditLadderPage(plansSection);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document pricing">
 <div className="doc-title"><h1>{c.h1}</h1><p>{c.heroText}</p></div>
 {c.sections.map(s=><section key={s.id} id={s.id} {...(s.id===plansSection?.id?{'data-section-anchor':s.id}:{})}><h2>{s.title}</h2>
 {s.items?.length?(
  ladder
    ? <div className="rates ss-stack">{/* a credit-ladder page shows sizes as selectable rows of one column */}
        <Cards>{s.items.map(i=><div key={i.title} data-shipsite-plan-option={i.title} data-product={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></div>)}</Cards>
        {c.ctas?.map(a=><a key={a.href} className="ss-primary" href={a.href}>{a.label}</a>)}
      </div>
    : <div className="rates ss-stack">
        <article className="free-rate"><h3>{u.free}</h3><p>{inline(s.body)}</p>{c.ctas?.map(a=><a key={a.href} className="ss-primary" href={a.href}>{a.label}</a>)}</article>
        <BillingToggle
          monthlyLabel="Monthly"
          annualLabel="Annual"
          monthly={<Cards>{TIERS.creator_monthly && <PlanCard tier={TIERS.creator_monthly}/>}{TIERS.studio_monthly && <PlanCard tier={TIERS.studio_monthly}/>}</Cards>}
          annual={<Cards>{TIERS.creator_annual && <PlanCard tier={TIERS.creator_annual}/>}{TIERS.studio_annual && <PlanCard tier={TIERS.studio_annual}/>}</Cards>}
        />
      </div>
 ):<p>{inline(s.body)}</p>}</section>)}
 <p>Paid plans renew automatically unless you cancel in your account before renewal. Access continues through the paid period. <a href="/refund/">Cancellation and refund terms</a></p>
 {c.faq?.length?<section><h2>{u.faq}</h2><Faq items={c.faq}/></section>:null}
 </Container></main><SiteFooter config={config}/></>
}
