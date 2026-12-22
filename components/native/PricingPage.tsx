import {Cards,Container,inline,Faq,Plans,PlanCard} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {SS_PLAN_ACTIONS} from '@/lib/plan-action-strings';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
export default function PricingPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document pricing">
 <div className="doc-title"><h1>{c.h1}</h1><p>{c.heroText}</p></div>
 {c.sections.map(s=><section key={s.id} id={s.id}><h2>{s.title}</h2>
 {s.items?.length?<div className="rates ss-stack"><article className="free-rate"><h3>{u.free}</h3><p>{inline(s.body)}</p>{c.ctas?.map(a=><a key={a.href} className="ss-primary" href={a.href}>{a.label}</a>)}</article>
 <Plans periods={{month:c.monthlyLabel,year:c.annualLabel}} defaultPeriod="month"><div className="ss-plan-grid">
{c.plans.flatMap(t=>(SS_PLAN_ACTIONS[t.id]?['month','year']:[]).map(period=>{
  const a=SS_PLAN_ACTIONS[t.id]![period];
  return <PlanCard key={`${t.id}-${period}`} billing={period==='month'?'month':'year'} name={t.name} intro={t.intro} renewal={t.renewal} points={t.points}
   action={<a href={`/api/pay/checkout?plan=${a.plan}`} data-shipsite-checkout="" data-product={a.plan} aria-label={a.sr}>{a.label}</a>}/>;
 }))}
</div></Plans>
<div hidden>{[0,2].map(start=><article key={start}>{s.items?.slice(start,start+2).map(i=><div key={i.title}><h3>{i.title} · Coming soon</h3><p><strong>{i.body.split(' ')[0]}</strong>{i.body.slice(i.body.indexOf(' '))}</p></div>)}</article>)}</div></div>:<p>{inline(s.body)}</p>}</section>)}
 <p>There’s no charge or subscription to cancel today. When paid plans open, subscriptions will renew automatically unless you cancel in your account before renewal. Access continues through the paid period. <a href="/refund/">Cancellation and refund terms</a></p>
 {c.faq?.length?<section><h2>{u.faq}</h2><Faq items={c.faq}/></section>:null}
 </Container></main><SiteFooter config={config}/></>
}
