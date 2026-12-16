import {HeroTool,Section,Faq,Points,Closing} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
import Editor from './Editor';
export default function HomePage({config,content:c,route}:NativeRouteProps){
 const u=uiStringsFor(config.language);
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main">
 <HeroTool title={c.h1} id="studio" intro={c.heroText}><Editor u={u.studio}/></HeroTool>
 {c.sections.map(s=><Section key={s.id} id={s.id} title={s.title}><p>{s.body}</p>{(s.items||s.steps)&&<Points ordered={!!s.steps} items={(s.items||s.steps||[]).map(i=>({title:i.title,text:i.body}))}/>}</Section>)}
 {c.faq?.length?<Section id="faq" title={u.faq}><Faq items={c.faq}/></Section>:null}
 <Closing title={u.studio.editor} action={<a className="ss-primary" href="#studio">{u.returnTo}</a>}/></main><SiteFooter config={config}/></>
}
