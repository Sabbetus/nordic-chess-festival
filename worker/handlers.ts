import { helsinkiToday, quote, validateRegistration, type RegistrationInput } from '../src/lib/registration.ts';
import {
  applyRefund, attachSession, deleteRegistration, deleteStalePending, emailForSession, findDuplicate, insertRegistration, listRegistrations, markPaid, updateReview,
  type RegistrationRow,
} from './db.ts';
import { addSubscriber, newsletterConfigured, syncRegistrant } from './mailerlite.ts';
import { buildSessionParams, createCheckoutSession, safeEqual, verifyStripeSignature } from './stripe.ts';
import { isBlockedFederation } from '../src/data/federations.ts';
import { fideListInfo, lookupFide } from './fide.ts';
import type { Env } from './types.ts';
import { CHANNELS, log, setState } from './social/store.ts';
import type { Channel } from './social/store.ts';
import { ApiError, setupTokens, xAuthorize, xConnect } from './social/tokens.ts';
import { announce, loadGuests, retryChannel, runDaily, status as socialStatus } from './social/run.ts';
import { buildPost } from './social/text.ts';
import { SEARCHES, inbox as redditInbox, mark as redditMark, normalise, runActor, scan as redditScan } from './social/reddit.ts';
import { facebookStory, instagramStory } from './social/channels.ts';

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export async function handleHealth(env: Env): Promise<Response> {
  const list = await fideListInfo(env);
  return json({
    ok: true,
    // Registration needs the FIDE list: without it IDs cannot be checked.
    registration: Boolean(env.DB && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && list),
    turnstile: Boolean(env.TURNSTILE_SECRET),
    fideList: list?.updated ?? null,
    fideMonth: list?.month ?? null,
    fideNextUpdate: list?.nextUpdate ?? null,
  });
}

/** GET /api/fide/<id>: what the registration form shows (and fills in) once the player has typed a FIDE ID. */
export async function handleFideLookup(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const id = new URL(request.url).pathname.slice('/api/fide/'.length);
  if (!/^\d{3,10}$/.test(id)) return json({ error: 'bad_request' }, 400);
  return json(await lookupFide(env, id));
}

