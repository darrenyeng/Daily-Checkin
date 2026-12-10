import { chromium } from 'playwright';
import { appendFileSync } from 'node:fs';

const BASE_URL = (process.env.CHECKIN_BASE_URL || '').trim().replace(/\/+$/, '');
const LOGIN_URL = `${BASE_URL}/login`;
const HOME_URL = `${BASE_URL}/`;

const LOGIN_TYPE = (process.env.CHECKIN_LOGIN_TYPE || 'email').trim().toLowerCase();
const IDENTIFIER = (process.env.CHECKIN_IDENTIFIER || '').trim();
const PASSWORD = process.env.CHECKIN_PASSWORD || '';
const COUNTRY_CODE = (process.env.CHECKIN_COUNTRY_CODE || '').trim();

if (!BASE_URL || !IDENTIFIER || !PASSWORD) {
  console.error('Missing required environment variables: CHECKIN_BASE_URL, CHECKIN_IDENTIFIER, and CHECKIN_PASSWORD.');
  process.exit(1);
}

function writeSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${markdown}\n`);
  }
}

async function readPageState(page) {
  await page.waitForSelector('.idx-check-in', { timeout: 20000 });

  const pointsText = (
    await page.locator('.idx-credit-point .points .point label').first().textContent()
  )?.trim() ?? '';
  const points = Number.parseFloat(pointsText.replace(/,/g, ''));

  const totalDays = await page.locator('.idx-check-in .days').count();
  const activeDayLabels = await page
    .locator('.idx-check-in .days.active .day')
    .allTextContents();
  const checkedDays = activeDayLabels.map((s) => s.trim()).filter(Boolean);

  const button = page.locator('.idx-check-in .check-in a.btn-shop-now').first();
  const buttonText = ((await button.textContent()) ?? '').trim();
  const hasDisabledAttr = (await button.getAttribute('disabled')) !== null;
  const onclickAttr = await button.getAttribute('onclick');
  const alreadyCheckedIn =
    hasDisabledAttr || /come back tomorrow/i.test(buttonText) || !onclickAttr;

  return {
    pointsText,
    points: Number.isNaN(points) ? null : points,
    totalDays,
    checkedDays,
    button,
    buttonText,
    alreadyCheckedIn,
  };
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  try {
    console.log('Navigating to login page...');
    await page.goto(LOGIN_URL, { waitUntil: 'networkidle', timeout: 30000 });

    if (LOGIN_TYPE === 'contactno' || LOGIN_TYPE === 'phone') {
      console.log('Switching to Contact No. login tab...');
      await page.evaluate(() => {
        if (typeof window.changelogintype === 'function') {
          window.changelogintype('contactno');
        }
      });
      await page.waitForSelector('#loginTabContent input[type="number"], #loginTabContent input[name*="contact"], #loginTabContent input[name*="phone"]', {
        timeout: 10000,
      });

      if (COUNTRY_CODE) {
        const select = page.locator('#loginTabContent select').first();
        if ((await select.count()) > 0) {
          const matchedValue = await select.evaluate((el, code) => {
            const normalized = code.replace(/^\+/, '');
            const opt = Array.from(el.options).find(
              (o) =>
                o.value === normalized ||
                o.value === `+${normalized}` ||
                o.text.includes(`+${normalized}`)
            );
            return opt ? opt.value : null;
          }, COUNTRY_CODE);
          if (matchedValue) {
            await select.selectOption(matchedValue);
          }
        }
      }

      const phoneInput = page
        .locator('#loginTabContent input[type="number"], #loginTabContent input[type="tel"], #loginTabContent input[name*="contact"], #loginTabContent input[name*="phone"]')
        .first();
      await phoneInput.fill(IDENTIFIER);
    } else {
      console.log('Filling Email login form...');
      await page.locator('input[name="email"]').fill(IDENTIFIER);
    }

    await page.locator('#password, input[name="password"]').first().fill(PASSWORD);

    console.log('Submitting login...');
    const [loginResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/eshop/postlogin') && res.request().method() === 'POST',
        { timeout: 20000 }
      ),
      page.locator('#loginMochi_btn').click(),
    ]);

    if (!loginResponse.ok()) {
      const body = await loginResponse.text().catch(() => '');
      throw new Error(`Login failed (HTTP ${loginResponse.status()}): ${body}`);
    }

    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20000 });
    await page.waitForLoadState('networkidle');

    if (!page.url().startsWith(HOME_URL)) {
      await page.goto(HOME_URL, { waitUntil: 'networkidle', timeout: 30000 });
    }

    const before = await readPageState(page);
    console.log(
      `Before check-in | Points: ${before.pointsText} | Progress: ${before.checkedDays.length}/${before.totalDays} (${before.checkedDays.join(', ') || 'none'}) | Button: "${before.buttonText}"`
    );

    if (before.alreadyCheckedIn) {
      console.log('Already checked in today ("Come back Tomorrow!"). Nothing to do.');
      writeSummary(
        `### Daily Check-in\n- **Status:** Already checked in today\n- **Points:** ${before.pointsText}\n- **Progress:** ${before.checkedDays.length}/${before.totalDays} (${before.checkedDays.join(', ') || 'none'})`
      );
      return;
    }

    console.log('Clicking Daily Check-in button...');
    const [checkinResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/eshop/checkin') && res.request().method() === 'POST',
        { timeout: 20000 }
      ),
      before.button.click(),
    ]);

    const checkinStatus = checkinResponse.status();
    const checkinBody = await checkinResponse.text().catch(() => '');
    console.log(`Check-in API response (HTTP ${checkinStatus}): ${checkinBody}`);

    if (!checkinResponse.ok()) {
      throw new Error(`Check-in request failed (HTTP ${checkinStatus}): ${checkinBody}`);
    }

    await page.waitForLoadState('networkidle', { timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: 'networkidle', timeout: 20000 });

    const after = await readPageState(page);
    console.log(
      `After check-in  | Points: ${after.pointsText} | Progress: ${after.checkedDays.length}/${after.totalDays} (${after.checkedDays.join(', ') || 'none'}) | Button: "${after.buttonText}"`
    );

    const pointsDelta =
      before.points !== null && after.points !== null
        ? Number((after.points - before.points).toFixed(2))
        : null;

    if (!after.alreadyCheckedIn) {
      throw new Error(
        `Check-in verification failed: button is still active ("${after.buttonText}").`
      );
    }

    if (pointsDelta !== null && pointsDelta <= 0) {
      throw new Error(
        `Points cross-check failed: points did not increase (${before.pointsText} -> ${after.pointsText}).`
      );
    }

    console.log(
      `Check-in verified! Points: ${before.pointsText} -> ${after.pointsText} (+${pointsDelta ?? '?'})`
    );
    writeSummary(
      `### Daily Check-in\n- **Status:** Checked in successfully\n- **Points:** ${before.pointsText} -> ${after.pointsText} (+${pointsDelta ?? '?'})\n- **Progress:** ${after.checkedDays.length}/${after.totalDays} (${after.checkedDays.join(', ') || 'none'})`
    );
  } catch (err) {
    console.error('Check-in run failed:', err);
    await page.screenshot({ path: 'failure.png', fullPage: true }).catch(() => {});
    writeSummary(`### Daily Check-in\n- **Status:** Failed\n- **Error:** \`${err.message}\``);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run();
