import { expect, test } from '@playwright/test';

import { createBaseFixture } from '../support/db';
import { escapeRegExp, login } from '../support/integration';

test('dealer manages offers end to end', async ({ page }) => {
  const fixture = createBaseFixture();
  try {
    await login(page, fixture.dealerUser.phone);
    await page.waitForURL(/\/select-company/);
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.dealerCompanyName)) })
      .click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}`));
    await expect(page.getByText(fixture.dealerCompanyName)).toBeVisible();

    await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers`));
    await expect(
      page.getByRole('heading', { name: 'Takliflarni boshqarish' }),
    ).toBeVisible();

    // Update and confirm the fixture's active offer.
    await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
    await page.waitForURL(new RegExp(`/offers/${fixture.offerId}`));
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
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers$`));
    await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers/new`));
    await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Pepsi');
    await page.getByRole('button', { name: 'Qidirish' }).click();
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.pepsiName)) })
      .click();
    await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9000');
    await page.getByLabel('Minimal buyurtma miqdori').fill('1');
    await page.getByRole('button', { name: 'Taklif yaratish' }).click();
    await page.waitForURL(/\/offers\/[0-9a-f-]{36}/);
    await expect(page.getByText(fixture.pepsiName)).toBeVisible();

    // Create a box offer for Coca-Cola after the first offer is archived.
    await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers$`));
    await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers/new`));
    await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
    await page.getByRole('button', { name: 'Qidirish' }).click();
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.cocaName)) })
      .click();
    await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('12000');
    await page.getByLabel('Sotish birligi').selectOption('box');
    await page.getByLabel('Qutidagi miqdor').fill('6');
    await page.getByLabel('Minimal buyurtma miqdori').fill('2');
    await page.getByRole('button', { name: 'Taklif yaratish' }).click();
    await page.waitForURL(/\/offers\/[0-9a-f-]{36}/);
    await expect(page.getByText(fixture.cocaName)).toBeVisible();

    // Duplicate active offer handling.
    await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers$`));
    await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
    await page.waitForURL(new RegExp(`/dealer/${fixture.dealerCompanyId}/offers/new`));
    await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Pepsi');
    await page.getByRole('button', { name: 'Qidirish' }).click();
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.pepsiName)) })
      .click();
    await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9500');
    await page.getByLabel('Minimal buyurtma miqdori').fill('1');
    await page.getByRole('button', { name: 'Taklif yaratish' }).click();
    await expect(
      page.getByText('Bu mahsulot bo‘yicha faol taklif allaqachon mavjud.'),
    ).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});
