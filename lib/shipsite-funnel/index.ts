// Directory resolution fallback for kit distributions with declarations but no JS.
export const eventAliases:Readonly<Record<string,string>> = {};
let installed=false;
export function installShipsiteFunnel(track:(name:string,props:Record<string,string>)=>void, mayReport=()=>true){
 if (installed || typeof document==='undefined') return;
 installed=true;
 function send(name:string, el:HTMLElement|null){
   if (!el || !mayReport()) return;
   const d=el.dataset;
   track(name,{where:d.shipsiteMoment||d.shipsitePaywall||'page',offer:d.shipsiteOffer||'',tier:d.product||'',experiment:d.experiment||'',variant:d.variant||''});
 }
 document.addEventListener('click',e=>{if(e.target instanceof Element)send('cta_click',e.target.closest('[data-shipsite-cta]'))},true);
 const seen=new WeakSet();
 const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){send('paywall_shown',entry.target as HTMLElement);observer.unobserve(entry.target)}});
 function watch(){for(const el of document.querySelectorAll('[data-shipsite-paywall]'))if(!seen.has(el)){seen.add(el);observer.observe(el)}}
 new MutationObserver(watch).observe(document.body,{childList:true,subtree:true});watch();
}
