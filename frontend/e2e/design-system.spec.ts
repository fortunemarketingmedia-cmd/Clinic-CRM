import { expect, test } from '@playwright/test';

const crmRoutes = [
  '/', '/analytics', '/appointments', '/automations', '/clients', '/dashboard',
  '/finance', '/follow-up-worklist', '/follow-ups', '/leads', '/medicines',
  '/notifications', '/patients', '/reports', '/schedules', '/settings',
  '/settings/forms-consents', '/settings/lead-scoring', '/tasks', '/users', '/waitlist',
];

test('approved components and representative layouts remain visually stable', async ({ page }, testInfo) => {
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { name: 'Calm care, clear decisions.' })).toBeVisible();
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(`design-system-${testInfo.project.name}.png`, { fullPage: true });
  await page.getByRole('button', { name: 'Preview dialog' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveScreenshot(`dialog-${testInfo.project.name}.png`);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('CRM routes render with the local seeded clinic data', async ({ page }) => {
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, 'Provide local seeded E2E_EMAIL and E2E_PASSWORD.');
  // The local API caps requests per minute; each full route sweep loads many independent queries.
  if (test.info().project.name === 'phone') await page.waitForTimeout(65_000);
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(process.env.E2E_EMAIL!);
  await page.getByLabel(/password/i).fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: /login|sign in/i }).click();
  await expect(page).toHaveURL(/dashboard/);

  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const route of crmRoutes) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('#main-content')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Application error');
    if (test.info().project.name === 'phone') {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow, `Horizontal page overflow on ${route}`).toBe(false);
    }
  }

  await page.goto('/clients');
  const patientLink = page.locator('a[href^="/patients/"]').first();
  await expect(patientLink).toBeVisible();
  const patientPath = await patientLink.getAttribute('href');
  if (patientPath) {
    await page.goto(patientPath);
    await expect(page.locator('#main-content')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Application error');
    const patientTabs = page.getByRole('tablist', { name: 'Patient record sections' }).getByRole('tab');
    await expect(patientTabs.first()).toBeVisible();
    const tabCount = await patientTabs.count();
    expect(tabCount).toBeGreaterThan(3);
    for (let index = 0; index < tabCount; index++) {
      const tab = patientTabs.nth(index);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel')).toBeVisible();
    }
  }
  await page.goto('/appointments');
  const appointmentViews = page.getByRole('tablist', { name: 'Appointment views' });
  await appointmentViews.getByRole('tab', { name: 'List' }).click();
  await expect(appointmentViews.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
  await appointmentViews.getByRole('tab', { name: 'Schedule' }).click();
  const calendarLayout = page.getByRole('combobox', { name: 'Calendar layout' });
  for (const layout of ['week', 'month', 'custom', 'today']) {
    await calendarLayout.selectOption(layout);
    await expect(calendarLayout).toHaveValue(layout);
  }
  await page.getByRole('button', { name: 'Add new appointment' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/clients');
  const recordTabs = page.getByRole('tablist');
  await recordTabs.getByRole('tab', { name: /Lead history/ }).click();
  await expect(recordTabs.getByRole('tab', { name: /Lead history/ })).toHaveAttribute('aria-selected', 'true');
  await recordTabs.getByRole('tab', { name: /Patient master/ }).click();
  await page.getByRole('button', { name: 'Create Patient' }).click();
  await expect(page.getByRole('dialog', { name: 'Create patient' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Create patient' })).toHaveCount(0);

  await page.goto('/schedules');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Room board', exact: true })).toBeVisible();
  await page.goto('/leads/nonexistent-local-preview');
  await expect(page.locator('#main-content')).toBeVisible();
  expect(errors, `Browser errors: ${errors.join('; ')}`).toEqual([]);
});

test('public and redirect routes remain reachable', async ({ page }) => {
  for (const route of ['/login', '/qr/invalid-local-preview', '/consent/invalid-local-preview']) {
    await page.goto(route);
    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Application error');
  }
});
