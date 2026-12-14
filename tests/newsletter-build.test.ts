import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIssue, renderEmail, forPreview } from '../newsletter/build.ts';

const issue = (body: string, head = 'title: Hello\ndate: 2027-01-05\nsummary: Short and sweet') => parseIssue(`---\n${head}\n---\n${body}`);

test('front matter: title, date and the summary as the preview text; a preheader wins', () => {
  const i = issue('Text');
  assert.deepEqual([i.title, i.date, i.preheader], ['Hello', '2027-01-05', 'Short and sweet']);
  assert.equal(issue('Text', 'title: T\npreheader: Mine\nsummary: Other').preheader, 'Mine');
  assert.equal(issue('Text', 'title: "Quoted: title"').title, 'Quoted: title');
  assert.throws(() => parseIssue('no front matter'));
  assert.throws(() => parseIssue('---\ndate: 2027-01-01\n---\nx'));
});

test('relative links and images become full addresses; a link titled "button" becomes a button', () => {
  const html = renderEmail(issue('[Register](/register/ "button")\n\nSee the [guests](/guests/).\n\n![Alt](/newsletter/a.jpg)'));
  assert.match(html, /href="https:\/\/nordicchess\.fi\/register\/"/);
  assert.match(html, /href="https:\/\/nordicchess\.fi\/guests\/"/);
  assert.match(html, /src="https:\/\/nordicchess\.fi\/newsletter\/a\.jpg"/);
  assert.match(html, /Register &rarr;/);
});

test('raw HTML and scripts in the text are shown as text, line breaks work', () => {
  const html = renderEmail(issue('<script>alert(1)</script>\n\nOne<br>Two'));
  assert.ok(!html.includes('<script>alert'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /One<br>Two/);
});

test('the email carries the unsubscribe and view-in-browser tags, and the preview does not', () => {
  const html = renderEmail(issue('Text'));
  assert.match(html, /\{\$unsubscribe\}/);
  assert.match(html, /\{\$url\}/);
  assert.ok(!forPreview(html).includes('{$'));
  assert.match(html, /<title>Hello<\/title>/);
});
