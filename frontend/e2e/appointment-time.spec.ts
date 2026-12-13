import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'America/Los_Angeles' });

test('first booking and rescheduling keep the selected clinic time', async ({ page, baseURL }) => {
  test.skip(!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname), 'Use a local test database for this booking test.');
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, 'Provide local seeded E2E_EMAIL and E2E_PASSWORD.');
  test.setTimeout(60_000);

  await page.goto('/login');
  await page.getByLabel(/email/i).fill(process.env.E2E_EMAIL!);
  await page.getByLabel(/password/i).fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: /login|sign in/i }).click();
  await expect(page).toHaveURL(/dashboard/);

  const [firstDay, nextDay] = [2, 3].map((days) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(Date.now() + days * 86_400_000));
  const firstTime = `${firstDay}T10:15`;
  const nextTime = `${nextDay}T00:20`;
  const firstInstant = new Date(`${firstTime}+05:30`).toISOString();
  const nextInstant = new Date(`${nextTime}+05:30`).toISOString();
  const unique = String(Date.now());
  const name = `Timezone Booking ${unique}`;

  await page.goto('/appointments');
  await page.getByRole('button', { name: 'Add new appointment' }).click();
  const create = page.getByRole('dialog', { name: 'Create New Appointment' });
  await create.locator('select[name="branchId"]').selectOption({ index: 1 });
  await create.locator('select[name="source"]').selectOption('PHONE_CALL');
  await create.getByLabel('Client name').fill(name);
  await create.getByLabel('Mobile').fill(`9${unique.slice(-9)}`);
  await create.getByLabel('Date and time (IST)').fill(firstTime);
  const createdResponse = page.waitForResponse((response) => response.url().endsWith('/api/appointments') && response.request().method() === 'POST');
  await create.getByRole('button', { name: 'Schedule', exact: true }).click();
  const created = await createdResponse;
  expect(created.status()).toBe(201);
  expect(created.request().postDataJSON().appointmentAt).toBe(firstInstant);
  const { data: appointment } = await created.json();
  expect(appointment.appointmentAt).toBe(firstInstant);
  await expect(create).toBeHidden();

  await page.getByRole('button', { name: 'Custom range', exact: true }).click();
  await page.getByLabel('From', { exact: true }).fill(firstDay);
  await page.getByLabel('To', { exact: true }).fill(nextDay);
  const views = page.getByRole('tablist', { name: 'Appointment views' });
  await views.getByRole('tab', { name: 'List' }).click();
  const record = page.getByRole('button', { name: `View appointment for ${name}` });
  await expect(record).toContainText(/10:15\s*am/i);
  await record.click();
  await page.getByRole('dialog', { name: 'Appointment details' }).getByRole('button', { name: 'Edit / reschedule' }).click();

  const edit = page.getByRole('dialog', { name: 'Edit Appointment' });
  await expect(edit.getByLabel('Date and time (IST)')).toHaveValue(firstTime);
  await edit.getByLabel('Date and time (IST)').fill(nextTime);
  const updatedResponse = page.waitForResponse((response) => response.url().endsWith(`/api/appointments/${appointment.id}`) && response.request().method() === 'PATCH');
  await edit.getByRole('button', { name: 'Save Changes', exact: true }).click();
  const updated = await updatedResponse;
  expect(updated.status()).toBe(200);
  expect(updated.request().postDataJSON().appointmentAt).toBe(nextInstant);
  expect((await updated.json()).data.appointmentAt).toBe(nextInstant);
  await expect(edit).toBeHidden();

  const nextDayResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/appointments' && url.searchParams.get('dateFrom') === new Date(`${nextDay}T00:00+05:30`).toISOString();
  });
  await page.getByLabel('From', { exact: true }).fill(nextDay);
  const { data: nextDayAppointments } = await (await nextDayResponse).json();
  expect(nextDayAppointments.some((item: { id: string }) => item.id === appointment.id)).toBe(true);
  await expect(record).toContainText(/12:20\s*am/i);
  await views.getByRole('tab', { name: 'Schedule' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`12:20\\s*am.*${name}`, 'i') })).toBeVisible();
});
