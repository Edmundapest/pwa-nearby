/* End-to-end smoke test. Requires `npm run serve` in another shell, Chrome and
   the playwright-core dev dependency. */

import { chromium } from 'playwright-core';

const base = process.env.NEARBY_URL || 'http://localhost:4174/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['geolocation', 'notifications'],
  geolocation: { latitude: 37.7749, longitude: -122.4194, accuracy: 15 }
});
const page = await context.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(`PAGEERROR ${error.stack}`));

const log = (...values) => console.log(...values);

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

log('title:', await page.title());
log('view:', await page.locator('.view').getAttribute('class'));
log('status:', await page.locator('#status-pill').innerText());
log('tabbar visible:', await page.locator('.tabbar').isVisible());

// No horizontal overflow on a phone.
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth - document.documentElement.clientWidth
);
log('horizontal overflow:', overflow);
if (overflow > 0) errors.push(`horizontal overflow of ${overflow}px`);

// Sample places + radar.
await page.click('[data-action="samples"]');
await page.waitForTimeout(900);
log('saved places:', await page.locator('#nav-count').innerText());
log('near rows:', await page.locator('.near').count());
const canvas = await page.locator('#radar-canvas').evaluate((node) => {
  const data = node.getContext('2d').getImageData(0, 0, node.width, node.height).data;
  const colors = new Set();
  for (let i = 0; i < data.length; i += 5000) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
  return { width: node.width, height: node.height, colors: colors.size };
});
log('radar canvas:', canvas);
if (canvas.colors < 3) errors.push('radar canvas looked blank');

// Alerts fire when entering a ring.
await page.evaluate(() => window.__nearby.updateSettings({ dwellSec: 0, cooldownMin: 0 }, { render: false }));
await page.evaluate(() => window.__nearby.setSim(37.8, -122.45));
await page.waitForTimeout(500);
await page.evaluate(() => window.__nearby.setSim(37.776579, -122.414483));
await page.waitForTimeout(1200);
const notifications = await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.ready;
  const list = await registration.getNotifications();
  return list.map((item) => ({ title: item.title, tag: item.tag }));
});
log('notifications:', notifications);
if (!notifications.length) errors.push('no notification was delivered on entering a ring');

// Import flow.
await page.click('.tabbar a[data-nav="places"]');
await page.waitForTimeout(400);
await page.click('.view__head-actions [data-action="import"]');
await page.waitForTimeout(300);
await page.fill('#import-text', 'Test Cafe, 37.78, -122.41\nhttps://www.google.com/maps/place/Test+Park/@37.77,-122.43,17z');
await page.click('[data-action="parse-text"]');
await page.waitForTimeout(300);
log('preview:', (await page.locator('.preview__head').innerText()).split('\n')[0]);
await page.click('[data-action="commit"]');
await page.waitForTimeout(700);
log('places after import:', await page.locator('#nav-count').innerText());
if (!(await page.evaluate(() => !document.querySelector('#sheet').open))) errors.push('import sheet did not close');

// Add a place manually.
await page.click('.view__head-actions [data-action="add"]');
await page.waitForTimeout(300);
await page.fill('#add-coords', '37.7900, -122.4000');
await page.fill('#add-name', 'Manual Place');
await page.click('#add-place-root button[type="submit"]');
await page.waitForTimeout(600);
log('places after add:', await page.locator('#nav-count').innerText());

// Simulator.
await page.click('.tabbar a[data-nav="simulate"]');
await page.waitForTimeout(400);
await page.fill('#sim-lat', '37.7766');
await page.fill('#sim-lng', '-122.4147');
await page.click('#sim-form button[type="submit"]');
await page.waitForTimeout(500);
log('sim readout:', await page.locator('[data-sim-lat]').innerText());
log('sim status:', (await page.locator('[data-sim-status]').innerText()).split('\n')[0]);

// Settings.
await page.click('.tabbar a[data-nav="settings"]');
await page.waitForTimeout(400);
await page.click('[data-radius="250"]');
await page.waitForTimeout(300);
log('radius output:', await page.locator('#radius-output').innerText());
log('support rows:', await page.locator('.cap-row').count());

// Offline shell.
await page.click('.tabbar a[data-nav="radar"]');
await page.waitForTimeout(500);
await context.setOffline(true);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
const offlineHeading = await page.locator('h1').first().innerText().catch(() => '');
log('offline heading:', offlineHeading);
if (!offlineHeading) errors.push('offline shell did not render the app');
await context.setOffline(false);

log('errors:', errors.length ? errors : 'none');
await browser.close();
if (errors.length) process.exitCode = 1;
