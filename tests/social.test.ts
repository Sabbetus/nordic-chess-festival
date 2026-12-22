import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildPost, trimTo, trimClean, xLength, THREADS_LIMIT, X_LIMIT, type SocialGuest } from '../worker/social/text.ts';
import { announce, helsinki, retryChannel, matchupInstagram, matchupThreads, matchupX, runDaily, status } from '../worker/social/run.ts';
import { getState, setState, saveToken, getToken } from '../worker/social/store.ts';
import { setupTokens, xAuthorize, xConnect, xAccessToken, retry, api, ApiError } from '../worker/social/tokens.ts';
import { timing, instagramStory, facebookStory } from '../worker/social/channels.ts';
import type { Env } from '../worker/types.ts';
import { makeDb } from './helpers/d1.ts';

const LONG_BIO = 'One of the great names of English chess. Short learned the game at five, was the only player to beat Viktor Korchnoi in a 31-board simul at the age of ten, and in 1977 became the youngest ever competitor at the British Championship. He broke Bobby Fischer\'s record as the youngest International Master in 1979/80 and became a grandmaster in 1984.';
const GUESTS: SocialGuest[] = [
  { slug: 'nigel-short', name: 'Nigel Short', tagline: 'World Championship challenger in 1993', bio: LONG_BIO },
  { slug: 'alba', name: 'Alba de Lomas Busquets', tagline: 'Catalan champion, WCM and chess content creator', bio: 'Short bio.' },
];

