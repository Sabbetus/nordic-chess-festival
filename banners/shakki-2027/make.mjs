// Finnish back-cover ad for the Shakki magazine: 17.6 × 25.5 cm at 300 dpi (2079 × 3012 px).
// The magazine prints the subscriber's address and a barcode in black ink over the top of the page (about the top 3 cm), so the top
// HEADER_CM of the ad is light and empty: nothing important there, and black ink stays readable.
//
//   node banners/shakki-2027/make.mjs; python3 banners/shakki-2027/dither.py            writes banners/shakki-2027/shakki-takakansi-2027.png (and a preview with the address area marked)
//
// Needs Playwright with Chromium and Python's Pillow (for the exact pixel size and the 300 dpi mark). Run by hand.
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '../..');
const { chromium } = createRequire(import.meta.url)('playwright');
const out = import.meta.dirname;
mkdirSync(out, { recursive: true });

const W = 1040, H = 1506;          // CSS units; 1 cm = 59.09 units; rendered at 2x = 2080 × 3012, then set to exactly 2079 × 3012
const CM = W / 17.6;
const WHITE_CM = 0;               // the fade starts at the very top of the page
const FADE_END_CM = 4.2;           // fully the content background here; no content sits inside the fade
const CONTENT_CM = 4.6;            // content starts just below the fade, on plain dark blue
// Smoothstep ease from white to transparent, written out as many gradient stops so every shade in between is shown.
const fadeStops = Array.from({ length: 161 }, (_, i) => { const t = i / 160; const a = 1 - t; const c = [255, 255, 255].map((v, k) => Math.round(v + ([150, 195, 235][k] - v) * t)); return `rgba(${c.join(',')},${a.toFixed(4)}) ${(t * 100).toFixed(1)}%`; }).join(',');
const font = (f) => `data:font/woff2;base64,${readFileSync(join(root, 'public/fonts', f)).toString('base64')}`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const FI_TITLE = { GM: 'SM', IM: 'KvM', WGM: 'NSM', WIM: 'NKvM', FM: 'FM', WFM: 'NFM', CM: 'CM', WCM: 'NCM' };
// Optional variant: `node make.mjs karttunen` puts Mika Karttunen in Toivo Keinänen's place and writes files with the suffix -karttunen.
const VARIANT = process.argv[2] ?? '';
const SUFFIX = VARIANT ? `-${VARIANT}` : '';
const FIFTH = VARIANT === 'karttunen' ? 'mika-karttunen' : 'toivo-keinanen';
// In the Karttunen variant Alba and Mika swap places (Alba in the middle of the bottom row, Mika last).
const BOTTOM = VARIANT === 'karttunen' ? ['alba-de-lomas-busquets', FIFTH] : [FIFTH, 'alba-de-lomas-busquets'];
const GUESTS = ['nigel-short', 'eric-rosen', 'tomi-nyback', 'bodhana-sivanandan', ...BOTTOM].map((slug) => {
  const g = parse(readFileSync(join(root, 'src/content/guests', `${slug}.yaml`), 'utf8'));
  const photo = `data:image/jpeg;base64,${readFileSync(join(root, 'src/assets/guests', `${slug}.jpg`)).toString('base64')}`;
  return { name: g.name, title: FI_TITLE[g.title] ?? g.title, fed: g.federation, tagline: g.tagline.fi, photo, pos: g.photoPosition ?? '50% 20%' };
});

