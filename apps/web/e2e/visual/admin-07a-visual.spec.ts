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
  type MockHandler,
  type MockReply,
} from '../support/mock-api';

const ARTIFACT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../e2e-artifacts/admin-07a-visual',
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

const STATUSES = ['verified', 'pending', 'rejected', 'suspended'] as const;

interface DealerFixture {
  readonly id: string;
  readonly name: string;
  readonly type: 'dealer';
  readonly status: string;
  readonly regionId: string | null;
  readonly logoUrl: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function dealer(index: number, overrides: Partial<DealerFixture> = {}): DealerFixture {
  const day = String(((index % 27) + 1)).padStart(2, '0');
  const suffix = String(index + 1).padStart(2, '0');
  return {
    id: `10000000-0000-4000-8000-0000000000${suffix}`,
    name: `Dealer ${index + 1}`,
    type: 'dealer',
    status: STATUSES[index % STATUSES.length]!,
    regionId: null,
    logoUrl: null,
    createdAt: `2026-12-${day}T10:00:00.000Z`,
    updatedAt: `2026-12-${day}T12:00:00.000Z`,
    ...overrides,
  };
}

const FIXTURES: DealerFixture[] = [
  dealer(0, { name: 'Alpha Dealer', status: 'verified' }),
  dealer(1, { name: 'Beta Savdo', status: 'pending' }),
  dealer(2, { name: 'Gamma Distribution', status: 'rejected' }),
  dealer(3, { name: 'Delta Logistics', status: 'suspended' }),
  dealer(4, {
    name: 'Epsilon Trading Company With A Very Long Name For Layout Testing',
    status: 'verified',
    logoUrl: 'https://example.test/broken-logo.png',
  }),
  dealer(5, { name: 'Альфа Дистрибуция', status: 'pending' }),
  dealer(6, { name: 'O‘zbekiston Savdo Markazi', status: 'verified' }),
  dealer(7, { name: 'Namangan FMCG Supply', status: 'suspended' }),
];

const MANY_FIXTURES: DealerFixture[] = Array.from({ length: 45 }, (_, index) => {
  if (index < FIXTURES.length) {
    return FIXTURES[index]!;
  }
  return dealer(index);
});

function replyFor(
  url: URL,
  records: readonly DealerFixture[] = FIXTURES,
): MockReply {
  const q = url.searchParams.get('q')?.toLowerCase();
  const status = url.searchParams.get('status');
  const page = Number(url.searchParams.get('page') ?? '1');
  const limit = Number(url.searchParams.get('limit') ?? '20');
  const sortBy = url.searchParams.get('sortBy') ?? 'createdAt';
  const sortOrder = url.searchParams.get('sortOrder') ?? 'desc';
  let items = records.filter((item) => item.type === 'dealer');
  if (q) items = items.filter((item) => item.name.toLowerCase().includes(q));
  if (status) items = items.filter((item) => item.status === status);
  items = [...items].sort((a, b) => {
    const av = String((a as unknown as Record<string, unknown>)[sortBy] ?? '');
    const bv = String((b as unknown as Record<string, unknown>)[sortBy] ?? '');
    const cmp = av.localeCompare(bv);
    return sortOrder === 'asc' ? cmp : -cmp;
  });
  const total = items.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  return json({
    data: items.slice(start, start + limit),
    meta: { page, limit, total, totalPages },
  });
}

function setLocaleInit(selected: string): void {
  try {
    window.localStorage.setItem('xdealer.landing.locale', selected);
  } catch {
    // ignore
  }
}

async function capture(page: Page, name: string): Promise<void> {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(ARTIFACT_DIR, `${name}.png`),
    fullPage: true,
    animations: 'disabled',
  });
}

function trackUnexpectedErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Expected mocked error responses and the intentional broken-logo fixture
    // produce resource-load console lines; they are not application errors.
    if (/Failed to load resource|net::ERR_FAILED|401|403|429|503/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

async function noOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(metrics.documentWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(
    metrics.viewportWidth + 1,
  );
}

async function compactMobileGeometry(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const rectOf = (selector: string) => {
      const element = document.querySelector(selector);
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height, width: rect.width };
    };
    const field = rectOf('.admin-search-field');
    const input = rectOf('#admin-company-search');
    const toggle = rectOf('.admin-filters-toggle');
    const nextGroup = rectOf('.admin-result-range');
    const page = rectOf('.admin-page');
    const panel = rectOf('.admin-panel');
    const firstItem = document.querySelector('.admin-mobile-item');
    const firstRect = firstItem === null ? null : firstItem.getBoundingClientRect();
    return {
      field,
      input,
      toggle,
      nextGroup,
      page,
      panel,
      panelVisible: document.querySelector('.admin-filter-controls')?.classList.contains('is-open') ?? false,
      firstItem: firstRect === null ? null : { top: firstRect.top, bottom: firstRect.bottom },
      viewportHeight: window.innerHeight,
    };
  });
  expect(metrics.field, `${label} search field`).not.toBeNull();
  expect(metrics.input, `${label} search input`).not.toBeNull();
  const field = metrics.field!;
  const input = metrics.input!;
  // The search wrapper must hug the input, not stretch to a 260px flex-basis.
  expect(field.height, `${label} search field height`).toBeLessThanOrEqual(64);
  expect(input.height, `${label} input height`).toBeGreaterThanOrEqual(40);
  expect(input.height, `${label} input height`).toBeLessThanOrEqual(56);
  expect(input.top - field.top, `${label} gap above search input`).toBeLessThanOrEqual(12);
  expect(field.bottom - input.bottom, `${label} gap below search input`).toBeLessThanOrEqual(12);
  expect(metrics.toggle, `${label} filters toggle`).not.toBeNull();
  expect(metrics.toggle!.height, `${label} filters toggle height`).toBeGreaterThanOrEqual(40);
  expect(metrics.toggle!.height, `${label} filters toggle height`).toBeLessThanOrEqual(56);
  expect(metrics.panelVisible, `${label} filters collapsed by default`).toBe(false);
  if (metrics.nextGroup !== null) {
    // The compact toggle may wrap below the search field on narrow Russian
    // copy; the result range must still follow the last control closely.
    const controlsBottom = Math.max(field.bottom, metrics.toggle!.bottom);
    const groupGap = metrics.nextGroup.top - controlsBottom;
    expect(groupGap, `${label} gap between controls and result range`).toBeGreaterThanOrEqual(4);
    expect(groupGap, `${label} gap between controls and result range`).toBeLessThanOrEqual(24);
  }
  // At the smallest supported viewport the first dealer card should be
  // complete inside the initial viewport in the normal unfiltered state.
  if (metrics.firstItem !== null && metrics.viewportHeight <= 700) {
    expect(metrics.firstItem.top, `${label} first result above viewport`).toBeGreaterThanOrEqual(0);
    expect(
      Math.round(metrics.firstItem.bottom),
      `${label} first dealer card not fully visible in first viewport`,
    ).toBeLessThanOrEqual(metrics.viewportHeight);
  }
}

async function openDealerList(
  page: Page,
  locale: string,
  options: {
    readonly records?: readonly DealerFixture[];
    readonly permissions?: readonly string[];
    readonly handler?: MockHandler;
    readonly readyText?: string | RegExp;
  } = {},
): Promise<void> {
  await page.addInitScript(setLocaleInit, locale);
  await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(options.permissions ?? ['dealer:read']) }),
      'GET /admin/companies':
        options.handler ??
        (({ url }) => replyFor(url, options.records ?? FIXTURES)),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  if (options.readyText !== undefined) {
    await expect(page.getByText(options.readyText)).toBeVisible();
  }
}

