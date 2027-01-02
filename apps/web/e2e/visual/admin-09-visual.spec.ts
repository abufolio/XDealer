import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  adminProfile,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  type MockApi,
  type MockHandler,
  type MockReply,
} from '../support/mock-api';

const ARTIFACT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../e2e-artifacts/admin-09-visual',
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

type Locale = 'uz' | 'ru';
const LOCALES: readonly Locale[] = ['uz', 'ru'];

const V_ID = '10000000-0000-4000-8000-000000000002';
const P_ID = '10000000-0000-4000-8000-000000000003';
const R_ID = '10000000-0000-4000-8000-000000000004';
const S_ID = '10000000-0000-4000-8000-000000000005';
const M_ID = '10000000-0000-4000-8000-000000000006';
const B_ID = '10000000-0000-4000-8000-000000000007';
const L_ID = '10000000-0000-4000-8000-000000000008';
const G_ID = '10000000-0000-4000-8000-000000000009';

const V_NAME = 'Alpha Dealer';
const P_NAME = 'Beta Savdo';
const R_NAME = 'Gamma Distribution';
const S_NAME = 'Delta Logistics';
const M_NAME = 'Minimal Data Dealer';
const B_NAME = 'Broken Logo Dealer';
const L_NAME =
  'Epsilon Trading Company With A Very Long Name For Layout Testing And Logo Fallback';
const G_NAME = 'Yopilgan diler';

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

function dealer(
  id: string,
  name: string,
  status: string,
  overrides: Partial<DealerFixture> = {},
): DealerFixture {
  return {
    id,
    name,
    type: 'dealer',
    status,
    regionId: null,
    logoUrl: null,
    createdAt: '2026-12-23T10:00:00.000Z',
    updatedAt: '2026-12-23T12:30:00.000Z',
    ...overrides,
  };
}

const DEALERS: DealerFixture[] = [
  dealer(V_ID, V_NAME, 'verified'),
  dealer(P_ID, P_NAME, 'pending'),
  dealer(R_ID, R_NAME, 'rejected'),
  dealer(S_ID, S_NAME, 'suspended'),
  dealer(M_ID, M_NAME, 'verified'),
  dealer(B_ID, B_NAME, 'verified', {
    logoUrl: 'https://example.test/does-not-exist-logo.png',
  }),
  dealer(L_ID, L_NAME, 'verified', {
    logoUrl: 'https://example.test/does-not-exist-long-logo.png',
  }),
  dealer(G_ID, G_NAME, 'verified'),
];

const DEALER_BY_ID = new Map(DEALERS.map((item) => [item.id, item]));

const T = {
  uz: {
    homeTitle: 'Boshqaruv paneli',
    listTitle: 'Dilerlar',
    search: 'Diler qidirish',
    filtersToggle: 'Filtrlash va saralash',
    reset: 'Filtrlarni tozalash',
    back: 'Dilerlar ro‘yxatiga qaytish',
    collapse: 'Panelni yig‘ish',
    expand: 'Panelni ochish',
    menuOpen: 'Navigatsiyani ochish',
    next: 'Keyingi',
    emptyTitle: 'Hozircha dilerlar mavjud emas.',
    actionApprove: 'Tasdiqlash',
    confirmApprove: 'Ha, tasdiqlash',
    actionReject: 'Rad etish',
    confirmReject: 'Rad etish',
    actionSuspend: 'Faoliyatini to‘xtatish',
    confirmSuspend: 'Faoliyatni to‘xtatish',
    actionRestore: 'Faoliyatini tiklash',
    confirmRestore: 'Faoliyatni tiklash',
    actionReconsider: 'Qayta ko‘rib chiqish',
    confirmReconsider: 'Qayta ko‘rib chiqish',
    cancel: 'Bekor qilish',
    submitting: 'Yuborilmoqda…',
    reasonLabel: /Sabab/,
    reasonRequired: 'Sababni kiriting.',
    dialogTarget: 'Diler',
    successApproved: 'Diler tasdiqlandi.',
    conflictTitle: 'Diler holati o‘zgargan',
    conflictRefreshFailedTitle: 'Diler holati yangilanmadi',
    refreshFailedTitle: 'Amal bajarildi, lekin ma’lumotlar yangilanmadi',
    unknownOutcomeTitle: 'Amal natijasi noaniq',
    refreshStatus: 'Holatni yangilash',
    retry: 'Qayta urinish',
    rateLimitedTitle: 'Juda ko‘p so‘rov yuborildi',
    detailErrorTitle: 'Diler ma’lumotlarini yuklab bo‘lmadi',
    operationErrorTitle: 'Amalni bajarib bo‘lmadi',
    notFoundTitle: 'Diler topilmadi',
    deniedTitle: 'Dilerlar bo‘limiga kirish ruxsati yo‘q',
    deniedDescription: 'Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.',
    readonlyNote: 'Sizda faqat ko‘rish imkoni bor. Moderatsiya amallari mavjud emas.',
    moderateOnlyTitle: 'Cheklangan imkoniyat',
    stalePattern: /Joriy holat eskirgan bo‘lishi mumkin/,
  },
  ru: {
    homeTitle: 'Панель управления',
    listTitle: 'Дилеры',
    search: 'Поиск дилера',
    filtersToggle: 'Фильтры и сортировка',
    reset: 'Сбросить фильтры',
    back: 'Вернуться к списку дилеров',
    collapse: 'Свернуть панель',
    expand: 'Развернуть панель',
    menuOpen: 'Открыть навигацию',
    next: 'Вперёд',
    emptyTitle: 'Дилеров пока нет.',
    actionApprove: 'Подтвердить',
    confirmApprove: 'Да, подтвердить',
    actionReject: 'Отклонить',
    confirmReject: 'Отклонить',
    actionSuspend: 'Приостановить',
    confirmSuspend: 'Приостановить',
    actionRestore: 'Восстановить',
    confirmRestore: 'Восстановить',
    actionReconsider: 'Рассмотреть повторно',
    confirmReconsider: 'Рассмотреть повторно',
    cancel: 'Отмена',
    submitting: 'Отправка…',
    reasonLabel: /Причина/,
    reasonRequired: 'Укажите причину.',
    dialogTarget: 'Дилер',
    successApproved: 'Дилер подтверждён.',
    conflictTitle: 'Статус дилера изменился',
    conflictRefreshFailedTitle: 'Статус дилера не обновился',
    refreshFailedTitle: 'Действие выполнено, но данные не обновились',
    unknownOutcomeTitle: 'Результат действия неизвестен',
    refreshStatus: 'Обновить статус',
    retry: 'Повторить',
    rateLimitedTitle: 'Слишком много запросов',
    detailErrorTitle: 'Не удалось загрузить данные дилера',
    operationErrorTitle: 'Не удалось выполнить действие',
    notFoundTitle: 'Дилер не найден',
    deniedTitle: 'Нет доступа к разделу дилеров',
    deniedDescription: 'Для этого раздела требуется право просмотра дилеров.',
    readonlyNote: 'У вас есть только право просмотра. Действия модерации недоступны.',
    moderateOnlyTitle: 'Ограниченная возможность',
    stalePattern: /Текущий статус может быть устаревшим/,
  },
} as const;

