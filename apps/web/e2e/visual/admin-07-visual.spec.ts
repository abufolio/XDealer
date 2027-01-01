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
} from '../support/mock-api';

const ARTIFACT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../e2e-artifacts/admin-07-visual',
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

function setLocaleInit(selected: string): void {
  try {
    window.localStorage.setItem('xdealer.landing.locale', selected);
  } catch {
    // ignore
  }
}

async function capture(page: Page, name: string): Promise<void> {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, `${name}.png`), fullPage: true, animations: 'disabled' });
}

async function noOverflow(page: Page, label: string): Promise<void> {
  const m = await page.evaluate(() => ({ d: document.documentElement.scrollWidth, v: window.innerWidth }));
  expect(m.d, `${label} overflow`).toBeLessThanOrEqual(m.v + 1);
}

const DEALER_FIXTURES = [
  { id: 'd1', name: 'Alpha Dealer', status: 'verified', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-22T10:00:00.000Z', logoUrl: null },
  { id: 'd2', name: 'Beta Savdo', status: 'pending', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z', logoUrl: null },
  { id: 'd3', name: 'Gamma Distribution', status: 'rejected', createdAt: '2026-12-18T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z', logoUrl: null },
  { id: 'd4', name: 'Delta Logistics', status: 'suspended', createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z', logoUrl: null },
  { id: 'd5', name: 'Epsilon Trading Company With A Very Long Name For Layout Testing', status: 'verified', createdAt: '2026-12-16T10:00:00.000Z', updatedAt: '2026-12-18T10:00:00.000Z', logoUrl: 'https://example.com/broken.png' },
];

function dealerEnvelope(items: unknown[], page = 1, limit = 20) {
  const total = items.length;
  return json({ data: items, meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) } });
}

for (const locale of LOCALES) {
  test(`admin home refinements ${locale}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, { handlers: { 'GET /auth/me': () => json({ data: adminProfile(['dealer:read', 'dealer:moderate']) }) } });
    await loginMocked(page, '+998901234567', { returnTo: '/admin' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await capture(page, `home-refinements-${locale}-1280x800`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: locale === 'uz' ? 'Navigatsiyani ochish' : 'Открыть навигацию' }).click();
    await capture(page, `home-mobile-drawer-${locale}-390x844`);
    await page.keyboard.press('Escape');
  });

  test(`dealer list ${locale} desktop/tablet/mobile`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': () => dealerEnvelope(DEALER_FIXTURES),
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await noOverflow(page, `${locale} ${vp.width}`);
      await capture(page, `dealer-list-${locale}-${vp.width}x${vp.height}`);
    }
  });

  test(`dealer list search and filters ${locale}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': ({ url }) => {
          const q = url.searchParams.get('q')?.toLowerCase();
          const status = url.searchParams.get('status');
          let items = DEALER_FIXTURES;
          if (q) items = items.filter((i) => i.name.toLowerCase().includes(q));
          if (status) items = items.filter((i) => i.status === status);
          return dealerEnvelope(items);
        },
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    const search = page.getByPlaceholder(locale === 'uz' ? 'Diler nomi bo‘yicha qidirish' : 'Поиск по названию дилера');
    await search.fill('Beta');
    await page.keyboard.press('Enter');
    await capture(page, `dealer-search-active-${locale}`);
    const statusSelect = page.locator('#admin-status-filter');
    await statusSelect.selectOption('pending');
    await capture(page, `dealer-filter-status-${locale}`);
  });

  test(`dealer list states ${locale}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(setLocaleInit, locale);
    // empty
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': () => dealerEnvelope([]),
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    await capture(page, `dealer-empty-${locale}`);

    // error + retry
    await page.close();
  });
}

test('dealer list error and retry', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  let calls = 0;
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': () => {
        calls += 1;
        if (calls === 1) return errorReply(503, 'SERVICE_UNAVAILABLE');
        return dealerEnvelope(DEALER_FIXTURES);
      },
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await capture(page, 'dealer-error-uz');
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await capture(page, 'dealer-retry-success-uz');
});

test('dealer list access denied and read-only', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, { handlers: { 'GET /auth/me': () => json({ data: adminProfile([]) }) } });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await capture(page, 'dealer-access-denied-uz');
});

test('dealer list loading skeleton', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': async () => {
        await new Promise((r) => setTimeout(r, 400));
        return dealerEnvelope(DEALER_FIXTURES);
      },
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await capture(page, 'dealer-loading-skeleton-uz');
  await page.waitForTimeout(600);
  await capture(page, 'dealer-loading-done-uz');
});

test('dealer list long names and broken logo', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': () => dealerEnvelope(DEALER_FIXTURES),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await page.setViewportSize({ width: 375, height: 812 });
  await capture(page, 'dealer-long-names-mobile-uz');
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture(page, 'dealer-broken-logo-uz');
});

test('dealer list keyboard focus', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': () => dealerEnvelope(DEALER_FIXTURES),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await capture(page, 'dealer-keyboard-focus-uz');
});

test('dealer list second page and page sizes', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  const many = Array.from({ length: 45 }, (_, i) => ({
    id: `d${i}`,
    name: `Dealer ${i + 1}`,
    status: 'verified',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-22T10:00:00.000Z',
    logoUrl: null,
  }));
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': ({ url }) => {
        const pageParam = Number(url.searchParams.get('page') ?? '1');
        const limitParam = Number(url.searchParams.get('limit') ?? '20');
        const start = (pageParam - 1) * limitParam;
        return json({ data: many.slice(start, start + limitParam), meta: { page: pageParam, limit: limitParam, total: many.length, totalPages: Math.ceil(many.length / limitParam) } });
      },
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await capture(page, 'dealer-list-page1-uz');
  await page.getByRole('button', { name: 'Keyingi' }).click();
  await capture(page, 'dealer-list-page2-uz');
});


test('dealer list extra captures uz', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  // sorted
  await installMockApi(page, { handlers: { 'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }), 'GET /admin/companies': () => dealerEnvelope(DEALER_FIXTURES) } });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await page.locator('button.admin-sort-btn').first().click();
  await capture(page, 'dealer-sorted-uz');
  // mobile filter
  await page.setViewportSize({ width: 375, height: 812 });
  await capture(page, 'dealer-mobile-filter-uz');
  await page.setViewportSize({ width: 1280, height: 800 });
  // no results
  await page.close();
});

test('dealer list no-results uz', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, { handlers: { 'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }), 'GET /admin/companies': () => dealerEnvelope([]) } });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  const search = page.getByPlaceholder('Diler nomi bo‘yicha qidirish');
  await search.fill('zzz');
  await page.keyboard.press('Enter');
  await capture(page, 'dealer-no-results-uz');
});


test('dealer list mobile drawer uz', async ({ page }) => {
  await page.addInitScript(setLocaleInit, 'uz');
  await installMockApi(page, { handlers: { 'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }), 'GET /admin/companies': () => dealerEnvelope(DEALER_FIXTURES) } });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Navigatsiyani ochish' }).click();
  await capture(page, 'dealer-mobile-drawer-uz');
  await page.keyboard.press('Escape');
});