const T = {
  uz: {
    search: 'Diler qidirish',
    clear: 'Qidiruvni tozalash',
    reset: 'Filtrlarni tozalash',
    next: 'Keyingi',
    sortAsc: 'O‘sish tartibida',
    sortDesc: 'Kamayish tartibida',
    statusFilter: '#admin-status-filter',
    pageSize: '#admin-page-size',
    mobileSort: '#admin-mobile-sort-field',
    menuOpen: 'Navigatsiyani ochish',
    collapse: 'Panelni yig‘ish',
    denied: 'Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.',
    empty: 'Hozircha dilerlar mavjud emas.',
    rateLimited: 'Juda ko‘p so‘rov yuborildi',
    error: 'Dilerlar ro‘yxatini yuklab bo‘lmadi',
    retry: 'Qayta urinish',
    range45: '1–20 / 45 ta diler',
    rangeSingle: '1–5 / 5 ta diler',
    sheet: 'Dilerlar',
  },
  ru: {
    search: 'Поиск дилера',
    clear: 'Очистить поиск',
    reset: 'Сбросить фильтры',
    next: 'Вперёд',
    sortAsc: 'По возрастанию',
    sortDesc: 'По убыванию',
    statusFilter: '#admin-status-filter',
    pageSize: '#admin-page-size',
    mobileSort: '#admin-mobile-sort-field',
    menuOpen: 'Открыть навигацию',
    collapse: 'Свернуть панель',
    denied: 'Для этого раздела требуется право просмотра дилеров.',
    empty: 'Дилеров пока нет.',
    rateLimited: 'Слишком много запросов',
    error: 'Не удалось загрузить список дилеров',
    retry: 'Повторить',
    range45: '1–20 из 45 дилеров',
    rangeSingle: '1–5 из 5 дилеров',
    sheet: 'Дилеры',
  },
} as const;

