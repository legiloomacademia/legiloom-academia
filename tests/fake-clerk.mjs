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
  const invites = [], revoked = []; let refuse = null;   // what POST /v1/invitations was sent, the IDs revoked, and the answer to give instead
  let lose = null;   // { listed }: Clerk creates the invitation and sends the email, but its answer never arrives; listed: it shows in the list
  const open = [];   // { id, email_address, status: 'pending' }, newest first, as GET /v1/invitations gives them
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
    if (url.startsWith('https://api.clerk.com/v1/invitations?')) {
      if ((opts.headers || {}).authorization !== 'Bearer sk_test_only') return new Response('{}', { status: 401 });
      const q = new URL(url).searchParams;
      return new Response(JSON.stringify(open.filter(i => i.status === q.get('status') && i.email_address === q.get('email_address'))), { status: 200 });
    }
    const inv = url.match(/^https:\/\/api\.clerk\.com\/v1\/invitations(?:\/([^/?]+)\/revoke)?$/);
    if (inv && opts.method === 'POST') {
      if ((opts.headers || {}).authorization !== 'Bearer sk_test_only') return new Response('{}', { status: 401 });
      if (refuse) return new Response('{"errors":[{"message":"secret detail"}]}', refuse);
      if (inv[1]) { revoked.push(inv[1]); const i = open.findIndex(x => x.id === inv[1]); if (i >= 0) open.splice(i, 1); return new Response('{}', { status: 200 }); }
      invites.push(JSON.parse(opts.body)); const made = { id: 'inv_' + invites.length, email_address: invites[invites.length - 1].email_address, status: 'pending' };
      if (!lose || lose.listed) open.unshift(made);
      if (lose) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      return new Response(JSON.stringify(made), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }
  return { sign, addUser, fetch, calls, users, invites, revoked, open, refuseInvites: r => { refuse = r; }, loseAnswers: v => { lose = v; }, setDown: v => { down = v; }, pair };
}


