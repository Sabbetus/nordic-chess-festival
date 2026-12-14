// Builds a newsletter email (HTML) from a Markdown file: either an issue in newsletter/issues/ or a news article from
// src/content/news/en/, so a news item can be sent as it is. See docs/newsletter-setup.md.
//
//   npm run newsletter -- newsletter/issues/2026-12-example.md
//
// Writes newsletter/out/<name>.html (paste it into MailerLite's custom HTML editor) and <name>.preview.html (open it in a browser).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { marked, type Tokens } from 'marked';
import { site } from '../src/data/site.ts';
import { rules } from '../src/data/fees.ts';
import { schedule } from '../src/data/schedule.ts';

export const SITE = site.url;

// Colours and fonts of the website. Email clients ignore web fonts (except Apple Mail), so every stack ends in a safe font.
const C = { black: '#0a0a0a', card: '#111111', card2: '#181818', ice: '#7ec8e3', iceBright: '#a8dced', white: '#f0ede8', muted: '#b0b0b0', muted2: '#8c8c8c', line: '#2a2a2a' };
const SERIF = `'Gilda Display', Georgia, 'Times New Roman', serif`;
const SANS = `'DM Sans', Arial, Helvetica, sans-serif`;

/**
 * Gmail's dark mode (the phone app especially) turns a light button with dark text into a dark button with white text. A gradient
 * background image is left alone by it, so the button keeps the brand colours. The plain background colour stays as the fallback.
 */
const KEEP_ICE = `background-image:linear-gradient(${C.ice},${C.ice});`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Links and images in the Markdown may be written as /register/ or /newsletter/pic.jpg: emails need full addresses. */
export const absolute = (url: string) => (url.startsWith('/') && !url.startsWith('//') ? SITE + url : url);

// ---- Facts that every issue can use: write {{players}}, {{countries}}, {{daysToStart}}, {{daysToEarlyBird}} or {{earlyBirdDate}} in the
// text and the numbers are filled in when the email is built (from the entry list on the Players page and from the fees and schedule data).
export interface Facts { players: number; countries: number; daysToStart: number; daysToEarlyBird: number; earlyBirdDate: string }

const DAY = 86_400_000;
const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;

export function facts(today: string, players: { fed: string }[]): Facts {
  const start = schedule.find((i) => i.kind === 'round')!.date;
  return {
    players: players.length,
    countries: new Set(players.map((p) => p.fed)).size,
    daysToStart: dayNumber(start) - dayNumber(today),
    daysToEarlyBird: dayNumber(rules.earlyBirdDeadline) - dayNumber(today),
    earlyBirdDate: new Date(rules.earlyBirdDeadline + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  };
}

/** Replaces {{name}} with its value. An unknown name is an error, so a typo never reaches the subscribers. */
export function fillFacts(text: string, f: Facts): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => {
    if (!(name in f)) throw new Error(`Unknown fact {{${name}}}. Known: ${Object.keys(f).join(', ')}.`);
    return String(f[name as keyof Facts]);
  });
}

export interface Issue { title: string; preheader: string; date: string; image: string; imageAlt: string; body: string }

/** Front matter is simple `key: value` lines between two `---` lines. */
export function parseIssue(source: string): Issue {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!m) throw new Error('The file must start with a front matter block (--- title: ... ---).');
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  if (!meta.title) throw new Error('The front matter needs a title (it is also the email subject).');
  return {
    title: meta.title,
    // The grey preview text shown next to the subject in the inbox. News articles have a `summary`; use that when there is no `preheader`.
    preheader: meta.preheader ?? meta.summary ?? '',
    date: meta.date ?? '',
    image: meta.image ?? '',
    imageAlt: meta.imageAlt ?? '',
    body: m[2],
  };
}

