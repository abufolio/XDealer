import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_OFFER_A_ID,
  MOCK_OFFER_B_ID,
  MOCK_PRODUCT_ID,
  MOCK_STORE_ID,
  comparisonOffer,
  contactInitiation,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  productOffersResponse,
  searchProduct,
  type MockHandler,
  type MockReply,
} from '../support/mock-api';

/**
 * Store comparison, contact and localization regression gaps
 * (V3.2-R2 Workstream C).
 */

async function openStoreSearch(
  page: Page,
  handlers: Readonly<Record<string, MockHandler>> = {},
): Promise<Awaited<ReturnType<typeof installMockApi>>> {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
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

/** Open the store directly on the product comparison screen. */
async function openStoreOffersDirect(
  page: Page,
  handlers: Readonly<Record<string, MockHandler>> = {},
): Promise<Awaited<ReturnType<typeof installMockApi>>> {
  const api = await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
      ...handlers,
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
  return api;
}

function searchRequests(api: Awaited<ReturnType<typeof installMockApi>>) {
  return api.requests
    .filter(
      (request) =>
        request.method === 'GET' &&
        request.path.startsWith(`/companies/${MOCK_STORE_ID}/search`),
    )
    .map((request) => new URL(request.path, 'http://localhost').searchParams);
}

function contactRequests(api: Awaited<ReturnType<typeof installMockApi>>) {
  return api.requests.filter(
    (request) => request.method === 'POST' && request.path.includes('/contact'),
  );
}

async function confirmPhoneContact(page: Page): Promise<void> {
  await page.locator('.offer-comparison-card').first().getByRole('button', { name: 'Telefon', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
}

test('C-01 store search pagination preserves the query and resets on a new search', async ({
  page,
}) => {
  const api = await openStoreSearch(page, {
    'GET /companies/:id/search': ({ url }) => {
      const pageNumber = Number(url.searchParams.get('page') ?? '1');
      const q = url.searchParams.get('q') ?? '';
      const product = searchProduct({
        name: `Coca-Cola page ${pageNumber} ${q}`.trim(),
        nameUz: `Coca-Cola page ${pageNumber} ${q}`.trim(),
      });
      return json(
        pageEnvelope([product], {
          page: pageNumber,
          limit: 20,
          total: 45,
          totalPages: 3,
        }),
      );
    },
  });

  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await expect(page.getByText('Coca-Cola page 1 Coca')).toBeVisible();

  const pagination = page.getByRole('navigation', { name: 'Sahifalar' });
  await expect(pagination.getByText('1 / 3')).toBeVisible();
  await expect(pagination.getByRole('button', { name: /Oldingi/ })).toBeDisabled();
  await expect(pagination.getByRole('button', { name: /Keyingi/ })).toBeEnabled();

  await pagination.getByRole('button', { name: /Keyingi/ }).click();
  await expect(page.getByText('Coca-Cola page 2 Coca')).toBeVisible();
  await expect(page).toHaveURL(/page=2/);
  let lastQuery = searchRequests(api).at(-1);
  expect(lastQuery?.get('page')).toBe('2');
  expect(lastQuery?.get('q')).toBe('Coca');

  await pagination.getByRole('button', { name: /Keyingi/ }).click();
  await expect(page.getByText('Coca-Cola page 3 Coca')).toBeVisible();
  await expect(pagination.getByText('3 / 3')).toBeVisible();
  await expect(pagination.getByRole('button', { name: /Keyingi/ })).toBeDisabled();
  await expect(pagination.getByRole('button', { name: /Oldingi/ })).toBeEnabled();

  await pagination.getByRole('button', { name: /Oldingi/ }).click();
  await expect(page.getByText('Coca-Cola page 2 Coca')).toBeVisible();

  // A new search resets to page one and keeps the new query.
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Fanta');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await expect(page.getByText('Coca-Cola page 1 Fanta')).toBeVisible();
  lastQuery = searchRequests(api).at(-1);
  expect(lastQuery?.get('page')).toBe('1');
  expect(lastQuery?.get('q')).toBe('Fanta');
});

test('C-03 product detail 404 shows not-found and returns to search', async ({ page }) => {
  await openStoreSearch(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      errorReply(404, 'RESOURCE_NOT_FOUND'),
  });
  await page
    .locator('.search-product-card')
    .filter({ hasText: 'Coca-Cola 1.5 L' })
    .click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await expect(page.getByText('Mahsulot mavjud emas')).toBeVisible();
  await page.getByRole('button', { name: 'Qidiruvga qaytish' }).first().click();
  await page.waitForURL(/\/search/);
  await expect(page.getByRole('heading', { name: 'Mahsulot qidirish' })).toBeVisible();
});

test('C-03 product detail temporary failure and network interruption recover on retry', async ({
  page,
}) => {
  let calls = 0;
  const api = await openStoreOffersDirect(page, {
    'GET /companies/:id/products/:productId/offers': () => {
      calls += 1;
      if (calls === 1) return errorReply(503, 'SERVICE_UNAVAILABLE');
      if (calls === 2) return { abort: true };
      return json(productOffersResponse());
    },
  });

  await expect(page.getByText('Takliflarni yuklab bo‘lmadi')).toBeVisible();
  await expect(
    page.getByText('Xizmat vaqtincha mavjud emas. Keyinroq qayta urinib ko‘ring.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Qayta urinish' }).click();

  await expect(
    page.getByText('Server bilan aloqa o‘rnatilmadi. Internet ulanishini tekshiring.'),
  ).toBeVisible();
  await expect(page.getByText('Takliflarni yuklab bo‘lmadi')).toBeVisible();
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.locator('.offer-comparison-card').first()).toBeVisible();
  expect(
    api.requests.filter((request) =>
      request.path.startsWith(`/companies/${MOCK_STORE_ID}/products/${MOCK_PRODUCT_ID}/offers`),
    ),
  ).toHaveLength(3);
});

test('C-04 store presents mass and count normalized price basis with pack quantity', async ({
  page,
}) => {
  await openStoreOffersDirect(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(
        productOffersResponse({
          product: {
            dimension: 'mass',
            baseUnit: 'gram',
            baseQuantity: '500.000',
            name: 'Makaron 500 g',
            nameUz: 'Makaron 500 g',
            nameRu: 'Макароны 500 г',
          },
          offers: [
            comparisonOffer({
              id: MOCK_OFFER_A_ID,
              price: {
                amount: '240000.00',
                currency: 'UZS',
                sellingUnit: 'box',
                packQuantity: 20,
              },
              normalizedPrice: {
                amount: '24000.00',
                currency: 'UZS',
                basis: 'per_kg',
              },
              minOrderQty: 1,
            }),
            comparisonOffer({
              id: MOCK_OFFER_B_ID,
              dealer: { companyId: '10000000-0000-4000-8000-000000000003', name: 'Second Dealer', logoUrl: null },
              price: {
                amount: '12500.00',
                currency: 'UZS',
                sellingUnit: 'piece',
                packQuantity: null,
              },
              normalizedPrice: {
                amount: '25000.00',
                currency: 'UZS',
                basis: 'per_kg',
              },
              minOrderQty: 3,
            }),
          ],
        }),
      ),
  });

  await expect(page.getByText(/Massa · 500 gramm/)).toBeVisible();
  const first = page.locator('.offer-comparison-card').first();
  await expect(first.getByText('240 000,00 UZS')).toBeVisible();
  await expect(first.getByText('24 000')).toBeVisible();
  await expect(first.getByText('1 kg uchun')).toBeVisible();
  await expect(first.getByText(/quti · Qutidagi miqdor: 20/)).toBeVisible();
  await expect(page.getByText('25 000')).toBeVisible();
});

