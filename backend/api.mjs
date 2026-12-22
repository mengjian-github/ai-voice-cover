import {auth} from './google.mjs';
import {handleRelay,handleWebhook,grantCheckout} from './relay.mjs';
import {salesState,SALES_CLOSED_REASON,PLAN_IDS,TIERS,priceForPlan,configuredPrices} from './plan-contract.mjs';
import {createCheckoutSession,stripeRequest} from './stripe.mjs';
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
// ---- payments ----------------------------------------------------------------
// Sales follow the frozen pricing contract: no plan is buyable without a bound
// price, and a checkout is persisted as a durable order bound to the buyer or
// guest before the redirect. Access is never granted from the redirect: the
// return path retrieves the exact original session server-side and grants with
// the same atomic idempotent grant the signed webhook uses.
const sessionUser=async(db,cookie)=>{ if(!cookie) return null;
 const token=(cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-session='))?.slice(15); if(!token) return null;
 return db.prepare(`SELECT u.id FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.kind='session' AND s.expires_at>?`)
  .bind(await hash(token),Math.floor(Date.now()/1000)).first(); };
const buyerCookie=(value,age)=>`__Host-buyer=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
function payStatus(env){
 const sales=salesState(env,Object.keys(PLAN_IDS));
 const prices=configuredPrices(env);
 const products=Object.entries(prices).flatMap(([tier,by])=>Object.entries(by).filter(([,p])=>p).map(([interval,p])=>`${tier}-${interval}:${p}`));
 return reply({keysBound:sales.keysBound,mode:sales.mode,project:env.SHIPSITE_PROJECT_ID,products});
}
async function startCheckout(req,env,db,visitor){
 const url=new URL(req.url),h=req.headers,origin=url.origin;
 const reject=(code,status)=>h.get('Accept')?.includes('text/html')&&!h.has('X-Shipsite-Checkout')
   ?new Response(null,{status:303,headers:{Location:`/pricing/?payment=${code}`,'Cache-Control':'private, no-store'}})
   :fail(status,code);
 const sales=salesState(env,Object.keys(PLAN_IDS));
 if(!sales.keysBound) return reject(SALES_CLOSED_REASON.key,503);
 if(!sales.releaseOpen) return reject(SALES_CLOSED_REASON.release,403);
 if(!sales.contractOpen) return reject(SALES_CLOSED_REASON.contract,403);
 const raw=url.searchParams.get('plan')||'';
 const planId=PLAN_IDS[raw]?raw:(PLAN_IDS[`${raw}-monthly`]?`${raw}-monthly`:'');
 if(!planId) return reject('unknown_plan',404);
 const priced=priceForPlan(env,planId);
 if(!priced.price) return reject(priced.code,priced.code==='unknown_plan'?404:409);
 if(!await allowed(db,visitor,'checkout',60,12)) return reject('rate_limited',429);
 const user=await sessionUser(db,h.get('Cookie'));
 let guest=null,headers=new Headers({'Cache-Control':'private, no-store'});
 if(!user){ guest=(h.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-buyer='))?.slice(13)||'guest_'+id(); headers.append('Set-Cookie',buyerCookie(guest,180*86400)); }
 const buyer=user?user.id:guest;
 const tier=priced.plan.tier,interval=priced.plan.interval;
 // The page's only intro offer is Creator's first month ($1.99): Studio charges
  // its stated $24.99/month from the first period, so no intro for studio.
  const introDef=tier==='creator'?TIERS.find(t=>t.id==='creator')?.intro?.monthly:null;
 // A monthly plan's page intro is the first period's charge: the order stores
 // exactly what checkout charges, so the webhook's amount check matches.
 const intro=interval==='month'&&introDef>0?introDef:null;
 const amountUsd=intro??priced.plan.amount;
 const orderId='ord_'+id();
 await db.prepare('INSERT INTO orders(id,user_id,tier,amount_cents,currency,intro,status,return_to,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(orderId,buyer,`${tier}${interval==='year'?'-year':''}`,Math.round(amountUsd*100),'usd',intro?1:0,'pending',`${origin}/pricing/`,Math.floor(Date.now()/1000)).run();
 const session=await createCheckoutSession(env,{
   project:env.SHIPSITE_PROJECT_ID,planId,tier,interval,amount:priced.plan.amount,intro,
   orderId,mode:'subscription',
   successUrl:`${origin}/api/pay/return?order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
   cancelUrl:`${origin}/pricing/?payment=cancelled`,
 });
 if(!session.ok){
   await db.prepare("UPDATE orders SET status='failed' WHERE id=?").bind(orderId).run();
   return reject(session.error||'checkout_failed',session.error==='unknown_plan'?404:502);
 }
 // The checkout session id lets the signed webhook find this durable order
 // (checkout.session.completed is looked up by checkout_id).
 await db.prepare("UPDATE orders SET checkout_id=? WHERE id=?").bind(session.data.id,orderId).run();
 headers.set('Location',session.data.url);
 return new Response(null,{status:303,headers});
}
async function payReturn(req,env,db){
 const url=new URL(req.url),orderId=url.searchParams.get('order')||'',sessionId=url.searchParams.get('session_id')||'';
 const goPay=state=>new Response(null,{status:303,headers:{Location:`/pricing/?payment=${state}`,'Cache-Control':'private, no-store'}});
 if(!orderId||!sessionId) return goPay('unconfirmed');
 const order=await db.prepare('SELECT * FROM orders WHERE id=?').bind(orderId).first();
 if(!order||order.status==='failed') return goPay('unconfirmed');
 const session=await stripeRequest(env,`/checkout/sessions/${encodeURIComponent(sessionId)}`,{},{project:env.SHIPSITE_PROJECT_ID,method:'GET'});
 if(!session.ok) return goPay('unconfirmed');
 const obj=session.data;
 // The order was persisted before the redirect and must match this session
 // exactly: project metadata, order reference and amount. Nothing is granted
 // from the redirect itself; grantCheckout re-checks and is idempotent.
 if(obj.metadata?.shipsite_order_id!==orderId||obj.client_reference_id!==orderId) return goPay('mismatch');
 if(obj.metadata?.shipsite_project_id&&obj.metadata.shipsite_project_id!==env.SHIPSITE_PROJECT_ID) return goPay('mismatch');
 const granted=await grantCheckout(order,obj,env,'return_'+orderId);
 return goPay(granted.ok&&granted.status===200?'confirmed':'unconfirmed');
}
async function payPlan(env,db,cookie){
 const user=await sessionUser(db,cookie);
 if(!user) return reply({signedIn:false,tier:'free',limits:{enhanced_exports:0}});
 const plan=await db.prepare("SELECT * FROM plans WHERE user_id=? AND status='active'").bind(user.id).first();
 if(!plan||plan.period_end<=Math.floor(Date.now()/1000)) return reply({signedIn:true,tier:'free',limits:{enhanced_exports:0}});
 return reply({signedIn:true,tier:plan.tier,status:plan.status,subscription:!!plan.subscription_id,
   cancelAtPeriodEnd:!!plan.cancel_at_period_end,periodEnd:plan.period_end,
   limits:plan.tier==='creator-year'||plan.tier==='creator'
     ?{enhanced_exports:30,uses:30,project_slots:10}
     :{enhanced_exports:120,uses:120,project_slots:40}});
}
async function cancelSubscription(req,env,db){
 const h=req.headers;
 const user=await sessionUser(db,h.get('Cookie'));
 if(!user) return fail(401,'not_signed_in');
 const plan=await db.prepare("SELECT * FROM plans WHERE user_id=? AND status='active'").bind(user.id).first();
 if(!plan) return fail(404,'no_subscription');
 if(!plan.subscription_id||/^sub_ord_/.test(plan.subscription_id)) return fail(409,'subscription_not_managed_here');
 const cancelled=await stripeRequest(env,`/subscriptions/${encodeURIComponent(plan.subscription_id)}`,
   {cancel_at_period_end:'true'},{project:env.SHIPSITE_PROJECT_ID});
 if(!cancelled.ok) return fail(502,cancelled.error||'stripe_error');
 await db.prepare('UPDATE plans SET cancel_at_period_end=1 WHERE user_id=?').bind(user.id).run();
 return reply({ok:true,cancelAtPeriodEnd:true});
}
export async function api(req,env){
 const {pathname:path,origin}=new URL(req.url),h=req.headers,db=env.DB;
 const visitor=h.get('x-shipsite-qa-visit')||h.get('CF-Connecting-IP')||'local';
 const go=location=>new Response(null,{status:302,headers:{Location:location,'Cache-Control':'no-store'}});
 if(['/api/auth/config','/api/auth/me','/api/auth/google/start','/api/auth/google/callback','/api/auth/logout'].includes(path))return auth(req,env);
 if(req.method==='GET')switch(path){
 case '/api/pay/status':return payStatus(env);
 case '/api/pay/checkout':return startCheckout(req,env,db,visitor);
 case '/api/pay/return':return payReturn(req,env,db);
 case '/api/pay/plan':return payPlan(env,db,h.get('Cookie'));
 case '/api/pay/portal':return h.get('Accept')?.includes('text/html')?go('/pricing/'):fail(503,'billing_portal_unavailable');
 }
 if(req.method!=='POST')return fail(404,'not_found');
 // Signed payment notifications arrive without an Origin header, so they are
// dispatched above the cross-site guard; both paths verify the signature over
// the raw body and fail closed when their secret is not bound.
if(path==='/api/pay/relay')return handleRelay(req,env);
 if(path==='/api/pay/webhook')return handleWebhook(req,env);
 if(path==='/api/pay/subscription')return cancelSubscription(req,env,db);
if(h.has('Origin')&&h.get('Origin')!==origin||h.get('sec-fetch-site')==='cross-site')return fail(403,'invalid_origin');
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
 if(!/^(retry|probe|utm_source|utm_medium|utm_campaign|utm_content|tool|page|operation|capability|format|duration|stage|error|error_code|code|reason|action|where|moment|offer|plan|tier|product|variant|experiment|source|control|method|elapsed_ms|duration_ms|result|placement|target|kind|type|value|test)$/.test(key))continue;
 if(typeof v==='boolean'||typeof v==='number'||typeof v==='string'&&/^[\w .:/+-]{1,80}$/.test(v))props[key]=v;
 }
 if(h.get('x-shipsite-probe')==='1'||h.has('x-shipsite-qa-visit'))props.probe=1;
 const page=String(data.path||'/').split(/[?#]/)[0];
 await db.prepare('INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES(?,?,?,?,?,?)').bind('evt_'+id(),name,/^\/(?:[a-z-]+\/?)?$/.test(page)?page:'/',JSON.stringify(props),now,'').run();
 return reply({ok:true});
}
