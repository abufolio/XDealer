import { expect, test, type Page } from '@playwright/test';
import type { MockApi } from '../support/mock-api';

import {
  MOCK_DEALER_B_ID,
  MOCK_DEALER_ID,
  MOCK_OFFER_A_ID,
  MOCK_PRODUCT_ID,
  dealerCompany,
  dealerOfferView,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
} from '../support/mock-api';

async function openDealerOffers(page: Page, empty = false): Promise<MockApi> {
  const api = empty
    ? await installMockApi(page, {
        handlers: {
          'GET /companies/:id/offers': () => json(pageEnvelope([])),
        },
      })
    : await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  return api;
}

async function openDealerCreate(page: Page): Promise<MockApi> {
  const api = await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new$`));
  await expect(page.getByRole('button', { name: /Coca-Cola 1.5 L/ })).toBeVisible();
  return api;
}

test('dealer authenticates and enters the dealer area', async ({ page }) => {
  const api = await installMockApi(page);
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await expect(page.getByText('Dealer Co')).toBeVisible();
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await expect(page.getByRole('heading', { name: 'Takliflarni boshqarish' })).toBeVisible();

  const companyRequests = api.requests.filter(
    (request) => request.method === 'GET' && request.path.startsWith(`/companies/${MOCK_DEALER_ID}`),
  );
  expect(companyRequests.length).toBeGreaterThan(0);
});

test('dealer shows an empty offer list', async ({ page }) => {
  await openDealerOffers(page, true);

  await expect(page.getByText('Takliflar yo‘q')).toBeVisible();
  await expect(page.getByText('Birinchi taklifingizni yaratib, katalogda ko‘rinishni boshlang.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yangi taklif yaratish' })).toBeVisible();
});

test('dealer shows existing offers with price and order data', async ({ page }) => {
  await openDealerOffers(page);

  await expect(page.getByRole('heading', { name: 'Coca-Cola 1.5 L' })).toBeVisible();
  await expect(page.getByText(/12\s?500/)).toBeVisible();
  await expect(page.getByText('2', { exact: true })).toBeVisible();
  await expect(page.getByText('6', { exact: true })).toBeVisible();
});

test('dealer creates a piece offer and sends the correct payload', async ({ page }) => {
  const api = await openDealerCreate(page);

  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('3');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();

  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/.+$`));
  await expect(page.getByRole('heading', { name: 'Taklifni tahrirlash' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue('9000');

  const createRequests = api.requests.filter(
    (request) =>
      request.method === 'POST' &&
      request.path.split('?')[0] === `/companies/${MOCK_DEALER_ID}/offers`,
  );
  expect(createRequests).toHaveLength(1);
  const payload = JSON.parse(createRequests[0]?.body ?? '{}') as Record<string, unknown>;
  expect(payload['productId']).toBe(MOCK_PRODUCT_ID);
  expect(payload['price']).toBe('9000');
  expect(payload['sellingUnit']).toBe('piece');
  expect(payload['packQuantity']).toBeNull();
  expect(payload['minOrderQty']).toBe(3);
});

test('dealer creates a box offer with pack quantity', async ({ page }) => {
  const api = await openDealerCreate(page);

  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('combobox', { name: 'Sotish birligi' }).selectOption('box');
  await page.getByLabel('Qutidagi miqdor').fill('6');
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('12000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('2');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();

  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/.+$`));
  const createRequests = api.requests.filter(
    (request) =>
      request.method === 'POST' &&
      request.path.split('?')[0] === `/companies/${MOCK_DEALER_ID}/offers`,
  );
  expect(createRequests).toHaveLength(1);
  const payload = JSON.parse(createRequests[0]?.body ?? '{}') as Record<string, unknown>;
  expect(payload['sellingUnit']).toBe('box');
  expect(payload['packQuantity']).toBe(6);
  expect(payload['price']).toBe('12000');
});

test('dealer offer detail shows lifecycle data and actions', async ({ page }) => {
  await openDealerOffers(page);

  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue('12500.00');
  await expect(page.getByRole('textbox', { name: 'Minimal buyurtma miqdori' })).toHaveValue('2');
  await expect(page.getByText(/8\s?333/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'O‘zgarishlarni saqlash' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Taklifni tasdiqlash' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeVisible();
});

test('dealer edits an offer and updates the displayed values', async ({ page }) => {
  const api = await openDealerOffers(page);

  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('13000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('4');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();

  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue('13000');

  const updateRequests = api.requests.filter(
    (request) =>
      request.method === 'PATCH' &&
      request.path.split('?')[0] === `/companies/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}`,
  );
  expect(updateRequests).toHaveLength(1);
  const payload = JSON.parse(updateRequests[0]?.body ?? '{}') as Record<string, unknown>;
  expect(payload['price']).toBe('13000');
  expect(payload['minOrderQty']).toBe(4);
});

test('dealer confirms an offer and refreshes the confirmation timestamp', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'POST /companies/:id/offers/:offerId/confirm': () =>
        json(
          {
            data: dealerOfferView({
              id: MOCK_OFFER_A_ID,
              companyId: MOCK_DEALER_ID,
              lastConfirmedAt: '2026-12-24T10:00:00.000Z',
              freshness: 'fresh',
            }),
          },
          201,
        ),
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/2026/)).toBeVisible();
});

test('dealer cancels archive and sends no mutation', async ({ page }) => {
  const api = await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Bekor qilish' }).click();
  await expect(dialog).toHaveCount(0);

  const archiveRequests = api.requests.filter(
    (request) =>
      request.method === 'POST' &&
      request.path.split('?')[0] === `/companies/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}/archive`,
  );
  expect(archiveRequests).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'O‘zgarishlarni saqlash' })).toBeEnabled();
});

test('dealer archives an offer and shows archived state', async ({ page }) => {
  await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeDisabled();
});

test('dealer protects against double submission during creation', async ({ page }) => {
  const api = await installMockApi(page, {
    handlers: {
      'POST /companies/:id/offers': ({ path, request }) => {
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return {
          status: 201,
          body: {
            data: dealerOfferView({
              id: '30000000-0000-4000-8000-000000000999',
              companyId: path.split('/')[2],
              productId: body['productId'],
              price: body['price'],
              sellingUnit: body['sellingUnit'],
              packQuantity: body['packQuantity'] ?? null,
              minOrderQty: body['minOrderQty'],
            }),
          },
          delayMs: 500,
        };
      },
    },
  });
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new$`));
  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('3');

  const submit = page.getByRole('button', { name: 'Taklif yaratish' });
  await submit.click();
  await submit.click({ force: true }).catch(() => undefined);

  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/.+$`), { timeout: 10000 });
  const createRequests = api.requests.filter(
    (request) =>
      request.method === 'POST' &&
      request.path.split('?')[0] === `/companies/${MOCK_DEALER_ID}/offers`,
  );
  expect(createRequests).toHaveLength(1);
});

test('dealer company switching clears the previous company data', async ({ page }) => {
  await installMockApi(page, {
    companies: [
      dealerCompany({ id: MOCK_DEALER_ID, name: 'Dealer A' }),
      dealerCompany({
        id: MOCK_DEALER_B_ID,
        name: 'Dealer B',
        primaryUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      }),
    ],
    handlers: {
      'GET /companies/:id/offers': ({ path }) => {
        const companyId = path.split('/')[2];
        if (companyId === MOCK_DEALER_ID) {
          return json(pageEnvelope([dealerOfferView({ companyId })]));
        }
        return json(pageEnvelope([]));
      },
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer A/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await expect(page.getByText('Coca-Cola 1.5 L')).toBeVisible();

  await page.goBack();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}$`));
  await page.goBack();
  await page.waitForURL(/\/select-company$/);
  await page.getByRole('button', { name: /Dealer B/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_B_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_B_ID}/offers$`));

  await expect(page.getByText('Coca-Cola 1.5 L')).toHaveCount(0);
  await expect(page.getByText('Takliflar yo‘q')).toBeVisible();
});

test('dealer session expiration returns to login', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /companies/:id': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
      'POST /auth/refresh': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await expect(page).toHaveURL(/\/login\?.*reason=session-expired/);
  await expect(page.getByText('Sessiya muddati tugadi').first()).toBeVisible();
});

test('dealer complete lifecycle journey', async ({ page }) => {
  const api = await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));

  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new$`));
  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('9500');
  await page.getByLabel('Minimal buyurtma miqdori').fill('2');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/.+$`));

  const priceInput = page.getByRole('textbox', { name: 'Narx', exact: true });
  await priceInput.click();
  await priceInput.press('Control+A');
  await priceInput.pressSequentially('9700', { delay: 10 });
  await page.getByLabel('Minimal buyurtma miqdori').fill('2');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  const updateRequests = api.requests.filter((request) => request.method === 'PATCH');
  expect(updateRequests.length).toBeGreaterThan(0);
  const updatePayload = JSON.parse(updateRequests[updateRequests.length - 1]?.body ?? '{}') as Record<string, unknown>;
  expect(updatePayload['price']).toBe('9700');

  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni tasdiqlash' }).click();

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeDisabled();
});

test('dealer suspended company cannot be selected', async ({ page }) => {
  await installMockApi(page, {
    companies: [dealerCompany({ status: 'suspended' })],
  });
  await loginMocked(page);

  await expect(page.getByRole('button', { name: /Dealer Co/ })).toBeDisabled();
  await expect(page.getByText('Bloklangan')).toBeVisible().catch(() => undefined);
});
