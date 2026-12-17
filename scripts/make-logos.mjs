// Renders the "Nordic Chess Festival" text logo (the wordmark in the site header) as PNG files, in the colour variants and sizes
// that are asked for. Same font (public/fonts), size correction and letter spacing as the header (src/components/Header.astro).
// Needs Playwright (and its Chromium). Run: node scripts/make-logos.mjs   Output: brand/logo/
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import sharp from 'sharp';
const { chromium } = createRequire(import.meta.url)('playwright');

const fonts = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const OUT = fileURLToPath(new URL('../brand/logo/', import.meta.url));
const SIZES = [3000, 1500, 600]; // widths in pixels
const BLACK = '#0a0a0a';
// Embedded as a data URL: a file:// URL is not loaded from setContent pages.
const FONT = (await readFile(fonts + 'gilda-display-latin.woff2')).toString('base64');

// text colour, "Chess" colour, background (null = transparent)
const VARIANTS = {
  'on-dark-transparent': { text: '#f0ede8', accent: '#7ec8e3', bg: null },
  'on-black': { text: '#f0ede8', accent: '#7ec8e3', bg: BLACK },
  // The ice blue is too pale on white (contrast 1.9:1), so this one uses a deeper blue from the same hue.
  'on-light-transparent': { text: BLACK, accent: '#1f7a9c', bg: null },
  'white-transparent': { text: '#ffffff', accent: '#ffffff', bg: null },
  'black-transparent': { text: BLACK, accent: BLACK, bg: null },
};

const html = (v) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family: 'Gilda Display'; src: url('data:font/woff2;base64,${FONT}') format('woff2'); font-weight: 400; size-adjust: 90%; }
  html, body { margin: 0; background: transparent; }
  #logo { display: inline-block; padding: 80px 100px; font-family: 'Gilda Display', Georgia, serif; font-weight: 400; font-size: 500px;
    letter-spacing: -0.01em; line-height: 1; white-space: nowrap; color: ${v.text}; }
  #logo span { color: ${v.accent}; }
</style><div id="logo">Nordic <span>Chess</span> Festival</div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 4000, height: 1000 }, deviceScaleFactor: 1 });
await mkdir(OUT, { recursive: true });
const written = [];
for (const [name, v] of Object.entries(VARIANTS)) {
  await page.setContent(html(v));
  await page.evaluate(() => document.fonts.load("500px 'Gilda Display'"));
  if (!(await page.evaluate(() => document.fonts.check("500px 'Gilda Display'")))) throw new Error('Gilda Display did not load');
  const shot = await page.locator('#logo').screenshot({ omitBackground: true, type: 'png' });
  // Cut to the ink, then add an even margin (1/8 of the letter height) so the logo never touches the edge of the file.
  const trimmed = await sharp(shot).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const pad = Math.round(trimmed.info.height / 8);
  let master = sharp(trimmed.data).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } });
  const masterPng = await master.png().toBuffer();
  for (const w of SIZES) {
    let img = sharp(masterPng).resize({ width: w, kernel: 'lanczos3' });
    if (v.bg) img = img.flatten({ background: v.bg });
    const file = `nordic-chess-festival-logo_${name}_${w}w.png`;
    const buf = await img.png({ compressionLevel: 9 }).toBuffer();
    await writeFile(OUT + file, buf);
    const { width, height } = await sharp(buf).metadata();
    written.push(`${file}  ${width}x${height}`);
  }
}
await browser.close();
console.log(written.join('\n'));
