// Getting and keeping the long-lived access tokens. Secrets (app secrets, the short-lived tokens pasted in for setup) come from
// the Worker's secrets; what we derive from them (page token, Threads token) is kept in the database.
import type { Env } from '../types.ts';
import { getToken, saveToken } from './store.ts';

export const GRAPH = 'https://graph.facebook.com/v23.0';
export const THREADS = 'https://graph.threads.net';

/** An error from a network's API. The message never contains a token. */
export class ApiError extends Error {}

/** Waits (in ms) before each retry of a call that Meta refused because of its rate limit. Tests set it to zero. */
export const retry = { delays: [15_000, 45_000, 90_000] };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Meta's own "too many calls" answer: the request was refused, nothing was created, so trying again later cannot post twice.
 * Anything else (timeouts, server errors, other refusals) is never retried: it might have gone through.
 */
function isRateLimit(url: string, body: any): boolean {
  if (!/^https:\/\/graph\.(facebook|threads)\./.test(url)) return false;
  const e = body?.error;
  if (!e || typeof e !== 'object') return false;
  return [4, 17, 32, 613, 80002, 80006, 80007].includes(e.code) || /request limit reached|too many calls|rate limit/i.test(String(e.message ?? ''));
}

export async function api(url: string, init?: RequestInit): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    const text = await res.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok || body?.error) {
      if (attempt < retry.delays.length && isRateLimit(url, body)) { await wait(retry.delays[attempt]); continue; }
      const e = body?.error;
      const msg = typeof e === 'string' ? e : e?.message ?? e?.error_user_msg ?? text.slice(0, 300);
      throw new ApiError(`${res.status} ${String(msg).slice(0, 400)}${attempt ? ` (after ${attempt} retries)` : ''}`);
    }
    return body;
  }
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
const inSeconds = (now: Date, s: number) => new Date(now.getTime() + s * 1000).toISOString();

export interface SetupResult { facebook?: unknown; threads?: unknown; errors: string[] }

/** Exchanges the short-lived tokens pasted into the Worker's secrets for long-lived ones and finds the page, Instagram and Threads ids. */
export async function setupTokens(env: Env, now: Date): Promise<SetupResult> {
  const db = env.DB!;
  const out: SetupResult = { errors: [] };

  if (env.META_APP_ID && env.META_APP_SECRET && env.FB_USER_TOKEN) {
    try {
      const long = await api(`${GRAPH}/oauth/access_token?${qs({ grant_type: 'fb_exchange_token', client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, fb_exchange_token: env.FB_USER_TOKEN })}`);
      const accounts = await api(`${GRAPH}/me/accounts?${qs({ fields: 'id,name,access_token,instagram_business_account', access_token: long.access_token })}`);
      const pages: any[] = accounts.data ?? [];
      const page = env.FB_PAGE_ID ? pages.find((p) => p.id === env.FB_PAGE_ID) : pages.length === 1 ? pages[0] : undefined;
      if (!page) throw new ApiError(pages.length ? `Several pages found, set FB_PAGE_ID to one of: ${pages.map((p) => `${p.name} (${p.id})`).join(', ')}` : 'No page found for this token. Was the page selected when the token was created?');
      let expires: string | number = 'unknown';
      try {
        const dbg = await api(`${GRAPH}/debug_token?${qs({ input_token: page.access_token, access_token: `${env.META_APP_ID}|${env.META_APP_SECRET}` })}`);
        expires = dbg.data?.expires_at ? new Date(dbg.data.expires_at * 1000).toISOString() : 'never';
      } catch { /* informational only */ }
      await saveToken(db, 'facebook_page', page.access_token, expires === 'unknown' || expires === 'never' ? null : String(expires), now);
      await saveToken(db, 'facebook_page_id', page.id, null, now);
      if (page.instagram_business_account?.id) await saveToken(db, 'instagram_id', page.instagram_business_account.id, null, now);
      out.facebook = { page: page.name, pageId: page.id, instagramId: page.instagram_business_account?.id ?? null, pageTokenExpires: expires };
      if (!page.instagram_business_account?.id) out.errors.push('Instagram: no Instagram professional account is linked to this page.');
    } catch (e) { out.errors.push(`Facebook/Instagram: ${(e as Error).message}`); }
  }

  if (env.THREADS_APP_SECRET && env.THREADS_TOKEN) {
    try {
      let token = env.THREADS_TOKEN;
      let expiresIn: number | null = null;
      try {
        const long = await api(`${THREADS}/access_token?${qs({ grant_type: 'th_exchange_token', client_secret: env.THREADS_APP_SECRET, access_token: token })}`);
        token = long.access_token; expiresIn = long.expires_in ?? null;
      } catch (e) { out.errors.push(`Threads: could not exchange for a long-lived token (${(e as Error).message}); using the token as it is. It will need refreshing within 60 days.`); }
      const me = await api(`${THREADS}/v1.0/me?${qs({ fields: 'id,username', access_token: token })}`);
      await saveToken(db, 'threads', token, expiresIn ? inSeconds(now, expiresIn) : inSeconds(now, 60 * 86400), now);
      await saveToken(db, 'threads_id', me.id, null, now);
      out.threads = { user: me.username, userId: me.id, expiresInDays: expiresIn ? Math.round(expiresIn / 86400) : 'unknown, assuming 60' };
    } catch (e) { out.errors.push(`Threads: ${(e as Error).message}`); }
  }
  return out;
}