const ACTION_RESULT: Record<string, string> = {
  approve: 'verified',
  reject: 'rejected',
  suspend: 'suspended',
  restore: 'verified',
  reconsider: 'pending',
};

function setLocaleInit(selected: string): void {
  try {
    window.localStorage.setItem('xdealer.landing.locale', selected);
  } catch {
    // ignore
  }
}

async function capture(
  page: Page,
  name: string,
  options: { readonly fullPage?: boolean } = {},
): Promise<void> {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(ARTIFACT_DIR, `${name}.png`),
    fullPage: options.fullPage ?? false,
    animations: 'disabled',
  });
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Failed to load resource|net::ERR_|403|404|409|429|503/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(metrics.documentWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(
    metrics.viewportWidth + 1,
  );
}

async function expectFirstCardVisible(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const item = document.querySelector('.admin-mobile-item');
    if (item === null) return null;
    const rect = item.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: window.innerHeight };
  });
  expect(metrics, `${label} mobile card present`).not.toBeNull();
  expect(metrics!.top, `${label} card starts above viewport`).toBeGreaterThanOrEqual(0);
  expect(
    Math.round(metrics!.bottom),
    `${label} first card not complete in first viewport`,
  ).toBeLessThanOrEqual(metrics!.height);
}

function detailDto(
  item: DealerFixture,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...item,
    maskedPhone: '+**********33',
    maskedStir: '*******01',
    ...overrides,
  };
}

interface VisualMockOptions {
  readonly permissions?: readonly string[];
  readonly dealers?: readonly DealerFixture[];
  readonly detailDelayMs?: Readonly<Record<string, number>>;
  readonly detailHandler?: MockHandler;
  readonly listHandler?: MockHandler;
  readonly mutationHandler?: MockHandler;
}

interface VisualMockState {
  readonly api: MockApi;
  readonly statuses: Map<string, string>;
}

