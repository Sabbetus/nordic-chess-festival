// Reads the starting-rank list of a tournament on chess-results.com (the page the head arbiter publishes) into the list the
// site's Players page shows. No dependencies. The parsing is separate from the fetching so that it can be tested.

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  Scaron: 'Š', scaron: 'š', Zcaron: 'Ž', zcaron: 'ž', OElig: 'Œ', oelig: 'œ', Yuml: 'Ÿ',
};
// The Latin-1 names, in code point order from U+00A0.
'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
  .split(' ')
  .forEach((name, i) => { ENTITIES[name] = String.fromCharCode(0xa0 + i); });
ENTITIES.nbsp = ' ';

export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e] ?? all;
  });
}

const text = (html) => decode(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * The players in a chess-results "starting rank" page, in the order of the page (by rating). Returns null when the page has
 * no list table at all (the page layout changed, or this is an error page), and [] when the list is empty.
 */
export function parseStartList(html) {
  const start = html.indexOf('<table class="CRs1"');
  if (start < 0) return null;
  const end = html.indexOf('</table>', start);
  const rows = [...html.slice(start, end).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  const cells = (row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => text(m[1]));
  const head = rows.map(cells).find((c) => c.includes('Name') && c.includes('FED'));
  if (!head) return null;
  const col = (name) => head.indexOf(name);
  // The title has no heading: it is the cell just before the name.
  const iName = col('Name');
  const iFed = col('FED');
  const iRating = col('RtgI');
  const players = [];
  for (const row of rows) {
    const c = cells(row);
    if (c.length !== head.length || c === head || !/^\d+$/.test(c[0])) continue;
    const name = c[iName];
    if (!name) continue;
    const rating = iRating >= 0 ? parseInt(c[iRating], 10) : 0;
    const player = { name, fed: c[iFed] };
    if (c[iName - 1]) player.title = c[iName - 1];
    if (rating > 0) player.rating = rating;
    players.push(player);
  }
  return players;
}

/** The address of the starting-rank page of a tournament (every row, English, without the long details). */
export function startListUrl(tournamentUrl) {
  const u = new URL(tournamentUrl);
  u.search = '';
  u.hash = '';
  u.searchParams.set('lan', '1');
  u.searchParams.set('art', '0');
  u.searchParams.set('zeilen', '99999');
  u.searchParams.set('turdet', 'NO');
  u.searchParams.set('flag', '30');
  return u.href;
}

/** True when two player lists are the same (the update time is not part of the comparison). */
export const samePlayers = (a, b) => JSON.stringify(a) === JSON.stringify(b);
