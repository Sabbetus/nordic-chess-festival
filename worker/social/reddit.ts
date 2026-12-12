// Finding Reddit threads worth answering (docs/reddit-monitoring.md). Reddit blocks cloud servers, so the threads are fetched
// by an Apify actor (a scraper that runs on Apify's servers). New threads are kept in the database, once each, and Claude reads
// them through /api/social/reddit/inbox and drafts replies. Nothing is ever posted to Reddit from here.
import type { D1Like, Env } from '../types.ts';
import { ApiError } from './tokens.ts';

const ACTOR = 'automation-lab~reddit-scraper';
/** Each run looks at the last 13 hours (runs are 12 hours apart; the hour of overlap is harmless: a thread is stored once). */
export const WINDOW = '13 hours';

export interface Search { name: string; input: Record<string, unknown> }

const QUESTIONS = ['tournament', 'festival', 'OTB', 'where to play', 'chess calendar', 'etiquette', 'FIDE', 'norm', 'organizing'];
const base = { sort: 'new', postedAfter: WINDOW, includeComments: false, includeNsfw: false };

/** What is looked for. One actor run each; a run is charged per post it returns (plus a tiny start fee), so keep the caps low. */
export const SEARCHES: Search[] = [
  { name: 'tournamentchess', input: { ...base, urls: ['https://www.reddit.com/r/TournamentChess/'], maxPostsPerSource: 40 } },
  { name: 'chess', input: { ...base, searchSubreddit: 'chess', searchQueries: QUESTIONS, maxPostsPerSource: 10 } },
  { name: 'chessbeginners', input: { ...base, searchSubreddit: 'chessbeginners', searchQueries: ['tournament', 'OTB', 'first tournament', 'where to play', 'chess calendar', 'festival', 'etiquette', 'FIDE', 'over the board'], maxPostsPerSource: 10 } },
  { name: 'finland', input: { ...base, searchSubreddit: 'Finland', searchQueries: ['chess'], maxPostsPerSource: 10 } },
  { name: 'suomi', input: { ...base, searchSubreddit: 'suomi', searchQueries: ['shakki', 'shakkiturnaus'], maxPostsPerSource: 10 } },
  { name: 'brands', input: { ...base, searchQueries: ['"nordicchess"', '"chessherald"', '"chesstournamentcalendar"', '"nordic chess festival"', '"nordicchess.fi"'], maxPostsPerSource: 10 } },
];

export interface Thread { postId: string; subreddit: string; title: string; body: string; author: string; url: string; postedAt: string }

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Turns one record from the actor into a thread; null for anything that is not a post (comments, empty records). */
export function normalise(item: Record<string, any>): Thread | null {
  const url = str(item.url) || str(item.permalink) || str(item.postUrl);
  const title = str(item.title);
  if (!url || !title) return null;
  const fromUrl = /\/comments\/([a-z0-9]+)/i.exec(url)?.[1];
  const postId = str(item.id) || str(item.postId) || fromUrl || url;
  const created = item.createdAt ?? item.createdUtc ?? item.created_utc;
  const postedAt = typeof created === 'number' ? new Date(created * (created < 1e12 ? 1000 : 1)).toISOString() : str(created);
  return {
    postId: postId.replace(/^t3_/, ''),
    subreddit: str(item.subreddit) || str(item.communityName) || /\/r\/([^/]+)/i.exec(url)?.[1] || '',
    title: title.slice(0, 300),
    body: (str(item.selfText) || str(item.body) || str(item.text)).slice(0, 2000),
    author: str(item.author) || str(item.authorName),
    url: url.startsWith('http') ? url : `https://www.reddit.com${url}`,
    postedAt,
  };
}

/** One actor run, waiting for its result. The token is only ever in the request header, never in a message. */
export async function runActor(env: Env, input: Record<string, unknown>): Promise<Record<string, any>[]> {
  if (!env.APIFY_TOKEN) throw new ApiError('APIFY_TOKEN is not set');
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=150&format=json&clean=true`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.APIFY_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const text = await res.text();
  if (!res.ok) throw new ApiError(`Apify ${res.status}: ${text.slice(0, 300)}`);
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ApiError(`Apify answered with something that is not JSON: ${text.slice(0, 120)}`); }
  return Array.isArray(data) ? (data as Record<string, any>[]) : [];
}

export async function ensureTable(db: D1Like): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS reddit_threads (
    post_id TEXT PRIMARY KEY, subreddit TEXT, title TEXT NOT NULL, body TEXT, author TEXT, url TEXT NOT NULL,
    posted_at TEXT, found_at TEXT NOT NULL, source TEXT, status TEXT NOT NULL DEFAULT 'new')`).run();
}

export interface ScanResult { searches: { name: string; fetched: number; added: number; error?: string }[]; added: number }

/** Runs the searches, stores each new thread once. A search that fails is reported; the others still run. */
export async function scan(env: Env, now: Date, searches: Search[] = SEARCHES): Promise<ScanResult> {
  const db = env.DB!;
  await ensureTable(db);
  const out: ScanResult = { searches: [], added: 0 };
  for (const s of searches) {
    try {
      const items = await runActor(env, s.input);
      let added = 0;
      for (const item of items) {
        const t = normalise(item);
        if (!t) continue;
        const seen = await db.prepare('SELECT 1 AS x FROM reddit_threads WHERE post_id = ?').bind(t.postId).first<{ x: number }>();
        if (seen) continue;
        await db.prepare('INSERT INTO reddit_threads (post_id, subreddit, title, body, author, url, posted_at, found_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(t.postId, t.subreddit, t.title, t.body, t.author, t.url, t.postedAt, now.toISOString(), s.name).run();
        added++;
      }
      out.searches.push({ name: s.name, fetched: items.length, added });
      out.added += added;
    } catch (e) { out.searches.push({ name: s.name, fetched: 0, added: 0, error: (e as Error).message }); }
  }
  return out;
}

export async function inbox(db: D1Like, status = 'new', limit = 50) {
  await ensureTable(db);
  return (await db.prepare('SELECT post_id, subreddit, title, body, author, url, posted_at, found_at, source, status FROM reddit_threads WHERE status = ? ORDER BY found_at DESC, posted_at DESC LIMIT ?')
    .bind(status, Math.min(Math.max(limit, 1), 200)).all<Record<string, string>>()).results;
}

export async function mark(db: D1Like, ids: string[], status: 'drafted' | 'skipped' | 'new'): Promise<number> {
  await ensureTable(db);
  let n = 0;
  for (const id of ids.slice(0, 200)) { await db.prepare('UPDATE reddit_threads SET status = ? WHERE post_id = ?').bind(status, id).run(); n++; }
  return n;
}