async function setupVisualMock(
  page: Page,
  options: VisualMockOptions = {},
): Promise<VisualMockState> {
  const dealers = options.dealers ?? DEALERS;
  const byId = new Map(dealers.map((item) => [item.id, item]));
  const statuses = new Map(dealers.map((item) => [item.id, item.status]));

  const listReply = (url: URL): MockReply => {
    const q = url.searchParams.get('q')?.toLowerCase();
    const status = url.searchParams.get('status');
    const pageNumber = Number(url.searchParams.get('page') ?? '1');
    const limit = Number(url.searchParams.get('limit') ?? '20');
    let items = dealers.map((item) => ({
      ...item,
      status: statuses.get(item.id) ?? item.status,
    }));
    if (q !== undefined && q !== '') {
      items = items.filter((item) => item.name.toLowerCase().includes(q));
    }
    if (status !== null) {
      items = items.filter((item) => item.status === status);
    }
    return json(
      pageEnvelope(items.slice((pageNumber - 1) * limit, pageNumber * limit), {
        page: pageNumber,
        limit,
        total: items.length,
      }),
    );
  };

  const detailDefault: MockHandler = async ({ path }) => {
    const id = path.split('/')[3] ?? '';
    const delay = options.detailDelayMs?.[id];
    if (delay !== undefined && delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (id === G_ID) {
      return errorReply(404, 'RESOURCE_NOT_FOUND');
    }
    const found = byId.get(id);
    if (found === undefined) {
      return errorReply(404, 'RESOURCE_NOT_FOUND');
    }
    const overrides =
      id === M_ID ? { maskedPhone: null, maskedStir: null, regionId: null } : {};
    return json({
      data: detailDto({ ...found, status: statuses.get(id) ?? found.status }, overrides),
    });
  };

  const mutationDefault: MockHandler = ({ path, request }) => {
    const parts = path.split('/');
    const id = parts[3] ?? '';
    const action = parts[4] ?? '';
    const target = ACTION_RESULT[action];
    const body = (request.postDataJSON() ?? null) as Record<string, unknown> | null;
    if ((action === 'reject' || action === 'suspend') && typeof body?.['reason'] !== 'string') {
      return errorReply(400, 'VALIDATION_FAILED');
    }
    if (target === undefined) {
      return errorReply(404, 'RESOURCE_NOT_FOUND');
    }
    statuses.set(id, target);
    return json({ data: { id, status: target } }, 201);
  };

  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () =>
        json({
          data: adminProfile(options.permissions ?? ['dealer:read', 'dealer:moderate']),
        }),
      'GET /admin/companies': options.listHandler ?? (({ url }) => listReply(url)),
      'GET /admin/companies/:id': options.detailHandler ?? detailDefault,
      'POST /admin/companies/:id/:action': options.mutationHandler ?? mutationDefault,
    },
  });
  return { api, statuses };
}

interface OpenOptions extends VisualMockOptions {
  readonly locale?: Locale;
  readonly returnTo?: string;
  readonly viewport?: { readonly width: number; readonly height: number };
}

async function openAdminPage(
  context: BrowserContext,
  options: OpenOptions = {},
): Promise<{ readonly page: Page; readonly state: VisualMockState }> {
  const locale = options.locale ?? 'uz';
  const page = await context.newPage();
  await page.addInitScript(setLocaleInit, locale);
  if (options.viewport !== undefined) {
    await page.setViewportSize(options.viewport);
  }
  const state = await setupVisualMock(page, options);
  await loginMocked(page, '+998901234567', {
    returnTo: options.returnTo ?? '/admin/companies',
  });
  return { page, state };
}

async function waitListLoaded(page: Page, locale: Locale): Promise<void> {
  await expect(page.getByRole('heading', { name: T[locale].listTitle, level: 1 })).toBeVisible();
  await expect(page.locator('.admin-result-range')).toBeVisible();
}

async function clickDealer(page: Page, name: string): Promise<void> {
  await page
    .locator('.admin-table-wrap, .admin-mobile-list')
    .getByRole('link', { name })
    .first()
    .click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

async function openDetail(
  context: BrowserContext,
  locale: Locale,
  dealerName: string,
  options: VisualMockOptions & {
    readonly viewport?: { readonly width: number; readonly height: number };
  } = {},
): Promise<{ readonly page: Page; readonly state: VisualMockState }> {
  const opened = await openAdminPage(context, { ...options, locale });
  await waitListLoaded(opened.page, locale);
  await clickDealer(opened.page, dealerName);
  return opened;
}

test.describe('ADMIN-09 admin home visuals', () => {
  test('home across viewports, collapsed sidebar, drawer and profile variants', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const text = T[locale];
      const { page: p } = await openAdminPage(context, {
        locale,
        returnTo: '/admin',
        viewport: { width: 1280, height: 800 },
      });
      const errors = trackErrors(p);
      await expect(p.getByRole('heading', { name: text.homeTitle, level: 1 })).toBeVisible();
      for (const vp of VIEWPORTS) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(80);
        await expectNoOverflow(p, `${locale} home ${vp.width}`);
        await capture(p, `home-${locale}-${vp.width}x${vp.height}`);
      }
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.getByRole('button', { name: text.collapse }).click();
      await expect(p.locator('.admin-shell.is-collapsed')).toBeVisible();
      await capture(p, `home-collapsed-sidebar-${locale}-1280x800`);
      await p.getByRole('button', { name: text.expand }).click();

      await p.setViewportSize({ width: 390, height: 844 });
      await p.getByRole('button', { name: text.menuOpen }).click();
      await expect(p.getByRole('dialog')).toBeVisible();
      await expectNoOverflow(p, `${locale} home drawer 390`);
      await capture(p, `home-drawer-${locale}-390x844`);
      await p.keyboard.press('Escape');
      await expect(p.getByRole('dialog')).toHaveCount(0);
      expect(errors).toEqual([]);
      await p.close();

      const readOnly = await openAdminPage(context, {
        locale,
        returnTo: '/admin',
        permissions: ['dealer:read'],
        viewport: { width: 1280, height: 800 },
      });
      await expect(
        readOnly.page.getByRole('heading', { name: text.homeTitle, level: 1 }),
      ).toBeVisible();
      await capture(readOnly.page, `home-readonly-${locale}-1280x800`);
      await readOnly.page.close();

      const restricted = await openAdminPage(context, {
        locale,
        returnTo: '/admin',
        permissions: ['dealer:moderate'],
        viewport: { width: 1280, height: 800 },
      });
      await expect(restricted.page.getByText(text.moderateOnlyTitle)).toBeVisible();
      await capture(restricted.page, `home-restricted-${locale}-1280x800`);
      await restricted.page.close();
    }
  });
});

