import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_OFFER_B_ID,
  MOCK_PRODUCT_ID,
  MOCK_STORE_ID,
  company,
  comparisonOffer,
  contactInitiation,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  productOffersResponse,
  searchProduct,
  storeCompany,
  type MockHandler,
} from '../support/mock-api';

async function openStoreSearch(
  page: Page,
  handlers: Readonly<Record<string, MockHandler>> = {},
): Promise<ReturnType<typeof installMockApi>> {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([])),
      ...handlers,
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  return api;
}

async function openStoreOffers(
  page: Page,
  extraHandlers: Readonly<Record<string, MockHandler>> = {},
): Promise<void> {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () =>
        json(productOffersResponse()),
      ...extraHandlers,
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await expect(card).toBeVisible();
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));
  await expect(page.getByText('Dealer Co')).toBeVisible();
}

test('store authenticates and enters the store area', async ({ page }) => {
  await installMockApi(page);
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await expect(page.getByText('Store Co')).toBeVisible();
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  await expect(page.getByRole('heading', { name: 'Mahsulot qidirish' })).toBeVisible();
});

test('store successful search shows products and query', async ({ page }) => {
  const api = await openStoreSearch(page, {
    'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
  });

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();

  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();
  await expect(page.getByText('Jami 1 ta mahsulot')).toBeVisible();

  const searchRequests = api.requests.filter(
    (request) => request.method === 'GET' && request.path.startsWith(`/companies/${MOCK_STORE_ID}/search`),
  );
  expect(searchRequests.length).toBeGreaterThan(0);
});

test('store empty search shows the empty state', async ({ page }) => {
  await openStoreSearch(page, {
    'GET /companies/:id/search': () => json(pageEnvelope([])),
  });

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('zzz');
  await page.getByRole('button', { name: 'Qidirish' }).click();

  await expect(page.getByText('Mahsulot topilmadi')).toBeVisible();
  await expect(page.getByText('Jami 0 ta mahsulot')).toBeVisible();
});

test('store search failure can be retried', async ({ page }) => {
  let calls = 0;
  await openStoreSearch(page, {
    'GET /companies/:id/search': () => {
      calls += 1;
      if (calls === 1) {
        return errorReply(500, 'SERVER_ERROR', 'Server error.');
      }
      return json(pageEnvelope([searchProduct()]));
    },
  });

  await expect(page.getByText('Natijalarni yuklab bo‘lmadi')).toBeVisible();

  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();
});

test('store rapid search is blocked while a request is pending', async ({ page }) => {
  let resolveFirst: ((value: unknown) => void) | undefined;
  const firstPromise = new Promise((resolve) => {
    resolveFirst = resolve;
  });
  let searchCalls = 0;

  const api = await openStoreSearch(page, {
    'GET /companies/:id/search': ({ url }) => {
      const q = url.searchParams.get('q');
      if (q === 'aaa') {
        searchCalls += 1;
        return firstPromise as never;
      }
      return json(pageEnvelope([searchProduct({ name: 'Second Product', nameUz: 'Second Product' })]));
    },
  });

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('aaa');
  await page.getByRole('button', { name: 'Qidirish' }).click();

  // The submit button is disabled while the first search is pending.
  await expect(page.getByRole('button', { name: /Qidirilmoqda/ })).toBeDisabled();

  resolveFirst?.(json(pageEnvelope([searchProduct()])));
  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();
  expect(searchCalls).toBe(1);

  const searchRequests = api.requests.filter(
    (request) => request.method === 'GET' && request.path.startsWith(`/companies/${MOCK_STORE_ID}/search`),
  );
  expect(searchRequests.filter((request) => request.path.includes('q=aaa'))).toHaveLength(1);
});

test('store product detail shows product and offers', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.getByRole('heading', { name: 'Coca-Cola 1.5 L' })).toBeVisible();
  await expect(page.getByText('Coca-Cola', { exact: true })).toBeVisible();
  await expect(page.getByText('Dealer Co')).toBeVisible();
  await expect(page.getByText('Second Dealer')).toBeVisible();
});

test('store compares multiple offers', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.locator('.offer-comparison-card')).toHaveCount(2);
  await expect(page.getByText('12 500,00 UZS')).toBeVisible();
  await expect(page.getByText('14 000,00 UZS')).toBeVisible();
  await expect(page.getByText('1 litr uchun').first()).toBeVisible();
});

test('store normalized price presentation is correct', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.getByText('8 333,33')).toBeVisible();
  await expect(page.getByText('9 333,33')).toBeVisible();
});

test('store minimum order semantics are separate from normalized price', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.getByText('2', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('1', { exact: true }).first()).toBeVisible();
});

