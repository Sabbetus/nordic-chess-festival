import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { signature } from '../worker/social/oauth1.ts';
import { buildPost, trimTo, xLength, THREADS_LIMIT, X_LIMIT, type SocialGuest } from '../worker/social/text.ts';
import { helsinki, runDaily, status } from '../worker/social/run.ts';
import { getState, setState, saveToken } from '../worker/social/store.ts';
import { setupTokens } from '../worker/social/tokens.ts';
import { timing } from '../worker/social/channels.ts';
import type { Env } from '../worker/types.ts';
import { makeDb } from './helpers/d1.ts';

const LONG_BIO = 'One of the great names of English chess. Short learned the game at five, was the only player to beat Viktor Korchnoi in a 31-board simul at the age of ten, and in 1977 became the youngest ever competitor at the British Championship. He broke Bobby Fischer\'s record as the youngest International Master in 1979/80 and became a grandmaster in 1984.';
const GUESTS: SocialGuest[] = [
  { slug: 'nigel-short', name: 'Nigel Short', tagline: 'World Championship challenger in 1993', bio: LONG_BIO },
  { slug: 'alba', name: 'Alba de Lomas Busquets', tagline: 'Catalan champion, WCM and chess content creator', bio: 'Short bio.' },
];

test('OAuth 1.0a signature matches the worked example in X\'s documentation', async () => {
  const sig = await signature('POST', 'https://api.twitter.com/1/statuses/update.json', {
    include_entities: 'true', status: 'Hello Ladies + Gentlemen, a signed OAuth request!',
    oauth_consumer_key: 'xvz1evFS4wEEPTGEFPHBog', oauth_nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: '1318622958', oauth_token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb', oauth_version: '1.0',
  }, 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw', 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE');
  assert.equal(sig, 'tnnArxj06cWHq44gCs1OSKk/jLY=');
});

test('post texts respect each network\'s limit and link to the front page', () => {
  for (const g of GUESTS) {
    const p = buildPost(g);
    assert.ok(p.threads.length <= THREADS_LIMIT, `threads ${p.threads.length}`);
    assert.ok(xLength(p.x) <= X_LIMIT, `x ${xLength(p.x)}`);
    assert.match(p.long, /https:\/\/nordicchess\.fi\n/);
    assert.doesNotMatch(p.long, /\/guests/);
    assert.match(p.x, /Find out more at https:\/\/nordicchess\.fi/);
    assert.equal(p.image, `https://nordicchess.fi/social/guests/${g.slug}.jpg`);
  }
  assert.match(buildPost(GUESTS[0]).long, /Broke|broke Bobby Fischer/); // full bio on the long channels
  assert.doesNotMatch(buildPost(GUESTS[0]).threads, /broke Bobby Fischer/); // trimmed for Threads
  assert.equal(trimTo('First. Second. Third.', 15), 'First. Second.');
});

test('Finnish time: 10:00 is 07:00 UTC in summer and 08:00 UTC in winter', () => {
  assert.deepEqual(helsinki(new Date('2027-06-14T07:00:00Z')), { date: '2027-06-14', hour: 10 });
  assert.deepEqual(helsinki(new Date('2026-12-14T08:00:00Z')), { date: '2026-12-14', hour: 10 });
  assert.equal(helsinki(new Date('2026-12-14T07:00:00Z')).hour, 9);
});

const realFetch = globalThis.fetch;
let calls: { url: string; method: string; body: string }[] = [];
let env: Env;

