import type { D1Like } from '../types.ts';

export type Mode = 'off' | 'dry' | 'live';
export const CHANNELS = ['facebook', 'instagram', 'threads', 'x', 'linkedin'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface State { mode: Mode; channels: Channel[]; nextIndex: number; /** Which match-up post is next, once all guests have been introduced. */ matchupIndex: number; lastRunDate: string | null }

export async function getState(db: D1Like): Promise<State> {
  const rows = (await db.prepare('SELECT key, value FROM social_state').all<{ key: string; value: string }>()).results;
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const mode = m.get('mode');
  return {
    mode: mode === 'dry' || mode === 'live' ? mode : 'off',
    channels: (m.get('channels') ?? '').split(',').filter((c): c is Channel => (CHANNELS as readonly string[]).includes(c)),
    nextIndex: Number(m.get('next_index') ?? 0) || 0,
    matchupIndex: Number(m.get('matchup_index') ?? 0) || 0,
    lastRunDate: m.get('last_run_date') ?? null,
  };
}

export async function setState(db: D1Like, key: string, value: string): Promise<void> {
  await db.prepare('INSERT INTO social_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export interface Token { value: string; expiresAt: string | null }

export async function getToken(db: D1Like, name: string): Promise<Token | null> {
  const row = await db.prepare('SELECT value, expires_at FROM social_tokens WHERE name = ?').bind(name).first<{ value: string; expires_at: string | null }>();
  return row ? { value: row.value, expiresAt: row.expires_at } : null;
}

export async function saveToken(db: D1Like, name: string, value: string, expiresAt: string | null, now: Date): Promise<void> {
  await db.prepare('INSERT INTO social_tokens (name, value, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at, updated_at = excluded.updated_at')
    .bind(name, value, expiresAt, now.toISOString()).run();
}

export async function log(db: D1Like, now: Date, slug: string, channel: string, status: 'ok' | 'error' | 'dry', detail: string): Promise<void> {
  await db.prepare('INSERT INTO social_log (at, slug, channel, status, detail) VALUES (?, ?, ?, ?, ?)').bind(now.toISOString(), slug, channel, status, detail.slice(0, 2000)).run();
}

export async function recentLog(db: D1Like, limit = 30) {
  return (await db.prepare('SELECT at, slug, channel, status, detail FROM social_log ORDER BY id DESC LIMIT ?').bind(limit).all<{ at: string; slug: string; channel: string; status: string; detail: string }>()).results;
}
