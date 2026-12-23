import { expect, test } from '@playwright/test';

import { createBaseFixture, sql } from '../support/db';
import { escapeRegExp, login } from '../support/integration';

test('store user searches, compares, contacts, and records the event', async ({ page }) => {
  const fixture = createBaseFixture();
  try {
    await login(page, fixture.storeUser.phone);
    await page.waitForURL(/\/select-company/);
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.storeCompanyName)) })
      .click();
    await page.waitForURL(new RegExp(`/store/${fixture.storeCompanyId}`));
    await expect(page.getByText(fixture.storeCompanyName)).toBeVisible();

    await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
    await page.waitForURL(/\/search/);
    await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
    await page.getByRole('button', { name: 'Qidirish' }).click();
    const productCard = page.locator('.search-product-card').filter({ hasText: fixture.cocaName });
    await expect(productCard).toBeVisible();
    await productCard.click();
    await page.waitForURL(new RegExp(`/products/${fixture.cocaId}`));
    await expect(page.getByText(fixture.dealerCompanyName)).toBeVisible();
    await expect(page.getByText('12 500')).toBeVisible();

    const beforeCount = Number(
      sql(
        `SELECT count(*) FROM contact_events WHERE store_user_id = '${fixture.storeUser.id}'`,
      ),
    );

    await page.getByRole('button', { name: 'Telefon' }).first().click();
    await page.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
    await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
    await expect(page.getByText(fixture.dealerPhone)).toBeVisible();

    await expect
      .poll(() =>
        Number(
          sql(
            `SELECT count(*) FROM contact_events WHERE store_user_id = '${fixture.storeUser.id}'`,
          ),
        ),
      )
      .toBe(beforeCount + 1);

    const columns = sql(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'contact_events'",
    );
    expect(
      columns
        .split(/\n/)
        .map((value) => value.trim())
        .filter(Boolean),
    ).not.toContain('destination');
  } finally {
    await fixture.cleanup();
  }
});