test.describe('ADMIN-09 dealer list visuals', () => {
  test('list across all viewports and locales', async ({ page }) => {
    test.setTimeout(240_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const { page: p } = await openAdminPage(context, { locale });
      const errors = trackErrors(p);
      await waitListLoaded(p, locale);
      for (const vp of VIEWPORTS) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(100);
        await expectNoOverflow(p, `${locale} list ${vp.width}`);
        if (vp.width <= 390) {
          await expectFirstCardVisible(p, `${locale} list ${vp.width}`);
        }
        await capture(p, `list-${locale}-${vp.width}x${vp.height}`);
        if (vp.width === 1280) {
          await capture(p, `list-${locale}-1280x800-full`, { fullPage: true });
        }
      }
      expect(errors).toEqual([]);
      await p.close();
    }
  });

  test('list search, filters, sorting, pagination, empty, loading and rate limit', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const context = page.context();

    for (const locale of LOCALES) {
      const text = T[locale];
      const searchVp = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const searchPage = await openAdminPage(context, { locale, viewport: searchVp });
      await waitListLoaded(searchPage.page, locale);
      const search = searchPage.page.getByPlaceholder(text.search);
      await search.fill('Epsilon');
      await search.press('Enter');
      await expect(searchPage.page.locator('.admin-result-range')).toContainText('1–1');
      await expect(
        searchPage.page
          .locator('.admin-table-wrap:visible, .admin-mobile-list:visible')
          .getByRole('link', { name: L_NAME }),
      ).toBeVisible();
      await expectNoOverflow(searchPage.page, `${locale} list search`);
      await capture(searchPage.page, `list-search-${locale}-${searchVp.width}x${searchVp.height}`);
      await searchPage.page.close();

      // Active filters, mobile disclosure, mobile sorting.
      const filterVp = locale === 'uz' ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const filterPage = await openAdminPage(context, {
        locale,
        viewport: { width: 390, height: 844 },
      });
      await waitListLoaded(filterPage.page, locale);
      const toggle = filterPage.page.getByRole('button', { name: text.filtersToggle });
      await toggle.click();
      await expect(filterPage.page.locator('#admin-filters-panel')).toHaveClass(/is-open/);
      await expect(filterPage.page.locator('#admin-mobile-sort-field')).toBeVisible();
      await expectNoOverflow(filterPage.page, `${locale} mobile filters open`);
      await capture(filterPage.page, `list-mobile-filters-sorting-${locale}-390x844`);
      await filterPage.page.locator('#admin-status-filter').selectOption('pending');
      await expect(filterPage.page.locator('.admin-filter-count')).toHaveText('1');
      await expectNoOverflow(filterPage.page, `${locale} active filters`);
      await capture(filterPage.page, `list-active-filters-${locale}-390x844`);
      await filterPage.page.setViewportSize(filterVp);
      await filterPage.page.waitForTimeout(80);
      await expectNoOverflow(filterPage.page, `${locale} active filters resized`);
      await capture(
        filterPage.page,
        `list-active-filters-${locale}-${filterVp.width}x${filterVp.height}`,
      );
      await filterPage.page.getByRole('button', { name: text.reset }).click();
      await expect(filterPage.page.locator('.admin-filter-count')).toHaveCount(0);
      await capture(
        filterPage.page,
        `list-reset-filters-${locale}-${filterVp.width}x${filterVp.height}`,
      );
      await filterPage.page.close();

      // Pagination with 25 records.
      const many = Array.from({ length: 25 }, (_, index) =>
        dealer(
          `10000000-0000-4000-8000-0000000003${String(index + 1).padStart(2, '0')}`,
          `Dealer ${String(index + 1).padStart(2, '0')}`,
          index % 2 === 0 ? 'pending' : 'verified',
        ),
      );
      const pageVp = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const pagePage = await openAdminPage(context, { locale, dealers: many, viewport: pageVp });
      await waitListLoaded(pagePage.page, locale);
      await pagePage.page.getByRole('button', { name: text.next }).click();
      await expect(pagePage.page.locator('.admin-result-range')).toContainText('21–25');
      await expectNoOverflow(pagePage.page, `${locale} pagination`);
      await capture(pagePage.page, `list-pagination-${locale}-${pageVp.width}x${pageVp.height}`);
      await pagePage.page.close();

      // Empty state.
      const emptyPage = await openAdminPage(context, {
        locale,
        viewport: pageVp,
        listHandler: () => json(pageEnvelope([])),
      });
      await expect(emptyPage.page.getByText(text.emptyTitle)).toBeVisible();
      await expectNoOverflow(emptyPage.page, `${locale} list empty`);
      await capture(emptyPage.page, `list-empty-${locale}-${pageVp.width}x${pageVp.height}`);
      await emptyPage.page.close();

      // Loading skeleton.
      const loadingPage = await openAdminPage(context, {
        locale,
        viewport: pageVp,
        listHandler: () => ({ ...json(pageEnvelope(DEALERS)), delayMs: 1600 }),
      });
      await expect(loadingPage.page.locator('.admin-table-skeleton')).toBeVisible();
      await expectNoOverflow(loadingPage.page, `${locale} list loading`);
      await capture(loadingPage.page, `list-loading-${locale}-${pageVp.width}x${pageVp.height}`);
      await loadingPage.page.close();

      // Rate-limited state.
      const limitVp = locale === 'uz' ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const limitPage = await openAdminPage(context, {
        locale,
        viewport: limitVp,
        listHandler: () =>
          errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
      });
      await expect(limitPage.page.getByText(text.rateLimitedTitle)).toBeVisible();
      await expectNoOverflow(limitPage.page, `${locale} list rate limit`);
      await capture(
        limitPage.page,
        `list-rate-limit-${locale}-${limitVp.width}x${limitVp.height}`,
      );
      await limitPage.page.close();
    }
  });
});

