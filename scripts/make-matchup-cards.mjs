// "Potential match-up" posts: two guests side by side (equal head size, eyes on one line), FIDE ratings, a question.
// Writes public/social/matchups/<nn>-<a>-vs-<b>.jpg (1080×1350), ...-story.jpg (1080×1920) and public/social/matchups.json,
// the list the daily job posts from once the "meet our guest" round is done (worker/social/run.ts).
// Usage: node scripts/make-matchup-cards.mjs [--guide]   (--guide draws the matched eye line, for checking). Needs Playwright with Chromium; run by hand.
// To change a pairing or a text, edit PAIRS / PLAYERS below, run it again and commit the result.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const outDir = join(root, 'public/social/matchups');
const GUIDE = process.argv.includes('--guide');
mkdirSync(outDir, { recursive: true });

// Head boxes in each source photo, as fractions of width/height: [centre x, hair top, chin, eye line] (measured on a grid).
const EYES = {
  'alba-de-lomas-busquets': [0.47, 0.06, 0.37, 0.25], 'alexandra-prado': [0.49, 0.02, 0.40, 0.30], 'allan-stig-rasmussen': [0.355, 0.15, 0.52, 0.34],
  'bodhana-sivanandan': [0.61, 0.14, 0.43, 0.31], 'boris-chatalbashev': [0.68, 0.04, 0.44, 0.27], 'eric-rosen': [0.51, 0.106, 0.54, 0.375],
  'hannes-stefansson': [0.60, 0.086, 0.45, 0.30], 'mika-karttunen': [0.51, 0.068, 0.40, 0.26], 'nigel-short': [0.54, 0.10, 0.54, 0.43],
  'sarunas-sulskis': [0.51, 0.015, 0.47, 0.34], 'toivo-keinanen': [0.47, 0.05, 0.38, 0.23], 'tomi-nyback': [0.56, 0.01, 0.52, 0.35],
};
// One line about each guest for the post text (title, federation and FIDE rating come from the guest file).
const INTRO = {
  'nigel-short': 'World Championship challenger in 1993', 'bodhana-sivanandan': "British Women's Champion and a chess prodigy", 'eric-rosen': 'one of the best-known chess streamers',
  'tomi-nyback': 'the strongest Finnish player of all time', 'sarunas-sulskis': 'eight-time Lithuanian champion', 'boris-chatalbashev': 'four-time Bulgarian and two-time Danish champion',
  'alba-de-lomas-busquets': 'Catalan champion and chess content creator', 'alexandra-prado': 'Bolivian chess content creator', 'hannes-stefansson': 'thirteen-time Icelandic champion',
  'allan-stig-rasmussen': 'five-time Danish champion', 'mika-karttunen': 'seven-time Finnish champion', 'toivo-keinanen': 'six-time Finnish champion',
};
const PAIRS = [
  ['nigel-short', 'bodhana-sivanandan'], ['eric-rosen', 'tomi-nyback'], ['sarunas-sulskis', 'boris-chatalbashev'], ['alba-de-lomas-busquets', 'alexandra-prado'],
  ['nigel-short', 'eric-rosen'], ['bodhana-sivanandan', 'hannes-stefansson'], ['tomi-nyback', 'allan-stig-rasmussen'], ['mika-karttunen', 'toivo-keinanen'],
  ['nigel-short', 'allan-stig-rasmussen'], ['eric-rosen', 'mika-karttunen'], ['bodhana-sivanandan', 'tomi-nyback'], ['nigel-short', 'boris-chatalbashev'],
  ['eric-rosen', 'sarunas-sulskis'], ['bodhana-sivanandan', 'mika-karttunen'], ['nigel-short', 'tomi-nyback'], ['bodhana-sivanandan', 'eric-rosen'],
];
const font = (f) => `data:font/woff2;base64,${readFileSync(join(root, 'public/fonts', f)).toString('base64')}`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const guest = (slug) => {
  const g = parse(readFileSync(join(root, 'src/content/guests', `${slug}.yaml`), 'utf8'));
  return { slug, name: g.name, title: g.title, fed: g.federation, rating: g.rating.value, eye: EYES[slug], photo: `data:image/jpeg;base64,${readFileSync(join(root, 'src/assets/guests', `${slug}.jpg`)).toString('base64')}` };
};

