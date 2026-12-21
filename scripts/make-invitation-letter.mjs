// Makes a visa invitation letter (A4 PDF, association letterhead) from a small JSON file.
// Run: node scripts/make-invitation-letter.mjs letters/example.json [letters/out.pdf]
// Optional "signature" in the signer block: path to a transparent PNG of the signature (keep it OUTSIDE the repo or in letters/).
// Template data: templates/invitation-letter.example.json. Real letters hold passport numbers: keep them in letters/ (git-ignored), never commit.
// Event dates, venue and organiser details come from src/data so the letter follows the site. Needs Playwright (Chromium).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { schedule, venue } from '../src/data/schedule.ts';
import { site } from '../src/data/site.ts';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('../', import.meta.url));
const [dataFile, outArg] = process.argv.slice(2);
if (!dataFile) { console.error('Usage: node scripts/make-invitation-letter.mjs <data.json> [out.pdf]'); process.exit(1); }
const d = JSON.parse(await readFile(dataFile, 'utf8'));
const out = outArg ?? dataFile.replace(/\.json$/, '.pdf');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => { const [y, m, day] = iso.split('-').map(Number); return `${day} ${MONTHS[m - 1]} ${y}`; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const first = schedule[0].date, last = schedule[schedule.length - 1].date;
const [fy, fm, fd] = first.split('-').map(Number), [, lm, ld] = last.split('-').map(Number);
const eventDates = fm === lm ? `${fd}–${ld} ${MONTHS[fm - 1]} ${fy}` : `${longDate(first)} – ${longDate(last)}`;
const rounds = schedule.filter((i) => i.kind === 'round').length;
const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

const P = { he: ['he', 'his'], she: ['she', 'her'], they: ['they', 'their'] }[d.player.pronouns ?? 'they'];
const today = new Date().toISOString().slice(0, 10);
const person = (p) => [
  `<b>${esc(p.name)}</b>`, `born ${longDate(p.born)}`,
  `${esc(p.citizenship)} citizen${p.passport ? ` (passport no. ${esc(p.passport)})` : ''}`,
  p.residence ? `resident in ${esc(p.residence)}` : null,
  p.fide ? `FIDE ID ${esc(p.fide)}` : null,
].filter(Boolean).join(', ');

const accompany = d.companion
  ? `${d.player.minor ? `As ${P[0]} is a minor, ${P[0]} will be accompanied by ${P[1]} ${esc(d.companion.relation ?? 'parent')}` : `${P[0][0].toUpperCase() + P[0].slice(1)} will be accompanied by ${esc(d.companion.name)}`}`
  : '';

const logo = (await readFile(root + 'brand/logo/nordic-chess-festival-logo_on-light-transparent.png')).toString('base64');
const font = async (w) => (await readFile(`${root}public/fonts/dm-sans-v17-latin-${w}.woff2`)).toString('base64');
const [dm4, dm5] = [await font('regular'), await font('500')];

const sig = d.signer.signature ? (await readFile(d.signer.signature)).toString('base64') : null;

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:'DM Sans';font-weight:400;src:url(data:font/woff2;base64,${dm4}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:500;src:url(data:font/woff2;base64,${dm5}) format('woff2')}
@page{size:A4;margin:0}
html,body{margin:0}
body{font-family:'DM Sans',sans-serif;font-size:11pt;line-height:1.55;color:#111;width:210mm;height:297mm}
.head{padding:16mm 22mm 0}
.head img{height:11mm;display:block}
.head .meta{margin-top:4mm;padding-top:3mm;border-top:1.2px solid #1f7a9c;font-size:8.5pt;color:#555;display:flex;justify-content:space-between}
.body{padding:14mm 22mm 0}
.date{text-align:right;margin-bottom:12mm}
h1{font-size:15pt;font-weight:500;margin:10mm 0 8mm}
p{margin:0 0 5mm}
b{font-weight:500}
.who{margin-left:8mm}
.sig{margin-top:22mm}
.sig .space{height:18mm;position:relative}
.sig .space img{position:absolute;left:0;bottom:3mm;height:15mm}
</style>
<div class="head"><img src="data:image/png;base64,${logo}">
<div class="meta"><span>${esc(site.organiser)} · Business ID ${esc(site.businessId)}</span><span>${esc(site.email)} · nordicchess.fi</span></div></div>
<div class="body">
<div class="date">${longDate(d.date ?? today)}</div>
<p><b>To whom it may concern</b></p>
<h1>Invitation letter</h1>
<p>${esc(site.organiser)} hereby invites</p>
<p class="who">${person(d.player)},</p>
<p>to attend Nordic Chess Festival in ${esc(venue.city)}, ${esc(venue.country)}, on ${eventDates}.${accompany ? ' ' + accompany : ''}</p>
${d.companion ? `<p class="who">${person(d.companion)}.</p>` : ''}
<p>Nordic Chess Festival is an international FIDE-rated chess tournament. The Main Event is a ${numberWords[rounds] ?? rounds}-round tournament played on ${eventDates} at ${esc(venue.name)}, ${esc(venue.street)}, ${esc(venue.city)}, ${esc(venue.country)}.</p>
<div class="sig"><p>Sincerely,</p><div class="space">${sig ? `<img src="data:image/png;base64,${sig}">` : ''}</div>
<b>${esc(d.signer.name)}</b><br>${esc(d.signer.title)}<br>${esc(site.organiser)}<br>${esc(d.signer.contact)}</div>
</div>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: out, format: 'A4', printBackground: true });
await browser.close();
console.log('Wrote', out);