test.describe('ADMIN-09 dealer detail visuals', () => {
  test('verified detail across all viewports and locales with responsive header', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const { page: p } = await openDetail(context, locale, V_NAME);
      const errors = trackErrors(p);
      for (const vp of VIEWPORTS) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(100);
        await expectNoOverflow(p, `${locale} detail ${vp.width}`);
        await capture(p, `detail-verified-${locale}-${vp.width}x${vp.height}`);
        if (vp.width === 1280) {
          const geometry = await p.evaluate(() => {
            const header = document.querySelector('.admin-detail-header');
            const actions = document.querySelector('.admin-moderation-actions');
            if (header === null || actions === null) return null;
            const headerRect = header.getBoundingClientRect();
            const actionRect = actions.getBoundingClientRect();
            return {
              headerHeight: headerRect.height,
              actionsBottom: actionRect.bottom,
              viewportHeight: window.innerHeight,
            };
          });
          expect(geometry).not.toBeNull();
          expect(geometry!.headerHeight, `${locale} compact detail header`).toBeLessThanOrEqual(130);
          expect(
            geometry!.actionsBottom,
            `${locale} moderation controls in first viewport`,
          ).toBeLessThanOrEqual(geometry!.viewportHeight);
          await capture(p, `detail-verified-${locale}-1280x800-full`, { fullPage: true });
          await capture(p, `detail-compact-header-${locale}-1280x800`);
        }
      }
      expect(errors).toEqual([]);
      await p.close();
    }
  });

  test('status states, read-only, long name, missing fields and broken logo', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const context = page.context();

    for (const locale of LOCALES) {
      for (const [status, name] of [
        ['pending', P_NAME],
        ['rejected', R_NAME],
        ['suspended', S_NAME],
      ] as const) {
        const { page: p } = await openDetail(context, locale, name, {
          viewport: { width: 1280, height: 800 },
        });
        await expect(p.locator('.admin-detail-header .admin-status-badge')).toBeVisible();
        await capture(p, `detail-${status}-${locale}-1280x800`);
        await p.close();
      }

      const readOnly = await openDetail(context, locale, V_NAME, {
        permissions: ['dealer:read'],
        viewport: { width: 1280, height: 800 },
      });
      await expect(readOnly.page.getByText(T[locale].readonlyNote)).toBeVisible();
      await expect(readOnly.page.locator('button[data-action]')).toHaveCount(0);
      await capture(readOnly.page, `detail-readonly-${locale}-1280x800`, { fullPage: true });
      await readOnly.page.close();

      const missing = await openDetail(context, locale, M_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      await expect(missing.page.getByText('—').first()).toBeVisible();
      await capture(missing.page, `detail-missing-optional-${locale}-1280x800`);
      await missing.page.close();

      const broken = await openDetail(context, locale, B_NAME, {
        viewport: { width: locale === 'uz' ? 1280 : 390, height: locale === 'uz' ? 800 : 844 },
      });
      await expect(broken.page.locator('.admin-detail-header')).toBeVisible();
      await expectNoOverflow(broken.page, `${locale} broken logo detail`);
      await capture(
        broken.page,
        `detail-broken-logo-${locale}-${locale === 'uz' ? '1280x800' : '390x844'}`,
      );
      await broken.page.close();
    }

    const readOnlyMobile = await openDetail(context, 'uz', V_NAME, {
      permissions: ['dealer:read'],
      viewport: { width: 390, height: 844 },
    });
    await expectNoOverflow(readOnlyMobile.page, 'readonly detail 390');
    await capture(readOnlyMobile.page, 'detail-readonly-uz-390x844', { fullPage: true });
    await readOnlyMobile.page.close();

    const longDesktop = await openDetail(context, 'uz', L_NAME, {
      viewport: { width: 1280, height: 800 },
    });
    await capture(longDesktop.page, 'detail-long-name-uz-1280x800');
    await longDesktop.page.close();

    const longMobile = await openDetail(context, 'uz', L_NAME, {
      viewport: { width: 320, height: 568 },
    });
    await expectNoOverflow(longMobile.page, 'long name detail 320');
    await capture(longMobile.page, 'detail-long-name-uz-320x568');
    await capture(longMobile.page, 'detail-smallest-mobile-uz-320x568', { fullPage: true });
    await longMobile.page.close();

    const longRu = await openDetail(context, 'ru', L_NAME, {
      viewport: { width: 390, height: 844 },
    });
    await expectNoOverflow(longRu.page, 'long name detail ru 390');
    await capture(longRu.page, 'detail-long-name-ru-390x844');
    await longRu.page.close();
  });
});