test('C-04 store presents count dimension normalized price per piece', async ({ page }) => {
  await openStoreOffersDirect(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(
        productOffersResponse({
          product: {
            dimension: 'count',
            baseUnit: 'piece',
            baseQuantity: '1.000',
            name: 'Salfetka',
            nameUz: 'Salfetka',
            nameRu: 'Салфетка',
          },
          offers: [
            comparisonOffer({
              id: MOCK_OFFER_A_ID,
              price: {
                amount: '36000.00',
                currency: 'UZS',
                sellingUnit: 'box',
                packQuantity: 12,
              },
              normalizedPrice: {
                amount: '3000.00',
                currency: 'UZS',
                basis: 'per_piece',
              },
              minOrderQty: 3,
            }),
            comparisonOffer({
              id: MOCK_OFFER_B_ID,
              dealer: { companyId: '10000000-0000-4000-8000-000000000003', name: 'Second Dealer', logoUrl: null },
              price: {
                amount: '3500.00',
                currency: 'UZS',
                sellingUnit: 'piece',
                packQuantity: null,
              },
              normalizedPrice: {
                amount: '3500.00',
                currency: 'UZS',
                basis: 'per_piece',
              },
              minOrderQty: 3,
            }),
          ],
        }),
      ),
  });

  await expect(page.getByText(/Miqdor · 1 dona/)).toBeVisible();
  const first = page.locator('.offer-comparison-card').first();
  await expect(first.getByText('3 000')).toBeVisible();
  await expect(first.getByText('1 dona uchun')).toBeVisible();
  await expect(first.locator('.offer-facts dd').first()).toHaveText('3');
  await expect(page.getByText('3 500 UZS', { exact: true })).toBeVisible();
});

