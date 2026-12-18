// Optional end-to-end exercise against the isolated test fixture and a same-origin build.
const assert = require('node:assert/strict');
const path = require('node:path'),
  fs = require('node:fs');
const dist = path.resolve(__dirname, '../../Frontend/dist');
function serve(app) {
  app.use(require('express').static(dist));
  app.get(['/sign', '/verify', '/Admin/esign'], (req, res) => res.sendFile('index.html', { root: dist }));
}
async function exercise({ server, s, link, send, messages, index, tick }) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const root = 'http://127.0.0.1:' + server.address().port;
  const folder = path.resolve(__dirname, '../../docs/screenshots');
  fs.mkdirSync(folder, { recursive: true });
  try {
    const page = await browser.newPage({
      viewport: index ? { width: 390, height: 844 } : { width: 1200, height: 850 },
    });
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(root + '/')
        ? route.continue()
        : route.abort(),
    );
    await page.goto(root + '/sign#' + link);
    await page.getByRole('button', { name: 'Send verification code' }).click();
    await page.getByLabel('Verification code').waitFor();
    await tick(s, send);
    await page.getByLabel('Verification code').fill(messages.pop().match(/\d{6}/)[0]);
    await page.getByRole('button', { name: 'Review document' }).click();
    await page.locator('.es-box').first().waitFor();
    assert(!page.url().includes(link));
    if (index) {
      await page.getByText('Draw instead').click();
      const canvas = page.locator('.es-draw');
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      await page.mouse.move(box.x + 10, box.y + 12);
      await page.mouse.down();
      await page.mouse.move(box.x + 70, box.y + 36, { steps: 12 });
      await page.mouse.move(box.x + 130, box.y + 10, { steps: 12 });
      await page.mouse.up();
    } else await page.getByPlaceholder('Enter signature').fill('Synthetic First');
    await page.getByRole('checkbox').check();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(folder, index ? 'mobile.png' : 'desktop.png'), fullPage: true });
    page.on('dialog', (dialog) => dialog.accept());
    await page.getByText('Sign document', { exact: true }).click();
    await page.getByText(/Your signature has been recorded/).waitFor();
    assert.deepEqual(errors, []);
    if (!index) {
      await page.addInitScript(() => {
        localStorage.setItem(
          'user',
          JSON.stringify({
            _id: 'user',
            name: 'Demo Admin',
            designation: 'Admin',
            email: 'demo@example.invalid',
          }),
        );
        localStorage.setItem('token', 'isolated-test');
      });
      await page.route(root + '/api/**', (route) =>
        route.request().url().includes('/api/esign/')
          ? route.continue({ headers: { ...route.request().headers(), role: 'Admin' } })
          : route.fulfill({ json: [] }),
      );
      await page.goto(root + '/Admin/esign');
      await page.getByRole('button', { name: 'Synthetic', exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelector('.es')?.getBoundingClientRect().left >= 255);
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations === 1)
            .map((a) => a.finished.catch(() => {})),
        ),
      );
      await page.screenshot({ path: path.join(folder, 'overview.png'), fullPage: true });
      const next = () => page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('New document', { exact: true }).click();
      await page.getByLabel('Document title').fill('Synthetic offer');
      await next();
      await page.getByLabel('Recipient name').fill('Test Recipient');
      await page.getByLabel('Email', { exact: true }).fill('person@example.invalid');
      await next();
      await page
        .locator('textarea')
        .fill(
          'Jobs Territory  /  Employment offer\n\nDear {{candidate_name}},\n\nThis synthetic preview is for testing only.',
        );
      await next();
      await page.getByLabel('Candidate name', { exact: true }).fill('Test Recipient');
      await next();
      await next();
      await page.getByText('+ Add field').click();
      const box = page.locator('.es-box');
      await box.waitFor();
      await box.scrollIntoViewIfNeeded();
      const before = await box.boundingBox();
      await page.mouse.move(before.x + 18, before.y + 16);
      await page.mouse.down();
      await page.mouse.move(before.x + 18, before.y + 120, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => parseFloat(document.querySelector('.es-box').style.top) > 18);
      const corner = await page.locator('.es-box i').boundingBox();
      await page.mouse.move(corner.x + 5, corner.y + 5);
      await page.mouse.down();
      await page.mouse.move(corner.x + 45, corner.y + 15, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => parseFloat(document.querySelector('.es-box').style.width) > 28);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(folder, 'prepare.png'), fullPage: true });
      await next();
      await next();
      await page.getByText('Confirm and send').waitFor();
      await page.getByRole('button', { name: 'Save draft' }).click();
      await page.getByRole('button', { name: 'Edit & send' }).waitFor();
    }
  } finally {
    await browser.close();
  }
}
module.exports = { serve, exercise };
