import {Cards,inline,HeroTool,Section,Faq,Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';
export default function HomePage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const guides=c.sections.filter(s=>s.steps?.length);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText}><Editor u={u.studio}/></HeroTool>
 <Section title="Compare one held note">
 <ol className="ss-stack">
 <li>Record yourself singing “Stay with me” for five seconds without backing. Hold “Stay” for two seconds.</li>
 <li>Choose Lift (Pitch +2 st, Formants +1 st), then Apply shifts.</li>
 <li>Pause and set Playback position to 0:01. Play Original, then return to 0:01 and play Processed. Listen for a higher vowel and check whether the final consonant lands on the same beat.</li>
 </ol></Section>
 {guides.map((guide,index)=>index%2===0?<Section key={guide.id}>
 <Cards>{guides.slice(index,index+2).map(s=><section key={s.id} id={s.id} className="ss-stack">
 <h2>{s.title}</h2><p>{inline(s.body)}</p>
 <Faq items={s.steps!.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>
 </section>)}</Cards></Section>:null)}
 {c.sections.filter(s=>!s.steps?.length).map(s=><Section key={s.id} id={s.id} title={s.title}><p>{inline(s.body)}</p>
 {s.table&&<div className="ss-scroll"><table className="compare"><caption>{s.table.caption}{s.table.lastCheckedAt&&<> <time dateTime={s.table.lastCheckedAt}>{s.table.lastCheckedAt}</time></>}</caption>
 <thead><tr>{s.table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
 <tbody>{s.table.rows.map(({cells,sourceUrl},i)=><tr key={i}><th scope="row">{sourceUrl?<a href={sourceUrl}>{cells[0]}</a>:inline(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{inline(text)}</td>)}</tr>)}</tbody></table></div>}
 {s.items&&<Faq items={s.items.map(i=>({question:i.title,answer:i.body}))}/>}</Section>)}
 {c.faq?.length?<Section id="faq" title={u.faq}><Faq items={c.faq}/></Section>:null}
 <Closing title={u.studio.editor} action={<a className="ss-primary" href="#studio">{u.returnTo}</a>}/></main><SiteFooter config={config}/></>
}
