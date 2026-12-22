import { expect, test } from '@playwright/test';

const PHONE = '+998900000002';
const TEST_TOKEN = process.env.E2E_TEST_TOKEN ?? 'e2e-local-token';
const API_BASE = 'http://127.0.0.1:4001/api/v1';
const COMPANY_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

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

test('dealer manages offers end to end', async ({ page }) => {
  await login(page, PHONE);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}`));
  await expect(page.getByText('Dealer Co')).toBeVisible();

  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers`));
  await expect(page.getByRole('heading', { name: 'Takliflarni boshqarish' })).toBeVisible();

  // Update and confirm the seeded offer.
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(/\/offers\/66666666-6666-4666-8666-666666666661/);
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('13000');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(/13000/);

  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeDisabled();

  // Create a piece offer for Pepsi.
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers/new`));
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Pepsi');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await page.getByRole('button', { name: /Pepsi 1 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('1');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await page.waitForURL(/\/offers\/[0-9a-f-]{36}/);
  await expect(page.getByText('Pepsi 1 L')).toBeVisible();

  // Create a box offer for Coca-Cola after the seeded offer is archived.
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers/new`));
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('12000');
  await page.getByLabel('Sotish birligi').selectOption('box');
  await page.getByLabel('Qutidagi miqdor').fill('6');
  await page.getByLabel('Minimal buyurtma miqdori').fill('2');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await page.waitForURL(/\/offers\/[0-9a-f-]{36}/);
  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();

  // Duplicate active offer handling.
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${COMPANY_ID}/offers/new`));
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Pepsi');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await page.getByRole('button', { name: /Pepsi 1 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9500');
  await page.getByLabel('Minimal buyurtma miqdori').fill('1');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await expect(page.getByText('Bu mahsulot bo‘yicha faol taklif allaqachon mavjud.')).toBeVisible();
});