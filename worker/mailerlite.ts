// The newsletter list lives in MailerLite (docs/newsletter-setup.md). The Worker only ever adds people to it; sending is done by hand
// in MailerLite. Unsubscribing is handled by MailerLite as well, so a person who has unsubscribed is never re-added from here:
// we never send a `status`, so MailerLite leaves an existing subscriber's status (including "unsubscribed") as it is.
import type { Env } from './types.ts';

const BASE = 'https://connect.mailerlite.com';

/** True when the list is configured. Without it signups answer 503 and registrations are simply not synced. */
export const newsletterConfigured = (env: Env): boolean => Boolean(env.MAILERLITE_API_KEY && env.MAILERLITE_GROUP_ID);

/** Adds (or updates) one subscriber in the newsletter group. Throws when MailerLite refuses or cannot be reached. */
export async function addSubscriber(env: Env, email: string): Promise<void> {
  if (!env.MAILERLITE_API_KEY || !env.MAILERLITE_GROUP_ID) throw new Error('MailerLite is not configured');
  const res = await fetch(`${env.MAILERLITE_API_BASE ?? BASE}/api/subscribers`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.MAILERLITE_API_KEY}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email, groups: [env.MAILERLITE_GROUP_ID] }),
  });
  // 200: existing subscriber updated, 201: new subscriber. Anything else is a failure (422: MailerLite rejected the address).
  if (res.status !== 200 && res.status !== 201) throw new Error(`MailerLite answered ${res.status}`);
}

/**
 * Best effort, for registrants: a failure here must never break a registration or make Stripe retry the webhook, so it is only logged
 * (and never with the address). Anyone missed can be added later from the organiser export.
 */
export async function syncRegistrant(env: Env, email: string | null | undefined): Promise<void> {
  if (!email || !newsletterConfigured(env)) return;
  try {
    await addSubscriber(env, email);
  } catch (e) {
    console.error('Newsletter sync failed:', (e as Error).message);
  }
}
