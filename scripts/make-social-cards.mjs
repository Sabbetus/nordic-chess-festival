// Makes the daily "meet our guest" pictures for social media. Two pictures per guest:
//   public/social/guests/<slug>.jpg   1080×1350, the 4:5 portrait shape that Instagram, Facebook, Threads, X and LinkedIn show well
//   public/social/stories/<slug>.jpg  1080×1920, 9:16 for Instagram stories (the text stays clear of the top and bottom strips
//                                     that the story screen covers with the account name and the reply bar)
// The site serves them at https://nordicchess.fi/social/guests/<slug>.jpg and .../stories/<slug>.jpg (Instagram needs public URLs).
//
//   node scripts/make-social-cards.mjs            all guests
//   node scripts/make-social-cards.mjs alba-de-lomas-busquets
//
// Needs Playwright with Chromium (not part of the site build; run by hand when a guest is added or changed).
import { readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const only = process.argv[2];
const FORMATS = {
  feed: { h: 1350, out: 'guests', top: 54, bottom: 56, shade: 'rgba(10,10,10,.72) 0,rgba(10,10,10,0) 17%,rgba(10,10,10,0) 40%,rgba(10,10,10,.88) 66%,#0a0a0a 100%' },
  story: { h: 1920, out: 'stories', top: 260, bottom: 280, shade: 'rgba(10,10,10,.8) 0,rgba(10,10,10,.62) 15%,rgba(10,10,10,0) 28%,rgba(10,10,10,0) 41%,rgba(10,10,10,.9) 62%,#0a0a0a 78%', story: true },
};
for (const f of Object.values(FORMATS)) mkdirSync(join(root, 'public/social', f.out), { recursive: true });

const font = (f) => `data:font/woff2;base64,${readFileSync(join(root, 'public/fonts', f)).toString('base64')}`;
/** The first paragraph of the English bio; the story picture keeps as many whole sentences as fit in ABOUT_LINES lines, plus a comma-cut start of the next one. */
const firstParagraph = (g) => String(g.bio?.en ?? '').trim().split(/\n\s*\n/)[0].trim();
const ABOUT_LINES = 3;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const css = `
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin.woff2')}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin-ext.woff2')}) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:'DM Sans';font-weight:400;src:url(${font('dm-sans-v17-latin-regular.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:500;src:url(${font('dm-sans-v17-latin-500.woff2')}) format('woff2')}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:var(--h);background:#0a0a0a;color:#f4f4f4;font-family:'DM Sans',sans-serif;position:relative;overflow:hidden}
.photo{position:absolute;inset:0;background-size:cover}
.shade{position:absolute;inset:0;background:linear-gradient(to bottom,var(--shade))}
.top{position:absolute;left:64px;right:64px;top:var(--top);display:flex;justify-content:space-between;align-items:baseline}
.brand{font-family:'Gilda Display',serif;font-size:38px}.brand b{font-weight:400;color:#7ec8e3}
.date{font-weight:500;font-size:26px;letter-spacing:.14em;text-transform:uppercase;color:#f4f4f4}
.bottom{position:absolute;left:64px;right:64px;bottom:var(--bottom)}
.kicker{font-weight:500;font-size:28px;letter-spacing:.2em;text-transform:uppercase;color:#7ec8e3;margin-bottom:18px}
.name{font-family:'Gilda Display',serif;font-size:92px;line-height:1.1;margin-bottom:22px;white-space:nowrap}
.tagline{font-size:40px;line-height:1.3;color:#d6d6d6;max-width:880px}
.about{font-size:35px;line-height:1.38;color:#c9c9c9;margin-top:26px}
.rule{height:2px;background:rgba(126,200,227,.5);margin:44px 0 30px}
.foot{display:flex;justify-content:space-between;align-items:baseline}
.url{font-weight:500;font-size:50px;color:#7ec8e3}
.where{font-size:30px;color:#bdbdbd;text-align:right;white-space:nowrap}
`;

const html = (g, photo, f) => `<!doctype html><meta charset=utf-8><style>${css}
:root{--h:${f.h}px;--top:${f.top}px;--bottom:${f.bottom}px;--shade:${f.shade}}
.photo{background-image:url(${photo});background-position:${g.photoPosition ?? '50% 20%'}}</style>
<div class=photo></div><div class=shade></div>
<div class=top><div class=brand>Nordic <b>Chess</b> Festival</div><div class=date>12–20 June 2027</div></div>
<div class=bottom>
${f.story ? '<div class=kicker>Meet our guest</div>' : ''}
<div class=name>${esc(g.name)}</div>
<div class=tagline>${esc(g.tagline.en)}</div>
${f.story ? `<div class=about>${esc(firstParagraph(g))}</div>` : ''}
<div class=rule></div>
<div class=foot><div class=url>nordicchess.fi</div><div class=where>Kangasala, Finland</div></div>
</div>`;

const dir = join(root, 'src/content/guests');
const guests = readdirSync(dir).filter((f) => f.endsWith('.yaml')).map((f) => ({ slug: f.replace(/\.yaml$/, ''), ...parse(readFileSync(join(dir, f), 'utf8')) }));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const g of guests) {
  if (only && g.slug !== only) continue;
  const file = join(root, 'src/assets/guests', `${g.slug}.jpg`);
  if (g.placeholder || !g.photo || !existsSync(file)) { console.log('skip (no photo):', g.slug); continue; }
  const photo = `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
  for (const f of Object.values(FORMATS)) {
    await page.setViewportSize({ width: 1080, height: f.h });
    await page.setContent(html(g, photo, f));
    await page.evaluate(() => document.fonts.ready);
    // The name is always one line: shrink the type until it fits the picture's width.
    await page.evaluate(() => {
      const el = document.querySelector('.name'), max = 1080 - 128;
      let size = 92;
      while (el.scrollWidth > max && size > 40) el.style.fontSize = `${--size}px`;
    });
    if (f.story) {
      // Whole sentences while they fit in ABOUT_LINES lines. If the next sentence does not fit, its longest start that ends at a comma
      // and still fits is added, closed with a full stop (the same rule as the X text), but never inside a list of numbers. Nothing fits at all: no bio box.
      const kept = await page.evaluate((lines) => {
        const el = document.querySelector('.about');
        const sentences = el.textContent.split(/(?<=[.!?])\s+/);
        const fits = (t) => { el.textContent = t; return el.getBoundingClientRect().height <= lines * parseFloat(getComputedStyle(el).lineHeight) + 1; };
        const join = (a, b) => (a ? `${a} ${b}` : b);
        let text = '';
        let i = 0;
        while (i < sentences.length && fits(join(text, sentences[i]))) text = join(text, sentences[i++]);
        if (i < sentences.length) {
          const next = sentences[i];
          for (let c = next.lastIndexOf(', '); c > 0; c = next.lastIndexOf(', ', c - 1)) {
            if (/\d$/.test(next.slice(0, c)) && /^\d/.test(next.slice(c + 2))) continue; // never cut inside a list of years or numbers
            const candidate = join(text, `${next.slice(0, c)}.`);
            if (candidate.length - text.length >= 30 && fits(candidate)) { text = candidate; break; }
          }
        }
        if (text) el.textContent = text; else el.remove();
        return text;
      }, ABOUT_LINES);
      console.log(`  ${g.slug}: ${kept || '(no bio)'}`);
    }
    await page.screenshot({ path: join(root, 'public/social', f.out, `${g.slug}.jpg`), type: 'jpeg', quality: 88 });
  }
  console.log('made:', g.slug);
}
await browser.close();