test.describe('ADMIN-09 moderation visuals', () => {
  test('all five confirmation dialogs identify the target company', async ({ page }) => {
    test.setTimeout(300_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const text = T[locale];
      const cases: readonly {
        readonly name: string;
        readonly dealerName: string;
        readonly action: string;
        readonly confirm: string;
        readonly needsReason: boolean;
      }[] = [
        {
          name: 'approve',
          dealerName: P_NAME,
          action: text.actionApprove,
          confirm: text.confirmApprove,
          needsReason: false,
        },
        {
          name: 'reject',
          dealerName: P_NAME,
          action: text.actionReject,
          confirm: text.confirmReject,
          needsReason: true,
        },
        {
          name: 'suspend',
          dealerName: V_NAME,
          action: text.actionSuspend,
          confirm: text.confirmSuspend,
          needsReason: true,
        },
        {
          name: 'restore',
          dealerName: S_NAME,
          action: text.actionRestore,
          confirm: text.confirmRestore,
          needsReason: false,
        },
        {
          name: 'reconsider',
          dealerName: R_NAME,
          action: text.actionReconsider,
          confirm: text.confirmReconsider,
          needsReason: false,
        },
      ];
      for (const scenario of cases) {
        const { page: p } = await openDetail(context, locale, scenario.dealerName, {
          viewport: { width: 1280, height: 800 },
        });
        await p.getByRole('button', { name: scenario.action }).click();
        const dialog = p.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText(text.dialogTarget, { exact: true })).toBeVisible();
        await expect(dialog.getByText(scenario.dealerName)).toBeVisible();
        if (scenario.needsReason) {
          await dialog
            .getByLabel(text.reasonLabel)
            .fill(locale === 'uz' ? 'Tekshiruv sababi' : 'Причина проверки');
        }
        await capture(p, `moderation-${scenario.name}-confirm-${locale}-1280x800`);
        await p.close();
      }
    }
  });

  test('validation errors and long Russian dialog content', async ({ page }) => {
    test.setTimeout(240_000);
    const context = page.context();
    const cases: readonly {
      readonly locale: Locale;
      readonly action: 'reject' | 'suspend';
      readonly dealerName: string;
      readonly viewport: { readonly width: number; readonly height: number };
    }[] = [
      { locale: 'uz', action: 'reject', dealerName: P_NAME, viewport: { width: 1280, height: 800 } },
      { locale: 'uz', action: 'suspend', dealerName: V_NAME, viewport: { width: 390, height: 844 } },
      { locale: 'ru', action: 'reject', dealerName: P_NAME, viewport: { width: 1280, height: 800 } },
      { locale: 'ru', action: 'suspend', dealerName: V_NAME, viewport: { width: 390, height: 844 } },
    ];
    for (const testCase of cases) {
      const text = T[testCase.locale];
      const actionLabel = testCase.action === 'reject' ? text.actionReject : text.actionSuspend;
      const confirmLabel = testCase.action === 'reject' ? text.confirmReject : text.confirmSuspend;
      const { page: p } = await openDetail(context, testCase.locale, testCase.dealerName, {
        viewport: testCase.viewport,
      });
      await p.getByRole('button', { name: actionLabel }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByRole('button', { name: confirmLabel }).click();
      await expect(dialog.getByText(text.reasonRequired)).toBeVisible();
      await expectNoOverflow(p, `${testCase.locale} ${testCase.action} validation`);
      await capture(
        p,
        `moderation-${testCase.action}-validation-${testCase.locale}-${testCase.viewport.width}x${testCase.viewport.height}`,
      );
      await p.close();
    }

    const longReason = await openDetail(context, 'ru', P_NAME, {
      viewport: { width: 320, height: 568 },
    });
    await longReason.page.getByRole('button', { name: T.ru.actionReject }).click();
    const dialog = longReason.page.getByRole('dialog');
    await dialog
      .getByLabel(T.ru.reasonLabel)
      .fill(
        'Дилер не предоставил полный пакет документов и контактные данные для проверки, пожалуйста свяжитесь с ним повторно.',
      );
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(321);
    await expectNoOverflow(longReason.page, 'ru long reason dialog 320');
    await capture(longReason.page, 'moderation-reject-long-reason-ru-320x568');
    await longReason.page.close();
  });

  test('pending, success, failed refresh, conflict, unknown outcome, recovery and forbidden', async ({
    page,
  }) => {
    test.setTimeout(360_000);
    const context = page.context();

    // Pending mutation.
    for (const locale of LOCALES) {
      const text = T[locale];
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
        mutationHandler: () => ({
          ...json({ data: { id: P_ID, status: 'verified' } }, 201),
          delayMs: 1400,
        }),
      });
      await p.getByRole('button', { name: text.actionApprove }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByRole('button', { name: text.confirmApprove }).click();
      await expect(dialog.getByRole('button', { name: text.submitting })).toBeVisible();
      await expect(dialog.getByRole('button', { name: text.submitting })).toBeDisabled();
      await capture(p, `moderation-pending-approve-${locale}-1280x800`);
      await p.close();
    }

    // Successful moderation and updated canonical state.
    for (const locale of LOCALES) {
      const text = T[locale];
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      await p.getByRole('button', { name: text.actionApprove }).click();
      await p.getByRole('dialog').getByRole('button', { name: text.confirmApprove }).click();
      await expect(p.getByText(text.successApproved)).toBeVisible();
      await expect(p.locator('.admin-detail-header .admin-status-badge')).toBeVisible();
      await capture(p, `moderation-success-updated-${locale}-1280x800`);
      await p.close();
    }

    // Successful moderation followed by failed canonical refresh, then recovery.
    for (const locale of LOCALES) {
      const text = T[locale];
      let currentStatus = 'pending';
      let detailCount = 0;
      let failNext = true;
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
        detailHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          if (id === P_ID) {
            detailCount += 1;
            if (detailCount > 1 && failNext) {
              failNext = false;
              return errorReply(503, 'SERVICE_UNAVAILABLE');
            }
          }
          const base = DEALER_BY_ID.get(id);
          if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
          return json({
            data: detailDto({ ...base, status: id === P_ID ? currentStatus : base.status }),
          });
        },
        mutationHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          currentStatus = 'verified';
          return json({ data: { id, status: 'verified' } }, 201);
        },
      });
      await p.getByRole('button', { name: text.actionApprove }).click();
      await p.getByRole('dialog').getByRole('button', { name: text.confirmApprove }).click();
      await expect(p.getByText(text.refreshFailedTitle)).toBeVisible();
      await expect(p.getByText(text.stalePattern).first()).toBeVisible();
      await expect(p.locator('button[data-action]')).toHaveCount(0);
      await capture(p, `moderation-success-refresh-failed-${locale}-1280x800`);
      await p.getByRole('button', { name: text.retry }).click();
      await expect(p.getByRole('button', { name: text.actionSuspend })).toBeEnabled();
      await expect(p.getByText(text.stalePattern)).toHaveCount(0);
      await capture(p, `moderation-success-canonical-recovery-${locale}-1280x800`);
      await p.close();
    }

    // Conflict followed by failed canonical refresh, then recovery.
    for (const locale of LOCALES) {
      const text = T[locale];
      let currentStatus = 'verified';
      let detailCount = 0;
      let failNext = true;
      const { page: p } = await openDetail(context, locale, V_NAME, {
        viewport: { width: 1280, height: 800 },
        detailHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          if (id === V_ID) {
            detailCount += 1;
            if (detailCount > 1 && failNext) {
              failNext = false;
              return errorReply(503, 'SERVICE_UNAVAILABLE');
            }
          }
          const base = DEALER_BY_ID.get(id);
          if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
          return json({
            data: detailDto({ ...base, status: id === V_ID ? currentStatus : base.status }),
          });
        },
        mutationHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          const action = path.split('/')[4] ?? '';
          if (action === 'suspend') {
            currentStatus = 'suspended';
            return errorReply(409, 'CONFLICT');
          }
          currentStatus = 'verified';
          return json({ data: { id, status: 'verified' } }, 201);
        },
      });
      await p.getByRole('button', { name: text.actionSuspend }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByLabel(text.reasonLabel).fill(locale === 'uz' ? 'Tekshiruv' : 'Проверка');
      await dialog.getByRole('button', { name: text.confirmSuspend }).click();
      await expect(p.getByText(text.conflictRefreshFailedTitle)).toBeVisible();
      await expect(p.getByText(text.stalePattern).first()).toBeVisible();
      await expect(p.locator('button[data-action]')).toHaveCount(0);
      await capture(p, `moderation-conflict-refresh-failed-${locale}-1280x800`);
      await p.getByRole('button', { name: text.retry }).click();
      await expect(p.getByRole('button', { name: text.actionRestore })).toBeEnabled();
      await expect(p.getByText(text.conflictTitle)).toBeVisible();
      await expect(p.getByText(text.stalePattern)).toHaveCount(0);
      await capture(p, `moderation-conflict-canonical-recovery-${locale}-1280x800`);
      await p.close();
    }

    // Unknown mutation outcome.
    for (const locale of LOCALES) {
      const text = T[locale];
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
        mutationHandler: () => ({ abort: true }),
      });
      await p.getByRole('button', { name: text.actionApprove }).click();
      await p.getByRole('dialog').getByRole('button', { name: text.confirmApprove }).click();
      await expect(p.getByText(text.unknownOutcomeTitle)).toBeVisible();
      await expect(p.getByRole('button', { name: text.actionApprove })).toBeDisabled();
      await capture(p, `moderation-unknown-outcome-${locale}-1280x800`);
      await p.close();
    }

    // Forbidden operation stays in the dialog.
    for (const locale of LOCALES) {
      const text = T[locale];
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
        mutationHandler: () => errorReply(403, 'AUTH_FORBIDDEN'),
      });
      await p.getByRole('button', { name: text.actionApprove }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByRole('button', { name: text.confirmApprove }).click();
      await expect(dialog.getByText(text.operationErrorTitle)).toBeVisible();
      await capture(p, `moderation-forbidden-${locale}-1280x800`);
      await p.close();
    }
  });
});