// A fake clerk-js for page specs, served in place of Clerk's two scripts. The page is told it runs with Clerk (pk_test) while
// the local server stays in demo mode: the fake's session token is 'demo:<email>', which the demo server accepts.
// Its sign-in window has a backdrop (.cl-modalBackdrop, as Clerk's has) and two ways out:
//   [data-fake="done"] signs in and reloads the page, as Google and the emailed-code step do; [data-fake="cancel"] closes it.
// live: acts as live clerk-js (Clerk's production keys) does. Done reports "no user", fires clerk:beforeunload and sets location.href
// to forceRedirectUrl, adding nothing to it: a same-URL hash address loads no page, and the user is then never reported (clerk-js
// setActive skips that step once it thinks the page is leaving). The window stays up. Next removes the backdrop and adds it back,
// as a step change could. [data-fake="google"] is a Google return: a full page load of forceRedirectUrl from another address.
// [data-fake="next"] is Continue after typing an email, as @clerk/ui 1.x does it: an email with a Clerk account (browserClerk's
// known) goes on to sign in; any other moves to sign-up with the email kept (data-step="sign-up") when the page opened the window
// withSignUp, and otherwise stops at "Couldn't find your account" (data-step="not-found").
// An invitation: as Clerk's windows do, it reads __clerk_ticket ('tkt_<email>' here) from the page's query string when it opens and sends it
// with client.signUp.create or client.signIn.create. Sign-up then shows "Fill in missing fields", with no email on it (data-ticket on the window).
// browserClerk's ticket option is Clerk's answer: 'revoked' (refused; the window then shows an empty sign-up form with the error), 'down' (no answer),
// or a sign-in status other than complete. A ticket that signed someone in is refused the next time ('accepted'). log.tickets counts the sends.
// signOut({ redirectUrl }) to this same page makes clerk-js think it is leaving: every window it opens afterwards is empty. A callback does not.
// The signed-in state lives where Clerk keeps it: the __client_uat cookie (a timestamp, '0' signed out), plus the email (test only).
export const CLERK_HOST = 'test-app.clerk.accounts.dev';
const FAKE_JS = `(() => {
  const uat = () => (document.cookie.match(/(?:^|; )__client_uat=([^;]*)/) || [])[1] || '';
  const email = () => localStorage.getItem('fake_clerk_email') || '';
  const who = () => uat() && uat() !== '0' && email() ? { id: 'user_fake', firstName: email().split('@')[0], primaryEmailAddress: { emailAddress: email() } } : null;
  const live = window.__fakeClerkLive, back = props => new URL((props && props.forceRedirectUrl) || location.href, location.href).href;
  const subs = [], log = window.__fakeClerk = { tokens: [], opened: [], signOuts: [], profile: 0 };
  let stuck = false;
  const ticket = async (p, answer) => {
    sessionStorage.setItem('fake_tickets', String(Number(sessionStorage.getItem('fake_tickets') || 0) + 1));
    await new Promise(r => setTimeout(r, window.__fakeClerkTicketMs || 50));
    if (window.__fakeClerkTicket === 'down') throw new Error('Failed to fetch');
    const no = window.__fakeClerkTicket === 'revoked' ? ['revoked_invitation', 'The invitation was revoked'] : localStorage.getItem('fake_used_' + p.ticket) ? ['invitation_already_accepted', 'invitation already accepted, try signing in instead'] : null;
    if (no) throw Object.assign(new Error(no[1]), { status: 422, errors: [{ code: no[0], message: no[1] }] });
    return answer();
  };
  const emit = () => subs.forEach(f => f({ user: C.user }));
  const session = () => C.user ? { getToken: async o => { log.tokens.push(o || null); return 'demo:' + email(); } } : null;
  const C = window.Clerk = {
    user: null, session: null,
    client: {
      get signedInSessions() { return who() ? [{ id: 'sess_fake' }] : []; },
      signUp: { create: p => ticket(p, () => ({ status: 'missing_requirements', emailAddress: p.ticket.slice(4) })) },
      signIn: { create: p => ticket(p, () => {
        const s = window.__fakeClerkTicket || 'complete', email = p.ticket.slice(4);
        if (s === 'complete') { localStorage.setItem('fake_used_' + p.ticket, '1'); localStorage.setItem('fake_clerk_email', email); document.cookie = '__client_uat=' + Math.floor(Date.now() / 1000) + '; path=/'; }
        return { status: s, identifier: email, createdSessionId: s === 'complete' ? 'sess_fake' : null };
      }) },
    },
    async setActive(o) { log.setActive = (log.setActive || 0) + 1; if (o && o.session && who()) { C.user = who(); C.session = session(); emit(); } },
    // noLoad: a window that will not close, holding the page as Clerk's does (scroll lock, inert marks): the page must clear it.
    closeSignIn() { log.closed = (log.closed || 0) + 1; if (!window.__fakeClerkNoLoad) document.querySelectorAll('.cl-modalBackdrop').forEach(e => e.remove()); },
    closeSignUp() { C.closeSignIn(); },
    async load(opts) { log.loadOpts = opts; C.user = who(); C.session = session(); C.loaded = true; },
    addListener(f) { subs.push(f); return () => subs.splice(subs.indexOf(f), 1); },
    open(kind, props) {
      log.opened.push({ kind, props, flag: localStorage.getItem('lg_auth'), pending: sessionStorage.getItem('lg_pending') });
      emit();   // Clerk reports its state while the window works (no user yet)
      const d = document.createElement('div'); d.className = 'cl-modalBackdrop'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Fake Clerk ' + kind);
      d.innerHTML = '<input data-fake="email"><button data-fake="next">Next</button><button data-fake="done">Continue</button><button data-fake="google">Google</button><button data-fake="cancel">Close</button>';
      document.body.appendChild(d);
      if (stuck) { d.innerHTML = ''; return; }
      const i = d.querySelector('[data-fake="email"]'); i.value = (props && props.initialValues && props.initialValues.emailAddress) || '';
      const t = new URL(location.href).searchParams.get('__clerk_ticket') || '';
      if (t) C.client[kind === 'sign-up' ? 'signUp' : 'signIn'].create({ strategy: 'ticket', ticket: t }).then(() => {
        d.dataset.ticket = t; i.value = t.slice(4); i.readOnly = true; i.hidden = true;
        if (kind === 'sign-in') d.querySelector('[data-fake="done"]').click();
      }, e => { d.dataset.error = e.message; });
      if (window.__fakeClerkNoLoad) { document.body.style.overflow = 'hidden'; const app = document.getElementById('app'); app.setAttribute('inert', ''); app.setAttribute('data-floating-ui-inert', ''); }
      d.querySelector('[data-fake="next"]').onclick = () => {
        const e = d.querySelector('[data-fake="email"]').value.trim().toLowerCase(), known = (window.__fakeClerkKnown || []).includes(e);
        d.dataset.step = kind === 'sign-up' || known ? kind : props && props.withSignUp ? 'sign-up' : 'not-found';
        log.steps = (log.steps || []).concat([{ step: d.dataset.step, email: e }]);
        if (live) { d.remove(); setTimeout(() => document.body.appendChild(d), 50); }   // the backdrop goes and comes back between steps
      };
      const signedIn = () => {
        localStorage.setItem('fake_clerk_email', d.querySelector('[data-fake="email"]').value || 'clerk.student@gmail.com');
        document.cookie = '__client_uat=' + Math.floor(Date.now() / 1000) + '; path=/';
      };
      d.querySelector('[data-fake="google"]').onclick = () => { signedIn(); location.href = '/__fake_oauth?to=' + encodeURIComponent(back(props)); };
      d.querySelector('[data-fake="cancel"]').onclick = () => d.remove();
      d.querySelector('[data-fake="done"]').onclick = () => {
        signedIn();
        const ms = window.__fakeClerkInPage;
        if (live) {
          if (ms != null) { C.user = who(); C.session = session(); emit(); setTimeout(() => { location.href = back(props); }, ms); return; }   // the user shows first, window still up
          C.user = null; C.session = null; emit();
          window.dispatchEvent(new CustomEvent('clerk:beforeunload'));
          if (!window.__fakeClerkNoLoad) location.href = back(props);
          return;
        }
        if (ms == null) { location.reload(); return; }   // the redirect back to forceRedirectUrl: a full page load
        // As clerk-js does on a staging instance: the user shows in this page first, then it goes to forceRedirectUrl with __clerk_db_jwt.
        C.user = who(); C.session = session(); d.remove(); emit();
        setTimeout(() => { const u = new URL((props && props.forceRedirectUrl) || location.href); u.searchParams.set('__clerk_db_jwt', 'dvb_fake'); location.href = u.href; }, ms);
      };
    },
    openSignIn(p) { C.open('sign-in', p); }, openSignUp(p) { C.open('sign-up', p); },
    openUserProfile(p) {   // Clerk's account window, with the options the page passed
      log.profile++; log.profileProps = p || null;
      const d = document.createElement('div'); d.className = 'cl-modalBackdrop'; d.dataset.fake = 'profile'; document.body.appendChild(d);
    },
    async signOut(o) { log.signOuts.push(o || null); if (o && o.redirectUrl) stuck = true; document.cookie = '__client_uat=0; path=/'; localStorage.removeItem('fake_clerk_email'); C.user = null; C.session = null; emit(); }
  };
})();`;