test('post texts respect each network\'s limit and link to the front page', () => {
  for (const g of GUESTS) {
    const p = buildPost(g);
    assert.ok(p.threads.length <= THREADS_LIMIT, `threads ${p.threads.length}`);
    assert.ok(xLength(p.x) <= X_LIMIT, `x ${xLength(p.x)}`);
    assert.match(p.long, /Join us in Kangasala in June!\n\nhttps:\/\/nordicchess\.fi$/);
    assert.doesNotMatch(p.long + p.threads, /#/);
    assert.match(p.instagram, /Join us in Kangasala in June!\n\nLink in bio\n\n#chess #NordicChessFestival$/);
    assert.doesNotMatch(p.instagram, /https?:\/\//);
    assert.doesNotMatch(p.long, /\/guests/);
    assert.match(p.x, /\n\nLink in bio\n#chess #NordicChessFestival$/);
    assert.doesNotMatch(p.x, /https?:\/\/|nordicchess\.fi/); // no link in the X text: links cost more
    assert.equal(p.image, `https://nordicchess.fi/social/guests/${g.slug}.jpg`);
  }
  assert.ok(buildPost(GUESTS[0]).x.length > 200, 'the X text uses the room it has'); // a long bio fills it
  assert.match(buildPost(GUESTS[0]).long, /Broke|broke Bobby Fischer/); // full bio on the long channels
  const huge = buildPost({ ...GUESTS[0], bio: `${LONG_BIO} ${LONG_BIO} Final sentence.` });
  assert.doesNotMatch(huge.threads, /Final sentence/); // a bio that does not fit is trimmed for Threads
  assert.ok(huge.threads.length <= THREADS_LIMIT);
  assert.match(huge.long, /Final sentence/);
  assert.equal(trimTo('First. Second. Third.', 15), 'First. Second.');
  assert.match(buildPost(GUESTS[0]).x, /at the age of ten\.\n\nLink in bio/); // X ends at a clause, with no ellipsis
  assert.doesNotMatch(buildPost(GUESTS[0]).x, /…/);
  assert.equal(trimClean('A fairly long first clause that stands on its own, and then a clause that carries on and on', 70), 'A fairly long first clause that stands on its own.');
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
  timing.poll = 0; timing.gap = 0; timing.publishWait = 0; retry.delays = [0, 0, 0];
  env = { DB: makeDb(), ASSETS: { fetch: async () => new Response(JSON.stringify({ guests: GUESTS })) } } as Env;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '' });
    if (/\/feed$/.test(url)) return Response.json({ id: 'page_feed_1' });
    if (url.includes('/photo_stories')) return Response.json({ success: true, post_id: 'fbstory_1' });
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
  const fbStoryCalls = calls.filter((c) => c.url.includes('/123/photos') || c.url.includes('/123/photo_stories'));
  assert.equal(fbStoryCalls.length, 3); // the feed photo, an unpublished photo, then the story
  assert.match(fbStoryCalls[1].body, /social%2Fstories%2Fnigel-short\.jpg/);
  assert.match(fbStoryCalls[1].body, /published=false/);
  assert.match(fbStoryCalls[2].body, /photo_id=p1/);
  assert.equal(r.results![0].detail, 'page_1, story fbstory_1');
  const igMedia = calls.filter((c) => /\/456\/media$/.test(c.url));
  assert.equal(igMedia.length, 2); // the feed post, then the story
  assert.doesNotMatch(igMedia[0].body, /STORIES/);
  assert.match(igMedia[1].body, /media_type=STORIES/);
  assert.match(igMedia[1].body, /social%2Fstories%2F/);
  assert.match(r.results![1].detail, /^ig_1, story ig_1$/);
  const th = calls.find((c) => c.url.endsWith('/threads'))!;
  assert.match(th.body, /topic_tag=Chess(&|$)/); // Threads' one topic tag goes in its own field
  assert.doesNotMatch(decodeURIComponent(th.body), /text=[^&]*#/);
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

test('after the last guest the daily job goes on to the match-ups, one a day, then pauses', async () => {
  await tokens();
  const M = ['a', 'b'].map((k) => ({ slug: `matchup-${k}`, name: k, image: `https://nordicchess.fi/social/matchups/${k}.jpg`, story: `https://nordicchess.fi/social/matchups/${k}-story.jpg`, alt: k, text: `Potential match-up at Nordic Chess Festival: ${k}.\n\nWho do you think would win?` }));
  env = { ...env, ASSETS: { fetch: async (r: Request) => new Response(JSON.stringify(r.url.endsWith('matchups.json') ? { matchups: M } : { guests: GUESTS })) } } as Env;
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'facebook,instagram,threads'); await setState(env.DB!, 'next_index', String(GUESTS.length));
  const r = await runDaily(env, TEN);
  assert.equal(r.slug, 'matchup-a');
  assert.deepEqual(r.results?.map((x) => `${x.channel}:${x.status}`), ['facebook:ok', 'instagram:ok', 'threads:ok']);
  assert.ok(calls.some((c) => c.body.includes('social%2Fmatchups%2Fa-story.jpg'))); // the stories use the match-up's own picture
  assert.equal((await getState(env.DB!)).matchupIndex, 1);
  assert.equal((await getState(env.DB!)).nextIndex, GUESTS.length);
  assert.equal((await runDaily(env, new Date('2026-12-14T08:30:00Z'))).skipped, 'already posted today');
  assert.equal((await runDaily(env, new Date('2026-12-15T08:00:00Z'))).slug, 'matchup-b');
  assert.match((await runDaily(env, new Date('2026-12-16T08:00:00Z'))).skipped ?? '', /cycle complete/);
});

test('every match-up text fits on X and has its pictures', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const list = JSON.parse(readFileSync('public/social/matchups.json', 'utf8')).matchups as { image: string; story: string; text: string }[];
  assert.equal(list.length, 16);
  for (const m of list) {
    const x = matchupX(m.text);
    assert.ok(xLength(x) <= X_LIMIT, x);
    assert.equal(x.includes('@IM_Rosen'), m.text.includes('Eric Rosen'), x);
    const t = matchupThreads(m.text);
    assert.ok(t.length <= THREADS_LIMIT, t);
    assert.equal(t.includes('@alexandra.chess'), m.text.includes('Alexandra Prado'), t);
    assert.equal(t.includes('@iamericrosen'), m.text.includes('Eric Rosen'), t);
    const ig = matchupInstagram(m.text);
    assert.equal(ig.includes('@iamericrosen'), m.text.includes('Eric Rosen'), ig);
    assert.equal(ig.includes('@albadelomass'), m.text.includes('Alba de Lomas'), ig);
    for (const u of [m.image, m.story]) assert.ok(existsSync(u.replace('https://nordicchess.fi/', 'public/')), u);
  }
});

test('a failed channel can be sent again, once, without moving the cycle', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'facebook,threads');
  const ok = globalThis.fetch;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => (String(input).endsWith('/threads') ? Response.json({ error: { message: 'gone' } }, { status: 400 }) : ok(input, init))) as typeof fetch;
  await runDaily(env, TEN);
  assert.equal((await retryChannel(env, TEN, 'alba', 'threads')).skipped, 'no failed attempt to retry');
  assert.equal((await retryChannel(env, TEN, 'nigel-short', 'facebook')).skipped, 'already posted');
  globalThis.fetch = ok;
  assert.equal((await retryChannel(env, TEN, 'nigel-short', 'threads')).results?.[0].status, 'ok');
  assert.equal((await retryChannel(env, TEN, 'nigel-short', 'threads')).skipped, 'already posted');
  assert.equal((await getState(env.DB!)).nextIndex, 1);
});

