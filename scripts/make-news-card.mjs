// Makes the pictures for a news post on Instagram: typography only (no guest photo), so it cannot be mistaken for a guest introduction.
//   public/social/news/<slug>.jpg         1080×1350 feed picture
//   public/social/news/<slug>-story.jpg   1080×1920 Instagram story picture
//   public/social/news/<slug>-story-fb.jpg 1080×1920 Facebook story picture: points to the post in the main feed instead of the bio link (a story cannot carry a link)
// Usage: node scripts/make-news-card.mjs <slug> "<headline>" "<second line>" [guest-slug]   (a guest slug adds that guest's photo in a framed panel)
// Needs Playwright with Chromium (run by hand, like make-social-cards.mjs).
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const [slug, headline, second = '', guest = ''] = process.argv.slice(2);
let photo = '', pos = '50% 20%';
if (guest) {
  const file = join(root, 'src/assets/guests', `${guest}.jpg`);
  if (!existsSync(file)) { console.error('no photo for', guest); process.exit(1); }
  photo = `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
  pos = parse(readFileSync(join(root, 'src/content/guests', `${guest}.yaml`), 'utf8')).photoPosition ?? pos;
}
if (!slug || !headline) { console.error('usage: node scripts/make-news-card.mjs <slug> "<headline>" "<second line>"'); process.exit(1); }
const font = (f) => `data:font/woff2;base64,${readFileSync(join(root, 'public/fonts', f)).toString('base64')}`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const out = join(root, 'public/social/news');
mkdirSync(out, { recursive: true });

const css = `
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:400;src:url(${font('dm-sans-v17-latin-regular.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:500;src:url(${font('dm-sans-v17-latin-500.woff2')}) format('woff2')}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:var(--h);background:radial-gradient(ellipse at 80% 0%,#16222b 0,#0a0a0a 60%);color:#f4f4f4;font-family:'DM Sans',sans-serif;position:relative;overflow:hidden}
.top{position:absolute;left:64px;right:64px;top:var(--top);display:flex;justify-content:space-between;align-items:baseline}
.brand{font-family:'Gilda Display',serif;font-size:38px}.brand b{font-weight:400;color:#7ec8e3}
.date{font-weight:500;font-size:26px;letter-spacing:.14em;text-transform:uppercase}
.main{position:absolute;left:64px;right:64px;top:var(--mt)}
.pic{height:var(--ph);border-radius:6px;border:2px solid rgba(126,200,227,.55);background-size:cover;position:relative;margin-bottom:40px}
.pic .kicker{position:absolute;left:0;top:0;margin:0;border-radius:6px 0 6px 0}
.kicker{display:inline-block;font-weight:500;font-size:30px;letter-spacing:.22em;text-transform:uppercase;color:#0a0a0a;background:#7ec8e3;padding:10px 22px;margin-bottom:44px}
h1{font-family:'Gilda Display',serif;font-weight:400;font-size:var(--h1);line-height:1.06;margin-bottom:28px}
.second{font-size:var(--sec);line-height:1.3;color:#d6d6d6;max-width:860px}
.cta{position:absolute;left:64px;right:64px;bottom:var(--bottom)}
.rule{height:2px;background:rgba(126,200,227,.5);margin-bottom:34px}
.read{font-weight:400;font-size:44px;color:#f4f4f4;margin-bottom:12px}.read b{font-weight:500;color:#7ec8e3}
.where{font-size:30px;color:#bdbdbd}
`;
const html = (h, top, mt, bottom, ph, cta) => `<!doctype html><meta charset=utf-8><style>${css}:root{--h:${h}px;--top:${top}px;--mt:${mt}px;--bottom:${bottom}px;--ph:${ph}px;--h1:${photo ? 84 : 112}px;--sec:${photo ? 38 : 46}px}${photo ? `.pic{background-image:url(${photo});background-position:${pos}}` : ''}</style>
<div class=top><div class=brand>Nordic <b>Chess</b> Festival</div><div class=date>12–20 June 2027</div></div>
<div class=main>${photo ? '<div class=pic><div class=kicker>News</div></div>' : '<div class=kicker>News</div>'}<h1>${esc(headline)}</h1>${second ? `<div class=second>${esc(second)}</div>` : ''}</div>
<div class=cta><div class=rule></div><div class=read>${cta}</div><div class=where>nordicchess.fi · Kangasala, Finland</div></div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
const BIO = 'Read the article: <b>link in bio</b>';
for (const [name, h, top, mt, bottom, ph, cta] of [[`${slug}.jpg`, 1350, 54, 150, 64, 480, BIO], [`${slug}-story.jpg`, 1920, 260, 350, 330, 640, BIO], [`${slug}-story-fb.jpg`, 1920, 260, 350, 330, 640, 'Read the article: <b>see our latest post</b>']]) {
  await page.setViewportSize({ width: 1080, height: h });
  await page.setContent(html(h, top, mt, bottom, ph, cta));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, name), type: 'jpeg', quality: 90 });
  console.log('made', name);
}
await browser.close();
