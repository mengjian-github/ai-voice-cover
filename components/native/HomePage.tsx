import type {ReactNode} from 'react';
import {Cards,inline,HeroTool,Section,Faq,Closing} from '../Layout';
import type {PageSection} from '@/lib/content';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';

/** The standalone guide: intro, the four steps as one ordered walkthrough, then its questions and fixes. */
function GuideSection({section}:{section:PageSection}){
 const items=section.items||[];
 const steps=items.filter(i=>/^Step \d/.test(i.title));
 const rest=items.filter(i=>!/^Step \d/.test(i.title));
 return <Section id={section.id} title={section.title}>
 {section.body&&<p>{rich(section.body)}</p>}
 <ol className="ss-steps">
 {steps.map(step=>{const parts=sentences(step.body);return <li key={step.title}><h3>{step.title}</h3><p>{rich(parts[0])}</p>{parts.length>1&&<ul className="ss-scan">{parts.slice(1).map(x=><li key={x.slice(0,20)}>{rich(x)}</li>)}</ul>}</li>;})}
 </ol>
 {rest.length>0&&<Faq items={rest.map(i=>({question:i.title,answer:i.body}))}/>}
 </Section>;
}

/** Split a body into its sentences for a scannable list; copy stays whole. */
const sentences=(t:string)=>t.split(/(?<=[.!?])\s+/).filter(Boolean);

/** Copy as written: markdown links live via the kit's inline(); `**bold**` runs as <strong> (the kit's inline() reads links only). */
const BOLD=/\*\*([^*\n]+)\*\*/g;
function rich(node:ReactNode):ReactNode{
 if(typeof node!=="string"||!node.includes("**"))return inline(node);
 const parts:ReactNode[]=[];let last=0;
 for(const m of node.matchAll(BOLD)){
  if(m.index>last)parts.push(inline(node.slice(last,m.index)));
  parts.push(<strong key={m.index}>{inline(m[1])}</strong>);
  last=m.index+m[0].length;
 }
 if(last<node.length)parts.push(inline(node.slice(last)));
 return parts;
}

export default function HomePage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const section=(id:string)=>c.sections.find(s=>s.id===id)!;
 const intro=section('own-voice');
 const practical=['recording','permissions','workflow-fit','site-owner'].map(section);
 const guides=['prepare-tracks','shape-the-vocal','mix-levels','listen-and-export'].map(section);
 const renderSection=(s:typeof intro)=><Section key={s.id} id={s.id} title={s.title}><p>{rich(s.body)}</p>
 {s.table&&<div className="ss-scroll"><table className="compare"><caption>{s.table.caption}{s.table.lastCheckedAt&&<> <time dateTime={s.table.lastCheckedAt}>{s.table.lastCheckedAt}</time></>}</caption>
 <thead><tr>{s.table.columns.map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
 <tbody>{s.table.rows.map(({cells,sourceUrl},i)=><tr key={i}><th scope="row">{sourceUrl?<a href={sourceUrl}>{cells[0]}</a>:rich(cells[0])}</th>{cells.slice(1).map((text,j)=><td key={j}>{rich(text)}</td>)}</tr>)}</tbody></table></div>}
 {s.items&&<Faq items={s.items.map(i=>({question:i.title,answer:i.body}))}/>}</Section>;
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText} lead={<a className="ss-primary" href="#editor">{u.editVocal}</a>}><Editor u={u.studio} editVocal={u.editVocal}/></HeroTool>
 <Section id={intro.id} title={intro.title}><ul className="ss-scan">{sentences(intro.body).map(x=><li key={x.slice(0,20)}>{rich(x)}</li>)}</ul></Section>
 <Section title="Compare one held note" aside={<>
 <figure className="ss-ab-check">
 <div className="ss-ab-row"><b>Original</b><span className="ss-ab-bar"><i className="ss-ab-beat" style={{left:'18%'}}/><i className="ss-ab-head" style={{left:'46%'}}/></span></div>
 <div className="ss-ab-row"><b>Processed</b><span className="ss-ab-bar"><i className="ss-ab-beat" style={{left:'18%'}}/><i className="ss-ab-head ss-ab-diff" style={{left:'46%'}}/></span></div>
 <figcaption>The same playhead at 0:01 on both takes: the “t” of “Stay” keeps its beat, the raised vowel is the only place the two differ.</figcaption>
 </figure>
 <section className="ss-stack">
 <h3>Does the note still fit the backing?</h3>
 <p>Apply Lift (+2 semitones), then compare the same phrase in Original and Processed with the backing unchanged. When the whole line needs to sit in a new key rather than just a different tone, the <a href="/vocal-pitch-shifter/">vocal pitch shifter</a> moves every note by the same interval while Formants stay put.</p>
 <p>Does the “t” in “Stay” land on the beat in both versions, but the held “ay” clash with the chord only after Lift? Set Pitch back to 0 and apply again to check whether the clash disappears.</p>
 </section></>}>
 <figure className="listen-check">
 <img src="/images/closed-listen.png" width="1200" height="560" loading="lazy" decoding="async" alt="Original and processed waveforms share one playhead at 0:01, with checks for vowel tone, timing, low-volume clarity and full-mix balance."/>
 <figcaption>One position, four checks: tone, timing, quiet listening and the full mix.</figcaption>
 </figure>
 <ol className="ss-stack">
 <li>Record yourself singing “Stay with me” for five seconds without backing. Hold “Stay” for two seconds.</li>
 <li>Choose Lift (Pitch +2 st, Formants +1 st), then Apply shifts.</li>
      <li>For a vowel change only, hold Pitch at 0 st and shift Formants — the <a href="/formant-shifter/">formant shifter guide</a> walks through it.</li>
 <li>Pause and set Playback position to 0:01. Play Original, then return to 0:01 and play Processed. Listen for a higher vowel and check whether the final consonant lands on the same beat.</li>
 </ol></Section>
        {practical.map(renderSection)}
 <GuideSection section={section('own-voice-guide')}/>
 {guides.map((guide,index)=>index%2===0?<Section key={guide.id}>
 <Cards>{guides.slice(index,index+2).map(s=><section key={s.id} id={s.id} className="ss-stack">
 <h2>{s.title}</h2>{s.id==='shape-the-vocal'?<ul className="ss-scan">{sentences(s.body).map(x=><li key={x.slice(0,20)}>{rich(x)}</li>)}</ul>:<p>{rich(s.body)}</p>}
 <Faq items={s.steps!.map((i,n)=>({question:`${n+1}. ${i.title}`,answer:i.body}))}/>
 </section>)}</Cards></Section>:null)}
 {c.faq?.length?<Section id="faq" title={u.faq}><Faq items={c.faq}/></Section>:null}
 <Closing id="return-to-editor" title={u.studio.editor} action={<a className="ss-primary" href="#editor">{u.returnTo}</a>}/></main><SiteFooter config={config}/></>
}
