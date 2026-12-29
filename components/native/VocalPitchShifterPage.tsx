import {Container,inline,HeroTool,Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';
/** The table a section carries: the facts its text explains, set out to be scanned. */
function SectionTable({table}:{table:NonNullable<NativeRouteProps['content']['sections'][number]['table']>}){
 return <div className="ss-scroll"><table className="compare">
  <caption>{table.caption}</caption>
  <thead><tr>{table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
  <tbody>{table.rows.map(({cells},i)=><tr key={i}><th scope="row">{inline(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{inline(text)}</td>)}</tr>)}</tbody>
 </table></div>;
}
export default function VocalPitchShifterPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const tool=c.sections.find(s=>s.id==='pitch-shifter-tool');
 const guide=c.sections.filter(s=>s.id!=='pitch-shifter-tool');
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText}><Editor u={u.studio}/></HeroTool>
 {c.dateModified&&<p className="doc-updated"><small><time dateTime={c.dateModified}>{`Last updated ${new Date(`${c.dateModified}T00:00:00Z`).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})}`}</time></small></p>}
 <Container className="document">
 <article>
 {tool&&(tool.items||[]).length>0&&<section id={tool.id}><h2>{tool.title}</h2><div>{tool.table&&<SectionTable table={tool.table}/>}{(tool.items||[]).map(i=><aside key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></aside>)}</div></section>}
 <p>When the melody lands where you want it but the vowel tone still feels off — a bright "ah" turned dull, a chest voice gone thin — a <a href="/formant-shifter/">formant shifter</a> adjusts that tone on the same editor without moving the notes you already set.</p>
 {guide.map(s=>{
   const items=s.items||[];
   return <section id={s.id} key={s.id}><h2>{s.title}</h2><div><p>{inline(s.body)}</p>
     {s.table&&<SectionTable table={s.table}/>}
     {items.map(i=><aside key={i.title}><h3>{i.title}</h3><p>{inline(i.body)}</p></aside>)}
   </div></section>;
 })}
 </article>
 <p className="doc-more"><a href="/formant-shifter/">Formant shifter: change the vowel tone, keep the pitch</a> — the tone-only move on the same editor, with what to listen for and local WAV export.</p>
 <p className="doc-more"><a href="/ai-music-generator-from-text-with-vocals/">AI music generator from text with vocals</a></p>
 </Container>
 <Closing id="return-to-editor" title={u.studio.editor} action={<a className="ss-primary" href="#studio">{u.returnTo}</a>}/></main><SiteFooter config={config}/></>
}