async function verifyTurnstile(token: string, secret: string, ip: string | null, base = 'https://challenges.cloudflare.com'): Promise<boolean> {
  try {
    const form = new URLSearchParams({ secret, response: token });
    if (ip) form.set('remoteip', ip);
    const res = await fetch(`${base}/turnstile/v0/siteverify`, { method: 'POST', body: form });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

/** Scheduled clean-up: unpaid registrations hold personal data for nothing, so drop them after two days. */
export async function purgeStalePending(env: Env, now: Date = new Date()): Promise<void> {
  if (!env.DB) return;
  await deleteStalePending(env.DB, new Date(now.getTime() - 48 * 3_600_000).toISOString());
}

/** POST /api/register: validate, price, store, and hand the player over to Stripe (or finish a free registration). */
export async function handleRegister(request: Request, env: Env, now: Date = new Date()): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!env.DB || !env.STRIPE_SECRET_KEY) return json({ error: 'unavailable' }, 503);

  // Only our own pages may submit registrations (browsers always send Origin on cross-site POSTs).
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403);

  const text = await request.text();
  if (text.length > 10_000) return json({ error: 'too_large' }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  // Honeypot: bots fill every field. Pretend it worked.
  if (body && typeof body === 'object' && typeof (body as { website?: unknown }).website === 'string' && (body as { website: string }).website.trim() !== '') {
    return json({ ok: true });
  }

  // Optional bot check: enforced as soon as the Turnstile secret is configured.
  if (env.TURNSTILE_SECRET) {
    const token = (body as { turnstile?: unknown } | null)?.turnstile;
    if (typeof token !== 'string' || !(await verifyTurnstile(token, env.TURNSTILE_SECRET, request.headers.get('cf-connecting-ip'), env.TURNSTILE_API_BASE))) {
      return json({ error: 'bot_check' }, 400);
    }
  }

  // A FIDE ID is required and has to be in our copy of FIDE's list. Everything FIDE knows (name, federation, title,
  // rating, birth year) comes from the list, never from the browser.
  const input = (body && typeof body === 'object' ? { ...(body as Record<string, unknown>) } : {}) as RegistrationInput;
  const fideId = typeof input.fideId === 'string' ? input.fideId.trim() : '';
  if (!/^\d{3,10}$/.test(fideId)) return json({ error: 'validation', errors: { fideId: fideId ? 'invalid' : 'required' } }, 422);
  const found = await lookupFide(env, fideId, now);
  if (found.status === 'unavailable') return json({ error: 'fide_unavailable' }, 503);
  if (found.status === 'not_found') return json({ error: 'fide_not_found', month: found.month, nextUpdate: found.nextUpdate }, 422);
  Object.assign(input, {
    fideId: found.fideId, name: found.name, federation: found.federation, title: found.title,
    // A rating of 0 means a FIDE ID without a standard rating: the unrated price applies.
    rating: found.rating > 0 ? String(found.rating) : '',
    birthYear: found.birthYear || input.birthYear,
  });
  const fideNote = `FIDE list ${found.month}${found.rating > 0 ? '' : ', unrated'}`;

  // Decision of the Finnish Chess Federation: no players representing Russia or Belarus, whichever way the federation was found.
  if (isBlockedFederation(typeof input.federation === 'string' ? input.federation.trim() : '')) return json({ error: 'federation_blocked' }, 403);

  const v = validateRegistration(input);
  if (!v.ok) return json({ error: 'validation', errors: v.errors }, 422);
  const reg = v.value;

  if (await findDuplicate(env.DB, { fideId: reg.fideId })) return json({ error: 'duplicate' }, 409);

  const paidOn = helsinkiToday(now);
  const q = quote(reg, paidOn);
  const id = crypto.randomUUID();
  const iso = now.toISOString();
  const row: RegistrationRow = {
    id, created_at: iso, name: reg.name, email: reg.email, phone: reg.phone, fide_id: reg.fideId, title: reg.title, rating: reg.rating,
    birth_year: reg.birthYear, federation: reg.federation, locale: reg.locale, band: q.fee.band.id, discount: q.fee.discount,
    bus: reg.bus ? 1 : 0, entry_cents: q.entryCents, bus_cents: q.busCents, total_cents: q.totalCents, paid_on: paidOn,
    payment_status: q.free ? 'not_required' : 'pending', stripe_session_id: null, stripe_payment_intent: null, paid_at: null,
    refunded_cents: 0, review_status: 'accepted', note: fideNote, accepted_terms_at: iso,
  };
  await insertRegistration(env.DB, row);
  if (q.free) {
    await syncRegistrant(env, reg.email);
    return json({ ok: true, free: true, id });
  }

  try {
    const origin = new URL(request.url).origin;
    const session = await createCheckoutSession(env, buildSessionParams(reg, q, id, origin, Math.floor(now.getTime() / 1000)));
    await attachSession(env.DB, id, session.id);
    return json({ ok: true, url: session.url, id });
  } catch (err) {
    console.error('Creating the Stripe session failed', err);
    await deleteRegistration(env.DB, id);
    return json({ error: 'payment_unavailable' }, 502);
  }
}

/** POST /api/subscribe: the newsletter signup form on the site. Adds the address to the MailerLite list. */
export async function handleSubscribe(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!newsletterConfigured(env)) return json({ error: 'unavailable' }, 503);

  // Only our own pages may submit (browsers always send Origin on cross-site POSTs).
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403);

  const text = await request.text();
  if (text.length > 2_000) return json({ error: 'too_large' }, 413);
  let body: { email?: unknown; website?: unknown; turnstile?: unknown } | null;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad_request' }, 400);
  // Honeypot: bots fill every field. Pretend it worked.
  if (typeof body.website === 'string' && body.website.trim() !== '') return json({ ok: true });

  // Optional bot check: enforced as soon as the Turnstile secret is configured (the same one as for registration).
  if (env.TURNSTILE_SECRET) {
    const token = body.turnstile;
    if (typeof token !== 'string' || !(await verifyTurnstile(token, env.TURNSTILE_SECRET, request.headers.get('cf-connecting-ip'), env.TURNSTILE_API_BASE))) {
      return json({ error: 'bot_check' }, 400);
    }
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'validation' }, 422);
  try {
    await addSubscriber(env, email);
  } catch (e) {
    console.error('Newsletter signup failed:', (e as Error).message);
    return json({ error: 'unavailable' }, 502);
  }
  // The same answer whether or not the address was already on the list.
  return json({ ok: true });
}