const css = `
@font-face{font-family:'Gilda Display';src:url(${font('gilda-display-latin.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:400;src:url(${font('dm-sans-v17-latin-regular.woff2')}) format('woff2')}
@font-face{font-family:'DM Sans';font-weight:500;src:url(${font('dm-sans-v17-latin-500.woff2')}) format('woff2')}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:var(--h);background:radial-gradient(ellipse at 80% 0%,#16222b 0,#0a0a0a 60%);color:#f4f4f4;font-family:'DM Sans',sans-serif;position:relative;overflow:hidden}
.top{position:absolute;left:64px;right:64px;top:var(--top);display:flex;justify-content:space-between;align-items:baseline}
.brand{font-family:'Gilda Display',serif;font-size:38px}.brand b{font-weight:400;color:#7ec8e3}
.date{font-weight:500;font-size:26px;letter-spacing:.14em;text-transform:uppercase}
.kicker{position:absolute;left:64px;top:var(--kt);display:inline-block;font-weight:500;font-size:30px;letter-spacing:.22em;text-transform:uppercase;color:#0a0a0a;background:#7ec8e3;padding:10px 22px}
.cards{position:absolute;left:64px;right:64px;top:var(--ct);display:grid;grid-template-columns:1fr 1fr;gap:24px}
.card{position:relative;height:var(--ch);border-radius:6px;overflow:hidden;background-repeat:no-repeat;border:2px solid rgba(126,200,227,.55)}
.card:after{content:'';position:absolute;inset:0;background:linear-gradient(to bottom,rgba(10,10,10,0) 40%,rgba(10,10,10,.85) 70%,#0a0a0a 100%)}
.cap{position:absolute;left:28px;right:20px;bottom:26px;z-index:2}
.tag{font-weight:500;font-size:22px;letter-spacing:.16em;text-transform:uppercase;color:#7ec8e3;margin-bottom:8px}
.nm{font-family:'Gilda Display',serif;font-size:44px;line-height:1.05;margin-bottom:14px}
.rt{font-weight:500;font-size:34px}.rt small{font-weight:400;font-size:20px;letter-spacing:.12em;color:#bdbdbd;margin-right:10px}
.vs{position:absolute;left:50%;top:calc(var(--ct) + var(--ch) / 2 - 58px);margin-left:-58px;width:116px;height:116px;border-radius:50%;background:#7ec8e3;color:#0a0a0a;font-family:'Gilda Display',serif;font-size:54px;display:flex;align-items:center;justify-content:center;z-index:5;border:6px solid #0a0a0a}
.q{position:absolute;left:64px;right:64px;top:var(--qt);font-family:'Gilda Display',serif;font-size:57px;line-height:1.1;white-space:nowrap}
.cta{position:absolute;left:64px;right:64px;bottom:var(--bottom)}
.rule{height:2px;background:rgba(126,200,227,.5);margin-bottom:26px}
.foot{display:flex;justify-content:space-between;align-items:center}.url{font-family:'Gilda Display',serif;font-size:48px;color:#7ec8e3;line-height:1}.where{font-size:33px;color:#d6d6d6;line-height:1;position:relative;top:3px}
.guide{position:absolute;left:0;right:0;height:2px;background:#f0f;z-index:9}
`;
const card = (g) => `<div class=card data-ex=${g.eye[0]} data-top=${g.eye[1]} data-chin=${g.eye[2]} data-ey=${g.eye[3]} style="background-image:url(${g.photo})"><div class=cap><div class=tag>${esc(g.title)} · ${esc(g.fed)}</div><div class=nm>${esc(g.name)}</div><div class=rt><small>FIDE</small>${g.rating}</div></div></div>`;
// feed 1080x1350 and story 1080x1920 (story keeps clear of the top ~250 and bottom ~330 px that the app covers)
const LAYOUT = {
  feed: { h: 1350, top: 54, kt: 150, ct: 232, ch: 806, qt: 1094, bottom: 64 },
  story: { h: 1920, top: 260, kt: 356, ct: 438, ch: 860, qt: 1380, bottom: 330 },
};
const html = (A, B, L) => `<!doctype html><meta charset=utf-8><style>${css}:root{--h:${L.h}px;--top:${L.top}px;--kt:${L.kt}px;--ct:${L.ct}px;--ch:${L.ch}px;--qt:${L.qt}px;--bottom:${L.bottom}px}</style>
<div class=top><div class=brand>Nordic <b>Chess</b> Festival</div><div class=date>12–20 June 2027</div></div>
<div class=kicker>Potential match-up</div>
<div class=cards>${card(A)}${card(B)}</div><div class=vs>vs</div>
<div class=q>Who do you think would win?</div>
<div class=cta><div class=rule></div><div class=foot><div class=url>nordicchess.fi</div><div class=where>Kangasala, Finland</div></div></div>`;

