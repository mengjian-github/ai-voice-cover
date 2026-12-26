'use client';
import {useState} from 'react';
import {Container,PrimaryAction} from '../Layout';
import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {uiStringsFor} from '@/lib/ui-strings';
import type {NativeRouteProps} from './registry';

export default function ContactPage({config,route,content:c}:NativeRouteProps){
  const u=uiStringsFor(config.language),t=u.contact;
  const [pending,busy]=useState(false),[status,set]=useState('');

  return <>
    <SiteHeader config={config} currentPath={route.path}/>
    <main id="main">
      <Container className="contact-page">
        <div className="contact-main">
          <h1 className="contact-heading">{c.h1}</h1>
          <p className="contact-lead">{c.heroText}</p>
          <form data-shipsite-contact onSubmit={async e=>{
            e.preventDefault();if(pending)return;
            const form=e.currentTarget;busy(true);set('');
            try{
              const r=await fetch('/api/_site/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});
              if(r.ok&&(await r.json()).ok){form.reset();set(t.ok)}else set(r.status===429?t.later:t.fail)
            }catch{set(t.fail)}finally{busy(false)}
          }}>
            <Field label={t.email} name="email" type="email" autoComplete="email" maxLength={254}/>
            <Field label={t.message} name="message" textarea maxLength={4000}/>
            <PrimaryAction type="submit" aria-busy={pending} disabled={pending}>{pending?t.sending:t.send}</PrimaryAction>
            <p data-shipsite-status role="status" aria-live="polite">{status}</p>
          </form>
        </div>
        <div className="contact-notes">
          {c.sections.map(s=><section key={s.id} id={s.id}>
            <h2>{s.title}</h2>
            <p>{inline(s.body)}</p>
            {s.items?.map(i=><p key={i.title}><strong>{i.title}</strong> {i.body}</p>)}
          </section>)}
          <a href="/#studio">{u.studio.editor}</a>
        </div>
      </Container>
    </main>
    <SiteFooter config={config}/>
  </>
}

function Field({label,name,type,autoComplete,maxLength,textarea}:{label:string;name:string;type?:string;autoComplete?:string;maxLength?:number;textarea?:boolean}){
  return <label>{label}{textarea
    ? <textarea name={name} rows={5} maxLength={maxLength} required/>
    : <input name={name} type={type} autoComplete={autoComplete} maxLength={maxLength} required/>}</label>
}

/* Link the copy's [text](url) inside a plain sentence. */
function inline(md:string){
  return md.split(/(\[[^\]]+\]\([^)]+\))/g).map((part,i)=>{
    const m=/^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    return m?<a key={i} href={m[2]}>{m[1]}</a>:<span key={i}>{part}</span>;
  });
}
