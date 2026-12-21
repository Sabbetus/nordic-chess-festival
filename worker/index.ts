import { purgeStalePending, handleAdmin, handleSocial, handleFideLookup, handleHealth, handleRegister, handleStripeWebhook, handleSubscribe, json } from './handlers.ts';
import type { Env } from './types.ts';
import { runDaily } from './social/run.ts';
import { scan as redditScan } from './social/reddit.ts';
import { finnishRedirect, isEnglishPage } from './lang.ts';

/** Fires at 07:00 and 08:00 UTC: one of them is 10:00 in Finland whatever the season. */
export const SOCIAL_CRON = '0 7,8 * * *';
/** Every 6 hours: look for Reddit threads worth answering (07:20, 13:20, 19:20 and 01:20 Finnish winter time). */
export const REDDIT_CRON = '20 5,11,17,23 * * *';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/health') return handleHealth(env);
    if (pathname.startsWith('/api/fide/')) return handleFideLookup(request, env);
    if (pathname === '/api/register') return handleRegister(request, env);
    if (pathname === '/api/subscribe') return handleSubscribe(request, env);
    if (pathname === '/api/stripe/webhook') return handleStripeWebhook(request, env);
    if (pathname.startsWith('/api/admin/')) return handleAdmin(request, env);
    if (pathname === '/api/social' || pathname.startsWith('/api/social/')) return handleSocial(request, env);
    if (pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    // Everything else is the static site (the Worker runs first for English pages only, see wrangler.jsonc).
    const redirect = finnishRedirect(request);
    if (redirect) return new Response(null, { status: 302, headers: { location: redirect, vary: 'Accept-Language, Cookie', 'cache-control': 'private, no-store' } });
    if (!env.ASSETS) return new Response('Not found', { status: 404 });
    const res = await env.ASSETS.fetch(request);
    if (!isEnglishPage(request)) return res;
    // The English page is the answer only for visitors without a Finnish preference: caches must not mix them up.
    const out = new Response(res.body, res);
    out.headers.append('vary', 'Accept-Language, Cookie');
    return out;
  },
  async scheduled(event: { cron?: string }, env: Env): Promise<void> {
    // The social media job has its own schedule (wrangler.jsonc); every other schedule is the daily clean-up.
    if (event?.cron === SOCIAL_CRON) {
      try {
        console.log('social', JSON.stringify(await runDaily(env, new Date())));
      } catch (e) {
        // For example the social tables do not exist yet (migrations/0002_social.sql has not been applied).
        console.error('social job failed:', (e as Error).message);
      }
      return;
    }
    if (event?.cron === REDDIT_CRON) {
      try {
        console.log('reddit', JSON.stringify(await redditScan(env, new Date())));
      } catch (e) {
        console.error('reddit scan failed:', (e as Error).message);
      }
      return;
    }
    await purgeStalePending(env);
  },
};
