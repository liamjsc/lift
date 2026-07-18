import { betterAuth } from 'better-auth';
import { bearer, deviceAuthorization, jwt, mcp } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { env } from '$env/dynamic/private';
import { db } from './db';
import {
	account,
	deviceCode,
	jwks,
	oauthAccessToken,
	oauthApplication,
	oauthConsent,
	session,
	user,
	verification
} from './db/schema';

/**
 * Better Auth (Phase 4b) — Discord OAuth, self-hosted on Neon via the Drizzle adapter.
 *
 * Key choices:
 *  - Adopts the EXISTING `user` table (id is a uuid). `generateId: false` lets Postgres
 *    generate ids via the columns' `defaultRandom()`, so auth users + the `account`/`session`/
 *    `verification` rows all stay uuid — matching the workout tables' FKs to `user.id`.
 *  - Discord email is verified, so we trust it for account linking.
 *  - Google is a ~5-line add here later; all workout data already FKs internal `user.id`.
 */
if (!db) throw new Error('DATABASE_URL not configured — auth requires a database');

const escapeHtml = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
	);

/**
 * First-time consent screen for an OAuth client (e.g. a Claude connector). Rendered by the OIDC
 * provider when a not-yet-approved client reaches `/authorize`; approval is remembered per client
 * afterward. Posts `{ accept, consent_code }` to the consent endpoint and follows the returned
 * `redirectURI` (which carries the auth code back to the client). Client-supplied strings are
 * HTML-escaped (a DCR client controls its own name).
 */
function consentHTML(props: { scopes: string[]; clientName: string; code: string }): string {
	const name = escapeHtml(props.clientName || 'An application');
	const scopes = props.scopes.map((s) => `<li>${escapeHtml(s)}</li>`).join('');
	const code = escapeHtml(props.code);
	return `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Authorize · lift</title>
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#1a1a1a;color:#e8e6e1;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:1.5rem}
.card{width:100%;max-width:380px;background:#232323;border:1px solid #333;border-radius:14px;padding:1.75rem}
h1{font-size:1.15rem;margin:0 0 .35rem}p{color:#a8a5a0;font-size:.9rem;line-height:1.4;margin:.35rem 0}
ul{margin:.6rem 0;padding-left:1.1rem;color:#e8e6e1;font-size:.9rem}
.row{display:flex;gap:.6rem;margin-top:1.4rem}
button{flex:1;padding:.7rem;border-radius:9px;border:0;font-size:.95rem;font-weight:600;cursor:pointer}
.ok{background:#e8632a;color:#fff}.no{background:#2f2f2f;color:#e8e6e1}
.err{color:#e8632a;font-size:.85rem;min-height:1.1rem;margin-top:.6rem}
</style></head><body><div class="card">
<h1>Authorize ${name}</h1>
<p><strong>${name}</strong> wants to access your lift account and act on your behalf:</p>
<ul>${scopes}</ul>
<p>You can revoke this later.</p>
<div class="row"><button class="no" id="no">Deny</button><button class="ok" id="ok">Approve</button></div>
<div class="err" id="err"></div>
</div><script>
const code=${JSON.stringify(code)};
async function decide(accept){
  document.getElementById('err').textContent='';
  try{
    const r=await fetch('/api/auth/oauth2/consent',{method:'POST',headers:{'content-type':'application/json'},
      credentials:'same-origin',body:JSON.stringify({accept,consent_code:code})});
    const d=await r.json();
    if(d&&d.redirectURI){location.href=d.redirectURI;return}
    document.getElementById('err').textContent=(d&&d.error_description)||'Something went wrong.';
  }catch(e){document.getElementById('err').textContent='Network error.'}
}
document.getElementById('ok').onclick=()=>decide(true);
document.getElementById('no').onclick=()=>decide(false);
</script></body></html>`;
}

export const auth = betterAuth({
	// Multi-origin (2026-07-18): lift answers on BOTH lift-cyan.vercel.app (canonical for MCP
	// connectors + device pairing) and lift.weathertop.dev. Better Auth derives its route gate
	// (isAuthPath) AND the OAuth redirect_uri from baseURL — so a SINGLE pinned origin makes every
	// /api/auth/* route 404 on the OTHER domain, and even past that the redirect_uri + state cookie
	// would land on a different origin than the callback, breaking Discord login. A DYNAMIC baseURL
	// resolves per request to the requesting origin when it's allow-listed, keeping each login
	// flow's state cookie + callback on ONE origin. Requests to lift-cyan resolve to lift-cyan
	// exactly as before (connectors unaffected); allowedHosts are auto-added to trustedOrigins for
	// CSRF, so no separate trustedOrigins list is needed. The env.BETTER_AUTH_URL literals below
	// (device verificationUri, MCP resource) stay pinned to lift-cyan so connector/pairing URLs
	// don't churn. See brain-roadmap weathertop-dns migration plan.
	baseURL: {
		allowedHosts: ['lift-cyan.vercel.app', 'lift.weathertop.dev'],
		fallback: env.BETTER_AUTH_URL
	},
	secret: env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, {
		provider: 'pg',
		schema: {
			user,
			session,
			account,
			verification,
			deviceCode,
			jwks,
			oauthApplication,
			oauthAccessToken,
			oauthConsent
		}
	}),
	socialProviders: {
		discord: {
			clientId: env.DISCORD_CLIENT_ID ?? '',
			clientSecret: env.DISCORD_CLIENT_SECRET ?? ''
		}
	},
	account: {
		accountLinking: { enabled: true, trustedProviders: ['discord'] }
	},
	advanced: {
		// Our uuid columns use defaultRandom(); let the DB mint ids instead of Better Auth.
		database: { generateId: false }
	},
	// Phase 4c agent pairing: `deviceAuthorization` implements the RFC 8628 device grant
	// (CLI → browser approval → CLI polls for a session token). `bearer` lets that token
	// authenticate API calls. `sveltekitCookies` MUST stay last.
	plugins: [
		deviceAuthorization({
			// 1h (was 15m): pairing is often kicked off by an agent whose user approves the link
			// minutes-to-an-hour later; approval still requires a signed-in session, so a longer
			// window is low-risk.
			expiresIn: '1h',
			interval: '5s',
			// CLI opens this (+ ?user_code=…) in the browser to approve.
			verificationUri: `${env.BETTER_AUTH_URL}/device`
		}),
		bearer(),
		// The OIDC provider (below, via mcp) signs tokens with the `jwt` plugin's key pair
		// (stored in the `jwks` table) and serves the JWKS endpoint.
		jwt(),
		// MCP server (2026-07-01): turns Better Auth into an OAuth 2.1 provider so ANY Claude
		// client (claude.ai connector or Claude Code) can add lift and act for its user. Built
		// on the OIDC provider — Dynamic Client Registration (claude.ai registers itself),
		// auth-code + PKCE, opaque access tokens in `oauth_access_token`. `loginPage` is the
		// existing Discord sign-in; `resource` is the MCP endpoint clients get a token for.
		// `getConsentHTML` renders a minimal first-time "authorize this client?" screen (consent
		// is remembered per client after the first approval).
		mcp({
			loginPage: '/login',
			resource: `${env.BETTER_AUTH_URL}/mcp`,
			oidcConfig: {
				loginPage: '/login',
				allowDynamicClientRegistration: true,
				scopes: ['openid', 'profile', 'lift.read', 'lift.write'],
				getConsentHTML: consentHTML
			}
		}),
		// sveltekitCookies MUST stay last.
		sveltekitCookies(getRequestEvent)
	]
});

export type Auth = typeof auth;
