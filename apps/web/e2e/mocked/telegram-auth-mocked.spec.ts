import { expect, test } from '@playwright/test';

import { installMockApi } from '../support/mock-api';

import type { Page as PlaywrightPage } from '@playwright/test';
type Page = PlaywrightPage;
async function switchToTelegram(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: /Telegram orqali kirish|Вход через Telegram/ }).click();
}

async function createChallenge(page: Page, phone = '+998901234567') {
  await page.locator('input[type="tel"]').fill(phone);
  await page.locator('form button[type="submit"]').click();
}

test('Telegram existing user login succeeds and opens company selection', async ({ page }) => {
  await installMockApi(page);

  await switchToTelegram(page);
  await createChallenge(page);

  await expect(page).toHaveURL(/\/select-company$/);

});

test('Telegram new user login collects full name', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /auth/telegram/challenges/:id/status': () => ({
        status: 200,
        body: { data: { status: 'verified', expiresIn: 290 } },
      }),
      'POST /auth/telegram/complete': (ctx) => {
        const body = JSON.parse(ctx.request.postData() ?? '{}') as { fullName?: string };
        if (!body.fullName) {
          return { status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'm', requestId: 'r', timestamp: 't' } } };
        }
        expect(body.fullName).toBe('Ali Valiyev');
        return {
          status: 200,
          body: { data: { accessToken: 'mock-access-token', refreshToken: 'mock-refresh-token', tokenType: 'Bearer', expiresIn: 3600 } },
        };
      },
    },
  });

  await switchToTelegram(page);
  await createChallenge(page);

  await expect(page.getByRole('button', { name: /Ro‘yxatdan o‘tishni yakunlash|Завершить регистрацию|Complete registration/ })).toBeVisible({ timeout: 10000 });

  await page.getByLabel(/To‘liq ism|Полное имя|Full name/).fill('Ali Valiyev');
  await page.getByRole('button', { name: /Ro‘yxatdan o‘tishni yakunlash|Завершить регистрацию|Complete registration/ }).click();

  await expect(page).toHaveURL(/\/select-company$/);
});

test('Telegram expired challenge shows retry', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /auth/telegram/challenges/:id/status': () => ({
        status: 200,
        body: { data: { status: 'expired', expiresIn: 0 } },
      }),
    },
  });

  await switchToTelegram(page);
  await createChallenge(page);

  await expect(page.getByText(/Tasdiqlash muddati tugadi|Срок подтверждения истёк|expired/i)).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: /Qayta urinish|Повторить|Retry/ })).toBeVisible();
});

test('Telegram rate-limited creation shows cooldown', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'POST /auth/telegram/challenges': () => ({
        status: 429,
        body: { error: { code: 'RATE_LIMITED', message: 'm', requestId: 'r', timestamp: 't' } },
        headers: { 'retry-after': '3' },
      }),
    },
  });

  await switchToTelegram(page);
  await page.locator('input[type="tel"]').fill('+998901234567');
  await page.locator('form button[type="submit"]').click();

  await expect(page.locator('form button[type="submit"]')).toBeDisabled({ timeout: 10000 });
});

test('Telegram cancellation falls back to SMS', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /auth/telegram/challenges/:id/status': () => ({
        status: 200,
        body: { data: { status: 'pending', expiresIn: 290 } },
      }),
    },
  });

  await switchToTelegram(page);
  await createChallenge(page);
  await expect(page.getByText(/Tasdiqlash kutilmoqda|Ожидание подтверждения|waiting/i)).toBeVisible({ timeout: 10000 });

  await page.getByRole('button', { name: /Bekor qilish|Отмена|Cancel/ }).click();
  await expect(page.locator('input[type="tel"]')).toBeVisible();
});

test('Telegram conflict handling completes flow without crash', async ({ page }) => {
  await installMockApi(page, {
    handlers: {
      'GET /auth/telegram/challenges/:id/status': () => ({
        status: 200,
        body: { data: { status: 'verified', expiresIn: 290 } },
      }),
      'POST /auth/telegram/complete': () => ({
        status: 401,
        body: { error: { code: 'AUTH_TELEGRAM_CONFLICT', message: 'm', requestId: 'r', timestamp: 't' } },
      }),
    },
  });

  await switchToTelegram(page);
  await createChallenge(page);
  await page.waitForTimeout(6000);
  // Conflict resets to phone step; page remains on login without crashing.
  await expect(page).toHaveURL(/\/login$/);
});

test('Telegram temporary network failure recovers', async ({ page }) => {
  let statusCalls = 0;
  await installMockApi(page, {
    handlers: {
      'GET /auth/telegram/challenges/:id/status': () => {
        statusCalls += 1;
        if (statusCalls === 1) {
          return { abort: true };
        }
        return { status: 200, body: { data: { status: 'verified', expiresIn: 290 } } };
      },
    },
  });

  await switchToTelegram(page);
  await createChallenge(page);

  await expect(page).toHaveURL(/\/select-company$/, { timeout: 30000 });
});

test('Telegram company selection navigation', async ({ page }) => {
  await installMockApi(page);

  await switchToTelegram(page);
  await createChallenge(page);

  await expect(page).toHaveURL(/\/select-company$/);
  await expect(page.getByRole('button', { name: /Store Co/ })).toBeVisible();
});