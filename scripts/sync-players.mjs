// Copies the entry list from chess-results.com into src/data/registered-players.json (the Players page).
//
//   node scripts/sync-players.mjs            update the file
//   node scripts/sync-players.mjs --check    only report
//
// The tournament address is chessResultsUrl in src/data/site.ts (or the environment variable CHESS_RESULTS_URL). The file
// is only rewritten when the list has changed, and a page that cannot be read or understood never empties a list that
// already has players: the run fails and the file stays as it was. Run on a schedule by .github/workflows/players-sync.yml.

import { readFile, writeFile } from 'node:fs/promises';
import { parseStartList, startListUrl, samePlayers } from './chess-results-players.mjs';

const FILE = new URL('../src/data/registered-players.json', import.meta.url);
const checkOnly = process.argv.includes('--check');

async function tournamentUrl() {
  if (process.env.CHESS_RESULTS_URL) return process.env.CHESS_RESULTS_URL;
  const site = await readFile(new URL('../src/data/site.ts', import.meta.url), 'utf8');
  const m = site.match(/chessResultsUrl:\s*'([^']+)'/);
  if (!m) throw new Error('No chessResultsUrl in src/data/site.ts (and no CHESS_RESULTS_URL).');
  return m[1];
}

async function fetchPage(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; NordicChessFestival-site/1.0; +https://nordicchess.fi)', 'accept-language': 'en' },
      });
      if (res.ok) return await res.text();
      last = new Error(`HTTP ${res.status}`);
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
  throw last;
}

const url = startListUrl(await tournamentUrl());
const html = await fetchPage(url);
const players = parseStartList(html);
if (players === null) throw new Error(`The page at ${url} has no starting-rank list (the layout may have changed).`);

const current = JSON.parse(await readFile(FILE, 'utf8'));
if (players.length === 0 && current.players.length > 0) {
  throw new Error('The page lists no players but the site has some: leaving the list as it is. Check chess-results.');
}
if (samePlayers(current.players, players)) {
  console.log(`No change: ${players.length} players.`);
} else {
  const next = { updatedAt: new Date().toISOString(), players };
  console.log(`${checkOnly ? 'Would update' : 'Updated'}: ${current.players.length} -> ${players.length} players.`);
  if (!checkOnly) await writeFile(FILE, JSON.stringify(next, null, 2) + '\n');
}
