import { expect, test, type Page } from '@playwright/test';

import {
  adminProfile,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  type MockApi,
} from '../support/mock-api';

/**
 * Admin rate-limit feedback in the browser (V3.2-R2 Workstream D-08).
 * Backend 429/Retry-After behavior is verified by API HTTP tests; these tests
 * verify localized UI feedback, cooldown and deliberate recovery.
 */

const DEALER_ID = '10000000-0000-4000-8000-000000000002';

const dealer = {
  id: DEALER_ID,
  name: 'Alpha Dealer',
  type: 'dealer',
  status: 'pending',
  regionId: null,
  logoUrl: null,
  createdAt: '2026-12-23T10:00:00.000Z',
  updatedAt: '2026-12-23T12:30:00.000Z',
};

function detail(status: string) {
  return {
    ...dealer,
    status,
    maskedPhone: '+**********33',
    maskedStir: '*******01',
  };
}

function mutationRequests(api: MockApi) {
  return api.requests.filter(
    (request) => request.method === 'POST' && request.path.startsWith('/admin/companies/'),
  );
}

async function loginInRussian(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByRole('button', { name: 'RU' }).click();
  await page.locator('input[type="tel"]').fill('+998901234567');
  await page.locator('form button[type="submit"]').click();
  await page.locator('.otp-digit').first().pressSequentially('123456', { delay: 10 });
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== '/login');
}

test('D-08 moderation 429 shows localized feedback, blocks premature retry and recovers deliberately', async ({
  page,
}) => {
  let currentStatus = 'pending';
  let mutations = 0;
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () =>
        json({ data: adminProfile(['dealer:read', 'dealer:moderate']) }),
      'GET /admin/companies/:id': () => json({ data: detail(currentStatus) }),
      'POST /admin/companies/:id/:action': () => {
        mutations += 1;
        if (mutations === 1) {
          return errorReply(429, 'RATE_LIMITED', 'Too many requests.', {
            'Retry-After': '1',
          });
        }
        currentStatus = 'verified';
        return json({ data: { id: DEALER_ID, status: 'verified' } }, 201);
      },
    },
  });
  await loginMocked(page, '+998901234567', {
    returnTo: `/admin/companies/${DEALER_ID}`,
  });
  await expect(page.getByRole('heading', { name: 'Alpha Dealer', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Ha, tasdiqlash' });
  await confirm.click();

  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Juda ko‘p so‘rov yuborildi')).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(mutationRequests(api)).toHaveLength(1);
  await page.waitForTimeout(500);
  expect(mutationRequests(api)).toHaveLength(1);

  await expect(confirm).toBeEnabled({ timeout: 5000 });
  expect(mutationRequests(api)).toHaveLength(1);
  await confirm.click();
  await expect(page.getByText('Diler tasdiqlandi.')).toBeVisible();
  expect(mutationRequests(api)).toHaveLength(2);
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Tasdiqlangan',
  );
});

test('D-08 admin list 429 feedback is localized in Russian and recovers on deliberate retry', async ({
  page,
}) => {
  let listCalls = 0;
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': () => {
        listCalls += 1;
        if (listCalls === 1) {
          return errorReply(429, 'RATE_LIMITED', 'Too many requests.', {
            'Retry-After': '1',
          });
        }
        return json(pageEnvelope([dealer]));
      },
    },
  });
  await loginInRussian(page, '/admin/companies');

  await expect(page.getByText('Слишком много запросов')).toBeVisible();
  await expect(page.getByText(/через 1 с\./)).toBeVisible();
  const retry = page.getByRole('button', { name: 'Повторить' });
  await expect(retry).toBeDisabled();
  expect(listCalls).toBe(1);
  await page.waitForTimeout(400);
  expect(listCalls).toBe(1);

  await expect(retry).toBeEnabled({ timeout: 5000 });
  expect(listCalls).toBe(1);
  await retry.click();
  await expect(page.getByRole('link', { name: 'Alpha Dealer' }).first()).toBeVisible();
  expect(listCalls).toBe(2);
  expect(api.requests.some((request) => request.path.startsWith('/admin/companies'))).toBe(true);
});
