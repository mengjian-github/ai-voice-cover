// The site's own Google sign-in (OAuth 2.0 authorization code + PKCE, OIDC id_token).
// Turns on by itself once GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are on the Worker;
// anonymous free use never needs it. Accounts and sessions live in the site's D1.
import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (s) => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
// The broker kit (lib/shipsite-auth.mjs) stores token_hash as SHA-256 hex; match it for shipsite_sessions lookups.
const digestHex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const secureCookie = (name, value, age) => `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
// Readable by the header's account area (components/AccountArea.tsx): it asks /api/auth/me only while this hint is set.
const hintCookie = (age) => `shipsite_session_hint=${age > 0 ? '1' : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${age}`;
const sessionAge = 30 * 86400;

export async function auth(req, env) {
  const url = new URL(req.url), path = url.pathname, q = url.searchParams;
  const db = env.DB, client = env.GOOGLE_CLIENT_ID, secret = env.GOOGLE_CLIENT_SECRET;
  const ready = Boolean(client && secret && db), now = Math.floor(Date.now() / 1000);
  const read = (name) => (req.headers.get('Cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`__Host-${name}=`))?.slice(name.length + 8);
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const json = (data, status = 200) => Response.json(data, { status, headers });
  const go = (location, status = 302) => { headers.set('Location', location); return new Response(null, { status, headers }); };
  // Direct Google sessions live in __Host-session; broker-kit sessions in shipsite_session.
  const readPlain = (name) => (req.headers.get('Cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${name}=`))?.slice(name.length + 1);
  const session = read('session') ?? readPlain('shipsite_session');

  if (path === '/api/auth/logout') {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const tokenHash = session ? await digest(session) : null;
    const tokenHashHex = session ? await digestHex(session) : null;
    if (tokenHash || tokenHashHex) {
      await db.prepare('DELETE FROM sessions WHERE token_hash=? AND kind=?').bind(tokenHash, 'session').run();
      // The broker kit keeps its sessions in shipsite_sessions (SHA-256 hex); revoke
      // there too, plus mirrored direct-login rows (base64url). Both stay valid.
      try { await db.prepare('DELETE FROM shipsite_sessions WHERE token_hash IN (?,?)').bind(tokenHashHex, tokenHash).run(); } catch {}
    }
    headers.append('Set-Cookie', secureCookie('session', '', 0));
    headers.append('Set-Cookie', hintCookie(0));
    headers.append('Set-Cookie', `shipsite_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`);
    headers.append('Set-Cookie', `shipsite_session_hint=; Path=/; Secure; SameSite=Lax; Max-Age=0`);
    // A browser navigation (form post / link) lands back on the home page; a fetch keeps the JSON answer.
    const navigation = (req.headers.get('Accept') || '').includes('text/html') && req.headers.get('X-Requested-With') !== 'fetch';
    return navigation ? go('/', 303) : json({ ok: true });
  }
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);

  if (path === '/api/auth/config') return json({ sign_in_ready: ready, googleEnabled: ready, provider: 'google', previewEntry: ready && env.SHIPSITE_ENVIRONMENT === 'preview' });

  if (path === '/api/auth/me') {
    const tokenHash = session ? await digest(session) : null;
    const tokenHashHex = session ? await digestHex(session) : null;
    const user = tokenHash
      ? await db.prepare(`SELECT u.email,u.name,u.picture FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.kind='session' AND s.expires_at>?`).bind(tokenHash, now).first()
      : null;
    if (!user) {
      // A session made through the broker kit lives in shipsite_sessions; it stays
      // valid here (binding removed) even though it has no `users` row.
      if (tokenHashHex) {
        try {
          const s = await db.prepare('SELECT id,user_sub,user_email,expires_at FROM shipsite_sessions WHERE token_hash IN (?,?) AND expires_at>?').bind(tokenHashHex, tokenHash, new Date(now * 1000).toISOString()).first();
          if (s) {
            const ident = await db.prepare('SELECT name,picture FROM shipsite_auth_identities WHERE user_sub=? LIMIT 1').bind(s.user_sub).first().catch(() => null);
            const plan = await db.prepare('SELECT tier,status,period_end FROM plans WHERE user_email=? LIMIT 1').bind(s.user_email).first().catch(() => null);
            const active = plan && (plan.status === 'active' || plan.status === 'trialing') && (!plan.period_end || plan.period_end > new Date(now * 1000).toISOString());
            return json({ signedIn: true, user: { email: s.user_email, name: ident?.name || null, picture: ident?.picture || null }, plan: active ? plan.tier : 'free', subscription: Boolean(active) });
          }
        } catch {}
      }
      return json({ signedIn: false }, 401);
    }
    // Payments are not connected yet: every account is on the free plan; anonymous use stays free.
    return json({ signedIn: true, user: { email: user.email, name: user.name || null, picture: user.picture || null }, plan: 'free', subscription: false });
  }

  const redirectUri = url.origin + '/api/auth/google/callback';
  const safeReturn = (target) => {
    try {
      const u = new URL(target || '/', url.origin);
      if (u.origin !== url.origin || !u.pathname.startsWith('/') || u.pathname.startsWith('//') || u.pathname.startsWith('/api/')) return '/';
      return u.pathname + u.search;
    } catch { return '/'; }
  };

  if (path === '/api/auth/google/start') {
    if (!ready) return (req.headers.get('Accept') || '').includes('text/html') ? go('/?sign_in=google_auth_not_configured') : json({ error: 'google_auth_not_configured' }, 409);
    const state = random(), nonce = random(), browser = random(), verifier = random();
    const returnTo = safeReturn(q.get('returnTo'));
    await db.prepare('INSERT INTO oauth_states(state_hash,browser_hash,nonce,pkce_verifier,return_to,expires_at) VALUES(?,?,?,?,?,?)')
      .bind(await digest(state), await digest(browser), nonce, verifier, returnTo, now + 600).run();
    if (Math.random() < 0.05) {
      await db.prepare('DELETE FROM oauth_states WHERE expires_at<=?').bind(now).run();
      await db.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(now).run();
    }
    headers.append('Set-Cookie', secureCookie('oauth', browser, 600));
    return go('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: client, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: await digest(verifier), code_challenge_method: 'S256',
    }));
  }

  if (path !== '/api/auth/google/callback') return json({ error: 'not_found' }, 404);
  const fail = () => go('/?sign_in=failed');
  const browser = read('oauth'), state = q.get('state'), code = q.get('code');
  if (!ready || !browser || !state) return fail();
  const flow = await db.prepare('DELETE FROM oauth_states WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING *')
    .bind(await digest(state), await digest(browser), now).first();
  if (!flow) return fail();
  headers.append('Set-Cookie', secureCookie('oauth', '', 0));
  if (!code || q.has('error')) return fail();
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'manual',
      body: new URLSearchParams({ client_id: client, client_secret: secret, code, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: flow.pkce_verifier }),
    });
    if (!response.ok) return fail();
    const { id_token: idToken } = await response.json();
    const { payload: p } = await jwtVerify(idToken, keys, {
      algorithms: ['RS256'], issuer: ['accounts.google.com', 'https://accounts.google.com'], audience: client,
      requiredClaims: ['exp', 'iat', 'sub'], maxTokenAge: '10m',
    });
    if (p.nonce !== flow.nonce || (p.azp !== undefined && p.azp !== client) || typeof p.sub !== 'string' || !p.sub || p.email_verified !== true || typeof p.email !== 'string' || !p.email) return fail();
    const user = await db.prepare('INSERT INTO users(id,google_sub,email,name,picture,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,name=excluded.name,picture=excluded.picture RETURNING id')
      .bind(random(), p.sub, p.email, typeof p.name === 'string' ? p.name : null, typeof p.picture === 'string' ? p.picture : null, now).first();
    const token = random();
    const tokenHash = await digest(token);
    await db.prepare('INSERT INTO sessions(token_hash,user_id,kind,expires_at) VALUES(?,?,?,?)').bind(tokenHash, user.id, 'session', now + sessionAge).run();
    // Mirror into the kit's table so the session keeps working once the broker
    // handles /api/auth/me and /api/auth/logout (same token hash, ISO expiry).
    try {
      await db.prepare('INSERT INTO shipsite_sessions(id,token_hash,user_sub,user_email,expires_at) VALUES(?,?,?,?,?)')
        .bind(random(), tokenHash, p.sub, p.email, new Date((now + sessionAge) * 1000).toISOString()).run();
    } catch {}
    headers.append('Set-Cookie', secureCookie('session', token, sessionAge));
    headers.append('Set-Cookie', hintCookie(sessionAge));
    return go(flow.return_to);
  } catch { return fail(); }
}