// Markdown → email HTML with every style inline (many email clients drop <style> blocks).
const renderer = new marked.Renderer();
const inline = (t: Tokens.Generic[], self: { parser: { parseInline(t: Tokens.Generic[]): string } }) => self.parser.parseInline(t);
renderer.heading = function ({ tokens, depth }) {
  const size = depth <= 2 ? 24 : 18;
  return `<h${depth + 1} style="margin:32px 0 12px;font-family:${SERIF};font-weight:400;font-size:${size}px;line-height:1.25;color:${C.white};">${inline(tokens, this)}</h${depth + 1}>`;
};
renderer.paragraph = function ({ tokens }) {
  // A paragraph that holds only a link titled "button" becomes a button: [Register now](/register/ "button")
  if (tokens.length === 1 && tokens[0].type === 'link' && (tokens[0] as Tokens.Link).title === 'button') {
    const l = tokens[0] as Tokens.Link;
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;"><tr><td bgcolor="${C.ice}" style="background-color:${C.ice};${KEEP_ICE}border-radius:4px;">` +
      `<a href="${esc(absolute(l.href))}" style="display:inline-block;padding:15px 28px;font-family:${SANS};font-size:13px;font-weight:bold;letter-spacing:1.6px;text-transform:uppercase;color:${C.black} !important;${KEEP_ICE}text-decoration:none;">${esc(l.text)} &rarr;</a></td></tr></table>`;
  }
  return `<p style="margin:0 0 18px;font-family:${SANS};font-size:16px;line-height:1.7;color:${C.muted};">${inline(tokens, this)}</p>`;
};
renderer.strong = function ({ tokens }) { return `<strong style="font-weight:bold;color:${C.white};">${inline(tokens, this)}</strong>`; };
renderer.em = function ({ tokens }) { return `<em>${inline(tokens, this)}</em>`; };
renderer.link = function ({ href, tokens }) { return `<a href="${esc(absolute(href))}" style="color:${C.ice};text-decoration:underline;">${inline(tokens, this)}</a>`; };
renderer.list = function (token) {
  const tag = token.ordered ? 'ol' : 'ul';
  const items = token.items.map((i) => `<li style="margin:0 0 8px;">${this.parser.parse(i.tokens, !!i.loose).replace(/^<p[^>]*>([\s\S]*)<\/p>\s*$/, '$1')}</li>`).join('');
  return `<${tag} style="margin:0 0 18px;padding-left:22px;font-family:${SANS};font-size:16px;line-height:1.7;color:${C.muted};">${items}</${tag}>`;
};
renderer.blockquote = function ({ tokens }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;"><tr><td style="padding:4px 0 4px 18px;border-left:3px solid ${C.ice};">${this.parser.parse(tokens)}</td></tr></table>`;
};
renderer.hr = () => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0;"><tr><td style="border-top:1px solid ${C.line};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
// ![Alt text](/newsletter/pic.jpg "Photo: Someone") puts the title under the picture as a caption.
renderer.image = ({ href, text, title }) =>
  `<img src="${esc(absolute(href))}" alt="${esc(text)}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:4px;margin:24px 0 ${title ? '8px' : '24px'};">` +
  (title ? `<div style="margin:0 0 24px;font-family:${SANS};font-size:12px;line-height:1.5;color:${C.muted2};">${esc(title)}</div>` : '');
renderer.code = ({ text, lang }) => {
  // ```stats: one "value | label" per line (up to four): the figures strip.
  if (lang === 'stats') {
    const cells = text.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((c) => c[0] && c[1]).slice(0, 4);
    const w = Math.floor(100 / cells.length);
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 28px;border:1px solid ${C.line};border-radius:4px;"><tr>` +
      cells.map(([value, label], i) =>
        `<td width="${w}%" align="center" bgcolor="${C.card2}" style="background-color:${C.card2};padding:18px 6px;${i ? `border-left:1px solid ${C.line};` : ''}">` +
        `<div style="font-family:${SERIF};font-size:34px;line-height:1.1;color:${C.ice};">${esc(value)}</div>` +
        `<div style="margin-top:6px;font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${C.muted};">${esc(label)}</div></td>`).join('') +
      `</tr></table>`;
  }
  // ```social: a row of buttons to all the festival's channels.
  if (lang === 'social') {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="font-size:0;line-height:0;">` +
      site.social.map((x) => `<a href="${esc(x.url)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 16px;border:1px solid ${C.ice};border-radius:4px;font-family:${SANS};font-size:13px;letter-spacing:1px;text-transform:uppercase;color:${C.ice} !important;text-decoration:none;">${esc(x.name)}</a>`).join('') +
      `</td></tr></table>`;
  }
  return `<p style="margin:0 0 18px;font-family:${SANS};font-size:16px;color:${C.muted};">${esc(text)}</p>`;
};
renderer.codespan = ({ text }) => esc(text);
// Raw HTML in the Markdown is shown as text, never run. The one exception is a line break.
renderer.html = ({ text }) => (/^<br\s*\/?>$/i.test(text.trim()) ? '<br>' : esc(text));
renderer.br = () => '<br>';

export const renderBody = (markdown: string): string => marked.parse(markdown, { renderer, gfm: true, async: false }) as string;

const longDate = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(iso.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';

export function renderEmail(issue: Issue): string {
  const hero = issue.image
    ? `<tr><td style="padding:0;"><img src="${esc(absolute(issue.image))}" alt="${esc(issue.imageAlt)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>`
    : '';
  const social = site.social.map((s) => `<a href="${esc(s.url)}" style="color:${C.muted};text-decoration:underline;">${esc(s.name)}</a>`).join(' &nbsp;·&nbsp; ');
  const dateLine = longDate(issue.date);
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${esc(issue.title)}</title>
<style>
  @font-face { font-family: 'Gilda Display'; src: url('${SITE}/fonts/gilda-display-latin.woff2') format('woff2'); font-weight: 400; }
  @font-face { font-family: 'DM Sans'; src: url('${SITE}/fonts/dm-sans-v17-latin-regular.woff2') format('woff2'); font-weight: 400; }
  body { margin: 0; padding: 0; background: ${C.black}; }
  a { color: ${C.ice}; }
  @media (max-width: 620px) { .px { padding-left: 22px !important; padding-right: 22px !important; } .h1 { font-size: 30px !important; } }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.black};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.black};font-size:1px;line-height:1px;">${esc(issue.preheader)}${'&nbsp;&zwnj;'.repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.black}" style="background-color:${C.black};">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td align="center" style="padding:8px 0 24px;">
      <a href="${SITE}/" style="text-decoration:none;font-family:${SERIF};font-size:28px;line-height:1.1;color:${C.white};">Nordic <span style="color:${C.ice};">Chess</span> Festival</a>
      <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2.4px;text-transform:uppercase;color:${C.muted2};">12–20 June 2027 &nbsp;·&nbsp; Kangasala, Finland</div>
    </td></tr>
    <tr><td style="background-color:${C.card};border:1px solid ${C.line};border-radius:4px;overflow:hidden;" bgcolor="${C.card}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        ${hero}
        <tr><td class="px" style="padding:36px 32px 8px;">
          ${dateLine ? `<div style="margin-bottom:12px;font-family:${SANS};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${C.ice};">${esc(dateLine)}</div>` : ''}
          <h1 class="h1" style="margin:0 0 20px;font-family:${SERIF};font-weight:400;font-size:36px;line-height:1.15;color:${C.white};">${esc(issue.title)}</h1>
        </td></tr>
        <tr><td class="px" style="padding:0 32px 36px;">
          ${renderBody(issue.body)}
        </td></tr>
      </table>
    </td></tr>
    <tr><td class="px" align="center" style="padding:28px 24px 8px;font-family:${SANS};font-size:12px;line-height:1.7;color:${C.muted2};">
      <div style="margin-bottom:14px;">${social}</div>
      <div>You are receiving this because you signed up for updates at nordicchess.fi or registered for the festival.</div>
      <div style="margin-top:6px;"><a href="{$unsubscribe}" style="color:${C.muted};text-decoration:underline;">Unsubscribe</a> &nbsp;·&nbsp; <a href="{$url}" style="color:${C.muted};text-decoration:underline;">View in browser</a> &nbsp;·&nbsp; <a href="${SITE}/privacy/" style="color:${C.muted};text-decoration:underline;">Privacy</a></div>
      <div style="margin-top:14px;">${esc(site.organiser)} &nbsp;·&nbsp; Business ID ${esc(site.businessId)} &nbsp;·&nbsp; <a href="mailto:${site.email}" style="color:${C.muted};text-decoration:underline;">${site.email}</a></div>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>