// Fit: equal head size (hair top to chin), eyes on one line, no head cut off (beyond what the source itself shows).
const fit = async (page) => page.evaluate(async (guide) => {
  const cards = [...document.querySelectorAll('.card')];
  const dims = await Promise.all(cards.map((c) => new Promise((res) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.src = c.style.backgroundImage.slice(5, -2); })));
  const cw = cards[0].clientWidth, ch = cards[0].clientHeight, capH = 170, MAXZ = 1.32;
  const d = cards.map((c, i) => { const [iw, ih] = dims[i], top = +c.dataset.top, chin = +c.dataset.chin, hh = chin - top; const cover = Math.max(cw / iw, ch / ih); return { iw, ih, top, chin, hh, ex: +c.dataset.ex, ey: +c.dataset.ey, cover, hmin: hh * ih * cover }; });
  const Ht = Math.max(0.30 * ch, ...d.map((x) => x.hmin));
  const setup = (x, e) => { x.s = Math.min(Math.max(Ht / (x.hh * x.ih), x.cover) * e, x.cover * 1.4); x.W = x.iw * x.s; x.H = x.ih * x.s;
    const m = Math.min(0.035 * ch, x.top * x.H);
    x.lo = Math.max(ch - x.H, m - x.top * x.H); x.hi = Math.max(x.lo, Math.min(0, ch - capH - 14 - x.chin * x.H)); };
  let best = null;
  for (const ea of [1, 1.04, 1.08, 1.12, 1.16, 1.2, 1.25]) for (const eb of [1, 1.04, 1.08, 1.12, 1.16, 1.2, 1.25]) {
    setup(d[0], ea); setup(d[1], eb);
    const hd = Math.abs(d[0].hh * d[0].H - d[1].hh * d[1].H);
    for (let T = 0.2 * ch; T <= 0.6 * ch; T += 2) {
      let cost = 0; d.forEach((x) => { const t = Math.min(Math.max(T - x.ey * x.H, x.lo), x.hi); cost += 3 * (t + x.ey * x.H - T) ** 2; });
      cost += hd ** 2 + (T - 0.36 * ch) ** 2 * 0.01 + 40 * ((ea - 1) + (eb - 1)) ** 2 * 100;
      if (!best || cost < best.cost) best = { cost, T, ea, eb };
    }
  }
  setup(d[0], best.ea); setup(d[1], best.eb);
  cards.forEach((c, i) => { const x = d[i];
    const oy = Math.min(x.hi, Math.max(x.lo, best.T - x.ey * x.H)), ox = Math.min(0, Math.max(cw - x.W, cw / 2 - x.ex * x.W));
    c.style.backgroundSize = `${x.W}px ${x.H}px`; c.style.backgroundPosition = `${ox}px ${oy}px`;
    x.out = [Math.round(oy + x.ey * x.H), Math.round(x.hh * x.H), Math.round(oy + x.top * x.H), Math.round(oy + x.chin * x.H), +(x.s / x.cover).toFixed(2)]; });
  if (guide) { const g = document.createElement('div'); g.className = 'guide'; g.style.top = `${cards[0].getBoundingClientRect().top + best.T}px`; document.body.appendChild(g); }
  return { ch, cards: d.map((x) => ({ eye: x.out[0], head: x.out[1], top: x.out[2], chin: x.out[3], zoom: x.out[4] })) };
}, GUIDE);

const entries = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
for (const [i, [a, b]] of PAIRS.entries()) {
  const A = guest(a), B = guest(b);
  for (const [kind, L] of Object.entries(LAYOUT)) {
    await page.setViewportSize({ width: 1080, height: L.h });
    await page.setContent(html(A, B, L));
    await page.evaluate(() => document.fonts.ready);
    const info = await fit(page);
    const file = `${String(i + 1).padStart(2, '0')}-${a}-vs-${b}${kind === 'story' ? '-story' : ''}.jpg`;
    await page.screenshot({ path: join(outDir, file), type: 'jpeg', quality: 90 });
    if (kind === 'feed') console.log(file, JSON.stringify(info));
  }
  const line = (g) => `${g.name} (${g.title}, ${g.fed}, FIDE ${g.rating}): ${INTRO[g.slug]}.`;
  const base = `${String(i + 1).padStart(2, '0')}-${a}-vs-${b}`;
  const text = `Potential match-up at Nordic Chess Festival: ${A.name} vs ${B.name}.\n\n${line(A)}\n\n${line(B)}\n\nWho do you think would win?`;
  entries.push({ slug: `matchup-${base}`, name: `${A.name} vs ${B.name}`, image: `https://nordicchess.fi/social/matchups/${base}.jpg`, story: `https://nordicchess.fi/social/matchups/${base}-story.jpg`, alt: `Potential match-up: ${A.name} vs ${B.name}, guests at the Nordic Chess Festival`, text });
}
writeFileSync(join(root, 'public/social/matchups.json'), `${JSON.stringify({ matchups: entries }, null, 2)}\n`);
await browser.close();
