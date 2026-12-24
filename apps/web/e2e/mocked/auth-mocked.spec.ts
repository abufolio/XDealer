import { expect, test } from '@playwright/test';

import { installMockApi, loginMocked } from '../support/mock-api';

test('phone login completes OTP verification and opens company selection', async ({ page }) => {
  const api = await installMockApi(page);

  await loginMocked(page);

  await expect(page).toHaveURL(/\/select-company$/);
  await expect(page.getByRole('button', { name: /Store Co/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Dealer Co/ })).toBeVisible();

  const otpRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path === '/auth/otp/request',
  );
  const verifyRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path === '/auth/otp/verify',
  );
  const completeRequests = api.requests.filter(
    (request) => request.method === 'POST' && request.path === '/auth/complete',
  );
  expect(otpRequests).toHaveLength(1);
  expect(verifyRequests).toHaveLength(1);
  expect(completeRequests).toHaveLength(1);
});