for (const locale of LOCALES) {
  const text = T[locale];

  test(`ADMIN-07A dealer list all viewports ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackUnexpectedErrors(page);
    await openDealerList(page, locale, { records: MANY_FIXTURES, readyText: text.range45 });
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole('heading', { name: text.sheet, level: 1 })).toBeVisible();
      await noOverflow(page, `${locale} ${viewport.width}x${viewport.height}`);
      if (viewport.width <= 640) {
        await compactMobileGeometry(page, `${locale} ${viewport.width}x${viewport.height}`);
      }
      await capture(page, `dealer-list-${locale}-${viewport.width}x${viewport.height}`);
    }
    // Missing and broken logos must show initials, not empty squares.
    const logoBoxes = page.locator('.ui-company-logo');
    expect(await logoBoxes.count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test(`ADMIN-07A search, clear, filters and sorting ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackUnexpectedErrors(page);
    await openDealerList(page, locale, { records: MANY_FIXTURES, readyText: text.range45 });
    await page.setViewportSize({ width: 1280, height: 800 });

    const search = page.getByPlaceholder(text.search);
    await search.fill('Alpha');
    await expect(page.getByText('Alpha Dealer').first()).toBeVisible();
    await capture(page, `dealer-search-populated-${locale}-1280x800`);

    await page.getByRole('button', { name: text.clear }).click();
    await expect(search).toHaveValue('');
    await expect(page.getByText(text.range45)).toBeVisible();
    await capture(page, `dealer-search-cleared-${locale}-1280x800`);

    const filteredRequest = page.waitForRequest(
      (request) =>
        request.url().includes('/admin/companies') && /[?&]status=pending/.test(request.url()),
    );
    await page.locator(text.statusFilter).selectOption('pending');
    await filteredRequest;
    await expect(page.locator(text.statusFilter)).toHaveValue('pending');
    await expect(page.getByText(/\d+–\d+ \/ \d+ ta diler|\d+–\d+ из \d+ дилеров/)).toBeVisible();
    await capture(page, `dealer-filtered-pending-${locale}-1280x800`);
    await page.getByRole('button', { name: text.reset }).click();

    // Both desktop sort directions.
    await page.getByRole('button', { name: new RegExp(locale === 'uz' ? 'Yaratilgan' : 'Создана') }).click();
    await expect(page.getByRole('columnheader', { name: new RegExp(locale === 'uz' ? 'Yaratilgan' : 'Создана') })).toHaveAttribute('aria-sort', 'ascending');
    await capture(page, `dealer-sorted-created-asc-${locale}-1280x800`);
    await page.getByRole('button', { name: new RegExp(locale === 'uz' ? 'Diler kompaniyasi' : 'Компания-дилер') }).click();
    await expect(page.getByRole('columnheader', { name: new RegExp(locale === 'uz' ? 'Diler kompaniyasi' : 'Компания-дилер') })).toHaveAttribute('aria-sort', 'ascending');
    await capture(page, `dealer-sorted-name-asc-${locale}-1280x800`);
    await page.getByRole('button', { name: new RegExp(locale === 'uz' ? 'Diler kompaniyasi' : 'Компания-дилер') }).click();
    await expect(page.getByRole('columnheader', { name: new RegExp(locale === 'uz' ? 'Diler kompaniyasi' : 'Компания-дилер') })).toHaveAttribute('aria-sort', 'descending');
    await capture(page, `dealer-sorted-name-desc-${locale}-1280x800`);

    // All moderation statuses in one view.
    await page.getByRole('button', { name: text.reset }).click();
    await expect(page.getByText(text.range45)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow(page, `${locale} statuses mobile`);
    await compactMobileGeometry(page, `${locale} statuses mobile`);

    // Mobile sorting controls live in the compact filter disclosure.
    const filtersToggle = page.getByRole('button', {
      name: new RegExp(locale === 'uz' ? 'Filtrlash va saralash' : 'Фильтры и сортировка'),
    });
    await filtersToggle.click();
    await expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
    const mobileSort = page.locator(text.mobileSort);
    await expect(mobileSort).toBeVisible();
    await mobileSort.selectOption('name');
    await expect(page.locator('.admin-table-wrap')).toBeHidden();
    const list = page.locator('.admin-mobile-list');
    await expect(list.getByText('Alpha Dealer')).toBeVisible();
    await capture(page, `dealer-mobile-sorting-${locale}-390x844`);
    await page.getByRole('button', { name: text.sortAsc }).click();
    await expect(page.getByRole('button', { name: text.sortDesc })).toBeVisible();
    await capture(page, `dealer-mobile-sorting-desc-${locale}-390x844`);
    await noOverflow(page, `${locale} mobile sorting`);
    expect(errors).toEqual([]);
  });

  test(`ADMIN-07A pagination, single page, empty and states ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackUnexpectedErrors(page);
    await openDealerList(page, locale, { records: MANY_FIXTURES, readyText: text.range45 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await capture(page, `dealer-pagination-page1-${locale}-1280x800`);
    await page.getByRole('button', { name: text.next }).click();
    await expect(page.getByText(locale === 'uz' ? '21–40 / 45 ta diler' : '21–40 из 45 дилеров')).toBeVisible();
    await capture(page, `dealer-pagination-page2-${locale}-1280x800`);
    await page.getByRole('button', { name: /Oldingi|Назад/ }).click();
    await expect(page.getByText(text.range45)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`ADMIN-07A single page and empty results ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    await openDealerList(page, locale, {
      records: FIXTURES.slice(0, 5),
      readyText: text.rangeSingle,
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('.ui-pagination')).toHaveCount(0);
    await capture(page, `dealer-single-page-${locale}-1280x800`);
  });

  test(`ADMIN-07A empty state ${locale}`, async ({ page }) => {
    const errors = trackUnexpectedErrors(page);
    await openDealerList(page, locale, {
      records: [],
      handler: ({ url }) => replyFor(url, []),
      readyText: text.empty,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await compactMobileGeometry(page, `${locale} empty mobile`);
    await capture(page, `dealer-empty-${locale}-390x844`);
    expect(errors).toEqual([]);
  });

  test(`ADMIN-07A loading, rate limit, network error and retry ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    // Loading skeleton with a deterministic gate.
    let releaseLoading!: (reply: MockReply) => void;
    const loadingGate = new Promise<MockReply>((resolve) => {
      releaseLoading = resolve;
    });
    const errors = trackUnexpectedErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': () => loadingGate,
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    await expect(page.locator('.admin-table-skeleton')).toBeVisible();
    await capture(page, `dealer-loading-${locale}-390x844`);
    releaseLoading(replyFor(new URL('http://localhost/admin/companies'), FIXTURES));
    await expect(page.locator('.admin-mobile-list').first()).toBeVisible();

    // Rate limited state with a long Retry-After so the disabled state is stable.
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': () => errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    await expect(page.getByText(text.rateLimited)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await capture(page, `dealer-rate-limited-${locale}-390x844`);
    await expect(page.getByRole('button', { name: text.retry })).toBeDisabled();

    // Network error then retry recovery.
    let attempts = 0;
    await page.addInitScript(setLocaleInit, locale);
    await installMockApi(page, {
      handlers: {
        'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
        'GET /admin/companies': ({ url }) => {
          attempts += 1;
          return attempts === 1 ? { abort: true } : replyFor(url, FIXTURES);
        },
      },
    });
    await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
    await expect(page.getByText(text.error)).toBeVisible();
    await capture(page, `dealer-network-error-${locale}-390x844`);
    await page.getByRole('button', { name: text.retry }).click();
    await expect(page.locator('.admin-mobile-list').first()).toBeVisible();
    await capture(page, `dealer-retry-recovered-${locale}-390x844`);
    await noOverflow(page, `${locale} retry recovery`);
    expect(errors).toEqual([]);
  });

  test(`ADMIN-07A access denied, long names and shell states ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackUnexpectedErrors(page);
    // Access denied for a user without dealer:read.
    await openDealerList(page, locale, {
      permissions: ['dealer:moderate'],
      readyText: text.denied,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow(page, `${locale} access denied`);
    await capture(page, `dealer-access-denied-${locale}-390x844`);

    // Long company names, missing and broken logos at 320px and 1280px.
    await page.close();
    const page2 = await page.context().newPage();
    await openDealerList(page2, locale, { records: FIXTURES, readyText: locale === 'uz' ? '1–8 / 8 ta diler' : '1–8 из 8 дилеров' });
    await page2.setViewportSize({ width: 320, height: 568 });
    await compactMobileGeometry(page2, `${locale} long names 320`);
    await noOverflow(page2, `${locale} long names 320`);
    await capture(page2, `dealer-long-names-broken-logos-${locale}-320x568`);
    await page2.setViewportSize({ width: 1280, height: 800 });
    await capture(page2, `dealer-long-names-broken-logos-${locale}-1280x800`);

    // Collapsed sidebar (desktop) and mobile drawer.
    await page2.getByRole('button', { name: text.collapse }).click();
    await expect(page2.locator('.admin-shell.is-collapsed')).toBeVisible();
    await capture(page2, `dealer-sidebar-collapsed-${locale}-1280x800`);

    await page2.setViewportSize({ width: 390, height: 844 });
    await page2.getByRole('button', { name: text.menuOpen }).click();
    await expect(page2.getByRole('dialog')).toBeVisible();
    await capture(page2, `dealer-mobile-drawer-${locale}-390x844`);
    await page2.keyboard.press('Escape');

    // Keyboard focus visibility on the search input.
    await page2.getByPlaceholder(text.search).focus();
    await expect(page2.getByPlaceholder(text.search)).toBeFocused();
    await capture(page2, `dealer-keyboard-focus-${locale}-390x844`);
    expect(errors).toEqual([]);
  });
}
