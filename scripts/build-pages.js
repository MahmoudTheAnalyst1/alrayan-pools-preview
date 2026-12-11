#!/usr/bin/env node
/* Static service-page generator. Node.js built-ins only.
 * Run: node scripts/build-pages.js
 * Input: data/service-content.json with a unique reviewed entry for each
 * emirateSlug/serviceSlug key: { intro, details, localNote, faq: [[q,a], ...] }.
 * Generated pages remain noindex until the real business approves coverage and evidence.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const replaceTokens = (template, values) => template.replace(/{{([A-Z_]+)}}/g, (_, key) => values[key] ?? '');
const emirates = read('data/emirates.json');
const services = read('data/services.json');
const template = fs.readFileSync(path.join(root, 'templates/service-page.html'), 'utf8');
const contentPath = path.join(root, 'data/service-content.json');
if (!fs.existsSync(contentPath)) {
  console.log('No data/service-content.json found. No service pages generated.');
  console.log('Expected matrix: ' + (emirates.length * services.length) + ' pages.');
  process.exit(0);
}
const content = read('data/service-content.json');
let generated = 0;
const missing = [];
for (const emirate of emirates) {
  for (const service of services) {
    const key = emirate.slug + '/' + service.slug;
    const item = content[key];
    if (!item || !item.intro || !item.details || !item.localNote || !Array.isArray(item.faq) || item.faq.length < 2) {
      missing.push(key);
      continue;
    }
    const canonical = 'https://mahmoudtheanalyst1.github.io/alrayan-pools-preview/' + emirate.slug + '/' + service.slug + '/';
    const title = service.name + ' في ' + emirate.name + ' | الريان';
    const description = ('تعرف على ' + service.name + ' في ' + emirate.name + '. ' + item.intro).slice(0, 158);
    const faqHtml = item.faq.map(([q, a]) => '<details><summary>' + esc(q) + '</summary><p>' + esc(a) + '</p></details>').join('\n');
    const structured = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {'@type':'WebPage','@id':canonical+'#page','url':canonical,'name':title,'description':description,'inLanguage':'ar-AE'},
        {'@type':'FAQPage','@id':canonical+'#faq','mainEntity':item.faq.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))}
      ]
    }).replace(/</g, '\\u003c');
    const html = replaceTokens(template, {
      TITLE: esc(title), DESCRIPTION: esc(description), CANONICAL: canonical,
      EMIRATE_SLUG: emirate.slug, EMIRATE_NAME: esc(emirate.name), SERVICE_NAME: esc(service.name),
      INTRO: esc(item.intro), DETAILS: esc(item.details), LOCAL_NOTE: esc(item.localNote),
      FAQ_HTML: faqHtml, STRUCTURED_DATA: structured
    });
    const output = path.join(root, emirate.slug, service.slug, 'index.html');
    fs.mkdirSync(path.dirname(output), {recursive:true});
    fs.writeFileSync(output, html + '\n', 'utf8');
    generated++;
  }
}
console.log('Generated service pages: ' + generated);
console.log('Missing reviewed local content entries: ' + missing.length);
if (missing.length) console.log(missing.join('\n'));