/** POST /api/stripe/webhook: Stripe tells us a payment succeeded or was refunded. */
export async function handleStripeWebhook(request: Request, env: Env, now: Date = new Date()): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!env.DB || !env.STRIPE_WEBHOOK_SECRET) return json({ error: 'unavailable' }, 503);

  const payload = await request.text();
  const valid = await verifyStripeSignature(payload, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET, Math.floor(now.getTime() / 1000));
  if (!valid) return json({ error: 'bad_signature' }, 400);

  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const object = event.data?.object ?? {};

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      // Delayed payment methods complete the session as "unpaid" and succeed later.
      if (object.payment_status === 'paid' && typeof object.id === 'string') {
        const first = await markPaid(env.DB, object.id, typeof object.payment_intent === 'string' ? object.payment_intent : null, now.toISOString());
        // A registration is real once it is paid: only then does the person join the newsletter list.
        if (first) await syncRegistrant(env, await emailForSession(env.DB, object.id));
      }
      break;
    case 'charge.refunded':
      if (typeof object.payment_intent === 'string' && typeof object.amount_refunded === 'number' && typeof object.amount === 'number') {
        await applyRefund(env.DB, object.payment_intent, object.amount_refunded, object.amount);
      }
      break;
  }
  return json({ received: true });
}

// Registrations are accepted automatically (payment confirmed, or free). Organisers can remove one (rejected) and restore it.
const REVIEW = ['accepted', 'rejected'];

/** Typed-in text that starts like a formula gets a leading quote. Validated values (phone numbers) are safe as they are. */
function csvCell(value: unknown, validated = false): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (!validated && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: RegistrationRow[]): string {
  const euro = (c: number) => (c / 100).toFixed(2);
  const header = ['id', 'registered', 'name', 'email', 'phone', 'fide_id', 'title', 'rating', 'birth_year', 'federation', 'fee_group', 'discount', 'bus', 'entry_eur', 'bus_eur', 'total_eur', 'payment', 'refunded_eur', 'review', 'paid_at', 'note'];
  const lines = rows.map((r) =>
    [csvCell(r.id), csvCell(r.created_at), csvCell(r.name), csvCell(r.email), csvCell(r.phone, true), csvCell(r.fide_id), csvCell(r.title), csvCell(r.rating),
      csvCell(r.birth_year), csvCell(r.federation), csvCell(r.band), csvCell(r.discount), r.bus ? 'yes' : 'no', euro(r.entry_cents), euro(r.bus_cents),
      euro(r.total_cents), csvCell(r.payment_status), euro(r.refunded_cents), csvCell(r.review_status), csvCell(r.paid_at), csvCell(r.note)].join(','),
  );
  return [header.join(','), ...lines].join('\n') + '\n';
}

/** /api/admin/registrations: organisers only (Bearer token). */
export async function handleAdmin(request: Request, env: Env): Promise<Response> {
  // A short token is guessable: refuse to run with one rather than run unprotected.
  if (!env.DB || !env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32) return json({ error: 'unavailable' }, 503);
  const match = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '');
  if (!match || !safeEqual(match[1], env.ADMIN_TOKEN)) return json({ error: 'unauthorised' }, 401);

  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/api/admin/registrations') {
    // include=unpaid,refunded adds those to the entries; include=all adds everything, removed registrations too;
    // only=unpaid,refunded lists just those kinds, without the entries.
    const wanted = (url.searchParams.get('include') ?? '').split(',');
    const all = wanted.includes('all');
    const only = (url.searchParams.get('only') ?? '').split(',').filter((k): k is 'unpaid' | 'refunded' => k === 'unpaid' || k === 'refunded');
    const rows = await listRegistrations(env.DB, { unpaid: all || wanted.includes('unpaid'), refunded: all || wanted.includes('refunded'), removed: all, only });
    if (url.searchParams.get('format') === 'csv') {
      return new Response(toCsv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="registrations.csv"', 'cache-control': 'no-store' } });
    }
    return json({ registrations: rows });
  }

  const prefix = '/api/admin/registrations/';
  if (request.method === 'POST' && url.pathname.startsWith(prefix)) {
    const id = url.pathname.slice(prefix.length);
    const body = (await request.json().catch(() => null)) as { review_status?: string; note?: string; name?: string } | null;
    if (!body || !REVIEW.includes(String(body.review_status))) return json({ error: 'bad_request' }, 400);
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null;
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 100) : '';
    return (await updateReview(env.DB, id, String(body.review_status), note, name.length >= 2 ? name : null)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }
  return json({ error: 'not_found' }, 404);
}

