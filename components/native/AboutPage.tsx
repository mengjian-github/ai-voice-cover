import {Container,inline,Faq} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
export default function AboutPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document about clauses">
 <div className="doc-title"><h1>{c.h1}</h1><p>{inline(c.heroText)}</p></div>
 <article>{c.sections.map(s=>{
   const items=s.items||[];
   const steps=items.filter(i=>/^Step \d/.test(i.title));
   const rest=items.filter(i=>!/^Step \d/.test(i.title));
   return <section id={s.id} key={s.id}><h2>{s.title}</h2><div><p>{inline(s.body)}</p>
     {steps.length>0&&<ol className="ss-steps">{steps.map(i=><li key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></li>)}</ol>}
     {rest.map(i=><aside key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></aside>)}
   </div></section>;
 })}</article>
 <p className="doc-more"><a href="/formant-shifter/">Formant shifter: change the vowel tone, keep the pitch</a> — the vowel-colour shift on the same editor, with what to listen for and local WAV export.</p>
 </Container></main><SiteFooter config={config}/></>
}
