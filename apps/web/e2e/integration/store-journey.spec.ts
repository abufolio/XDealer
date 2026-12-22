import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const PHONE = '+998900000001';
const TEST_TOKEN = process.env.E2E_TEST_TOKEN ?? 'e2e-local-token';
const API_BASE = 'http://127.0.0.1:4001/api/v1';
const DATABASE_URL = 'postgresql://xdealer:dev-password@127.0.0.1:5439/xdealer_e2e?schema=public';

async function retrieveOtp(phone: string): Promise<string> {
  const response = await fetch(`${API_BASE}/auth/test/otp/latest?phone=${encodeURIComponent(phone)}`, {
    headers: { 'X-E2E-Test-Token': TEST_TOKEN },
  });
  const body = await response.json();
  if (!body.data?.code) throw new Error(JSON.stringify(body));
  return body.data.code;
}

async function clearOtp(phone: string): Promise<void> {
  await fetch(`${API_BASE}/auth/test/otp?phone=${encodeURIComponent(phone)}`, {
    method: 'DELETE',
    headers: { 'X-E2E-Test-Token': TEST_TOKEN },
  });
}

async function login(page: import('@playwright/test').Page, phone: string): Promise<void> {
  await clearOtp(phone);
  await page.goto('/login');
  await page.getByLabel('Telefon raqami').fill(phone);
  await page.getByRole('button', { name: 'Kod olish' }).click();
  await page.waitForTimeout(500);
  const code = await retrieveOtp(phone);
  await page.locator('input[aria-label*="raqam"]').first().pressSequentially(code, { delay: 50 });
  await page.getByRole('button', { name: 'Kodni tasdiqlash' }).click();
  await page.waitForURL(/\/select-company/);
}

test('store user searches, compares, contacts, and records the event', async ({ page }) => {
  await login(page, PHONE);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(/\/store\/cccccccc-cccc-4ccc-8ccc-cccccccccccc/);
  await expect(page.getByText('Store Co')).toBeVisible();

  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await expect(page.locator('.product-card').filter({ hasText: 'Coca-Cola 1.5 L' })).toBeVisible();
  await page.locator('.product-card').filter({ hasText: 'Coca-Cola 1.5 L' }).click();
  await page.waitForURL(/\/products\/55555555-5555-4555-8555-555555555551/);
  await expect(page.getByText('Dealer Co')).toBeVisible();
  await expect(page.getByText('12 500')).toBeVisible();

  function sql(query: string): string {
    return execSync(
      `docker exec xdealer-pg-otp psql -U xdealer -d xdealer_e2e -tAc ${JSON.stringify(query)}`,
      { encoding: 'utf8' },
    ).trim();
  }
  const beforeCount = Number(
    sql("SELECT count(*) FROM contact_events WHERE store_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'"),
  );

  await page.getByRole('button', { name: 'Telefon' }).first().click();
  await page.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();

  await expect.poll(() => {
    return Number(
      sql("SELECT count(*) FROM contact_events WHERE store_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'"),
    );
  }).toBe(beforeCount + 1);

  const columns = sql(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'contact_events'",
  );
  expect(columns.split(/\n/).map((value) => value.trim()).filter(Boolean)).not.toContain('destination');
});