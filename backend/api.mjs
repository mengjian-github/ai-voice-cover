import {auth} from './google.mjs';
import {handleWebhook} from './relay.mjs';
import {handleCheckout,handleReturn,handlePlan,handleRestore} from './checkout.mjs';
import {PLAN_IDS,PLAN_IDS_LIST,configuredPrices} from './plan-contract.mjs';

/** The price ids checkout charges with, per plan, so /api/pay/status reports what is sellable. */
function statusProducts(env){
 const prices=configuredPrices(env);
 return PLAN_IDS_LIST.map((planId)=>{
  const plan=PLAN_IDS[planId];
  if(!plan)return null;
  const price=prices[plan.tier]?.[plan.interval==='year'?'annual':'monthly']??null;
  return price?{plan:planId,price}:null;
 }).filter(Boolean);
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(status,error)=>reply({error},status);
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const id=()=>hex(crypto.getRandomValues(new Uint8Array(8)));
const hash=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
async function allowed(db,visitor,scope,seconds,max){
 const start=Math.floor(Date.now()/1000/seconds)*seconds;
 const row=await db.prepare('INSERT INTO rate_limits VALUES(?,?,?,1,?) ON CONFLICT(scope,subject_hash,window_start) DO UPDATE SET hits=hits+1 RETURNING hits').bind(scope,await hash(start+':'+visitor),start,start+seconds).first();
 if(Math.random()<.02) await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(Math.floor(Date.now()/1000)).run();
 return row.hits<=max;
}
export async function api(req,env){
 const {pathname:path,origin}=new URL(req.url),h=req.headers,db=env.DB;
 const visitor=h.get('x-shipsite-qa-visit')||h.get('CF-Connecting-IP')||'local';
 const go=location=>new Response(null,{status:302,headers:{Location:location,'Cache-Control':'no-store'}});
 if(['/api/auth/config','/api/auth/me','/api/auth/google/start','/api/auth/google/callback','/api/auth/logout'].includes(path))return auth(req,env);
 if(req.method==='GET')switch(path){
 case '/api/pay/status':{
  const key=env.PAYMENT_TEST_SECRET_KEY||env.PAYMENT_SECRET_KEY||'';
  const keysBound=Boolean(key&&env.PAYMENT_PROVIDER);
  const mode=key.startsWith('rk_live_')||key.startsWith('sk_live_')?'live':'test';
  const ready=Boolean(keysBound&&env.SHIPSITE_PUBLIC_SALES==='true');
  return reply({keysBound,ready,mode,project:env.SHIPSITE_PROJECT_ID,products:statusProducts(env)});
 }
 case '/api/pay/checkout':return handleCheckout(req,env);
 case '/api/pay/portal':return h.get('Accept')?.includes('text/html')?go('/account/'):reply({portal:'/account/'});
 case '/api/pay/return':return handleReturn(req,env);
 case '/api/pay/plan':return handlePlan(req,env);
 }
 if(req.method!=='POST')return fail(404,'not_found');
 // Signed payment notifications arrive without an Origin header, so they are
// dispatched above the cross-site guard; both paths verify the signature over
// the raw body and fail closed when their secret is not bound.
// /api/pay/relay is mounted in worker.mjs on lib/shipsite-relay.mjs, ahead of
// this dispatch; reaching here means the relay secret is not bound: fail closed.
if(path==='/api/pay/relay')return fail(503,'relay_not_configured');
if(path==='/api/pay/webhook')return handleWebhook(req,env);
if(h.has('Origin')&&h.get('Origin')!==origin||h.get('sec-fetch-site')==='cross-site')return fail(403,'invalid_origin');
 if(path==='/api/pay/restore')return handleRestore(req,env);
 if(!['/api/_site/contact','/api/_site/events'].includes(path))return fail(404,'not_found');
 const large=()=>fail(413,'payload_too_large');
 if(Number(h.get('Content-Length'))>20480)return large();
 const chunks=[];let n=0;
 if(req.body)for await(const part of req.body){n+=part.byteLength;if(n>20480)return large();chunks.push(part)}
 const data=await new Response(new Blob(chunks)).json().catch(()=>null);
 const now=new Date().toISOString();
 if(path==='/api/_site/contact'){
 const email=typeof data?.email==='string'?data.email.trim().toLowerCase():'';
 const message=typeof data?.message==='string'?data.message.trim():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!message||message.length>4000||Object.keys(data).length!==2)return fail(400,'invalid_contact');
 const payload=JSON.stringify({email,message}),key=await hash(payload);
 if(!await allowed(db,visitor,'support',600,3)||!await allowed(db,visitor,'daily',86400,10))return fail(429,'rate_limited');
 await db.prepare(`INSERT INTO shipsite_contact_messages(id,path,payload,created_at,dedup_hash) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM shipsite_contact_messages WHERE dedup_hash=? AND created_at>?)`).bind('msg_'+id(),'/contact/',payload,now,key,key,new Date(Date.now()-60000).toISOString()).run();
 return reply({ok:true},201);
 }
 const name=data?.name;
 if(typeof name!=='string'||!/^[a-z][a-z0-9_]{1,39}$/.test(name)||['purchase','refund','paid_task','checkout_started','checkout_completed'].includes(name))return fail(400,'invalid_event');
 if(!await allowed(db,visitor,'events',60,240))return fail(429,'rate_limited');
 const props=Object.create(null);
 for(const [key,v] of Object.entries(data.props||{})){
 if(key==='entrance'&&name==='page_view'&&v===true)props.entrance=true;
 // The kit's build version id (meta shipsite-version), validated like the kit does;
 // never a timestamp-derived or vendor value, never forwarded anywhere.
 if(key==='site_version_id'&&typeof v==='string'&&/^ver_[a-zA-Z0-9_.-]{1,124}$/.test(v))props.site_version_id=v;
 // The entrance's source host: the kit sends the hostname of the referrer, and only a host is stored (never a URL or a path).
 if(key==='referrer'&&name==='page_view'&&typeof v==='string'&&/^(?=.{1,80}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(v))props.referrer=v.toLowerCase();
 // The selling funnel's offer and plan ids: a tag, as the kit's own tag pattern defines it.
 if((key==='offer_id'||key==='plan_id')&&typeof v==='string'&&/^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(v))props[key]=v;
 if(!/^(retry|probe|utm_source|utm_medium|utm_campaign|utm_content|tool|page|operation|capability|format|duration|stage|error|error_code|code|reason|action|where|moment|offer|plan|tier|product|variant|experiment|source|control|method|elapsed_ms|duration_ms|result|placement|target|kind|type|value|test|track)$/.test(key))continue;
 // A value is a code, a tag or a host: no whitespace, so a sentence, a title or a URL with a query can never be stored as one.
 if(typeof v==='boolean'||typeof v==='number'||typeof v==='string'&&/^[\w.:/,+-]{1,80}$/.test(v))props[key]=v;
 }
 if(h.get('x-shipsite-probe')==='1'||h.has('x-shipsite-qa-visit'))props.probe=1;
 const page=String(data.path||'/').split(/[?#]/)[0];
 await db.prepare('INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES(?,?,?,?,?,?)').bind('evt_'+id(),name,/^\/(?:[a-z-]+\/?)?$/.test(page)?page:'/',JSON.stringify(props),now,'').run();
 return reply({ok:true});
}