test('C-05 minimum order display is independent from normalized comparison price', async ({
  page,
}) => {
  await openStoreOffersDirect(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(productOffersResponse()),
  });
  const first = page.locator('.offer-comparison-card').first();
  const second = page.locator('.offer-comparison-card').nth(1);
  // 3 boxes and 1 piece have different minimums while normalized prices stay
  // the backend-provided per-liter values.
  await expect(first.locator('.offer-facts dd').first()).toHaveText('2');
  await expect(second.locator('.offer-facts dd').first()).toHaveText('1');
  await expect(first.getByText('8 333,33')).toBeVisible();
  await expect(second.getByText('9 333,33')).toBeVisible();
  await expect(first.getByText(/quti · Qutidagi miqdor: 6/)).toBeVisible();
  await expect(second.getByText(/dona/)).toBeVisible();
});

const CONTACT_FAILURES: ReadonlyArray<{
  readonly name: string;
  readonly status: number | 'abort';
  readonly message: string;
  readonly uncertain?: boolean;
}> = [
  {
    name: '400 validation',
    status: 400,
    message: 'Kiritilgan ma’lumotlar tekshiruvdan o‘tmadi.',
  },
  {
    name: '403 forbidden',
    status: 403,
    message: 'Kompaniya yoki aloqa ruxsati mavjud emas.',
  },
  {
    name: '404 unavailable',
    status: 404,
    message: 'Taklif endi mavjud emas. Takliflar yangilanmoqda.',
  },
  {
    name: '409 conflict',
    status: 409,
    message: 'Bu amal mavjud ma’lumot bilan ziddiyatga keldi.',
  },
  {
    name: '503 unavailable service',
    status: 503,
    message: 'Xizmat vaqtincha mavjud emas. Keyinroq qayta urinib ko‘ring.',
  },
  {
    name: 'network interruption',
    status: 'abort',
    message: 'Aloqa natijasi tasdiqlanmadi. Qayta urinish ikkinchi aloqa hodisasini yaratishi mumkin.',
    uncertain: true,
  },
];

for (const failure of CONTACT_FAILURES) {
  test(`C-06 contact failure ${failure.name} keeps destination hidden and sends no automatic retry`, async ({
    page,
  }) => {
    let offersCalls = 0;
    const api = await openStoreOffersDirect(page, {
      ...(failure.status === 404
        ? {
            'GET /companies/:id/products/:productId/offers': () => {
              offersCalls += 1;
              return json(
                offersCalls > 1 ? productOffersResponse({ offers: [] }) : productOffersResponse(),
              );
            },
          }
        : {}),
      'POST /companies/:id/offers/:offerId/contact': (): MockReply => {
        if (failure.status === 'abort') {
          return { abort: true };
        }
        return errorReply(failure.status, 'MOCK_ERROR');
      },
    });
    await expect(page.getByText('+998900000002')).toHaveCount(0);

    await confirmPhoneContact(page);
    if (failure.status === 404) {
      await expect(page.getByText('Takliflar topilmadi')).toBeVisible();
    } else {
      await expect(page.getByText(failure.message)).toBeVisible();
    }
    if (failure.uncertain === true) {
      await expect(
        page.getByText('Natija tasdiqlanmagan. Tushunganingizdan keyin qayta urinib ko‘ring.'),
      ).toBeVisible();
    }
    await expect(page.getByText('+998900000002')).toHaveCount(0);
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
    expect(contactRequests(api)).toHaveLength(1);
    await page.waitForTimeout(400);
    expect(contactRequests(api)).toHaveLength(1);
  });
}

test('C-07 contact 429 shows cooldown, blocks premature retry and recovers after Retry-After', async ({
  page,
}) => {
  let attempts = 0;
  const api = await openStoreOffersDirect(page, {
    'POST /companies/:id/offers/:offerId/contact': () => {
      attempts += 1;
      if (attempts === 1) {
        return errorReply(429, 'RATE_LIMITED', 'Too many requests.', {
          'Retry-After': '2',
        });
      }
      return json({ data: contactInitiation({ channel: 'phone' }) }, 201);
    },
  });

  await confirmPhoneContact(page);
  const card = page.locator('.offer-comparison-card').first();
  await expect(
    card.getByText('Juda ko‘p so‘rov yuborildi. Birozdan keyin qayta urinib ko‘ring.'),
  ).toBeVisible();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Bekor qilish' }).last().click();
  await expect(dialog).toHaveCount(0);
  const phoneButton = card.getByRole('button', { name: 'Telefon', exact: true });
  await expect(phoneButton).toBeDisabled();
  expect(contactRequests(api)).toHaveLength(1);

  await expect(phoneButton).toBeEnabled({ timeout: 5000 });
  expect(contactRequests(api)).toHaveLength(1);
  await confirmPhoneContact(page);
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();
  expect(contactRequests(api)).toHaveLength(2);
});

