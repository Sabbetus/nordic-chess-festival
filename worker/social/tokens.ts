// Getting and keeping the long-lived access tokens. Secrets (app secrets, the short-lived tokens pasted in for setup) come from
// the Worker's secrets; what we derive from them (page token, Threads token) is kept in the database.
import type { Env } from '../types.ts';
import { getToken, saveToken } from './store.ts';

export const GRAPH = 'https://graph.facebook.com/v23.0';
export const THREADS = 'https://graph.threads.net';

/** An error from a network's API. The message never contains a token. */
export class ApiError extends Error {}

export async function api(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok || body?.error) {
    const e = body?.error;
    const msg = typeof e === 'string' ? e : e?.message ?? e?.error_user_msg ?? text.slice(0, 300);
    throw new ApiError(`${res.status} ${String(msg).slice(0, 400)}`);
  }
  return body;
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
