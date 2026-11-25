/** Renders public/icon.svg to the PNG sizes the web manifest needs:  node scripts/make-icons.mjs */
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const svg = await readFile('public/icon.svg', 'utf-8');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  // Full-bleed background so the icon also works as a maskable icon.
  await page.setContent(
    `<html><body style="margin:0;background:#1f5f4e">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: `public/icon-${size}.png`, omitBackground: false });
}
await browser.close();
console.log('Wrote public/icon-192.png and public/icon-512.png');
