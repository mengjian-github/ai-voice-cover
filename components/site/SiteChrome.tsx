"use client";
import {usePathname} from "next/navigation";
import { Header, Footer } from '../Layout';
import {AccountArea} from '../AccountArea';
import {uiStringsFor} from '@/lib/ui-strings';
import type {SiteConfig} from '@/lib/site-config';
function Brand({config}:{config:SiteConfig}){return <a className="wordmark" href="/"><img className="brand-logo" alt="" width="36" height="36" src={config.brandLogo||undefined}/>{config.brandName}</a>}
export function SiteHeader({config,currentPath}:{config:SiteConfig;currentPath:string}){
 const u=uiStringsFor(config.language);
 const path=usePathname()||currentPath;
 const links=config.nav.map(l=><a key={l.href} href={l.href} aria-current={l.href===path?'page':undefined}>{l.label}</a>);
 return <><a className="skip" href="#main">{u.skip}</a><Header brand={<Brand config={config}/> } links={links} actions={<AccountArea/>} drawerActions={<AccountArea layout="list"/>} menuLabel={u.menu}/></>
}
export function SiteFooter({config}:{config:SiteConfig}){return <Footer smallprint={config.footerNote}><Brand config={config}/>{config.footerGroups?.map(group=><div key={group.title}><strong>{group.title}</strong>{group.links.map(l=><a key={l.href} href={l.href}>{l.label}</a>)}</div>)}</Footer>}
