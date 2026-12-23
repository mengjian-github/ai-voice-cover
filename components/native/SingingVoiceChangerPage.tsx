import {Cards, inline, HeroTool, Section, Faq, Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';

export default function SingingVoiceChangerPage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 const guide=['preset','compare','one-change','backing','not-fit','export','use-tool']
   .map(id=>c.sections.find(s=>s.id===id)!).filter(Boolean);
 const card=(s:(typeof guide)[number])=>(
  <section key={s.id} id={s.id} className="ss-stack">
   <h2>{s.title}</h2><p>{inline(s.body)}</p>
   {s.items&&<Faq items={s.items.map(i=>({question:i.title,answer:i.body}))}/>}
  </section>);
 return <>
  <SiteHeader config={config} currentPath={route.path}/>
  <main id="main">
   <HeroTool title={c.h1} id="studio" intro={c.heroText}>
    <Editor u={u.studio} defaultPreset="singing"/>
   </HeroTool>
   {guide.map((s,index)=>index%2===0?<Cards key={s.id}>{guide.slice(index,index+2).map(card)}</Cards>:null)}
   <Section id="related" title="Related tools" lead="The same editor serves both jobs; the preset only sets the starting point.">
    <ul className="ss-stack">
     <li><a href="/formant-shifter/">Formant shifter</a> — change the vowel shape of a recorded take while the melody stays in key, with the same-position compare and WAV export.</li>
     <li><a href="/">Vocal editor</a> — mix a vocal over a backing track and export a 16-bit WAV on this device.</li>
    </ul>
   </Section>
   {c.faq?.length?<Section id="faq" title={u.faq}><Faq items={c.faq}/></Section>:null}
   <Closing id="return-to-editor" title={u.studio.editor} action={<a className="ss-primary" href="#editor">{u.returnTo}</a>}/>
  </main>
  <SiteFooter config={config}/>
 </>;
}
