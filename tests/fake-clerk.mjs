// A fake Clerk for specs: its own RSA key, a JWKS address and a Backend API with users you add. Nothing here calls Clerk.
const b64u = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
export const STAGING = 'https://legiloom-staging.pages.dev';
export const PK_TEST = 'pk_test_' + Buffer.from('test-app.clerk.accounts.dev$').toString('base64');
export const PK_LIVE = 'pk_live_' + Buffer.from('clerk.academia.legiloom.org$').toString('base64');
export const CLERK_ENV = { SITE_URL: STAGING, CLERK_PUBLISHABLE_KEY: PK_TEST, CLERK_SECRET_KEY: 'sk_test_only' };
const ISS = 'https://test-app.clerk.accounts.dev';

// One key pair for the whole file, as one Clerk instance has: the server caches an instance's keys per worker.
let PAIR;
export async function fakeClerk() {
  const pair = PAIR || (PAIR = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']));
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const users = {}; const calls = { jwks: 0, user: 0, del: 0 }; let down = false;
  const t = () => Math.floor(Date.now() / 1000);
  async function sign(claims = {}, header = {}) {
    const h = b64u({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header });
    const p = b64u({ iss: ISS, sub: 'user_1', sid: 'sess_1', azp: STAGING, iat: t() - 5, nbf: t() - 5, exp: t() + 60, v: 2, ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(h + '.' + p));
    return h + '.' + p + '.' + Buffer.from(sig).toString('base64url');
  }
  // emails: [[address, verified, strategy]]; the first is primary
  function addUser(id, emails, name = 'Priya Nair') {
    const [first, ...last] = name.split(' ');
    users[id] = { id, first_name: first, last_name: last.join(' '), primary_email_address_id: 'e0',
      email_addresses: emails.map(([email_address, ok, strategy], i) => ({ id: 'e' + i, email_address, verification: { status: ok ? 'verified' : 'unverified', strategy: strategy || 'email_code' } })) };
  }
  async function fetch(url, opts = {}) {
    if (down) throw new Error('offline');
    url = String(url);
    if (url === ISS + '/.well-known/jwks.json') { calls.jwks++; return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }); }
    const m = url.match(/^https:\/\/api\.clerk\.com\/v1\/users\/([^/?]+)$/);
    if (m) {
      if ((opts.headers || {}).authorization !== 'Bearer sk_test_only') return new Response('{}', { status: 401 });
      if ((opts.method || 'GET') === 'DELETE') { calls.del++; const had = !!users[m[1]]; delete users[m[1]]; return new Response('{}', { status: had ? 200 : 404 }); }
      calls.user++; return users[m[1]] ? new Response(JSON.stringify(users[m[1]]), { status: 200 }) : new Response('{}', { status: 404 });
    }
    return new Response('{}', { status: 404 });
  }
  return { sign, addUser, fetch, calls, users, setDown: v => { down = v; }, pair };
}

