// The words of the daily "meet our guest" posts. Pure functions, so the limits of each network can be tested.

export const SITE = 'https://nordicchess.fi';
const EVENT = 'Join us in Kangasala in June!';
const HASHTAGS = '#chess #NordicChessFestival';

/** Guests' accounts, mentioned next to their names on that network only (handles differ between networks). */
export const HANDLES: Record<'x' | 'threads' | 'instagram', Record<string, string>> = {
  x: { 'Eric Rosen': '@IM_Rosen' },
  threads: { 'Alexandra Prado': '@alexandra.chess', 'Eric Rosen': '@iamericrosen' },
  instagram: { 'Alexandra Prado': '@alexandra.chess', 'Eric Rosen': '@iamericrosen', 'Alba de Lomas Busquets': '@albadelomass' },
};
const tagged = (name: string, on: keyof typeof HANDLES) => (HANDLES[on][name] ? `${name} ${HANDLES[on][name]}` : name);

export interface SocialGuest {
  slug: string;
  name: string;
  tagline: string;
  /** The first paragraph of the English bio. */
  bio: string;
}

export interface Post {
  slug: string;
  name: string;
  /** Public address of the 1080×1350 picture. */
  image: string;
  /** Public address of the 1080×1920 picture for Instagram stories. */
  story: string;
  alt: string;
  /** Facebook and LinkedIn: no hashtags. */
  long: string;
  /** Instagram: "Link in bio" instead of the URL (not clickable in captions), and hashtags (common there). */
  instagram: string;
  /** Threads: at most 500 characters. */
  threads: string;
  /** X: at most 280 characters, a link counting as 23. */
  x: string;
}

export const THREADS_LIMIT = 500;
export const X_LIMIT = 280;
/** X counts every link as 23 characters, whatever its length. */
export const X_LINK_LENGTH = 23;

const sentence = (s: string) => { const t = s.trim(); return /[.!?…]$/.test(t) ? t : `${t}.`; };

/** Cuts at the last full sentence that fits; failing that at a word, with an ellipsis. */
export function trimTo(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (stop > max * 0.4) return head.slice(0, stop + 1);
  const space = head.lastIndexOf(' ');
  return `${head.slice(0, Math.max(space, 0)).replace(/[,;:\s]+$/, '')}…`;
}

/** The length X counts: links weigh 23 characters. */
/** For X, where there is no "read more" to follow an ellipsis: ends at a full sentence or at a comma (closed with a full stop), whichever keeps more. */
export function trimClean(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  const comma = head.lastIndexOf(', ');
  const bySentence = stop > 0 ? head.slice(0, stop + 1) : '';
  const byComma = comma > 0 && comma + 1 <= max ? `${head.slice(0, comma)}.` : '';
  const best = byComma.length > bySentence.length ? byComma : bySentence;
  return best.length >= 40 ? best : trimTo(text, max);
}

export function xLength(text: string): number {
  return Array.from(text.replace(/https?:\/\/\S+/g, 'x'.repeat(X_LINK_LENGTH))).length;
}

export function buildPost(g: SocialGuest): Post {
  const head = `Meet our guest: ${g.name}\n\n${sentence(g.tagline)}\n\n`;
  const tail = `\n\n${EVENT}\n\n${SITE}`;
  const long = `${head}${g.bio}${tail}`;
  const instagram = `${head.replace(g.name, () => tagged(g.name, 'instagram'))}${g.bio}\n\n${EVENT}\n\nLink in bio\n\n${HASHTAGS}`; // links in captions are not clickable

  const threadsHead = head.replace(g.name, () => tagged(g.name, 'threads'));
  const threadsRoom = THREADS_LIMIT - threadsHead.length - tail.length;
  const threads = threadsRoom >= 80 ? `${threadsHead}${trimTo(g.bio, threadsRoom)}${tail}` : `${threadsHead.trimEnd()}${tail}`.slice(0, THREADS_LIMIT);

  // X: same shape as the other posts, the bio trimmed to what is left of the 280 characters.
  const xStart = `Meet our guest: ${tagged(g.name, 'x')}\n\n${sentence(g.tagline)}\n\n`;
  const xEnd = `\n\nLink in bio\n${HASHTAGS}`;
  const xRoom = X_LIMIT - xLength(xStart) - xLength(xEnd);
  const x = xRoom >= 40 ? `${xStart}${trimClean(g.bio, xRoom)}${xEnd}` : `${xStart.trimEnd()}${xEnd}`;

  return {
    slug: g.slug,
    name: g.name,
    image: `${SITE}/social/guests/${g.slug}.jpg`,
    story: `${SITE}/social/stories/${g.slug}.jpg`,
    alt: `${g.name}, a guest at the Nordic Chess Festival`,
    long, instagram, threads, x,
  };
}
