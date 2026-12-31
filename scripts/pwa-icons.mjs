#!/usr/bin/env node
// Régénère les icônes de l'application installable à partir de web/public/icons/icon.svg (à relancer si le logo change).
//   node scripts/pwa-icons.mjs        (Playwright installé sur la machine)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const dir = new URL('../web/public/icons/', import.meta.url);
const rounded = readFileSync(new URL('icon.svg', dir), 'utf8');
const square = rounded.replace(/ rx="\d+"/, '');   // fond plein : Android et iPhone découpent eux-mêmes les coins
const browser = await chromium.launch();
for (const [name, size, svg] of [['icon-192.png', 192, rounded], ['icon-512.png', 512, rounded], ['icon-maskable-512.png', 512, square], ['apple-touch-icon.png', 180, square], ['favicon-48.png', 48, rounded]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path: new URL(name, dir).pathname, omitBackground: true });
  await page.close();
}
await browser.close();
