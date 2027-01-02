import { expect, test } from '@playwright/test';

import {
  installMockApi,
  json,
  loginMocked,
  MOCK_STORE_ID,
  pageEnvelope,
  searchProduct,
} from '../support/mock-api';

test('logout from store returns to login and protects routes', async ({ page }) => {
  await installMockApi(page);
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));

  await page.getByRole('button', { name: 'Chiqish' }).click();
  await page.waitForURL(/\/login/);

  await page.goto(`/store/${MOCK_STORE_ID}`);
  await expect(page).toHaveURL(/\/login/);
});

test('store search is localized in Russian', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));

  await page.getByRole('button', { name: 'RU' }).click();
  await page.getByRole('button', { name: 'Поиск товаров' }).click();
  await page.waitForURL(/\/search/);

  await expect(page.getByRole('heading', { name: 'Поиск товаров' })).toBeVisible();
});

test('dealer logout returns to login', async ({ page }) => {
  await installMockApi(page);
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(/\/dealer\//);

  await page.getByRole('button', { name: 'Chiqish' }).click();
  await page.waitForURL(/\/login/);
});
