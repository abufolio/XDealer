import { expect, test, type Page } from '@playwright/test';

import {
  adminProfile,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  type MockHandler,
  type MockReply,
} from '../support/mock-api';

async function openAdmin(
  page: Page,
  permissions: readonly string[],
  extraHandlers: Readonly<Record<string, MockHandler>> = {},
): Promise<void> {
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(permissions) }),
      ...extraHandlers,
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
}

test('unauthenticated admin navigation goes to login without protected content', async ({ page }) => {
  const api = await installMockApi(page);

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin$/);
  await expect(page.getByLabel('Telefon raqami')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Boshqaruv bo‘limlari' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli' })).toHaveCount(0);
  expect(api.requests.some((request) => request.path === '/auth/me')).toBe(false);
});

test('authorized administrator sees the shell and both capabilities', async ({ page }) => {
  await openAdmin(page, ['dealer:read', 'dealer:moderate']);

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dilerlarni ko‘rish' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dilerlar moderatsiyasi' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Boshqaruv navigatsiyasi' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Bosh sahifa', exact: true }),
  ).toHaveAttribute('href', '/admin');
  await expect(page.getByRole('link', { name: 'Dilerlar' })).toHaveAttribute('href', '/admin/companies');
});

test('ordinary authenticated user sees the localized access denied state', async ({ page }) => {
  await openAdmin(page, []);

  await expect(page.getByRole('heading', { name: 'Kirish cheklangan' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bosh sahifaga qaytish' })).toHaveAttribute(
    'href',
    '/',
  );
  await expect(page.getByRole('navigation', { name: 'Boshqaruv bo‘limlari' })).toHaveCount(0);
  await expect(page.getByText('Sizning vakolatlaringiz')).toHaveCount(0);
});

test('read-only capability shows no moderation controls', async ({ page }) => {
  await openAdmin(page, ['dealer:read']);

  await expect(page.getByRole('heading', { name: 'Dilerlarni ko‘rish' })).toBeVisible();
  await expect(page.getByText('Dilerlar moderatsiyasi')).toHaveCount(0);
  await expect(page.getByText('Cheklangan imkoniyat')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Dilerlar' })).toHaveAttribute('href', '/admin/companies');
  await expect(page.getByRole('button', { name: /Tasdiqlash|Rad etish|To‘xtatib|Tiklash/i })).toHaveCount(0);
});

test('moderate-only capability shows a restricted experience without read workflows', async ({
  page,
}) => {
  await openAdmin(page, ['dealer:moderate']);

  await expect(page.getByText('Cheklangan imkoniyat')).toBeVisible();
  await expect(
    page.getByText(
      'Sizda faqat moderatsiya ruxsati bor. Dilerlar ro‘yxati va tafsilotlarini ko‘rish uchun dealer:read ruxsati kerak; bu sessiyada o‘qish ekranlari ko‘rsatilmaydi.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dilerlar moderatsiyasi' })).toBeVisible();
  await expect(page.getByText('Dilerlarni ko‘rish')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Dilerlar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Tasdiqlash|Rad etish|To‘xtatib|Tiklash/i })).toHaveCount(0);
});

test('API failure shows a retry state and recovers after a successful retry', async ({ page }) => {
  let calls = 0;
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => {
        calls += 1;
        return calls === 1
          ? errorReply(503, 'SERVICE_UNAVAILABLE', 'Service unavailable.')
          : json({ data: adminProfile(['dealer:read', 'dealer:moderate']) });
      },
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });

  const alert = page.locator('.admin-state-card-error');
  await expect(alert).toContainText('Boshqaruv ma’lumotlarini yuklab bo‘lmadi');
  await expect(alert).toContainText('Xizmat vaqtincha mavjud emas');
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toHaveCount(0);

  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dilerlarni ko‘rish' })).toBeVisible();
  expect(api.requests.filter((request) => request.path === '/auth/me')).toHaveLength(2);
});

test('session expiration clears the session and returns to login', async ({ page }) => {
  await openAdmin(page, ['dealer:read'], {
    'GET /auth/me': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    'POST /auth/refresh': () => errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
  });

  await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin&reason=session-expired$/);
  await expect(page.getByText('Sessiya muddati tugadi').first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Boshqaruv bo‘limlari' })).toHaveCount(0);
  await expect(page.getByText('Dilerlarni ko‘rish')).toHaveCount(0);
});

test('logout revokes the server session and protected navigation returns to login', async ({
  page,
}) => {
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read', 'dealer:moderate']) }),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Hisob' }).click();
  await page.getByRole('button', { name: 'Chiqish' }).click();

  await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin&reason=logged-out$/);
  expect(api.requests.some((request) => request.method === 'POST' && request.path === '/auth/logout')).toBe(true);
  await expect(page.getByRole('navigation', { name: 'Boshqaruv bo‘limlari' })).toHaveCount(0);
  await expect(page.getByText('Sizning vakolatlaringiz')).toHaveCount(0);

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin$/);
  await expect(page.getByLabel('Telefon raqami')).toBeVisible();
});

test('mobile navigation drawer opens, locks scroll, and closes from the backdrop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, ['dealer:read', 'dealer:moderate']);

  const trigger = page.getByRole('button', { name: 'Navigatsiyani ochish' });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.getByRole('dialog', { name: 'Navigatsiya' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Bosh sahifa' })).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');

  await page.mouse.click(380, 400);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  await expect(trigger).toBeFocused();
});

test('keyboard opens the mobile drawer, traps focus, and Escape restores focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, ['dealer:read', 'dealer:moderate']);

  const trigger = page.getByRole('button', { name: 'Navigatsiyani ochish' });
  await trigger.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Navigatsiya' });
  await expect(dialog).toBeVisible();
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press('Tab');
    const insideDialog = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]') !== null,
    );
    expect(insideDialog).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('Russian locale is preserved from login into admin and can switch back to Uzbek', async ({
  page,
}) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('xdealer.landing.locale', 'ru');
    } catch {
      // Ignore storage restrictions.
    }
  });
  await openAdmin(page, ['dealer:read', 'dealer:moderate']);

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('heading', { name: 'Панель управления', level: 1 })).toBeVisible();
  await expect(page.getByText('Ваши полномочия')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Просмотр дилеров' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Модерация дилеров' })).toBeVisible();

  await page.getByRole('button', { name: 'UZ' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz-Latn');
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await expect(page.getByText('Sizning vakolatlaringiz')).toBeVisible();
});

test('no protected content flashes while auth/me is pending', async ({ page }) => {
  let release!: (reply: MockReply) => void;
  const gate = new Promise<MockReply>((resolve) => {
    release = resolve;
  });
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => gate,
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await page.waitForURL(/\/admin$/);

  await expect(page.locator('.admin-loading')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toHaveCount(0);
  await expect(page.getByText('Sizning vakolatlaringiz')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Boshqaruv bo‘limlari' })).toHaveCount(0);

  release(json({ data: adminProfile(['dealer:read']) }));
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await expect(page.getByText('Sizning vakolatlaringiz')).toBeVisible();
});