const css = `
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin.woff2')}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122}
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin-ext.woff2')}) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:'DM Sans';font-weight:400;src:url(${font('dm-sans-v17-latin-regular.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:500;src:url(${font('dm-sans-v17-latin-500.woff2')}) format('woff2')}
*{margin:0;padding:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 85% 0%,#16222b 0,#0a0a0a 62%);color:#f4f4f4;font-family:'DM Sans',sans-serif}
.fade{position:absolute;left:0;right:0;top:${Math.round(WHITE_CM * CM)}px;height:${Math.round((FADE_END_CM - WHITE_CM) * CM)}px;background:linear-gradient(to bottom,${fadeStops})}
.white{position:absolute;left:0;right:0;top:0;height:${Math.round(WHITE_CM * CM) + 1}px;background:#fff}
.body{position:absolute;left:0;right:0;top:${Math.round(CONTENT_CM * CM)}px;bottom:0;padding:6px 56px 0}
.brandrow{display:flex;justify-content:space-between;align-items:center}
.brand{font-family:'Gilda Display',serif;font-size:58px;line-height:1}.brand b{font-weight:400;color:#7ec8e3}
.when{font-weight:500;font-size:19px;letter-spacing:.1em;text-transform:uppercase;line-height:1}
.eyebrow{font-weight:500;font-size:22px;letter-spacing:.2em;text-transform:uppercase;color:#7ec8e3;margin:26px 0 10px}
h1{font-family:'Gilda Display',serif;font-weight:400;font-size:38px;line-height:1.08;margin:20px 0 14px;white-space:nowrap}
.lead{font-size:26px;line-height:1.3;color:#7ec8e3;margin-bottom:16px}.lead b{font-weight:500;color:#7ec8e3}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.card{position:relative;height:428px;border-radius:4px;overflow:hidden;background-size:cover}
.card:after{content:'';position:absolute;inset:0;background:linear-gradient(to bottom,rgba(10,10,10,0) 38%,rgba(10,10,10,.82) 68%,#0a0a0a 100%)}
.cap{position:absolute;left:12px;right:12px;bottom:11px;z-index:1}
.kick{font-weight:500;font-size:14px;letter-spacing:.16em;text-transform:uppercase;color:#7ec8e3;margin-bottom:3px}
.nm{font-family:'Gilda Display',serif;font-size:23px;line-height:1.1;margin-bottom:5px}
.tg{font-size:15px;line-height:1.28;color:#dcdcdc}
.foot{position:absolute;left:56px;right:56px;bottom:56px;display:flex;justify-content:space-between;align-items:flex-end;border-top:2px solid rgba(126,200,227,.5);padding-top:16px}
.facts{font-size:19px;line-height:1.38;color:#e6e6e6}.facts b{font-weight:500;color:#fff}
.url{font-family:'Gilda Display',serif;font-size:44px;color:#7ec8e3;line-height:1}
.where{font-size:17px;color:#c4c4c4;text-align:right;margin-top:8px;white-space:nowrap}
.guide{position:absolute;left:0;right:0;top:0;height:${Math.round(3.4 * CM)}px;background:repeating-linear-gradient(135deg,rgba(220,0,0,.14) 0 10px,rgba(220,0,0,.04) 10px 20px);border-bottom:2px dashed #d00;color:#d00;font:500 16px 'DM Sans';padding:4px 14px}
.addr{position:absolute;left:${Math.round(1.5 * CM)}px;top:${Math.round(0.8 * CM)}px;font:500 21px 'DM Sans';color:#222;line-height:1.15}
.bar{position:absolute;left:${Math.round(8.4 * CM)}px;top:${Math.round(2.0 * CM)}px;width:${Math.round(5.2 * CM)}px;height:24px;background:repeating-linear-gradient(90deg,#222 0 2px,transparent 2px 6px)}
`;

const card = (g) => `<div class=card style="background-image:url(${g.photo});background-position:${g.pos}"><div class=cap><div class=kick>${esc(g.title)} · ${esc(g.fed)}</div><div class=nm>${esc(g.name)}</div><div class=tg>${esc(g.tagline)}</div></div></div>`;
const html = (guides) => `<!doctype html><meta charset=utf-8><style>${css}</style>
<div class=white></div><div class=fade></div>
<div class=body>
 <div class=brandrow><div class=brand>Nordic <b>Chess</b> Festival</div><div class=when>Kangasala · 12.–20.6.2027</div></div>
 <h1><span>Uusi kansainvälinen turnaus Kangasalla kesäkuussa</span></h1>
 <div class=lead>Pelaamassa muun muassa:</div>
 <div class=grid>${GUESTS.map(card).join('')}</div>
 <div class=foot>
  <div class=facts><b>Klassista shakkia 9 päivää, 9 kierrosta</b><br>10 000 € taattu palkintopotti<br>Maksa 28. helmikuuta 2027 mennessä ja säästä 20 %</div>
  <div><div class=url>nordicchess.fi</div><div class=where>Kangasala Areena, Kangasala</div></div>
 </div>
</div>
${guides ? '<div class=guide>Osoite- ja viivakoodialue (arvio valokuvasta), tähän ei saa laittaa mitään tärkeää<div class=addr>NIMI NIMINEN<br>KATUKATU 1<br>33820 TAMPERE</div><div class=bar></div></div>' : ''}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
for (const [file, guides] of [[`shakki-takakansi-2027${SUFFIX}.png`, false], [`shakki-takakansi-2027${SUFFIX}-esikatselu.png`, true]]) {
  await page.setContent(html(guides));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { const h = document.querySelector('h1'), max = document.querySelector('.body').clientWidth - 112; let size = 44; while ([...h.querySelectorAll('span')].some((x) => x.getBoundingClientRect().width > max) && size > 18) h.style.fontSize = `${--size}px`; });
  await page.screenshot({ path: join(out, file), type: 'png' });
  execFileSync('python3', ['-c', `from PIL import Image;im=Image.open(r"${join(out, file)}").convert("RGB").resize((2079,3012),Image.LANCZOS);im.save(r"${join(out, file)}",dpi=(300,300))`]);
  console.log('made', file);
}
await browser.close();
