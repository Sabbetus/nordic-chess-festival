// Minimal shapes of the Cloudflare bindings we use, so the code can be tested without Cloudflare's types.

export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface D1Like {
  prepare(sql: string): D1Statement;
}

/** The part of an R2 bucket we use: read an object as JSON. */
export interface R2Like {
  get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null>;
}

export interface Env {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  /** R2 bucket holding FIDE's player list as JSON shards (see scripts/upload-fide.mjs). */
  FIDE_LIST?: R2Like;
  /** D1 database with the registrations table (see migrations/). */
  DB?: D1Like;
  /** Secrets: set in the Cloudflare dashboard, never in the repository. */
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** At least 32 random characters. Protects the organiser export. */
  ADMIN_TOKEN?: string;
  /** Optional Cloudflare Turnstile bot check; enforced once set. */
  TURNSTILE_SECRET?: string;
  TURNSTILE_API_BASE?: string;
  /** Only for tests and local development (a fake Stripe server). */
  STRIPE_API_BASE?: string;
  /** Newsletter list in MailerLite (docs/newsletter-setup.md). The key is a secret; the group id is not. */
  MAILERLITE_API_KEY?: string;
  MAILERLITE_GROUP_ID?: string;
  /** Only for tests and local development. */
  MAILERLITE_API_BASE?: string;
  /** Social media posting (docs/social-setup.md). Secrets, except the page id. SOCIAL_TOKEN: at least 32 random characters, protects /api/social/*. */
  SOCIAL_TOKEN?: string;
  META_APP_ID?: string;
  META_APP_SECRET?: string;
  /** Short-lived, only read by setup. Keep it in place and replace the value when setup is repeated. */
  FB_USER_TOKEN?: string;
  FB_PAGE_ID?: string;
  THREADS_APP_SECRET?: string;
  THREADS_TOKEN?: string;
  /** X OAuth 2.0 (confidential client). Connected once through /api/social/x/authorize and /connect. */
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  /** Optional; must match the callback URL registered in the X app. Default https://nordicchess.fi */
  X_REDIRECT_URI?: string;
  /** Apify API token (Reddit monitoring, docs/reddit-monitoring.md). Secret. */
  APIFY_TOKEN?: string;
  LINKEDIN_ACCESS_TOKEN?: string;
  LINKEDIN_ORG_ID?: string;
  LINKEDIN_VERSION?: string;
}
