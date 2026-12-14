import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../worker/index.ts';
import { handleRegister, handleStripeWebhook, handleSubscribe } from '../worker/handlers.ts';
import type { Env } from '../worker/types.ts';
import { makeDb } from './helpers/d1.ts';
import { fideBucket } from './helpers/fide.ts';

const NOW = new Date('2027-03-01T10:00:00Z');
const WHSEC = 'whsec_test';
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://nordicchess.fi${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
const person = (over: Record<string, unknown> = {}) => ({
  email: 'Anna@Example.com', phoneCountry: 'FI', phoneNumber: '040 123 4567', fideId: '100010', bus: false, accept: true, locale: 'en', ...over,
});

let calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
let mailerliteStatus = 201;
const realFetch = globalThis.fetch;
let env: Env;

beforeEach(() => {
  calls = [];
  mailerliteStatus = 201;
  env = {
    DB: makeDb(), STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WHSEC, FIDE_LIST: fideBucket(),
    MAILERLITE_API_KEY: 'ml-key', MAILERLITE_GROUP_ID: '12345',
  };
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).startsWith('https://connect.mailerlite.com/')) {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body: JSON.parse(String(init?.body)) });
      return new Response('{}', { status: mailerliteStatus });
    }
    if (String(url).includes('/turnstile/v0/siteverify')) {
      return new Response(JSON.stringify({ success: new URLSearchParams(String(init?.body)).get('response') === 'good-token' }), { status: 200 });
    }
    // Stripe: a checkout session.
    return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.test/pay/cs_test_1' }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

async function webhook(type: string, object: Record<string, unknown>) {
  const body = JSON.stringify({ id: 'evt_1', type, data: { object } });
  const t = Math.floor(NOW.getTime() / 1000);
  const sig = createHmac('sha256', WHSEC).update(`${t}.${body}`).digest('hex');
  return handleStripeWebhook(post('/api/stripe/webhook', body, { 'stripe-signature': `t=${t},v1=${sig}` }), env, NOW);
}

test('signup adds the lower-cased address to the MailerLite group', async () => {
  const res = await handleSubscribe(post('/api/subscribe', { email: ' Fan@Example.COM ' }), env);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://connect.mailerlite.com/api/subscribers');
  assert.equal(calls[0].auth, 'Bearer ml-key');
  // No "status": an address that has unsubscribed must stay unsubscribed.
  assert.deepEqual(calls[0].body, { email: 'fan@example.com', groups: ['12345'] });
});

test('signup works through the Worker route and rejects other methods', async () => {
  assert.equal((await worker.fetch(post('/api/subscribe', { email: 'a@b.fi' }), env)).status, 200);
  assert.equal((await worker.fetch(new Request('https://nordicchess.fi/api/subscribe'), env)).status, 405);
});

test('signup refuses bad addresses, other sites and an unconfigured list; bots get a quiet success', async () => {
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'not-an-email' }), env)).status, 422);
  assert.equal((await handleSubscribe(post('/api/subscribe', '{oops'), env)).status, 400);
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi' }, { origin: 'https://evil.example' }), env)).status, 403);
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi' }), { ...env, MAILERLITE_API_KEY: undefined })).status, 503);
  const bot = await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi', website: 'http://spam' }), env);
  assert.equal(bot.status, 200);
  assert.equal(calls.length, 0);
});

test('signup says so when MailerLite fails', async () => {
  mailerliteStatus = 500;
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi' }), env)).status, 502);
});

test('a paid registration joins the list through the webhook, once', async () => {
  await handleRegister(post('/api/register', person()), env, NOW);
  assert.equal(calls.length, 0, 'an unpaid registration is not on the list yet');
  const event = { id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1' };
  assert.equal((await webhook('checkout.session.completed', event)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.email, 'anna@example.com');
  await webhook('checkout.session.completed', event);
  assert.equal(calls.length, 1, 'a repeated webhook does not add again');
});

test('a free registration joins the list straight away', async () => {
  const res = await handleRegister(post('/api/register', person({ fideId: '700001' })), env, NOW);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
});

test('a MailerLite failure never breaks a registration or the webhook', async () => {
  mailerliteStatus = 500;
  await handleRegister(post('/api/register', person()), env, NOW);
  assert.equal((await webhook('checkout.session.completed', { id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1' })).status, 200);
  assert.equal((await handleRegister(post('/api/register', person({ fideId: '700001' })), env, NOW)).status, 200);
});

test('without MailerLite configured, registration is unaffected', async () => {
  const bare: Env = { ...env, MAILERLITE_API_KEY: undefined, MAILERLITE_GROUP_ID: undefined };
  assert.equal((await handleRegister(post('/api/register', person({ fideId: '700001' })), bare, NOW)).status, 200);
  assert.equal(calls.length, 0);
});

test('with the bot check on, a signup needs a valid Turnstile token', async () => {
  const guarded: Env = { ...env, TURNSTILE_SECRET: 'ts-secret', TURNSTILE_API_BASE: 'https://turnstile.test' };
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi' }), guarded)).status, 400);
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi', turnstile: 'bad-token' }), guarded)).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await handleSubscribe(post('/api/subscribe', { email: 'a@b.fi', turnstile: 'good-token' }), guarded)).status, 200);
  assert.equal(calls.length, 1);
});