/**
 * /api/social…: settings, setup and "post now" for the daily social media posts. It has its own key (SOCIAL_TOKEN), separate from the
 * registration key: it cannot read registrations, and the registration key cannot post.
 */
export async function handleSocial(request: Request, env: Env): Promise<Response> {
  if (!env.DB || !env.SOCIAL_TOKEN || env.SOCIAL_TOKEN.length < 32) return json({ error: 'unavailable' }, 503);
  const match = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '');
  if (!match || !safeEqual(match[1], env.SOCIAL_TOKEN)) return json({ error: 'unauthorised' }, 401);
  const url = new URL(request.url);
  const db = env.DB;
  const now = new Date();
  if (request.method === 'GET' && url.pathname === '/api/social') return json(await socialStatus(env, now));
  if (request.method === 'GET' && url.pathname === '/api/social/reddit/inbox') {
    // Threads found on Reddit that nobody has dealt with yet (default), or with ?status=drafted / skipped. Read by Claude to draft replies.
    const status = url.searchParams.get('status') ?? 'new';
    if (!['new', 'drafted', 'skipped'].includes(status)) return json({ error: 'bad_request' }, 400);
    return json({ threads: await redditInbox(db, status, Number(url.searchParams.get('limit') ?? 50) || 50) });
  }
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
  if (url.pathname === '/api/social/setup') return json(await setupTokens(env, now));
  if (url.pathname === '/api/social/x/authorize' || url.pathname === '/api/social/x/connect') {
    try {
      if (url.pathname.endsWith('/authorize')) return json(await xAuthorize(env, now));
      const b = (await request.json().catch(() => null)) as { code?: string } | null;
      if (!b?.code || typeof b.code !== 'string') return json({ error: 'bad_request' }, 400);
      return json(await xConnect(env, b.code, now));
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message }, 400);
      throw e;
    }
  }
  if (url.pathname.startsWith('/api/social/reddit/')) {
    try {
      const b = (await request.json().catch(() => ({}))) as { name?: string; max?: number; window?: string; ids?: string[]; status?: string };
      if (url.pathname === '/api/social/reddit/scan') return json(await redditScan(env, now)); // all searches, stored
      if (url.pathname === '/api/social/reddit/test') {
        // One search, small and not stored: shows what the actor returns. { name, max (<= 25), window }
        const search = SEARCHES.find((x) => x.name === b.name);
        if (!search) return json({ error: 'bad_request', searches: SEARCHES.map((x) => x.name) }, 400);
        const max = Math.min(Math.max(Math.floor(Number(b.max ?? 5)) || 5, 1), 25);
        const input = { ...search.input, maxPostsPerSource: max, ...(b.window ? { postedAfter: String(b.window).slice(0, 30) } : {}) };
        const items = await runActor(env, input);
        const sample = items.slice(0, 3).map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 160) : v])));
        return json({ search: search.name, input, records: items.length, posts: items.map(normalise).filter(Boolean).length, normalised: items.map(normalise).filter(Boolean).slice(0, 5), sampleRaw: sample });
      }
      if (url.pathname === '/api/social/reddit/handled') {
        if (!Array.isArray(b.ids) || !b.ids.every((i) => typeof i === 'string') || !['drafted', 'skipped', 'new'].includes(b.status ?? '')) return json({ error: 'bad_request' }, 400);
        return json({ updated: await redditMark(db, b.ids, b.status as 'drafted' | 'skipped' | 'new') });
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message }, 400);
      throw e;
    }
  }
  if (url.pathname === '/api/social/announce') {
    // One-off post outside the daily cycle. { slug, image, story?, alt, long, instagram, threads, link, channels: [facebook|instagram|threads], again? }
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const str = (k: string) => (typeof b?.[k] === 'string' ? (b[k] as string) : '');
    const channels = Array.isArray(b?.channels) ? (b!.channels as string[]) : [];
    const ownPic = (u: string) => u.startsWith('https://nordicchess.fi/');
    if (!b || !/^[a-z0-9-]{3,80}$/.test(str('slug')) || !ownPic(str('image')) || (str('story') && !ownPic(str('story'))) || !ownPic(str('link')) || !str('long') || !str('instagram') || !str('threads') || str('threads').length > 500
      || !channels.length || !channels.every((c) => ['facebook', 'instagram', 'threads'].includes(c))) return json({ error: 'bad_request' }, 400);
    return json(await announce(env, now, { slug: str('slug'), image: str('image'), story: str('story') || undefined, alt: str('alt'), long: str('long'), instagram: str('instagram'), threads: str('threads'), link: str('link'), channels: channels as never, again: b.again === true }));
  }
  if (url.pathname === '/api/social/announce-story') {
    // Only a story, for a one-off announcement: { channel: instagram|facebook, story: public picture address }. Logged as slug "story:<file>".
    const b = (await request.json().catch(() => null)) as { channel?: string; story?: string } | null;
    if (!b || !['instagram', 'facebook'].includes(b.channel ?? '') || !/^https:\/\/nordicchess\.fi\/social\/[\w./-]+\.jpg$/.test(b.story ?? '')) return json({ error: 'bad_request' }, 400);
    const post = { slug: 'story', name: 'story', image: b.story!, story: b.story!, alt: '', long: '', instagram: '', threads: '', x: '' };
    try {
      const id = await (b.channel === 'facebook' ? facebookStory : instagramStory)(env, post);
      await log(env.DB!, now, `story:${b.story!.split('/').pop()}`, b.channel!, 'ok', id);
      return json({ channel: b.channel, story: id });
    } catch (e) {
      await log(env.DB!, now, `story:${b.story!.split('/').pop()}`, b.channel!, 'error', (e as Error).message);
      if (e instanceof ApiError) return json({ error: e.message }, 400);
      throw e;
    }
  }
  if (url.pathname === '/api/social/story') {
    // Only the story of one guest on one channel, instagram (default) or facebook, for a guest whose feed post is already out. Does not move the cycle.
    const b = (await request.json().catch(() => null)) as { slug?: string; channel?: string } | null;
    const guest = (await loadGuests(env)).find((g) => g.slug === b?.slug);
    const channel = b?.channel ?? 'instagram';
    if (!guest || (channel !== 'instagram' && channel !== 'facebook')) return json({ error: 'bad_request' }, 400);
    try { return json({ slug: guest.slug, channel, story: await (channel === 'facebook' ? facebookStory : instagramStory)(env, buildPost(guest)) }); }
    catch (e) { if (e instanceof ApiError) return json({ error: e.message }, 400); throw e; }
  }
  if (url.pathname === '/api/social/retry') {
    // One failed post again on one channel: { slug, channel }. Does not move the cycle.
    const b = (await request.json().catch(() => null)) as { slug?: unknown; channel?: unknown } | null;
    if (typeof b?.slug !== 'string' || !(CHANNELS as readonly unknown[]).includes(b.channel)) return json({ error: 'bad_request' }, 400);
    return json(await retryChannel(env, now, b.slug, b.channel as Channel));
  }
  if (url.pathname === '/api/social/run') return json(await runDaily(env, now, true));
  if (url.pathname === '/api/social/settings') {
    const body = (await request.json().catch(() => null)) as { mode?: string; channels?: string[]; nextIndex?: number } | null;
    if (!body) return json({ error: 'bad_request' }, 400);
    if (body.mode !== undefined) {
      if (!['off', 'dry', 'live'].includes(body.mode)) return json({ error: 'bad_request' }, 400);
      await setState(db, 'mode', body.mode);
    }
    if (body.channels !== undefined) {
      if (!Array.isArray(body.channels) || !body.channels.every((c) => (CHANNELS as readonly string[]).includes(c))) return json({ error: 'bad_request' }, 400);
      await setState(db, 'channels', body.channels.join(','));
    }
    if (body.nextIndex !== undefined) {
      if (!Number.isInteger(body.nextIndex) || body.nextIndex < 0) return json({ error: 'bad_request' }, 400);
      await setState(db, 'next_index', String(body.nextIndex));
      await setState(db, 'last_run_date', '');
    }
    return json(await socialStatus(env, now));
  }
  return json({ error: 'not_found' }, 404);
}