test('Threads publish is tried again when the prepared post is not found yet, and errors name the step', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'threads');
  const ok = globalThis.fetch;
  let misses = 1;
  const missing = () => Response.json({ error: { message: 'The requested resource does not exist' } }, { status: 400 });
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => (String(input).endsWith('/threads_publish') && misses-- > 0 ? missing() : ok(input, init))) as typeof fetch;
  assert.equal((await runDaily(env, TEN)).results?.[0].status, 'ok');
  misses = 99;
  const r = await runDaily(env, new Date('2026-12-15T08:00:00Z'));
  assert.match(r.results![0].detail, /^Threads publish: 400 The requested resource does not exist/);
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

test('X: approval link, code exchange, and token renewal that keeps the rotated refresh token', async () => {
  env.X_CLIENT_ID = 'cid'; env.X_CLIENT_SECRET = 'csecret';
  const t0 = new Date('2026-12-14T08:00:00Z');
  const { url } = await xAuthorize(env, t0);
  assert.match(url, /^https:\/\/x\.com\/i\/oauth2\/authorize\?/);
  assert.match(url, /code_challenge_method=S256/);
  assert.match(url, /media\.write/);
  assert.match(url, /offline\.access/);
  const seen: { body: string; auth: string }[] = [];
  let n = 0;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    assert.equal(String(input), 'https://api.x.com/2/oauth2/token');
    seen.push({ body: String(init?.body), auth: (init?.headers as Record<string, string>).authorization });
    n++;
    return Response.json({ access_token: `A${n}`, refresh_token: `R${n}`, expires_in: 7200, scope: 'tweet.write' });
  }) as typeof fetch;
  await xConnect(env, 'thecode', t0);
  assert.match(seen[0].body, /grant_type=authorization_code/);
  assert.match(seen[0].body, /code_verifier=/);
  assert.equal(seen[0].auth, `Basic ${btoa('cid:csecret')}`);
  assert.equal(await xAccessToken(env, new Date(t0.getTime() + 3600_000)), 'A1'); // still valid: no call
  assert.equal(seen.length, 1);
  assert.equal(await xAccessToken(env, new Date(t0.getTime() + 7000_000)), 'A2'); // expiring: renewed
  assert.match(seen[1].body, /refresh_token=R1/);
  assert.equal((await getToken(env.DB!, 'x_refresh'))?.value, 'R2'); // the new one is kept
});

test('X posts with the OAuth 2.0 bearer token: media upload, then the post', async () => {
  env.X_CLIENT_ID = 'cid'; env.X_CLIENT_SECRET = 'csecret';
  await saveToken(env.DB!, 'x_access', 'ACC', new Date(TEN.getTime() + 3600_000).toISOString(), TEN);
  await saveToken(env.DB!, 'x_refresh', 'REF', null, TEN);
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'x');
  const xcalls: { url: string; auth: string }[] = [];
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://api.x.com/')) {
      xcalls.push({ url, auth: (init?.headers as Record<string, string>).authorization });
      return url.endsWith('/media/upload') ? Response.json({ data: { id: 'm1' } }) : Response.json({ data: { id: 't1' } });
    }
    if (url.includes('/social/guests/')) return new Response(new Uint8Array([1, 2, 3]));
    return inner(input, init);
  }) as typeof fetch;
  const r = await runDaily(env, TEN);
  assert.equal(r.results?.[0].status, 'ok', JSON.stringify(r));
  assert.deepEqual(xcalls.map((c) => c.url), ['https://api.x.com/2/media/upload', 'https://api.x.com/2/tweets']);
  assert.ok(xcalls.every((c) => c.auth === 'Bearer ACC'));
});

test('a failing Instagram story is reported but does not fail the feed post', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'instagram');
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    if (typeof init?.body === 'string' && init.body.includes('STORIES')) return Response.json({ error: { message: 'story refused' } }, { status: 400 });
    return inner(input, init);
  }) as typeof fetch;
  const r = await runDaily(env, TEN);
  assert.equal(r.results?.[0].status, 'ok');
  assert.match(r.results![0].detail, /^ig_1, story FAILED: .*story refused/);
});

test('the story of one guest can be published on its own', async () => {
  await tokens();
  const id = await instagramStory(env, buildPost(GUESTS[0]));
  assert.equal(id, 'ig_1');
  const igMedia = calls.filter((c) => /\/456\/media$/.test(c.url));
  assert.equal(igMedia.length, 1);
  assert.match(igMedia[0].body, /media_type=STORIES/);
  assert.match(igMedia[0].body, /social%2Fstories%2Fnigel-short\.jpg/); // the 9:16 picture, not the feed one
  assert.equal((await getState(env.DB!)).nextIndex, 0); // the cycle does not move
});

