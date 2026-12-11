const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const base = 'https://mahmoudtheanalyst1.github.io/alrayan-pools-mvp-ready';
const pages = [
  { name: 'home', url: base + '/' },
  { name: 'service', url: base + '/cities/dubai/pool-design.html' },
  { name: 'emirate', url: base + '/cities/dubai/' }
];
const widths = [360, 390, 768, 1024, 1440];
const out = path.join(process.cwd(), 'visual-review');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const screenshots = [];
  for (const target of pages) {
    for (const width of widths) {
      const height = width <= 390 ? 844 : width <= 768 ? 1024 : 1000;
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width <= 390 ? 2 : 1 });
      page.on('pageerror', error => failures.push(target.name + ' @ ' + width + 'px JS: ' + error.message));
      await page.addInitScript(() => localStorage.setItem('alrayan_tracking_consent_v1', 'rejected'));
      await page.goto(target.url, { waitUntil: 'networkidle', timeout: 60000 });
      await page.evaluate(async () => {
        const images = [...document.images].filter(img => img.getAttribute('src'));
        images.forEach(img => { img.loading = 'eager'; });
        const step = Math.max(300, Math.floor(innerHeight * 0.65));
        for (let y = 0; y < document.body.scrollHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise(resolve => setTimeout(resolve, 120));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(900);
      const layout = await page.evaluate(() => ({
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
        imageFailures: [...document.images].filter(img => img.getAttribute('src') && (!img.complete || img.naturalWidth === 0)).map(img => img.currentSrc || img.src)
      }));
      if (layout.document > layout.viewport + 1) {
        failures.push(target.name + ' @ ' + width + 'px horizontal overflow: ' + layout.document + 'px document / ' + layout.viewport + 'px viewport');
      }
      if (layout.imageFailures.length) {
        failures.push(target.name + ' @ ' + width + 'px failed images: ' + layout.imageFailures.join(', '));
      }
      if (width <= 390) {
        const toggle = page.locator('.nav-toggle').first();
        if (await toggle.count()) {
          await toggle.click();
          const expanded = await toggle.getAttribute('aria-expanded');
          const open = await page.locator('.nav.open').count();
          if (expanded !== 'true' || !open) failures.push(target.name + ' @ ' + width + 'px mobile drawer did not open');
          await page.keyboard.press('Escape');
        }
      }
      if (width === 390 || width === 1440) {
        const file = path.join(out, target.name + '-' + (width === 390 ? 'mobile' : 'desktop') + '.png');
        await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
        screenshots.push(file);
      }
      await page.close();
      console.log(target.name + ': ' + width + 'px OK');
    }
  }
  await browser.close();
  console.log('Screenshots captured: ' + screenshots.length);
  if (failures.length) {
    console.error('VISUAL REVIEW FAILURES');
    failures.forEach(item => console.error(' - ' + item));
    process.exit(1);
  }
  console.log('VISUAL REVIEW PASS: no horizontal overflow, failed images, or JavaScript errors at tested widths.');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
