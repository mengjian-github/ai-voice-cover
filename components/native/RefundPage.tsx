import {Container,inline,Faq} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
export default function RefundPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document clauses refund">
 <div className="doc-title"><h1>{c.h1}</h1><p>{c.heroText}</p></div>
 <article>{c.sections.map(s=><section id={s.id} key={s.id}><h2>{s.title}</h2><div className="ss-flow">{s.body.split(/ (?=A subscription is billed|Refunds:|If a fault of ours)/).map(part=><p key={part}>{inline(part)}</p>)}{s.items?.map(i=><aside key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></aside>)}</div></section>)}</article><div className="doc-links"><a href="/contact/">{u.support}</a><a href="/#studio">{u.studio.editor}</a></div>
 </Container></main><SiteFooter config={config}/></>
}
