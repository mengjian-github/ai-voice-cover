'use client';
import {useState} from 'react';
import {Container,inline,PrimaryAction} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';
export default function ContactPage({config,route,content:c}:NativeRouteProps){
 const u=uiStringsFor(config.language),t=u.contact;
 const [pending,busy]=useState(false),[status,set]=useState('');
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main"><Container className="support">
 <div><h1>{c.h1}</h1><p>{c.heroText}</p>
 <form data-shipsite-contact onSubmit={async e=>{
 e.preventDefault();if(pending)return;
 const form=e.currentTarget;busy(true);set('');
 try{const r=await fetch('/api/_site/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});
 if(r.ok&&(await r.json()).ok){form.reset();set(t.ok)}else set(r.status===429?t.later:t.fail)
 }catch{set(t.fail)}finally{busy(false)}
 }}><label>{t.email}<input name="email" type="email" autoComplete="email" maxLength={254} required/></label>
 <label>{t.message}<textarea name="message" rows={5} maxLength={4000} required/></label>
 <PrimaryAction type="submit" aria-busy={pending} disabled={pending}>{pending?t.sending:t.send}</PrimaryAction>
 <p data-shipsite-status role="status" aria-live="polite">{status}</p></form></div>
 <div>{c.sections.map(s=><section key={s.id} id={s.id}><h2>{s.title}</h2><p>{inline(s.body)}</p>{s.items?.map(i=><p key={i.title}><strong>{i.title}</strong> {i.body}</p>)}</section>)}<a href="/#studio">{u.studio.editor}</a></div>
 </Container></main><SiteFooter config={config}/></>
}
