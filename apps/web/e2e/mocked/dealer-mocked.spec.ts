import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_DEALER_ID,
  MOCK_OFFER_A_ID,
  dealerOfferView,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  productView,
  type MockHandler,
} from '../support/mock-api';

async function openNewOfferForm(page: Page) {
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

async function openOfferDetail(page: Page, handlers: Record<string, MockHandler>) {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/offers/:offerId': ({ path }) => {
        const offerId = path.split('/')[4];
        return offerId === MOCK_OFFER_A_ID
          ? json({ data: dealerOfferView() })
          : errorReply(404, 'RESOURCE_NOT_FOUND');
      },
      ...handlers,
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));
  await expect(page.getByRole('heading', { name: 'Taklifni tahrirlash' })).toBeVisible();
  return api;
}

test('dealer edits an offer and sees the updated normalized price', async ({ page }) => {
  const api = await openOfferDetail(page, {
    'PATCH /companies/:id/offers/:offerId': () =>
      json({
        data: dealerOfferView({
          price: '13500.00',
          normalizedPrice: '1500.000000',
          normalizedPriceBasis: 'per_liter',
        }),
      }),
  });

  const priceInput = page.getByRole('textbox', { name: 'Narx', exact: true });
  await expect(priceInput).toHaveValue('12500.00');
  await priceInput.fill('13500.00');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();

  await expect(page.getByText('1 500 UZS')).toBeVisible();
  await expect(priceInput).toHaveValue('13500.00');
  const patches = api.requests.filter(
    (request) => request.method === 'PATCH' && request.path === `/companies/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}`,
  );
  expect(patches).toHaveLength(1);
  expect(JSON.parse(patches[0]?.body ?? '{}')).toEqual({
    price: '13500.00',
    sellingUnit: 'box',
    packQuantity: 6,
    minOrderQty: 2,
    availabilityStatus: 'in_stock',
    priceValidUntil: null,
  });
});

test('dealer confirms and archives an offer through explicit dialogs', async ({ page }) => {
  const api = await openOfferDetail(page, {
    'POST /companies/:id/offers/:offerId/confirm': () =>
      json({ data: dealerOfferView({ lastConfirmedAt: '2026-12-29T10:00:00.000Z' }) }, 201),
    'POST /companies/:id/offers/:offerId/archive': () =>
      json({ data: dealerOfferView({ status: 'archived' }) }, 201),
  });

  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    api.requests.filter((request) => request.path.endsWith('/confirm')),
  ).toHaveLength(0);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Taklifni tasdiqlash' })
    .click();
  await expect
    .poll(() => api.requests.filter((request) => request.path.endsWith('/confirm')).length)
    .toBe(1);

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    api.requests.filter((request) => request.path.endsWith('/archive')),
  ).toHaveLength(0);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Taklifni arxivlash' })
    .click();
  await expect
    .poll(() => api.requests.filter((request) => request.path.endsWith('/archive')).length)
    .toBe(1);

  await expect(page.getByRole('button', { name: 'O‘zgarishlarni saqlash' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Taklifni tasdiqlash' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeDisabled();
});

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
