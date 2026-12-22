// The daily job: introduce the next guest on every enabled channel. It goes through the guests once (a "cycle") and then stops
// until an organiser restarts it (set next_index back to 0 in the admin page).
import type { Env } from '../types.ts';
import { PUBLISH, configured, facebookLink, sleep, threadsLink, timing } from './channels.ts';
import { getState, log, recentLog, setState, CHANNELS } from './store.ts';
import type { Channel } from './store.ts';
import { refreshThreads } from './tokens.ts';
import { SITE, HANDLES, buildPost } from './text.ts';
import type { Post, SocialGuest } from './text.ts';

/** 10:00 in Finland is 07:00 UTC in summer and 08:00 UTC in winter, so the schedule fires at both and this decides. */
export const POST_HOUR = 10;
const TZ = 'Europe/Helsinki';

export function helsinki(now: Date): { date: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export async function loadGuests(env: Env): Promise<SocialGuest[]> {
  const url = `${SITE}/social/guests.json`;
  const res = env.ASSETS ? await env.ASSETS.fetch(new Request(url)) : await fetch(url);
  if (!res.ok) throw new Error(`guest list not found (${res.status})`);
  return ((await res.json()) as { guests: SocialGuest[] }).guests;
}

/** The "potential match-up" posts (public/social/matchups.json, made by scripts/make-matchup-cards.mjs): the same text on every channel. */
export interface Matchup { slug: string; name: string; image: string; story: string; alt: string; text: string }

export async function loadMatchups(env: Env): Promise<Matchup[]> {
  const url = `${SITE}/social/matchups.json`;
  const res = env.ASSETS ? await env.ASSETS.fetch(new Request(url)) : await fetch(url);
  if (!res.ok) throw new Error(`match-up list not found (${res.status})`);
  return ((await res.json()) as { matchups?: Matchup[] }).matchups ?? [];
}

/** The text with the guests' accounts on that network next to their names in the player lines. */
const mention = (text: string, on: keyof typeof HANDLES) => Object.entries(HANDLES[on]).reduce((t, [name, handle]) => t.replace(`${name} (`, `${name} ${handle} (`), text);
/** The X version also has a shorter first line (280 characters). */
export const matchupX = (text: string) => mention(text.replace(' at Nordic Chess Festival', ''), 'x');
export const matchupThreads = (text: string) => mention(text, 'threads');
export const matchupInstagram = (text: string) => mention(text, 'instagram');

export const matchupPost = (m: Matchup): Post => ({ slug: m.slug, name: m.name, image: m.image, story: m.story, alt: m.alt, long: m.text, instagram: matchupInstagram(m.text), threads: matchupThreads(m.text), x: matchupX(m.text) });

export interface RunResult { skipped?: string; slug?: string; results?: { channel: string; status: string; detail: string }[]; note?: string }

/** `force` is for an organiser pressing "post now": it ignores the time of day and the one-per-day rule. */
export async function runDaily(env: Env, now: Date, force = false): Promise<RunResult> {
  if (!env.DB) return { skipped: 'no database' };
  const state = await getState(env.DB);
  if (state.mode === 'off') return { skipped: 'off' };
  const { date, hour } = helsinki(now);
  if (!force && hour !== POST_HOUR) return { skipped: 'not posting time' };
  if (!force && state.mode === 'live' && state.lastRunDate === date) return { skipped: 'already posted today' };

  const note = await refreshThreads(env, now);
  const guests = await loadGuests(env);
  // Once every guest has been introduced the job goes on to the match-ups, one a day, then stops.
  const matchups = state.nextIndex >= guests.length ? await loadMatchups(env).catch(() => [] as Matchup[]) : [];
  const inMatchups = state.nextIndex >= guests.length;
  if (inMatchups && state.matchupIndex >= matchups.length) return { skipped: 'cycle complete (paused until restarted)', note: note ?? undefined };
  const post = inMatchups ? matchupPost(matchups[state.matchupIndex]) : buildPost(guests[state.nextIndex]);

  const results: NonNullable<RunResult['results']> = [];
  let first = true;
  for (const channel of state.channels) {
    // Spread the Meta calls out (a burst of them has been refused as "application request limit reached").
    if (state.mode === 'live' && !first && (channel === 'instagram' || channel === 'threads')) await sleep(timing.gap);
    first = false;
    if (state.mode === 'dry') { results.push({ channel, status: 'dry', detail: textFor(channel, post) }); await log(env.DB, now, post.slug, channel, 'dry', 'dry run: nothing was sent'); continue; }
    try {
      if (!(await configured(env, channel))) throw new Error('channel is not set up');
      const id = await PUBLISH[channel](env, post);
      results.push({ channel, status: 'ok', detail: id });
      await log(env.DB, now, post.slug, channel, 'ok', id);
    } catch (e) {
      results.push({ channel, status: 'error', detail: (e as Error).message });
      await log(env.DB, now, post.slug, channel, 'error', (e as Error).message);
    }
  }
  // A live attempt uses up the guest's day, even if a channel failed: repeating could double-post on the others.
  if (state.mode === 'live') { await setState(env.DB, inMatchups ? 'matchup_index' : 'next_index', String((inMatchups ? state.matchupIndex : state.nextIndex) + 1)); await setState(env.DB, 'last_run_date', date); }
  return { slug: post.slug, results, note: note ?? undefined };
}

/** Sends one already-attempted post again on a single channel, without moving the cycle. Only a post whose latest attempts on that
 *  channel failed: one that never ran or already went out is refused, so this cannot post anything twice. */
export async function retryChannel(env: Env, now: Date, slug: string, channel: Channel): Promise<RunResult> {
  if (!env.DB) return { skipped: 'no database' };
  const tries = (await recentLog(env.DB, 200)).filter((r) => r.slug === slug && r.channel === channel && r.status !== 'dry');
  if (!tries.length) return { skipped: 'no failed attempt to retry' };
  if (tries.some((r) => r.status === 'ok')) return { skipped: 'already posted' };
  const matchup = (await loadMatchups(env).catch(() => [] as Matchup[])).find((m) => m.slug === slug);
  const guest = matchup ? undefined : (await loadGuests(env)).find((g) => g.slug === slug);
  const post = matchup ? matchupPost(matchup) : guest ? buildPost(guest) : null;
  if (!post) return { skipped: 'unknown post' };
  await refreshThreads(env, now);
  try {
    if (!(await configured(env, channel))) throw new Error('channel is not set up');
    const id = await PUBLISH[channel](env, post);
    await log(env.DB, now, slug, channel, 'ok', id);
    return { slug, results: [{ channel, status: 'ok', detail: id }] };
  } catch (e) {
    await log(env.DB, now, slug, channel, 'error', (e as Error).message);
    return { slug, results: [{ channel, status: 'error', detail: (e as Error).message }] };
  }
}

export const textFor = (channel: Channel, post: Post) => (channel === 'x' ? post.x : channel === 'threads' ? post.threads : channel === 'instagram' ? post.instagram : post.long);

/** What the admin page shows: settings, what is set up, the next post as each channel would get it, and the recent attempts. */
export async function status(env: Env, now: Date) {
  const db = env.DB!;
  const state = await getState(db);
  const guests = await loadGuests(env).catch(() => [] as SocialGuest[]);
  const next = guests[state.nextIndex];
  const matchup = next ? undefined : (await loadMatchups(env).catch(() => [] as Matchup[]))[state.matchupIndex];
  const post = next ? buildPost(next) : matchup ? matchupPost(matchup) : null;
  const channels = await Promise.all(CHANNELS.map(async (c) => ({ channel: c, configured: await configured(env, c), enabled: state.channels.includes(c), text: post ? textFor(c, post) : null })));
  return {
    state, now: helsinki(now), guests: guests.map((g, i) => ({ slug: g.slug, name: g.name, done: i < state.nextIndex })),
    next: post ? { slug: post.slug, name: post.name, image: post.image } : null, channels, log: await recentLog(db),
  };
}

export interface Announcement { slug: string; image: string; story?: string; alt: string; long: string; instagram: string; threads: string; /** Facebook and Threads post the text with this link (a link card); Instagram posts the picture. */ link: string; channels: Channel[]; again?: boolean }

/** One-off post (a news article, say) on Facebook, Instagram and Threads, separate from the daily guest cycle. Never posts the same slug twice on a channel unless `again` is set. */
export async function announce(env: Env, now: Date, a: Announcement): Promise<RunResult> {
  if (!env.DB) return { skipped: 'no database' };
  const post: Post = { slug: a.slug, name: a.slug, image: a.image, story: a.story ?? '', alt: a.alt, long: a.long, instagram: a.instagram, threads: a.threads, x: '' };
  const done = new Set((await recentLog(env.DB, 200)).filter((r) => r.slug === a.slug && r.status === 'ok').map((r) => r.channel));
  const results: NonNullable<RunResult['results']> = [];
  let first = true;
  for (const channel of a.channels) {
    if (done.has(channel) && !a.again) { results.push({ channel, status: 'skipped', detail: 'already posted (use again to repeat)' }); continue; }
    if (!first && (channel === 'instagram' || channel === 'threads')) await sleep(timing.gap);
    first = false;
    try {
      if (!(await configured(env, channel))) throw new Error('channel is not set up');
      const id = channel === 'facebook' ? await facebookLink(env, a.long, a.link) : channel === 'threads' ? await threadsLink(env, a.threads, a.link) : await PUBLISH[channel](env, post);
      results.push({ channel, status: 'ok', detail: id });
      await log(env.DB, now, post.slug, channel, 'ok', id);
    } catch (e) {
      results.push({ channel, status: 'error', detail: (e as Error).message });
      await log(env.DB, now, post.slug, channel, 'error', (e as Error).message);
    }
  }
  return { slug: post.slug, results };
}
