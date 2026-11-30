// Renders the share picture (public/preview.jpg) from scripts/preview-image.html, with the site's own fonts.
// Needs Playwright (and its Chromium). Run it after changing the HTML: node scripts/generate-preview.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
import sharp from 'sharp';

const html = fileURLToPath(new URL('./preview-image.html', import.meta.url));
const out = fileURLToPath(new URL('../public/preview.jpg', import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(`file://${html}`);
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot({ type: 'png' });
await browser.close();
await sharp(png).jpeg({ quality: 90, mozjpeg: true }).toFile(out);
console.log('wrote public/preview.jpg');