test('the Facebook story of one guest can be published on its own, and a failing story does not fail the feed post', async () => {
  await tokens();
  assert.equal(await facebookStory(env, buildPost(GUESTS[0])), 'fbstory_1');
  assert.equal(calls.filter((c) => c.url.includes('/123/photos')).length, 1);
  assert.equal((await getState(env.DB!)).nextIndex, 0);
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'facebook');
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    if (String(input).includes('/photo_stories')) return Response.json({ error: { message: 'no story' } }, { status: 400 });
    return inner(input, init);
  }) as typeof fetch;
  const r = await runDaily(env, TEN);
  assert.equal(r.results?.[0].status, 'ok');
  assert.match(r.results![0].detail, /^page_1, story FAILED: .*no story/);
});

test('Meta rate-limit answers are retried (the request was refused), everything else is not', async () => {
  await tokens();
  await setState(env.DB!, 'mode', 'live'); await setState(env.DB!, 'channels', 'instagram');
  const inner = globalThis.fetch;
  let refused = 0;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    if (/\/456\/media$/.test(String(input)) && refused < 2) { refused++; return Response.json({ error: { message: 'Application request limit reached', code: 4 } }, { status: 403 }); }
    return inner(input, init);
  }) as typeof fetch;
  const r = await runDaily(env, TEN);
  assert.equal(r.results?.[0].status, 'ok', JSON.stringify(r));
  assert.equal(refused, 2); // refused twice, then went through

  // Always refused: three retries, then the error is reported (with the number of retries).
  let n = 0;
  globalThis.fetch = (async () => { n++; return Response.json({ error: { message: 'Application request limit reached', code: 4 } }, { status: 403 }); }) as typeof fetch;
  await assert.rejects(api('https://graph.facebook.com/v23.0/1/media'), /request limit reached.*after 3 retries/);
  assert.equal(n, 4);

  // Any other failure (a server error, a timeout-like 500, a normal refusal) is tried once only.
  n = 0;
  globalThis.fetch = (async () => { n++; return Response.json({ error: { message: 'Unexpected error', code: 2 } }, { status: 500 }); }) as typeof fetch;
  await assert.rejects(api('https://graph.facebook.com/v23.0/1/media'), ApiError);
  assert.equal(n, 1);
  // And other networks' APIs are never retried, whatever they say.
  n = 0;
  globalThis.fetch = (async () => { n++; return Response.json({ error: { message: 'rate limit', code: 4 } }, { status: 429 }); }) as typeof fetch;
  await assert.rejects(api('https://api.x.com/2/tweets'), ApiError);
  assert.equal(n, 1);
});

test('a one-off announcement posts once per channel, leaves the guest cycle alone and is not repeated by mistake', async () => {
  await tokens();
  const a = { slug: 'news-test', image: 'https://nordicchess.fi/social/guests/alba.jpg', story: 'https://nordicchess.fi/social/stories/alba.jpg', alt: 'Alba', long: 'Long https://nordicchess.fi/news/x/', instagram: 'Short\n\nLink in bio', threads: 'Threads text', link: 'https://nordicchess.fi/news/x/', channels: ['facebook', 'instagram', 'threads'] as never };
  const r = await announce(env, TEN, a);
  assert.deepEqual(r.results?.map((x) => x.status), ['ok', 'ok', 'ok']);
  assert.match(calls.find((c) => /\/feed$/.test(c.url))!.body, /link=https%3A%2F%2Fnordicchess\.fi%2Fnews%2Fx%2F/); // Facebook: text with a link, not a photo
  assert.ok(!calls.some((c) => c.url.includes('/photos')));
  assert.match(calls.find((c) => /\/threads$/.test(c.url))!.body, /media_type=TEXT.*link_attachment=/);
  assert.equal((await getState(env.DB!)).nextIndex, 0);
  const again = await announce(env, TEN, a);
  assert.deepEqual(again.results?.map((x) => x.status), ['skipped', 'skipped', 'skipped']);
});

test('the Facebook story of an announcement can be published on its own', async () => {
  await tokens();
  const id = await facebookStory(env, { ...buildPost(GUESTS[0]), story: 'https://nordicchess.fi/social/news/x-story-fb.jpg' });
  assert.equal(id, 'fbstory_1');
  assert.match(calls.find((c) => c.url.includes('/photos'))!.body, /x-story-fb\.jpg/);
});