`;
}

/** The preview has no MailerLite behind it: its merge tags point nowhere. */
/** Its images come from the local public/newsletter folder, so it works before the pictures are deployed. */
export const forPreview = (html: string) =>
  html.replaceAll('{$unsubscribe}', '#unsubscribe').replaceAll('{$url}', '#view-in-browser').replaceAll(`${SITE}/newsletter/`, '../../public/newsletter/');

function main() {
  const file = process.argv[2];
  if (!file) { console.error('Usage: npm run newsletter -- <markdown file>'); process.exit(1); }
  const issue = parseIssue(readFileSync(file, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const list = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/data/registered-players.json'), 'utf8')) as { updatedAt: string; players: { fed: string }[] };
  const f = facts(today, list.players);
  for (const k of ['title', 'preheader', 'body'] as const) issue[k] = fillFacts(issue[k], f);
  console.log(`Facts (${today}, entry list of ${list.updatedAt.slice(0, 10)}): ${JSON.stringify(f)}`);
  if (f.daysToEarlyBird < 0 && /earlyBird/.test(readFileSync(file, 'utf8'))) console.warn('Warning: the early bird discount has ended; remove the early bird text.');
  const html = renderEmail(issue);
  const out = resolve(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const name = basename(file).replace(/\.md$/, '');
  writeFileSync(`${out}/${name}.html`, html);
  writeFileSync(`${out}/${name}.preview.html`, forPreview(html));
  console.log(`Subject:   ${issue.title}\nPreheader: ${issue.preheader || '(none)'}`);
  console.log(`Wrote newsletter/out/${name}.html (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB) and newsletter/out/${name}.preview.html`);
  if (Buffer.byteLength(html) > 100 * 1024) console.warn('Warning: Gmail cuts emails over about 102 KB. Shorten the text.');
  for (const m of html.matchAll(/src="https:\/\/nordicchess\.fi(\/newsletter\/[^"]+)"/g)) {
    if (!existsSync(resolve(import.meta.dirname, '../public', '.' + m[1]))) console.warn(`Warning: image ${m[1]} is not in public/newsletter/ yet; it must be deployed before the email is sent.`);
  }
}
if (import.meta.main) main();
