// The site's own Google sign-in (OAuth 2.0 authorization code + PKCE, OIDC id_token).
// Turns on by itself once GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are on the Worker;
// anonymous free use never needs it. Accounts and sessions live in the site's D1.
import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (s) => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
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
  const session = read('session');
  // The platform bridge (lib/shipsite-auth.mjs) writes plain-named cookies into shipsite_sessions;
  // the site's own handlers keep those sessions valid when the bridge is unbound.
  const readPlain = (name) => (req.headers.get('Cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${name}=`))?.slice(name.length + 1);
  const plainCookie = (name, value, age, httpOnly) => `${name}=${value}; Path=/; Secure;${httpOnly ? ' HttpOnly;' : ''} SameSite=Lax; Max-Age=${age}`;
  const sha256Hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const bridgeSession = async (token) => {
    if (!token || !/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null;
    return db.prepare('SELECT user_sub, user_email, user_name, user_picture FROM shipsite_sessions WHERE token_hash=? AND expires_at > ?')
      .bind(await sha256Hex(token), new Date().toISOString()).first();
  };
  const bridgePlan = (userSub) => db.prepare('SELECT p.tier, p.status FROM plans p JOIN users u ON u.id = p.user_id WHERE u.google_sub = ? AND p.status = \'active\' AND p.period_end > ?')
    .bind(userSub, now).first()
    .then((row) => ({ plan: row ? row.tier : 'free', subscription: Boolean(row) }))
    .catch(() => ({ plan: 'free', subscription: false }));

  if (path === '/api/auth/logout') {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const bridgeToken = readPlain('shipsite_session');
    if (bridgeToken && /^[A-Za-z0-9_-]{16,128}$/.test(bridgeToken)) {
      try { await db.prepare('DELETE FROM shipsite_sessions WHERE token_hash=?').bind(await sha256Hex(bridgeToken)).run(); } catch {}
    }
    if (session) await db.prepare('DELETE FROM sessions WHERE token_hash=? AND kind=?').bind(await digest(session), 'session').run();
    headers.append('Set-Cookie', secureCookie('session', '', 0));
    headers.append('Set-Cookie', plainCookie('shipsite_session', '', 0, true));
    headers.append('Set-Cookie', plainCookie('shipsite_session_hint', '', 0, false));
    headers.append('Set-Cookie', hintCookie(0));
    // A browser navigation (form post / link) lands back on the home page; a fetch keeps the JSON answer.
    const navigation = (req.headers.get('Accept') || '').includes('text/html') && req.headers.get('X-Requested-With') !== 'fetch';
    return navigation ? go('/', 303) : json({ ok: true });
  }
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);

  if (path === '/api/auth/config') return json({ sign_in_ready: ready, googleEnabled: ready, provider: 'google', previewEntry: ready && env.SHIPSITE_ENVIRONMENT === 'preview' });

  if (path === '/api/auth/me') {
    // Bridge sessions first (shipsite_sessions, written by lib/shipsite-auth.mjs), then the legacy direct flow.
    const bridgeToken = readPlain('shipsite_session');
    if (bridgeToken && /^[A-Za-z0-9_-]{16,128}$/.test(bridgeToken)) {
      try {
        const s = await bridgeSession(bridgeToken);
        if (s) return json({ signedIn: true, user: { email: s.user_email, name: s.user_name || null, picture: s.user_picture || null }, ...(await bridgePlan(s.user_sub)) });
      } catch {}
    }
    const user = session
      ? await db.prepare(`SELECT u.email,u.name,u.picture FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.kind='session' AND s.expires_at>?`).bind(await digest(session), now).first()
      : null;
    if (!user) return json({ signedIn: false }, 401);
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
    await db.prepare('INSERT INTO sessions(token_hash,user_id,kind,expires_at) VALUES(?,?,?,?)').bind(await digest(token), user.id, 'session', now + sessionAge).run();
    headers.append('Set-Cookie', secureCookie('session', token, sessionAge));
    headers.append('Set-Cookie', hintCookie(sessionAge));
    return go(flow.return_to);
  } catch { return fail(); }
}
