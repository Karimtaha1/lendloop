import { chromium } from 'playwright';

const BASE = 'http://localhost:3000';
const ADMIN = 'karim.admin+clerk_test@example.com';
const BORROWER = 'neighbor+clerk_test@example.com';
const PASSWORD = 'LendLoop-Test-1!';

async function signIn(context, email, label) {
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: /sign in to lend or borrow/i }).click();
  await page.waitForTimeout(1500);
  await page.locator('input[name="identifier"], input[type="email"]').first().fill(email);
  await page.getByRole('button', { name: /^continue$/i }).first().click();
  await page.waitForTimeout(2500);
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) {
    await pw.fill(PASSWORD);
    await page.getByRole('button', { name: /^continue$/i }).first().click();
    await page.waitForTimeout(3000);
  }
  const code = page.locator('input[name="code"], input[inputmode="numeric"]').first();
  if (await code.count()) {
    await code.fill('424242');
    await page.waitForTimeout(500);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3500);
  }
  console.log(label, 'signed in');
  return page;
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });

const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const admin = await signIn(adminCtx, ADMIN, 'admin');
await admin.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await admin.waitForTimeout(4000);
await admin.getByRole('button', { name: 'My listings' }).click();
await admin.waitForTimeout(3000);
await admin.locator('select').first().selectOption('power tools');
await admin.getByPlaceholder('Name (e.g. Cordless drill)').fill('Cordless drill');
await admin.getByPlaceholder('Condition (e.g. good)').fill('good, 18V with two batteries');
await admin.getByPlaceholder('Short description').fill('Bosch 18V drill with two batteries and a 40-piece bit set.');
await admin.waitForTimeout(500);
await admin.getByRole('button', { name: 'Add listing' }).click();
await admin.waitForTimeout(2500);
await admin.screenshot({ path: '/home/sandbox/shots/01-admin-listing.png', fullPage: true });
console.log('listing created');

const publicCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const pub = await publicCtx.newPage();
await pub.goto(BASE, { waitUntil: 'domcontentloaded' });
await pub.waitForTimeout(3500);
await pub.screenshot({ path: '/home/sandbox/shots/00-public.png', fullPage: true });
const publicText = await pub.locator('body').innerText();
console.log('public page lists tool:', publicText.includes('Cordless drill'));
console.log('public page hides owner:', !publicText.toLowerCase().includes('karim'));
await publicCtx.close();

const borrowerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const borrower = await signIn(borrowerCtx, BORROWER, 'borrower');
await borrower.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await borrower.waitForTimeout(4000);
await borrower.getByRole('button', { name: 'Browse tools' }).click();
await borrower.waitForTimeout(2000);
await borrower.screenshot({ path: '/home/sandbox/shots/02-borrower-browse.png', fullPage: true });
await borrower.getByRole('button', { name: 'Request', exact: true }).first().click();
await borrower.waitForTimeout(3000);
await borrower.screenshot({ path: '/home/sandbox/shots/03-borrower-requested.png', fullPage: true });
console.log('borrower requested');

await admin.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await admin.waitForTimeout(3500);
await admin.getByRole('button', { name: 'Incoming requests' }).click();
await admin.waitForTimeout(2000);
await admin.screenshot({ path: '/home/sandbox/shots/04-admin-incoming.png', fullPage: true });
await admin.getByRole('button', { name: 'Approve' }).first().click();
await admin.waitForTimeout(5000);
await admin.screenshot({ path: '/home/sandbox/shots/05-admin-approved.png', fullPage: true });
console.log('approved');

await borrower.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await borrower.waitForTimeout(4000);
await borrower.getByRole('button', { name: 'My requests' }).click();
await borrower.waitForTimeout(3500);
await borrower.screenshot({ path: '/home/sandbox/shots/06-borrower-status.png', fullPage: true });
const bodyText = await borrower.locator('body').innerText();
console.log('borrower sees approved:', bodyText.includes('approved'));
console.log('borrower sees automation line:', bodyText.includes('Automation'));
console.log('line:', (bodyText.split('\n').find((l) => l.includes('Automation')) || '').slice(0, 160));

await browser.close();
