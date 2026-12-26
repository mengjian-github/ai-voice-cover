import {Cards, inline, HeroTool, Points, Section, Faq, Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';
export default function FormantShifterPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const section=(id:string)=>c.sections.find(s=>s.id===id)!;
 const guide=['setup','test','compare','listen-for','export','worked-example','settings','decide','troubleshooting','stacking','chain','ab-discipline','gain-staging','run-it'].map(section);
 const renderSection=(s:ReturnType<typeof section>)=><Section key={s.id} id={s.id} title={s.title}><p>{inline(s.body)}</p>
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
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText}><Editor u={u.studio}/></HeroTool>
 {c.dateModified&&<p className="doc-updated"><small><time dateTime={c.dateModified}>{`Last updated ${new Date(`${c.dateModified}T00:00:00Z`).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})}`}</time></small></p>}
 <Section id="guide" title="How to use this tool">
 <p>Formant shifter runs on the same editor as the home page. Load the take you have permission to edit, set Formants (a semitone is the default; −24 to +24), leave Pitch at 0 st for a vowel change, and press Apply shifts. The compare keeps the same position, so you hear the vowel change without a pitch change.</p>
 <p><a href="/">Run it in the vocal editor</a> · <a href="/about/">How the editor works</a> · <a href="/vocal-pitch-shifter/">Vocal pitch shifter: transpose the notes instead</a></p>
 </Section>
 {guide.map((s,index)=>index%2===0?<Section key={s.id}>
 <Cards>{guide.slice(index,index+2).map(s2=><section key={s2.id} id={s2.id} className="ss-stack">
 <h2>{s2.title}</h2><p>{inline(s2.body)}</p>
 {s2.table&&<div className="ss-scroll"><table className="compare"><caption>{s2.table.caption}</caption>
 <thead><tr>{s2.table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
 <tbody>{s2.table.rows.map(({cells},i)=><tr key={i}><th scope="row">{inline(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{inline(text)}</td>)}</tr>)}</tbody></table></div>}
 {s2.items&&<Faq items={s2.items.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>}
 {s2.steps&&<Faq items={s2.steps.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>}
 </section>)}</Cards></Section>:null)}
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