beforeEach(() => {
  calls = [];
  timing.poll = 0;
  env = { DB: makeDb(), ASSETS: { fetch: async () => new Response(JSON.stringify({ guests: GUESTS })) } } as Env;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '' });
    if (url.includes('/photos')) return Response.json({ id: 'p1', post_id: 'page_1' });
    if (url.includes('/media_publish')) return Response.json({ id: 'ig_1' });
    if (/graph\.facebook\.com\/v23\.0\/[^/]+\/media$/.test(url)) return Response.json({ id: 'c1' });
    if (url.includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' });
    if (url.includes('/threads_publish')) return Response.json({ id: 'th_1' });
    if (url.includes('fields=status')) return Response.json({ status: 'FINISHED' });
    if (url.endsWith('/threads')) return Response.json({ id: 'tc1' });
    return Response.json({ error: { message: `unexpected ${url}` } }, { status: 500 });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

const TEN = new Date('2026-12-14T08:00:00Z');
const tokens = async () => {
  const now = new Date();
  for (const [n, v] of [['facebook_page', 'PT'], ['facebook_page_id', '123'], ['instagram_id', '456'], ['threads', 'TT'], ['threads_id', '789']]) await saveToken(env.DB!, n, v, null, now);
};

test('does nothing while off, and outside the posting hour', async () => {
  assert.equal((await runDaily(env, TEN)).skipped, 'off');
  await setState(env.DB!, 'mode', 'live');
  assert.equal((await runDaily(env, new Date('2026-12-14T07:00:00Z'))).skipped, 'not posting time');
  assert.equal(calls.length, 0);
});

test('dry run sends nothing and does not use up the guest', async () => {
  await setState(env.DB!, 'mode', 'dry'); await setState(env.DB!, 'channels', 'facebook,x');
  const r = await runDaily(env, TEN);
  assert.deepEqual(r.results?.map((x) => x.status), ['dry', 'dry']);
  assert.equal(calls.length, 0);
  assert.equal((await getState(env.DB!)).nextIndex, 0);
});

test('live: posts to each channel, advances once a day, then pauses after the cycle', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'facebook,instagram,threads');
  const r = await runDaily(env, TEN);
  assert.equal(r.slug, 'nigel-short');
  assert.deepEqual(r.results?.map((x) => `${x.channel}:${x.status}`), ['facebook:ok', 'instagram:ok', 'threads:ok']);
  const fb = calls.find((c) => c.url.includes('/photos'))!;
  assert.match(fb.body, /social%2Fguests%2Fnigel-short\.jpg/);
  assert.match(fb.body, /access_token=PT/);
  assert.equal((await getState(env.DB!)).nextIndex, 1);
  // The same day again: nothing.
  assert.equal((await runDaily(env, new Date('2026-12-14T08:30:00Z'))).skipped, 'already posted today');
  // Next day: the second guest. The day after: the cycle is complete.
  assert.equal((await runDaily(env, new Date('2026-12-15T08:00:00Z'))).slug, 'alba');
  assert.match((await runDaily(env, new Date('2026-12-16T08:00:00Z'))).skipped ?? '', /cycle complete/);
  // Restarting: set the next guest back to the first.
  await setState(env.DB!, 'next_index', '0');
  assert.equal((await runDaily(env, new Date('2026-12-17T08:00:00Z'))).slug, 'nigel-short');
});

test('a failing channel is logged, does not stop the others and does not leak tokens', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'x,facebook');
  const r = await runDaily(env, TEN);
  assert.equal(r.results?.[0].status, 'error');
  assert.match(r.results![0].detail, /not set up|not configured/);
  assert.equal(r.results?.[1].status, 'ok');
  const s = await status(env, TEN);
  assert.ok(s.log.some((l) => l.status === 'error' && l.channel === 'x'));
  assert.ok(!JSON.stringify(s).includes('"PT"'), 'tokens never appear in the status');
});

test('setup exchanges the pasted tokens and stores the page, Instagram and Threads ids', async () => {
  env.META_APP_ID = 'app'; env.META_APP_SECRET = 'secret'; env.FB_USER_TOKEN = 'short';
  env.THREADS_APP_SECRET = 'tsecret'; env.THREADS_TOKEN = 'tshort';
  globalThis.fetch = (async (input: Request | string | URL) => {
    const url = String(input);
    if (url.includes('fb_exchange_token')) return Response.json({ access_token: 'LONGUSER' });
    if (url.includes('/me/accounts')) return Response.json({ data: [{ id: '123', name: 'Nordic Chess Festival', access_token: 'PAGETOKEN', instagram_business_account: { id: '456' } }] });
    if (url.includes('/debug_token')) return Response.json({ data: { expires_at: 0 } });
    if (url.includes('th_exchange_token')) return Response.json({ access_token: 'TLONG', expires_in: 5184000 });
    if (url.includes('/me?')) return Response.json({ id: '789', username: 'nordicchess' });
    return Response.json({ error: { message: 'unexpected' } }, { status: 500 });
  }) as typeof fetch;
  const r = await setupTokens(env, new Date('2026-12-14T08:00:00Z'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.facebook, { page: 'Nordic Chess Festival', pageId: '123', instagramId: '456', pageTokenExpires: 'never' });
  assert.ok(!JSON.stringify(r).includes('PAGETOKEN') && !JSON.stringify(r).includes('TLONG'));
  const row = env.DB as unknown as { raw: { prepare(s: string): { all(): { name: string }[] } } };
  assert.deepEqual(row.raw.prepare('SELECT name FROM social_tokens ORDER BY name').all().map((x) => x.name), ['facebook_page', 'facebook_page_id', 'instagram_id', 'threads', 'threads_id']);
});

test('the social API has its own key: the registration key does not open it, and it does not open registrations', async () => {
  const { handleAdmin, handleSocial } = await import('../worker/handlers.ts');
  const social = 'social-token-with-at-least-32-characters-x';
  const admin = 'organiser-token-with-at-least-32-characters';
  const e = { ...env, SOCIAL_TOKEN: social, ADMIN_TOKEN: admin } as Env;
  const get = (path: string, token: string) => new Request(`https://nordicchess.fi${path}`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await handleSocial(get('/api/social', admin), e)).status, 401);
  assert.equal((await handleSocial(get('/api/social', social), e)).status, 200);
  assert.equal((await handleAdmin(get('/api/admin/registrations', social), e)).status, 401);
  assert.equal((await handleSocial(get('/api/social', social), { ...e, SOCIAL_TOKEN: 'short' } as Env)).status, 503);
});
