import {Cards, inline, HeroTool, Points, Section, Faq, Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';
export default function FormantShifterPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const section=(id:string)=>c.sections.find(s=>s.id===id)!;
 type Guide=ReturnType<typeof section>;
 // The content sections come first, in the order a visitor meets them; the three
  // question sections (test, decide, troubleshooting) follow, so the questions sit
  // late and the page still ends back at the editor.
  const guide=['setup','compare','listen-for','export','worked-example','settings','stacking','chain','ab-discipline','gain-staging','run-it','test','decide','troubleshooting'].map(section);
 // A body is prose: one paragraph per blank-line block, so a long block reads as short ones.
 const paragraphs=(text:string)=>text.split(/\n{2,}/).filter(t=>t.trim()).map((t,i)=><p key={i}>{inline(t)}</p>);
 const table=(s:Guide)=>s.table&&<div className="ss-scroll"><table className="compare"><caption>{s.table.caption}</caption>
 <thead><tr>{s.table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
 <tbody>{s.table.rows.map(({cells},i)=><tr key={i}><th scope="row">{inline(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{inline(text)}</td>)}</tr>)}</tbody></table></div>;
 const renderSection=(s:Guide)=><Section key={s.id} id={s.id} title={s.title}>{paragraphs(s.body)}
 {s.items&&s.id==='decide'&&<Points items={s.items.map(i=>({title:i.title,text:i.body}))} ordered/>}
 {s.table&&<div className="ss-scroll"><table className="compare"><caption>{s.table.caption}{s.table.lastCheckedAt&&<> <time dateTime={s.table.lastCheckedAt}>{s.table.lastCheckedAt}</time></>}</caption>
 <thead><tr>{s.table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
 <tbody>{s.table.rows.map(({cells,sourceUrl},i)=><tr key={i}><th scope="row">{sourceUrl?<a href={sourceUrl}>{cells[0]}</a>:inline(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{inline(text)}</td>)}</tr>)}</tbody></table></div>}
 {s.items&&<Faq items={s.items.map(i=>({question:i.title,answer:i.body}))}/>}
 {s.id==='compare'&&<div className="ss-scroll"><table className="compare">
 <caption>What stacked doubles change on one line</caption>
 <thead><tr><th scope="col">What changes</th><th scope="col">Amount</th></tr></thead>
 <tbody>
 <tr><th scope="row">Timbre variety for stacked doubles</th><td>+3 / −3 st each</td></tr>
 <tr><th scope="row">Vowel colour without a pitch move</th><td>Pitch 0 st, formants ±24 st</td></tr>
 <tr><th scope="row">Timing</th><td>Unchanged</td></tr>
 </tbody></table></div>}</Section>;
 // One section per card. A table section sits on its own full row instead of beside a long text section, so no
 // column runs on after the other has ended.
 const rows=guide.reduce<Guide[][]>((all,s,index)=>{if(index%2!==0)return all;const pair=guide.slice(index,index+2);
  if(pair.length===2&&pair[0].table&&!pair[1].table)all.push([pair[0]],[pair[1]]);else all.push(pair);return all;},[]);
 const stack=(s2:Guide)=><section key={s2.id} id={s2.id} className="ss-stack">
 <h2>{s2.title}</h2>{paragraphs(s2.body)}
 {table(s2)}
 {s2.items&&<Faq items={s2.items.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>}
 {s2.steps&&<Faq items={s2.steps.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>}
 </section>;
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText}><Editor u={u.studio}/></HeroTool>
 {c.dateModified&&<p className="doc-updated"><small><time dateTime={c.dateModified}>{`Last updated ${new Date(`${c.dateModified}T00:00:00Z`).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})}`}</time></small></p>}
 <Section id="guide" title="How to use this tool">
 <p>Formant shifter runs on the same editor as the home page. Load the take you have permission to edit, set Formants (a semitone is the default; −24 to +24), leave Pitch at 0 st for a vowel change, and press Apply shifts. The compare keeps the same position, so you hear the vowel change without a pitch change.</p>
 <p><a href="/">Run it in the vocal editor</a> · <a href="/about/">How the editor works</a> · <a href="/vocal-pitch-shifter/">Vocal pitch shifter: transpose the notes instead</a></p>
 </Section>
 {rows.map(row=>row.length===1?<Section key={row[0].id}>{stack(row[0])}</Section>:<Section key={row[0].id}><Cards>{row.map(stack)}</Cards></Section>)}
 <Section id="how-it-works" title="How it works" lead="Three moves get the vowel change, the compare and the export.">
 <ol className="ss-stack">
 <li><strong>Choose recordings.</strong> One drop accepts both files.</li>
 <li><strong>Set Formants.</strong> Keep Pitch at 0 st, move Formants (−24 to +24 st), and press Apply shifts.</li>
 <li><strong>Compare at the same position.</strong> Pause, set Playback position, then play Original and Processed from that exact position.</li>
 <li><strong>Export.</strong> Press Export WAV to save a 16-bit WAV on this device.</li>
 </ol>
 </Section>
 {c.faq?.length?<Section id="faq" title={u.faq}><Faq items={c.faq}/></Section>:null}
 <Closing id="return-to-editor" title={u.studio.editor} action={<a className="ss-primary" href="#editor">{u.returnTo}</a>}/></main><SiteFooter config={config}/></>
}
