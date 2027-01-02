import { expect, test } from '@playwright/test';

import {
  MOCK_DEALER_ID,
  MOCK_OFFER_A_ID,
  MOCK_STORE_ID,
  errorReply,
  installMockApi,
  loginMocked,
} from '../support/mock-api';

/**
 * Session and permission isolation gaps (V3.2-R2 Workstream E).
 * Existing specs already cover Store/Dealer/Admin logout, read-time
 * expiration, failed refresh, company switching and permission separation.
 */
test('E-04 browser back after logout does not restore protected content', async ({
  page,
}) => {
  await installMockApi(page);
  await loginMocked(page);

  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Chiqish' }).click();
  await page.waitForURL(/\/login/);

  await page.goBack();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByLabel('Telefon raqami')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mahsulot qidirish' })).toHaveCount(0);
});

test('E-07 expired session during dealer update returns to login without a false success or retry', async ({
  page,
}) => {
  const api = await installMockApi(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': () =>
        errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
      'POST /auth/refresh': () =>
        errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    },
  });
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));

  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('13100');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();

  await expect(page).toHaveURL(/\/login\?.*reason=session-expired/);
  await expect(page.getByText('Sessiya muddati tugadi').first()).toBeVisible();
  await expect(page.getByText('O‘zgarishlar saqlandi')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'O‘zgarishlarni saqlash' })).toHaveCount(0);

  const patches = api.requests.filter((request) => request.method === 'PATCH');
  expect(patches).toHaveLength(1);
});
