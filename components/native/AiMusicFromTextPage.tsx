import {Container,inline,Faq} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import type {NativeRouteProps} from './registry';
export default function AiMusicFromTextPage({config,content:c,route}:NativeRouteProps){
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="document about clauses">
 <div className="doc-title"><h1>{c.h1}</h1><p>{inline(c.heroText)}</p></div>
 {c.ctas?.length>0&&<p className="doc-cta">{c.ctas.map(cta=><a key={cta.href} className={cta.primary?'ss-primary':'ss-quiet'} href={cta.href}>{cta.label}</a>)}</p>}
 {c.dateModified&&<p className="doc-updated"><small><time dateTime={c.dateModified}>{`Last updated ${new Date(`${c.dateModified}T00:00:00Z`).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})}`}</time></small></p>}
 <article>{c.sections.map(s=>{
   const items=s.items||[];
   const steps=items.filter(i=>/^\d+\./.test(i.title));
   const rest=items.filter(i=>!/^\d+\./.test(i.title));
   return <section id={s.id} key={s.id}><h2>{s.title}</h2><div><p>{inline(s.body)}</p>
     {steps.length>0&&<ol className="ss-steps">{steps.map(i=><li key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></li>)}</ol>}
     {rest.map(i=><aside key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></aside>)}
   </div></section>;
 })}<p>A generated or recorded take whose vowels sound thin or boxy can be refined with a <a href="/formant-shifter/">formant shifter</a> before final mixing: it reshapes the vowel tone while the melody and timing stay exactly where the generator put them. And if the generated take sits in a key that fights your singer's range, a vocal pitch shifter moves the whole recording into comfortable territory with a <a href="/vocal-pitch-shifter/">semitone pitch shift</a>, so the vocal reads as natural after the shift rather than thin or chipmunked.</p></article>
 {c.faq&&c.faq.length>0&&<Faq items={c.faq.map(f=>({question:f.question,answer:f.answer}))}/>}
 <p className="doc-more"><a href="/vocal-pitch-shifter/">Vocal pitch shifter: transpose your take, keep the tone natural</a> — the pitch-only pass on the same editor, when you only need semitones and formants without the two-track mix.</p>
 </Container></main><SiteFooter config={config}/></>
}