/** Serves the fake clerk-js to every page of the context and tells the page it runs with Clerk.
 * broken: Clerk's script fails to load (until you call the returned fix()). known: emails with a Clerk account.
 * inPage: ms. Finishing sign-in shows the user in the page first and goes to forceRedirectUrl that much later, as clerk-js does.
 * live: as live clerk-js (above). noLoad: with live, the redirect never happens, as if the browser kept the page.
 * ticket: Clerk's answer to an invitation's ticket (above). ticketMs: how long that answer takes.
 * Returns { seen, fix }: seen lists Clerk requests. */
export async function browserClerk(context, { broken = false, known = [], inPage = null, live = false, noLoad = false, ticket = '', ticketMs = 0 } = {}) {
  const seen = []; let down = broken;
  await context.addInitScript(([k, ms, lv, nl, tk, tms]) => { window.__fakeClerkTicket = tk; window.__fakeClerkTicketMs = tms; window.__fakeClerkKnown = k; window.__fakeClerkInPage = ms; window.__fakeClerkLive = lv; window.__fakeClerkNoLoad = nl; }, [known, inPage, live, noLoad, ticket, ticketMs]);   // emails that already have a Clerk account
  // Google's return: Clerk's servers send the browser back to forceRedirectUrl from their own address, so it is always a full load.
  await context.route('**/__fake_oauth?*', r => r.fulfill({ contentType: 'text/html', body: '<script>location.replace(new URL(location.href).searchParams.get("to"))</script>' }));
  await context.route('**/api/session', async r => { const res = await r.fetch(); r.fulfill({ response: res, json: { ...(await res.json()), accounts: 'clerk', clerkKey: PK_TEST } }); });
  await context.route(u => u.host === CLERK_HOST, r => {
    seen.push(r.request().url());
    if (down) return r.abort();
    if (/@clerk\/ui@1\//.test(r.request().url())) return r.fulfill({ contentType: 'text/javascript', body: 'window.__internal_ClerkUICtor = function () {};' });
    if (/@clerk\/clerk-js@6\//.test(r.request().url())) return r.fulfill({ contentType: 'text/javascript', body: FAKE_JS });
    return r.fulfill({ status: 404, body: '' });
  });
  return { seen, fix: () => { down = false; } };
}
