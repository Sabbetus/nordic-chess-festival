import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode, parseStartList, samePlayers, startListUrl } from '../scripts/chess-results-players.mjs';

const page = (rows: string) => `<html><body><h2>Starting rank</h2>
<table class="CRs1" border="0"><tr class="CRg1b"><th class="CRc">No.</th><th class="CRc">&nbsp;</th><th class="CR"></th><th class="CR">Name</th><th class="CRr">FideID</th><th class="CR">FED</th><th class="CRr">RtgI</th><th class="CRr">RtgN</th><th class="CRc">sex</th><th class="CR">Club/City</th></tr>${rows}</table><table><tr><td>other</td></tr></table></body></html>`;
const row = (no: number, title: string, name: string, id: string, fed: string, rating: number) =>
  `<tr class="CRg2 ${fed}"><td class="CRc">${no}</td><td class="CR"><div class="tn_${fed}"></div></td><td class="CR">${title}</td><td class="CR"><a Class="CRdb" href="x?snr=${no}">${name}</a></td><td><a href="http://ratings.fide.com/profile/${id}">${id}</a></td><td class="CR">${fed}</td><td class="CRr">${rating}</td><td class="CRr">0</td><td></td><td class="CR"></td></tr>`;

test('reads title, name, federation and rating, in the order of the page', () => {
  const html = page(row(1, 'GM', 'Short, Nigel D', '400025', 'ENG', 2594) + row(2, '', 'Virtanen, Ville', '999', 'FIN', 0) + row(3, 'WIM', 'Nyb&auml;ck, Tomi', '503142', 'FIN', 2570));
  assert.deepEqual(parseStartList(html), [
    { name: 'Short, Nigel D', fed: 'ENG', title: 'GM', rating: 2594 },
    { name: 'Virtanen, Ville', fed: 'FIN' },
    { name: 'Nybäck, Tomi', fed: 'FIN', title: 'WIM', rating: 2570 },
  ]);
});

test('an empty list is empty, and a page without the list table is not a list at all', () => {
  assert.deepEqual(parseStartList(page('')), []);
  assert.equal(parseStartList('<html><body>Server busy</body></html>'), null);
});

test('HTML entities are decoded', () => {
  assert.equal(decode('Nyb&auml;ck &amp; Sipil&auml; &#353;&#x161; &Scaron; &unknown;'), 'Nybäck & Sipilä šš Š &unknown;');
});

test('the starting-rank address asks for every row of the tournament', () => {
  const u = new URL(startListUrl('https://s3.chess-results.com/tnr1555161.aspx?lan=2&art=9#x'));
  assert.equal(u.pathname, '/tnr1555161.aspx');
  assert.equal(u.searchParams.get('art'), '0');
  assert.equal(u.searchParams.get('zeilen'), '99999');
  assert.equal(u.searchParams.get('lan'), '1');
});

test('two lists with the same players are the same', () => {
  assert.equal(samePlayers([{ name: 'A', fed: 'FIN' }], [{ name: 'A', fed: 'FIN' }]), true);
  assert.equal(samePlayers([{ name: 'A', fed: 'FIN' }], [{ name: 'A', fed: 'SWE' }]), false);
});
