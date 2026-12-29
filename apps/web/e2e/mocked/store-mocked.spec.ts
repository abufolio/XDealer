import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_DEALER_B_ID,
  MOCK_OFFER_A_ID,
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

async function openStoreSearch(page: Page): Promise<void> {
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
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
  await openStoreSearch(page);
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await expect(card).toBeVisible();
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));
  await expect(page.getByText('Dealer Co')).toBeVisible();
}

test('store search shows the empty state', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () => json(pageEnvelope([])),
    },
  });
  await openStoreSearch(page);

  await expect(page.getByText('Mahsulot topilmadi')).toBeVisible();
  await expect(
    page.getByText('Boshqa nom, brend yoki shtrix-kodni sinab ko‘ring.'),
  ).toBeVisible();
  await expect(page.getByText('Jami 0 ta mahsulot')).toBeVisible();
});

test('store compares product offers from multiple dealers', async ({ page }) => {
  await openStoreOffers(page);

  await expect(page.getByText('Second Dealer')).toBeVisible();
  await expect(page.getByText('12 500,00 UZS')).toBeVisible();
  await expect(page.getByText('14 000,00 UZS')).toBeVisible();
  const offers = page.locator('.offer-comparison-card');
  await expect(offers).toHaveCount(2);
  await expect(offers.filter({ hasText: 'Dealer Co' })).toContainText('1 388,888889 UZS');
  await expect(offers.filter({ hasText: 'Second Dealer' })).toContainText('9 333,333333 UZS');
  await expect(page.getByText('1 litr uchun').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Telefon', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Telegram', exact: true })).toBeVisible();
});

test('store search shows a 403 permission failure', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () =>
        errorReply(403, 'AUTH_FORBIDDEN', 'Forbidden.'),
    },
  });
  await openStoreSearch(page);

  await expect(
    page.getByText('Kompaniyaga kirish yoki qidiruv ruxsati mavjud emas'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Boshqa kompaniyani tanlash' })).toBeVisible();
  await expect(page.getByPlaceholder('Nomi yoki shtrix-kod')).toHaveCount(0);
});

test('store search shows a 422 missing region state', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () =>
        errorReply(422, 'UNPROCESSABLE_ENTITY', 'Unprocessable entity.'),
    },
  });
  await openStoreSearch(page);

  await expect(page.getByText('Do‘kon viloyati sozlanmagan')).toBeVisible();
  await expect(
    page.getByText(
      'Mahsulot qidirish uchun do‘kon viloyati sozlangan bo‘lishi kerak. Viloyatni administrator sozlaydi.',
    ),
  ).toBeVisible();
  await expect(page.getByPlaceholder('Nomi yoki shtrix-kod')).toHaveCount(0);
});

test('store search honors 429 Retry-After', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id/search': () =>
        errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
    },
  });
  await openStoreSearch(page);

  await expect(
    page.getByText(/Iltimos, \d+ soniyadan keyin qayta urinib ko‘ring\./),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Qidirish' })).toBeDisabled();
  await expect(page.getByText('Natijalarni yuklab bo‘lmadi')).toBeVisible();
});

test('store contact success reveals the destination once', async ({ page }) => {
  const contacts: string[] = [];
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': ({ path }) => {
      contacts.push(path);
      return json({ data: contactInitiation() }, 201);
    },
  });

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('heading', { name: 'Aloqa ma’lumotini olishni tasdiqlang' }),
  ).toBeVisible();
  expect(contacts).toHaveLength(0);
  await expect(page.getByText('+998900000002')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();

  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
  await expect(page.getByText('+998900000002')).toBeVisible();
  expect(contacts).toEqual([`/companies/${MOCK_STORE_ID}/offers/${MOCK_OFFER_A_ID}/contact`]);
  await expect(
    page.getByRole('link', { name: 'Qo‘ng‘iroq qilish' }),
  ).toHaveAttribute('href', 'tel:+998900000002');
  await expect(dialog).toHaveCount(0);
});

test('store contact unavailable is reported', async ({ page }) => {
  await openStoreOffers(page, {
    'GET /companies/:id/products/:productId/offers': () =>
      json(
        productOffersResponse({
          offers: [
            comparisonOffer({
              contactChannels: { phone: false, telegram: false },
            }),
          ],
        }),
      ),
  });

  await expect(
    page.getByText('Bu taklif uchun aloqa kanali mavjud emas.').first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Telefon', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Telegram', exact: true })).toHaveCount(0);
});

test('store contact network uncertainty is surfaced without assuming success', async ({ page }) => {
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': () => ({ abort: true }),
  });

  await page.getByRole('button', { name: 'Telefon', exact: true }).first().click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Aloqani tasdiqlash' })
    .click();

  await expect(
    page.getByText(
      'Aloqa natijasi tasdiqlanmadi. Qayta urinish ikkinchi aloqa hodisasini yaratishi mumkin.',
    ),
  ).toBeVisible();
  await expect(
    page.getByText('Natija tasdiqlanmagan. Tushunganingizdan keyin qayta urinib ko‘ring.'),
  ).toBeVisible();
  await expect(page.getByText('Aloqa ma’lumotlari tayyor')).toHaveCount(0);
});

test('session expiration clears the session and returns to login', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id': () =>
        errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
      'POST /auth/refresh': () =>
        errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await expect(page).toHaveURL(/\/login\?.*reason=session-expired/);
  await expect(page.getByText('Sessiya muddati tugadi').first()).toBeVisible();
  await expect(page.getByLabel('Telefon raqami')).toBeVisible();
});

test('a 403 on the selected company does not switch company automatically', async ({ page }) => {
  const storeB = company({
    id: MOCK_DEALER_B_ID,
    type: 'store',
    name: 'Store B',
    primaryUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  });
  const api = await installMockApi(page, {
    companies: [storeCompany({ name: 'Store A' }), storeB],
    handlers: {
      'GET /companies/:id': ({ path }) => {
        if (path === `/companies/${MOCK_STORE_ID}`) {
          return errorReply(403, 'AUTH_FORBIDDEN', 'Forbidden.');
        }
        return json({ data: storeB });
      },
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Store A/ }).click();
  await expect(
    page.getByText('Kirish yoki ruxsatlar o‘zgargan bo‘lishi mumkin'),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/store/${MOCK_STORE_ID}`);
  await expect(page.getByRole('button', { name: 'Boshqa kompaniyani tanlash' })).toBeVisible();
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe(`/store/${MOCK_STORE_ID}`);
  expect(api.requests.some((request) => request.path.includes(MOCK_DEALER_B_ID))).toBe(false);
});

test('store contact closes confirmation during the server cooldown', async ({ page }) => {
  let attempts = 0;
  await openStoreOffers(page, {
    'POST /companies/:id/offers/:offerId/contact': () => {
      attempts++;
      return errorReply(429, 'CONTACT_RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' });
    },
  });
  const phone = page.getByRole('button', { name: 'Telefon', exact: true });
  await phone.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(phone).toBeDisabled();
  await expect(page.getByText(/Iltimos, \d+ soniyadan keyin qayta urinib ko‘ring\./).first()).toBeVisible();
  expect(attempts).toBe(1);
});
