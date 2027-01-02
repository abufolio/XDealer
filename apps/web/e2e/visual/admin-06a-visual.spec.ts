import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import {
  adminProfile,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  type MockReply,
} from '../support/mock-api';

const ARTIFACT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../e2e-artifacts/admin-06a-visual',
);

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

const LOCALES = ['uz', 'ru'] as const;

const LABELS = {
  uz: {
    openMenu: 'Navigatsiyani ochish',
    closeMenu: 'Navigatsiyani yopish',
    collapse: 'Panelni yig‘ish',
    expand: 'Panelni ochish',
    deniedTitle: 'Kirish cheklangan',
    errorTitle: 'Boshqaruv ma’lumotlarini yuklab bo‘lmadi',
    retry: 'Qayta urinish',
  },
  ru: {
    openMenu: 'Открыть навигацию',
    closeMenu: 'Закрыть навигацию',
    collapse: 'Свернуть панель',
    expand: 'Развернуть панель',
    deniedTitle: 'Доступ ограничен',
    errorTitle: 'Не удалось загрузить данные панели управления',
    retry: 'Повторить',
  },
} as const;

interface QualityTracker {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly failedRequests: string[];
  readonly errorResponses: string[];
}

function trackQuality(page: Page): QualityTracker {
  const tracker: QualityTracker = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') {
      tracker.consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => tracker.pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    tracker.failedRequests.push(`${request.method()} ${request.url()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      tracker.errorResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  return tracker;
}

function assertClean(
  tracker: QualityTracker,
  label: string,
  allowExpectedServiceError = false,
): void {
  const consoleErrors = allowExpectedServiceError
    ? tracker.consoleErrors.filter(
        (message) => !/Failed to load resource.*503/.test(message),
      )
    : tracker.consoleErrors;
  expect(consoleErrors, `${label}: console errors`).toEqual([]);
  expect(tracker.pageErrors, `${label}: page errors`).toEqual([]);
  expect(tracker.failedRequests, `${label}: failed requests`).toEqual([]);
  if (!allowExpectedServiceError) {
    expect(tracker.errorResponses, `${label}: HTTP error responses`).toEqual([]);
  }
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(
    metrics.documentWidth,
    `${label}: document overflows horizontally`,
  ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
}

async function assertHeaderFits(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const breadcrumbs = document.querySelector<HTMLElement>('.admin-breadcrumbs');
    const actions = document.querySelector<HTMLElement>('.admin-header-actions');
    if (breadcrumbs === null || actions === null) {
      return null;
    }
    const crumbRect = breadcrumbs.getBoundingClientRect();
    const actionRect = actions.getBoundingClientRect();
    const current = document.querySelector<HTMLElement>('.admin-breadcrumb-current');
    return {
      crumbRight: crumbRect.right,
      actionLeft: actionRect.left,
      actionRight: actionRect.right,
      viewport: window.innerWidth,
      crumbTruncated:
        current !== null && current.clientWidth > 0 && current.scrollWidth > current.clientWidth + 1,
    };
  });
  if (metrics !== null) {
    expect(metrics.crumbRight, `${label}: breadcrumbs overlap header actions`).toBeLessThanOrEqual(
      metrics.actionLeft + 1,
    );
    expect(metrics.actionRight, `${label}: header actions exit viewport`).toBeLessThanOrEqual(
      metrics.viewport + 1,
    );
    expect(metrics.crumbTruncated, `${label}: breadcrumb text is truncated`).toBe(false);
  }
}

async function capture(page: Page, name: string, fullPage = true): Promise<void> {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(ARTIFACT_DIR, `${name}.png`),
    fullPage,
    animations: 'disabled',
  });
}

function setLocaleInit(selected: string): void {
  try {
    window.localStorage.setItem('xdealer.landing.locale', selected);
  } catch {
    // Ignore storage restrictions.
  }
}

for (const locale of LOCALES) {
  test(`captures the ${locale} admin shell across all required viewports`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(setLocaleInit, locale);
    const tracker = trackQuality(page);
    const labels = LABELS[locale];

    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () =>
          json({ data: adminProfile(['dealer:read', 'dealer:moderate']) }),
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.admin-shell')).toBeVisible();

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      const label = `${locale} ${viewport.width}x${viewport.height}`;
      const desktop = viewport.width >= 1024;
      await expect(page.locator('.admin-sidebar')).toBeVisible({ visible: desktop });
      await expect(page.getByRole('button', { name: labels.openMenu })).toBeVisible({
        visible: !desktop,
      });
      await assertNoHorizontalOverflow(page, label);
      await assertHeaderFits(page, label);
      await capture(page, `shell-${locale}-${viewport.width}x${viewport.height}`);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: labels.collapse }).click();
    await expect(page.locator('.admin-sidebar')).toHaveClass(/is-collapsed/);
    await assertNoHorizontalOverflow(page, `${locale} collapsed sidebar`);
    await capture(page, `desktop-sidebar-collapsed-${locale}`);
    await page.getByRole('button', { name: labels.expand }).click();

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    let focusedNav = false;
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press('Tab');
      focusedNav = await page.evaluate(
        () => document.activeElement?.classList.contains('admin-nav-link') === true,
      );
      if (focusedNav) {
        break;
      }
    }
    expect(focusedNav, `${locale}: keyboard focus reaches the navigation link`).toBe(true);
    await capture(page, `keyboard-focus-${locale}`);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: labels.openMenu }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await assertNoHorizontalOverflow(page, `${locale} mobile drawer`);
    await capture(page, `mobile-drawer-${locale}`, false);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    assertClean(tracker, `${locale} admin shell`);
  });
}

test('captures access denied in Uzbek desktop and Russian mobile', async ({ page }) => {
  test.setTimeout(90_000);
  const tracker = trackQuality(page);
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile([]) }),
    },
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await expect(page.getByRole('heading', { name: LABELS.uz.deniedTitle })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'uz access denied desktop');
  await capture(page, 'access-denied-uz-1280x800');

  await page.evaluate((selected) => {
    window.localStorage.setItem('xdealer.landing.locale', selected);
  }, 'ru');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await expect(page.getByRole('heading', { name: LABELS.ru.deniedTitle })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'ru access denied mobile');
  await capture(page, 'access-denied-ru-390x844');

  assertClean(tracker, 'access denied states');
});

test('captures the loading skeleton on desktop and mobile without protected content', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(setLocaleInit, 'uz');
  const tracker = trackQuality(page);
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

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.admin-loading')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toHaveCount(0);
  await assertNoHorizontalOverflow(page, 'loading desktop');
  await capture(page, 'loading-skeleton-1280x800');

  await page.setViewportSize({ width: 390, height: 844 });
  await assertNoHorizontalOverflow(page, 'loading mobile');
  await capture(page, 'loading-skeleton-390x844');

  release(json({ data: adminProfile(['dealer:read']) }));
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  assertClean(tracker, 'loading skeleton');
});

test('captures the API error state and successful retry', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  const tracker = trackQuality(page);
  let calls = 0;
  await installMockApi(page, {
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
  await page.setViewportSize({ width: 1280, height: 800 });

  await expect(page.locator('.admin-state-card-error')).toContainText(LABELS.uz.errorTitle);
  await expect(page.getByRole('heading', { name: 'Sizning vakolatlaringiz' })).toHaveCount(0);
  await assertNoHorizontalOverflow(page, 'error desktop');
  await capture(page, 'api-error-1280x800');

  await page.setViewportSize({ width: 390, height: 844 });
  await assertNoHorizontalOverflow(page, 'error mobile');
  await capture(page, 'api-error-390x844');

  await page.getByRole('button', { name: LABELS.uz.retry }).click();
  await expect(page.getByRole('heading', { name: 'Sizning vakolatlaringiz' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture(page, 'api-error-recovered-1280x800');

  assertClean(tracker, 'api error and retry', true);
});
