const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const axePath = require.resolve('axe-core/axe.min.js');

const base = (process.env.BASE_URL || 'https://mahmoudtheanalyst1.github.io/alrayan-pools-preview').replace(/\/$/, '');
const emirates = ['dubai', 'abu-dhabi', 'sharjah', 'ajman', 'ras-al-khaimah', 'fujairah', 'umm-al-quwain'];
const pages = [
  { name: 'home', url: base + '/' },
  ...emirates.flatMap((slug) => [
    { name: slug + '-landing', url: base + '/cities/' + slug + '/' },
    { name: slug + '-service', url: base + '/cities/' + slug + '/pool-maintenance.html' }
  ])
];
const widths = [360, 390, 768, 1024, 1440];
const out = path.join(process.cwd(), 'visual-review');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const screenshots = [];
  const accessibility = [];
  for (const target of pages) {
    for (const width of widths) {
      const height = width <= 390 ? 844 : width <= 768 ? 1024 : 1000;
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width <= 390 ? 2 : 1 });
      page.on('pageerror', error => failures.push(target.name + ' @ ' + width + 'px JS: ' + error.message));
      page.on('response', response => { if (response.status() >= 400) failures.push(target.name + ' @ ' + width + 'px HTTP ' + response.status() + ' ' + response.url()); });
      page.on('console', msg => { if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) failures.push(target.name + ' @ ' + width + 'px console: ' + msg.text()); });
      // GitHub Pages project-base injection is intentionally host-specific. In the local
      // CI server, put a root base tag before page scripts so nested emirate pages
      // resolve shared CSS/JS/images exactly as they do at the project root.
      await page.route('**/*', async route => {
        if (route.request().resourceType() !== 'document') return route.continue();
        const response = await route.fetch();
        const headers = { ...response.headers() };
        delete headers['content-length'];
        let body = await response.text();
        body = body.replace(/<head(\\s[^>]*)?>/i, match => match + '<base href="/">');
        await route.fulfill({ response, headers, body });
      });
      await page.addInitScript(() => localStorage.setItem('alrayan_tracking_consent_v1', 'rejected'));
      await page.goto(target.url, { waitUntil: 'networkidle', timeout: 60000 });
      await page.evaluate(async () => {
        const images = [...document.images].filter(img => img.getAttribute('src'));
        images.forEach(img => { img.loading = 'eager'; });
        const step = Math.max(300, Math.floor(innerHeight * 0.65));
        for (let y = 0; y < document.body.scrollHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise(resolve => setTimeout(resolve, 80));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(350);
      if (width === 390) {
        await page.addScriptTag({ path: axePath });
        const audit = await page.evaluate(async () => {
          const result = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } });
          return result.violations.map(v => ({ id: v.id, impact: v.impact, description: v.help, nodes: v.nodes.map(n => ({ target: n.target, html: n.html, failureSummary: n.failureSummary })) }));
        });
        accessibility.push({ page: target.name, violations: audit });
      }
      const layout = await page.evaluate(() => ({
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
        imageFailures: [...document.images].filter(img => img.getAttribute('src') && (!img.complete || img.naturalWidth === 0)).map(img => img.currentSrc || img.src)
      }));
      if (layout.document > layout.viewport + 1) failures.push(target.name + ' @ ' + width + 'px horizontal overflow: ' + layout.document + ' / ' + layout.viewport);
      if (layout.imageFailures.length) failures.push(target.name + ' @ ' + width + 'px failed images: ' + layout.imageFailures.join(', '));
      if (width <= 390) {
        const toggle = page.locator('.nav-toggle').first();
        if (await toggle.count()) {
          await toggle.click();
          if (await toggle.getAttribute('aria-expanded') !== 'true' || !(await page.locator('.nav.open').count())) {
            failures.push(target.name + ' @ ' + width + 'px mobile navigation failed to open');
          }
          await page.keyboard.press('Escape');
          if (await toggle.getAttribute('aria-expanded') !== 'false') failures.push(target.name + ' @ ' + width + 'px Escape did not close navigation');
        }
      }
      if (target.name === 'home' && width === 390) {
        const phone = await page.locator('a[href^="tel:"]').count();
        const whatsapp = await page.locator('a[href*="wa.me/971568020563"]').count();
        if (!phone) failures.push('Homepage has no phone link');
        if (!whatsapp) failures.push('Homepage has no verified WhatsApp link');
        const form = page.locator('form.quote-form');
        if (await form.count()) {
          await form.locator('button[type="submit"]').click();
          const firstInvalid = await form.locator(':invalid').count();
          if (!firstInvalid) failures.push('Contact form required-field validation did not block an empty submission');
        } else failures.push('Homepage contact form not found');
      }
      if (width === 390 || width === 1440) {
        const file = path.join(out, target.name + '-' + (width === 390 ? 'mobile' : 'desktop') + '.png');
        await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
        screenshots.push(file);
      }
      await page.close();
    }
    console.log(target.name + ': responsive widths checked');
  }
  await browser.close();
  console.log('Screenshots captured: ' + screenshots.length);
  const accessibilityViolations = accessibility.flatMap(item => item.violations.map(v => ({ page: item.page, ...v })));
  console.log('Axe accessibility page audits: ' + accessibility.length);
  console.log('Axe accessibility violations: ' + accessibilityViolations.length);
  fs.writeFileSync(path.join(out, 'axe-accessibility.json'), JSON.stringify(accessibility, null, 2));
  accessibilityViolations.forEach(v => console.error('A11Y ' + v.impact + ' ' + v.id + ' @ ' + v.page + ': ' + v.description + ' ' + JSON.stringify(v.nodes)));
  if (accessibilityViolations.some(v => v.impact === 'critical' || v.impact === 'serious')) failures.push('Axe reported serious/critical accessibility violations');
  if (failures.length) {
    console.error('VISUAL REVIEW FAILURES');
    failures.forEach(item => console.error(' - ' + item));
    process.exit(1);
  }
  console.log('VISUAL REVIEW PASS');
})().catch(error => { console.error(error); process.exit(1); });