/** Threads tokens last 60 days; renew when fewer than 20 are left. Facebook page tokens do not expire. */
export async function refreshThreads(env: Env, now: Date): Promise<string | null> {
  const db = env.DB!;
  const t = await getToken(db, 'threads');
  if (!t?.expiresAt) return null;
  if (new Date(t.expiresAt).getTime() - now.getTime() > 20 * 86400 * 1000) return null;
  try {
    const r = await api(`${THREADS}/refresh_access_token?${qs({ grant_type: 'th_refresh_token', access_token: t.value })}`);
    await saveToken(db, 'threads', r.access_token, inSeconds(now, r.expires_in ?? 60 * 86400), now);
    return 'Threads token renewed';
  } catch (e) { return `Threads token renewal failed: ${(e as Error).message}`; }
}

// ---- X (OAuth 2.0 with PKCE; apps made after 1 Dec 2026 cannot use OAuth 1.0a) ----
export const X_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const X_SCOPES = 'tweet.read tweet.write users.read media.write offline.access';
const redirectUri = (env: Env) => env.X_REDIRECT_URI ?? 'https://nordicchess.fi';
const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function xBasic(env: Env): string {
  if (!env.X_CLIENT_ID || !env.X_CLIENT_SECRET) throw new ApiError('X_CLIENT_ID and X_CLIENT_SECRET are not set');
  return `Basic ${btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`)}`;
}

/** Step 1 of connecting X: returns the link the festival's X account must open and approve. Keeps the PKCE verifier for step 2. */
export async function xAuthorize(env: Env, now: Date): Promise<{ url: string }> {
  if (!env.X_CLIENT_ID) throw new ApiError('X_CLIENT_ID is not set');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  await saveToken(env.DB!, 'x_pkce', verifier, inSeconds(now, 900), now);
  const url = `https://x.com/i/oauth2/authorize?${qs({ response_type: 'code', client_id: env.X_CLIENT_ID, redirect_uri: redirectUri(env), scope: X_SCOPES, state: 'ncf', code_challenge: challenge, code_challenge_method: 'S256' })}`;
  return { url };
}

async function xStore(env: Env, r: any, now: Date): Promise<void> {
  if (!r.access_token) throw new ApiError('X gave no access token');
  await saveToken(env.DB!, 'x_access', r.access_token, inSeconds(now, r.expires_in ?? 7200), now);
  if (r.refresh_token) await saveToken(env.DB!, 'x_refresh', r.refresh_token, null, now); // X rotates it on every refresh
}

/** Step 2: exchanges the code (from the address bar after approving) for tokens. */
export async function xConnect(env: Env, code: string, now: Date): Promise<{ connected: true; scopes: string }> {
  const v = await getToken(env.DB!, 'x_pkce');
  if (!v || (v.expiresAt && new Date(v.expiresAt) < now)) throw new ApiError('No pending approval (or it timed out): start again from /api/social/x/authorize');
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(env), code_verifier: v.value, client_id: env.X_CLIENT_ID ?? '' });
  const r = await api(X_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: xBasic(env) }, body: body.toString() });
  await xStore(env, r, now);
  return { connected: true, scopes: String(r.scope ?? '') };
}

/** A valid access token for X; renews it (and stores the new refresh token) when fewer than 5 minutes are left. */
export async function xAccessToken(env: Env, now: Date): Promise<string> {
  const db = env.DB!;
  const access = await getToken(db, 'x_access');
  if (access && access.expiresAt && new Date(access.expiresAt).getTime() - now.getTime() > 300_000) return access.value;
  const refresh = await getToken(db, 'x_refresh');
  if (!refresh) throw new ApiError('X is not connected: run /api/social/x/authorize');
  const r = await api(X_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: xBasic(env) }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh.value, client_id: env.X_CLIENT_ID ?? '' }).toString() });
  await xStore(env, r, now);
  return r.access_token;
}
