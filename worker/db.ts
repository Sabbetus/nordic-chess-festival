import type { D1Like } from './types.ts';

export interface RegistrationRow {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  fide_id: string | null;
  title: string | null;
  rating: number | null;
  birth_year: number;
  federation: string;
  locale: string;
  band: string;
  discount: string;
  bus: number;
  entry_cents: number;
  bus_cents: number;
  total_cents: number;
  paid_on: string;
  payment_status: string;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  paid_at: string | null;
  refunded_cents: number;
  review_status: string;
  note: string | null;
  accepted_terms_at: string;
}

const COLUMNS: (keyof RegistrationRow)[] = [
  'id', 'created_at', 'name', 'email', 'phone', 'fide_id', 'title', 'rating', 'birth_year', 'federation', 'locale',
  'band', 'discount', 'bus', 'entry_cents', 'bus_cents', 'total_cents', 'paid_on', 'payment_status',
  'stripe_session_id', 'stripe_payment_intent', 'paid_at', 'refunded_cents', 'review_status', 'note', 'accepted_terms_at',
];

export async function insertRegistration(db: D1Like, row: RegistrationRow): Promise<void> {
  const sql = `INSERT INTO registrations (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`;
  await db.prepare(sql).bind(...COLUMNS.map((c) => row[c])).run();
}

/** Someone already registered (paid, or free and not rejected) with the same FIDE ID. */
export async function findDuplicate(db: D1Like, who: { fideId: string }): Promise<{ id: string } | null> {
  const live = `payment_status IN ('paid', 'not_required') AND review_status != 'rejected'`;
  return db.prepare(`SELECT id FROM registrations WHERE fide_id = ? AND ${live} LIMIT 1`).bind(who.fideId).first<{ id: string }>();
}

export async function attachSession(db: D1Like, id: string, sessionId: string): Promise<void> {
  await db.prepare('UPDATE registrations SET stripe_session_id = ? WHERE id = ?').bind(sessionId, id).run();
}

export async function deleteRegistration(db: D1Like, id: string): Promise<void> {
  await db.prepare('DELETE FROM registrations WHERE id = ?').bind(id).run();
}

export async function deleteStalePending(db: D1Like, olderThanIso: string): Promise<void> {
  await db.prepare(`DELETE FROM registrations WHERE payment_status = 'pending' AND created_at < ?`).bind(olderThanIso).run();
}

/** Marks a pending registration as paid. Safe to call twice for the same event. */
export async function markPaid(db: D1Like, sessionId: string, paymentIntent: string | null, paidAt: string): Promise<boolean> {
  const before = await db.prepare('SELECT id FROM registrations WHERE stripe_session_id = ? AND payment_status = ?').bind(sessionId, 'pending').first();
  if (!before) return false;
  await db
    .prepare(`UPDATE registrations SET payment_status = 'paid', stripe_payment_intent = ?, paid_at = ? WHERE stripe_session_id = ? AND payment_status = 'pending'`)
    .bind(paymentIntent, paidAt, sessionId)
    .run();
  return true;
}

/** The email of the registration a Stripe session belongs to (for the newsletter sync). */
export async function emailForSession(db: D1Like, sessionId: string): Promise<string | null> {
  const row = await db.prepare('SELECT email FROM registrations WHERE stripe_session_id = ?').bind(sessionId).first<{ email: string }>();
  return row?.email ?? null;
}

export async function applyRefund(db: D1Like, paymentIntent: string, refundedCents: number, totalCents: number): Promise<void> {
  const status = refundedCents >= totalCents ? 'refunded' : refundedCents > 0 ? 'partially_refunded' : 'paid';
  await db
    .prepare('UPDATE registrations SET refunded_cents = ?, payment_status = ? WHERE stripe_payment_intent = ?')
    .bind(refundedCents, status, paymentIntent)
    .run();
}

/**
 * The registrations the organiser asks for, oldest first. By default only real entries: paid or free ones. Unpaid attempts, cancelled
 * (refunded, wholly or partly) and removed registrations come only when asked for: added with `include`, or instead of the entries
 * with `only` (for example the unpaid ones, to follow up).
 */
export async function listRegistrations(
  db: D1Like,
  include: { unpaid?: boolean; refunded?: boolean; removed?: boolean; only?: ('unpaid' | 'refunded')[] } = {},
): Promise<RegistrationRow[]> {
  const where: string[] = [];
  if (!include.removed) where.push(`review_status != 'rejected'`);
  if (include.only?.length) {
    const kinds = include.only.map((k) => (k === 'unpaid' ? `payment_status = 'pending'` : `payment_status IN ('refunded', 'partially_refunded')`));
    where.push(`(${kinds.join(' OR ')})`);
  } else {
    if (!include.unpaid) where.push(`payment_status != 'pending'`);
    if (!include.refunded) where.push(`payment_status NOT IN ('refunded', 'partially_refunded')`);
  }
  const { results } = await db.prepare(`SELECT * FROM registrations ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at ASC`).all<RegistrationRow>();
  return results;
}

/** Organiser review. A new name (for the entry list, badge and so on) replaces the FIDE name; the old one is kept in the note. */
export async function updateReview(db: D1Like, id: string, reviewStatus: string, note: string | null, name: string | null = null): Promise<boolean> {
  const row = await db.prepare('SELECT name FROM registrations WHERE id = ?').bind(id).first<{ name: string }>();
  if (!row) return false;
  let finalNote = note;
  let finalName = row.name;
  if (name && name !== row.name) {
    finalName = name;
    const trail = `Name changed by organiser, was "${row.name}".`;
    finalNote = note && !note.includes(trail) ? `${note} ${trail}` : note ?? trail;
  }
  await db.prepare('UPDATE registrations SET review_status = ?, note = ?, name = ? WHERE id = ?').bind(reviewStatus, finalNote, finalName, id).run();
  return true;
}
