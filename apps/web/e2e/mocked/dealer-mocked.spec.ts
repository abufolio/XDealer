import { expect, test } from '@playwright/test';

import {
  MOCK_DEALER_ID,
  dealerOfferView,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  productView,
} from '../support/mock-api';

async function openNewOfferForm(page: import('@playwright/test').Page) {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/offers': () => json(pageEnvelope([dealerOfferView()])),
      'GET /products': () => json(pageEnvelope([productView()])),
      'POST /companies/:id/offers': () =>
        errorReply(409, 'OFFER_DUPLICATE', 'This offer already exists.'),
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new`));
  await expect(page.getByRole('button', { name: /Coca-Cola 1.5 L/ })).toBeVisible();
  return api;
}

test('dealer duplicate active offer is rejected with the duplicate message', async ({ page }) => {
  const api = await openNewOfferForm(page);

  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9000');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();

  await expect(
    page.getByText('Bu mahsulot bo‘yicha faol taklif allaqachon mavjud.'),
  ).toBeVisible();
  const createRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path === `/companies/${MOCK_DEALER_ID}/offers`,
  );
  expect(createRequests).toHaveLength(1);
});

test('dealer form validation blocks invalid input before any request', async ({ page }) => {
  const api = await openNewOfferForm(page);

  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await expect(page.getByText('Bu maydon majburiy.')).toBeVisible();
  await expect(
    page.getByText('Narxni musbat o‘nlik son sifatida kiriting.'),
  ).toBeVisible();
  await expect(page.getByText('Kiritilgan ma’lumotlarda xatolar bor.')).toBeVisible();

  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('0');
  await page.getByLabel('Minimal buyurtma miqdori').fill('0');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();

  await expect(
    page.getByText('Narxni musbat o‘nlik son sifatida kiriting.'),
  ).toBeVisible();
  await expect(page.getByText('Miqdor musbat butun son bo‘lishi kerak.')).toBeVisible();
  await expect(page.getByText('Kiritilgan ma’lumotlarda xatolar bor.')).toBeVisible();

  const createRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path === `/companies/${MOCK_DEALER_ID}/offers`,
  );
  expect(createRequests).toHaveLength(0);
});