test('C-08 contact destination is absent from DOM before success and cleared after dismiss', async ({
  page,
}) => {
  await openStoreOffersDirect(page, {
    'POST /companies/:id/offers/:offerId/contact': () =>
      json({ data: contactInitiation({ channel: 'phone' }) }, 201),
  });
  const before = await page.content();
  expect(before).not.toContain('+998900000002');
  expect(await page.locator('a[href^="tel:"]').count()).toBe(0);

  await confirmPhoneContact(page);
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();

  await page.getByRole('button', { name: 'Yopish' }).click();
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toHaveCount(0);
  await expect(page.getByText('+998900000002')).toHaveCount(0);
  expect(await page.content()).not.toContain('+998900000002');

  await page.getByRole('button', { name: 'Chiqish' }).click();
  await page.waitForURL(/\/login/);
  expect(await page.content()).not.toContain('+998900000002');
});

test('C-09 contact targets the selected offer id and channel and attributes the result', async ({
  page,
}) => {
  const offers = [
    comparisonOffer({
      id: MOCK_OFFER_A_ID,
      contactChannels: { phone: true, telegram: false },
    }),
    comparisonOffer({
      id: MOCK_OFFER_B_ID,
      dealer: { companyId: '10000000-0000-4000-8000-000000000003', name: 'Second Dealer', logoUrl: null },
      contactChannels: { phone: true, telegram: false },
    }),
  ];
  const api = await openStoreOffersDirect(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(productOffersResponse({ offers })),
    'POST /companies/:id/offers/:offerId/contact': ({ path }) => {
      const offerId = path.split('/')[4] ?? '';
      const destination = offerId === MOCK_OFFER_B_ID ? '+998900000009' : '+998900000001';
      return json(
        { data: contactInitiation({ offerId, channel: 'phone', destination }) },
        201,
      );
    },
  });

  const secondCard = page.locator('.offer-comparison-card').nth(1);
  await expect(secondCard.getByText('Second Dealer')).toBeVisible();
  await secondCard.getByRole('button', { name: 'Telefon', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();

  await expect(secondCard.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(secondCard.getByText('+998900000009')).toBeVisible();
  await expect(page.locator('.offer-comparison-card').first().getByText('+998900000009')).toHaveCount(0);

  const requests = contactRequests(api);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.path.split('?')[0]).toBe(
    `/companies/${MOCK_STORE_ID}/offers/${MOCK_OFFER_B_ID}/contact`,
  );
  expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({ channel: 'phone' });
});

test('C-10 store journey is localized in Russian', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
      'GET /companies/:id/products/:productId/offers': () => json(productOffersResponse()),
      'POST /companies/:id/offers/:offerId/contact': () =>
        json({ data: contactInitiation({ channel: 'phone' }) }, 201),
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: 'RU' }).click();
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Поиск товаров' }).click();
  await page.waitForURL(/\/search/);
  await expect(page.getByRole('heading', { name: 'Поиск товаров' })).toBeVisible();

  await page.getByPlaceholder('Название или штрихкод').fill('Coca');
  await page.getByRole('button', { name: 'Найти' }).click();
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await expect(card).toBeVisible();
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));

  await expect(page.getByRole('region', { name: 'Предложения дилеров' })).toBeVisible();
  await expect(page.getByText('за 1 литр').first()).toBeVisible();
  const offer = page.locator('.offer-comparison-card').first();
  await expect(offer.getByText('12 500,00 UZS')).toBeVisible();
  await offer.getByRole('button', { name: 'Телефон', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Подтвердите получение контактных данных')).toBeVisible();
  await dialog.getByRole('button', { name: 'Подтвердить контакт' }).click();
  await expect(page.getByText('Контактные данные готовы')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();
});

test('C-11 expired session during contact returns to login and clears the destination', async ({
  page,
}) => {
  const api = await openStoreOffersDirect(page, {
    'POST /companies/:id/offers/:offerId/contact': () =>
      errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    'POST /auth/refresh': () =>
      errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
  });

  await confirmPhoneContact(page);
  await expect(page).toHaveURL(/\/login\?.*reason=session-expired/, { timeout: 10000 });
  await expect(page.getByText('+998900000002')).toHaveCount(0);
  expect(await page.content()).not.toContain('+998900000002');
  expect(contactRequests(api)).toHaveLength(1);
});