test.describe('ADMIN-09 system state visuals', () => {
  test('loading, 404, denied, network, timeout, 429, recovery, focus and long content', async ({
    page,
  }) => {
    test.setTimeout(360_000);
    const context = page.context();

    // Detail loading skeleton.
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport,
        detailDelayMs: { [V_ID]: 1600 },
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.locator('.admin-detail-skeleton')).toBeVisible();
      await expectNoOverflow(p, `${locale} detail loading`);
      await capture(p, `system-detail-loading-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Generic 404.
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const { page: p } = await openAdminPage(context, { locale, viewport });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: G_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].notFoundTitle).first()).toBeVisible();
      await expectNoOverflow(p, `${locale} detail 404`);
      await capture(p, `system-detail-404-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Access denied detail (moderate-only direct navigation).
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const { page: p } = await openAdminPage(context, {
        locale,
        permissions: ['dealer:moderate'],
        returnTo: `/admin/companies/${V_ID}`,
        viewport,
      });
      await expect(p.getByText(T[locale].deniedDescription).first()).toBeVisible();
      await expectNoOverflow(p, `${locale} detail denied`);
      await capture(p, `system-detail-access-denied-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Network error, timeout and retry recovery.
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      let attempts = 0;
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport,
        detailHandler: () => {
          attempts += 1;
          if (attempts === 1) return { abort: true };
          return json({ data: detailDto(DEALERS[0]!) });
        },
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].detailErrorTitle).first()).toBeVisible();
      await expectNoOverflow(p, `${locale} detail network error`);
      await capture(p, `system-detail-network-error-${locale}-${viewport.width}x${viewport.height}`);
      if (locale === 'ru') {
        await capture(p, 'system-detail-timeout-ru-390x844');
      }
      await p.getByRole('button', { name: T[locale].retry }).click();
      await expect(p.getByRole('heading', { name: V_NAME, level: 1 })).toBeVisible();
      await capture(p, `system-detail-retry-recovered-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Detail rate limit.
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport,
        detailHandler: () =>
          errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].rateLimitedTitle)).toBeVisible();
      await expectNoOverflow(p, `${locale} detail 429`);
      await capture(p, `system-detail-429-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Keyboard focus and dialog focus behavior.
    {
      const { page: p } = await openDetail(context, 'uz', V_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      await p.getByRole('link', { name: T.uz.back }).focus();
      await p.keyboard.press('Shift+Tab');
      await p.keyboard.press('Tab');
      await expect(p.getByRole('link', { name: T.uz.back })).toBeFocused();
      await capture(p, 'system-detail-keyboard-focus-uz-1280x800');
      await p.getByRole('button', { name: T.uz.actionSuspend }).click();
      const dialog = p.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await p.keyboard.press('Tab');
      const focusInside = await p.evaluate(() => {
        const active = document.activeElement;
        const dialogElement = document.querySelector('[role="dialog"]');
        return active !== null && dialogElement !== null && dialogElement.contains(active);
      });
      expect(focusInside, 'dialog keeps keyboard focus').toBe(true);
      await capture(p, 'system-dialog-focus-uz-1280x800');
      await p.keyboard.press('Escape');
      await expect(p.getByRole('dialog')).toHaveCount(0);
      await expect(p.getByRole('button', { name: T.uz.actionSuspend })).toBeFocused();
      await p.close();
    }

    // Long Russian content at the smallest viewport.
    {
      const { page: p } = await openDetail(context, 'ru', L_NAME, {
        viewport: { width: 320, height: 568 },
      });
      await expectNoOverflow(p, 'long Russian content 320');
      await capture(p, 'system-long-content-ru-320x568', { fullPage: true });
      await p.close();
    }
  });
});