test('store freshness warning is shown for stale offers', async ({ page }) => {
  await openStoreOffers(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(
        productOffersResponse({
          offers: [
            comparisonOffer({ freshness: 'stale', lastConfirmedAt: '2026-12-01T10:00:00.000Z' }),
          ],
        }),
      ),
  });

  await expect(page.getByText('Bu taklifning narxi eskirgan')).toBeVisible();
});

test('store availability shows out of stock', async ({ page }) => {
  await openStoreOffers(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(
        productOffersResponse({
          offers: [comparisonOffer({ availabilityStatus: 'out_of_stock' })],
        }),
      ),
  });

  await expect(page.getByText('Mavjud emas').first()).toBeVisible();
});

test('store contact privacy hides destination before initiation', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.getByText('+998900000002')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Qo‘ng‘iroq qilish' })).toHaveCount(0);
});

test('store contact confirmation can be cancelled without mutation', async ({ page }) => {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Bekor qilish' }).first().click();
  await expect(dialog).toHaveCount(0);

  const contactRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path.includes('/contact'),
  );
  expect(contactRequests).toHaveLength(0);
});

test('store contact success reveals destination for phone', async ({ page }) => {
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': () =>
      json({ data: contactInitiation({ channel: 'phone' }) }, 201),
  });

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();

  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Qo‘ng‘iroq qilish' })).toHaveAttribute('href', 'tel:+998900000002');
});

test('store contact success reveals destination for Telegram', async ({ page }) => {
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': () =>
      json({ data: contactInitiation({ offerId: MOCK_OFFER_B_ID, channel: 'telegram', destination: 'dealer_contact' }) }, 201),
  });

  await page.getByRole('button', { name: 'Telegram', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();

  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Telegramni ochish' })).toBeVisible();
});

test('store contact failure keeps destination hidden', async ({ page }) => {
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': () =>
      errorReply(403, 'AUTH_FORBIDDEN', 'Forbidden.'),
  });

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();

  await expect(page.getByText('+998900000002')).toHaveCount(0);
  await expect(page.getByText('Kompaniya yoki aloqa ruxsati mavjud emas.')).toBeVisible();
});

test('store contact double submission sends one request', async ({ page }) => {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
      'POST /companies/:id/offers/:offerId/contact': ({ request }) => {
        const body = JSON.parse(request.postData() ?? '{}') as { channel?: string };
        return {
          status: 201,
          body: { data: contactInitiation({ channel: body.channel ?? 'phone' }) },
          delayMs: 500,
        };
      },
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Aloqani tasdiqlash' });
  await confirm.click();
  await confirm.click({ force: true }).catch(() => undefined);

  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  const contactRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path.includes('/contact'),
  );
  expect(contactRequests).toHaveLength(1);
});

test('store company switching clears previous contact result', async ({ page }) => {
  const storeB = company({
    id: '10000000-0000-4000-8000-000000000099',
    type: 'store',
    name: 'Store B',
    primaryUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  });
  await installMockApi(page, {
    companies: [storeCompany({ name: 'Store A' }), storeB],
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Store A/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(page.getByText('+998900000002')).toBeVisible();

  // Return to company selection without losing the in-memory session.
  await page.goBack();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}/search`));
  await page.goBack();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}$`));
  await page.goBack();
  await page.waitForURL(/\/select-company$/);

  await page.getByRole('button', { name: /Store B/ }).click();
  await page.waitForURL(new RegExp(`/store/10000000-0000-4000-8000-000000000099`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  const secondCard = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await secondCard.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await expect(page.getByText('+998900000002')).toHaveCount(0);
});

test('store session expiration returns to login', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
      'POST /auth/refresh': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await expect(page).toHaveURL(/\/login\?.*reason=session-expired/);
  await expect(page.getByText('Sessiya muddati tugadi').first()).toBeVisible();
});

test('store complete SMS journey', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
      'POST /companies/:id/offers/:offerId/contact': () =>
        json({ data: contactInitiation({ channel: 'phone' }) }, 201),
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await expect(page.getByText('Dealer Co')).toBeVisible();
  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();
});

test('store complete Telegram journey', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
      'POST /companies/:id/offers/:offerId/contact': () =>
        json({ data: contactInitiation({ offerId: MOCK_OFFER_B_ID, channel: 'telegram', destination: 'dealer_contact' }) }, 201),
    },
  });

  // Telegram login
  await page.goto('/login');
  await page.getByRole('button', { name: /Telegram orqali kirish|Вход через Telegram/ }).click();
  await page.locator('input[type="tel"]').fill('+998901234567');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/select-company$/);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await page.getByRole('button', { name: 'Telegram', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Telegramni ochish' })).toBeVisible();
});
