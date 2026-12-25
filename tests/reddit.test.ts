import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { normalise, runActor, scan, inbox, mark, SEARCHES } from '../worker/social/reddit.ts';
import { handleSocial } from '../worker/handlers.ts';
import type { Env } from '../worker/types.ts';
import { makeDb } from './helpers/d1.ts';

const realFetch = globalThis.fetch;
let calls: { url: string; auth: string; input: any }[] = [];
let env: Env;
const KEY = 'k'.repeat(40);
const post = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Thread ${id}`, selfText: 'Where can I find tournaments in Europe?', author: 'someone', subreddit: 'chess', url: `https://www.reddit.com/r/chess/comments/${id}/thread/`, createdAt: '2026-12-12T08:00:00Z', ...over });

beforeEach(() => {
  calls = [];
  env = { DB: makeDb(), APIFY_TOKEN: 'APIFY-SECRET', SOCIAL_TOKEN: KEY } as unknown as Env;
  globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, auth: (init?.headers as Record<string, string>)?.authorization, input: JSON.parse(String(init?.body ?? '{}')) });
    return Response.json([post('abc1'), post('abc2'), { author: 'x', body: 'a comment, not a post' }]);
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

test('normalise keeps posts, drops anything that is not a post, and finds the id', () => {
  assert.equal(normalise({ author: 'x', body: 'comment' }), null);
  const t = normalise(post('xyz9'))!;
  assert.equal(t.postId, 'xyz9');
  assert.equal(t.subreddit, 'chess');
  assert.equal(t.body, 'Where can I find tournaments in Europe?');
  assert.equal(normalise({ title: 'T', url: '/r/chess/comments/q1w2/t/', createdAt: 1_800_000_000 })!.postId, 'q1w2');
  assert.equal(normalise({ title: 'T', url: '/r/chess/comments/q1w2/t/' })!.url, 'https://www.reddit.com/r/chess/comments/q1w2/t/');
});

test('the actor is called with the token in a header only, and errors never contain the token', async () => {
  const items = await runActor(env, { searchQuery: 'x' });
  assert.equal(items.length, 3);
  assert.match(calls[0].url, /^https:\/\/api\.apify\.com\/v2\/acts\/automation-lab~reddit-scraper\/run-sync-get-dataset-items/);
  assert.ok(!calls[0].url.includes('APIFY-SECRET'));
  assert.equal(calls[0].auth, 'Bearer APIFY-SECRET');
  globalThis.fetch = (async () => new Response('boom', { status: 500 })) as typeof fetch;
  await assert.rejects(runActor(env, {}), (e: Error) => /Apify 500/.test(e.message) && !e.message.includes('APIFY-SECRET'));
  delete env.APIFY_TOKEN;
  await assert.rejects(runActor(env, {}), /APIFY_TOKEN is not set/);
});

test('a scan stores each thread once, whatever the number of searches or runs', async () => {
  const now = new Date('2026-12-12T17:20:00Z');
  const first = await scan(env, now);
  assert.equal(first.searches.length, SEARCHES.length);
  assert.equal(first.added, 2); // abc1 and abc2: every search returns the same two, they are stored once
  const second = await scan(env, new Date('2026-12-13T05:20:00Z'));
  assert.equal(second.added, 0);
  assert.equal((await inbox(env.DB!)).length, 2);
});

test('one failing search is reported and the others still run; the inbox and marking work', async () => {
  let n = 0;
  globalThis.fetch = (async () => { n++; return n === 1 ? new Response('nope', { status: 429 }) : Response.json([post('only1')]); }) as typeof fetch;
  const r = await scan(env, new Date('2026-12-12T17:20:00Z'));
  assert.match(r.searches[0].error ?? '', /Apify 429/);
  assert.equal(r.added, 1);
  assert.equal((await mark(env.DB!, ['only1'], 'drafted')), 1);
  assert.equal((await inbox(env.DB!)).length, 0);
  assert.equal((await inbox(env.DB!, 'drafted')).length, 1);
});

const call = (path: string, init: RequestInit = {}, token = KEY) => handleSocial(new Request(`https://nordicchess.fi${path}`, { ...init, headers: { authorization: `Bearer ${token}` } }), env);

test('the Reddit endpoints need the social key; test is capped and does not store; the inbox is read with GET', async () => {
  assert.equal((await call('/api/social/reddit/inbox', {}, 'wrong'.repeat(10))).status, 401);
  const t = await call('/api/social/reddit/test', { method: 'POST', body: JSON.stringify({ name: 'chessbeginners', max: 999 }) });
  assert.equal(t.status, 200);
  const tj = await t.json() as any;
  assert.equal(tj.input.maxPostsPerSource, 25);
  assert.equal(tj.posts, 2);
  assert.ok(!JSON.stringify(tj).includes('APIFY-SECRET'));
  assert.equal((await inbox(env.DB!)).length, 0); // a test stores nothing
  assert.equal((await call('/api/social/reddit/test', { method: 'POST', body: JSON.stringify({ name: 'nope' }) })).status, 400);
  const s = await call('/api/social/reddit/scan', { method: 'POST', body: '{}' });
  assert.equal(((await s.json()) as any).added, 2);
  const inboxRes = await call('/api/social/reddit/inbox');
  assert.equal(((await inboxRes.json()) as any).threads.length, 2);
  const h = await call('/api/social/reddit/handled', { method: 'POST', body: JSON.stringify({ ids: ['abc1'], status: 'skipped' }) });
  assert.equal(((await h.json()) as any).updated, 1);
  assert.equal((await call('/api/social/reddit/handled', { method: 'POST', body: JSON.stringify({ ids: 'abc1', status: 'x' }) })).status, 400);
});
