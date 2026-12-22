import {Cards,Container,inline,Faq,Plans,PlanCard} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import AccountArea from '@/components/AccountArea';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';

function checkout(planId:string,label:string){return <a href={`/api/pay/checkout?plan=${planId}`} data-shipsite-checkout data-product={planId} className="ss-primary">{label}</a>;}

export default function PricingPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const plans=c.sections.find(s=>s.id==="plans");
 const items=plans?.items??[];
 const freeBody=plans?.body??"";
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document pricing">
 <div className="doc-title"><h1>{c.h1}</h1><p>{c.heroText}</p></div>
 {c.sections.map(s=>s.id==="plans"?<section key={s.id} id={s.id}><h2>{s.title}</h2>
 <p>{inline(s.body)}</p>
 <Plans periods={{month:"Monthly",year:"Yearly"}} defaultPeriod="month">
  <PlanCard name={u.free} price="$0" period="forever" features={[freeBody]} action={c.ctas?.map(a=><a key={a.href} className="ss-primary" href={a.href}>{a.label}</a>)}/>
  <PlanCard name="Creator" price="$1.99" period="first month, then $8.99/month" billing="month"
   features={items[0]?[inline(items[0].body)]:[]}
   terms="30 uses and 30 enhanced 24-bit WAV exports per month, plus 10 local project slots."
   action={checkout("creator-monthly","Get Creator — $1.99 first month")}/>
  <PlanCard name="Creator (yearly)" price="$89.90" period="billed yearly ($7.49/month equivalent)" billing="year"
   features={items[1]?[inline(items[1].body)]:[]}
   terms="30 uses and 30 enhanced 24-bit WAV exports per month, plus 10 local project slots."
   action={checkout("creator-annual","Get Creator — $89.90/year")}/>
  <PlanCard name="Studio" price="$24.99" period="per month" billing="month"
   features={items[2]?[inline(items[2].body)]:[]}
   terms="Monthly limits on either billing option: 120 uses and 120 enhanced 24-bit WAV exports."
   action={checkout("studio-monthly","Get Studio — $24.99/month")}/>
  <PlanCard name="Studio (yearly)" price="$249.90" period="billed yearly ($20.83/month equivalent)" billing="year"
   features={items[3]?[inline(items[3].body)]:[]}
   terms="Monthly limits on either billing option: 120 uses and 120 enhanced 24-bit WAV exports."
   action={checkout("studio-annual","Get Studio — $249.90/year")}/>
 </Plans>
 </section>
 :<section key={s.id} id={s.id}><h2>{s.title}</h2><p>{inline(s.body)}</p></section>)}
 <p>Subscriptions renew automatically unless you cancel in your account before renewal. Access continues through the paid period, and you can cancel any time from your account. <a href="/refund/">Cancellation and refund terms</a></p>
 {c.faq?.length?<section><h2>{u.faq}</h2><Faq items={c.faq}/></section>:null}
 </Container></main><SiteFooter config={config}/></>
}
