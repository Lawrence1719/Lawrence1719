// Run from the repository root:
// npm install --no-save --package-lock=false playwright
// npx playwright install chromium
// node tests/profile-artwork.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const pictures = readme.match(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi) ?? [];

// Exercise both sides of each breakpoint, including the narrow desktop layout.
const widths = [320, 376, 377, 491, 492, 640, 641, 767, 768, 959, 960, 1179, 1180, 1440];

function expectedSources(width, reducedMotion) {
  let side = '';
  if (width <= 376) side = '-mini';
  else if (width <= 491) side = '-phone';
  else if (width <= 640 || (width >= 768 && width <= 959)) side = '-small';
  else if (width <= 1179) side = '-medium';

  const end = width <= 767 ? '-mobile' : '';
  const suffix = reducedMotion === 'reduce' ? '-still.svg' : '.svg';
  return ['crown' + end, 'left' + side, 'right' + side, 'roots' + end]
    .map(name => '/assets/' + name + suffix);
}

async function check() {
  assert.equal(pictures.length, 4, 'Expected crown, left, right and roots');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Serve only the README pictures and local artwork. No HTTP server needed.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://profile.test') return route.abort();
      if (url.pathname === '/') {
        return route.fulfill({ contentType: 'text/html', body: pictures.join('\n') });
      }
      if (!/^\/assets\/[a-z-]+\.svg$/.test(url.pathname)) return route.abort();
      const file = path.join(root, url.pathname);
      return fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
    });

    for (const reducedMotion of ['reduce', 'no-preference']) {
      await page.emulateMedia({ reducedMotion });
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('https://profile.test/');
        const sources = await page.evaluate(async () => {
          return Promise.all(Array.from(document.images, async image => {
            await image.decode();
            return new URL(image.currentSrc).pathname;
          }));
        });
        assert.deepEqual(sources, expectedSources(width, reducedMotion), width + 'px ' + reducedMotion);
        if (reducedMotion === 'reduce') {
          for (const source of sources) {
            const svg = fs.readFileSync(path.join(root, source), 'utf8');
            assert.doesNotMatch(svg, /<(?:animate|set\b|script)|@keyframes|animation(?:-name)?\s*:/i, source);
          }
        }
      }
      console.log(reducedMotion + ': ' + widths.length + ' widths passed');
    }
  } finally {
    await browser.close();
  }
}

check().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
