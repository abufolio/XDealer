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
  '../../../../e2e-artifacts/admin-08-visual',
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
    listTitle: 'Dilerlar',
    search: 'Diler qidirish',
    filtersToggle: 'Filtrlash va saralash',
    reset: 'Filtrlarni tozalash',
    back: 'Dilerlar ro‘yxatiga qaytish',
    collapse: 'Panelni yig‘ish',
    menuOpen: 'Navigatsiyani ochish',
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
    successApproved: 'Diler tasdiqlandi.',
    conflictTitle: 'Diler holati o‘zgargan',
    rateLimitedTitle: 'Juda ko‘p so‘rov yuborildi',
    detailErrorTitle: 'Diler ma’lumotlarini yuklab bo‘lmadi',
    notFoundTitle: 'Diler topilmadi',
    deniedTitle: 'Dilerlar bo‘limiga kirish ruxsati yo‘q',
  },
  ru: {
    listTitle: 'Дилеры',
    search: 'Поиск дилера',
    filtersToggle: 'Фильтры и сортировка',
    reset: 'Сбросить фильтры',
    back: 'Вернуться к списку дилеров',
    collapse: 'Свернуть панель',
    menuOpen: 'Открыть навигацию',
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
    successApproved: 'Дилер подтверждён.',
    conflictTitle: 'Статус дилера изменился',
    rateLimitedTitle: 'Слишком много запросов',
    detailErrorTitle: 'Не удалось загрузить данные дилера',
    notFoundTitle: 'Дилер не найден',
    deniedTitle: 'Нет доступа к разделу дилеров',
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
  const statuses = new Map(DEALERS.map((item) => [item.id, item.status]));

  const listReply = (url: URL): MockReply => {
    const q = url.searchParams.get('q')?.toLowerCase();
    const status = url.searchParams.get('status');
    const pageNumber = Number(url.searchParams.get('page') ?? '1');
    const limit = Number(url.searchParams.get('limit') ?? '20');
    let items = DEALERS.map((item) => ({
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
      pageEnvelope(items.slice(0, limit), {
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
    const found = DEALER_BY_ID.get(id);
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

test.describe('ADMIN-08 dealer list visuals', () => {
  test('list across all viewports and locales', async ({ page }) => {
    test.setTimeout(180_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const { page: p } = await openAdminPage(context, { locale });
      const errors = trackErrors(p);
      await waitListLoaded(p, locale);
      for (const vp of VIEWPORTS) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(120);
        await expectNoOverflow(p, `${locale} list ${vp.width}`);
        if (vp.width <= 390 && (locale === 'uz' || vp.width === 390)) {
          await expectFirstCardVisible(p, `${locale} list ${vp.width}`);
          await expect(p.locator('.admin-mobile-item').first()).toBeVisible();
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

  test('mobile filters, sorting, active filters and reset', async ({ page }) => {
    test.setTimeout(120_000);
    const context = page.context();
    const uz = await openAdminPage(context, {
      locale: 'uz',
      viewport: { width: 320, height: 568 },
    });
    await waitListLoaded(uz.page, 'uz');
    const toggle = uz.page.getByRole('button', { name: T.uz.filtersToggle });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await capture(uz.page, 'list-mobile-compact-uz-320x568');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(uz.page.locator('#admin-status-filter')).toBeVisible();
    await expectNoOverflow(uz.page, 'uz mobile filters open 320');
    await capture(uz.page, 'list-mobile-filters-open-uz-320x568');
    await toggle.click();
    await uz.page.setViewportSize({ width: 390, height: 844 });
    await toggle.click();
    await uz.page.locator('#admin-status-filter').selectOption('pending');
    await expect(uz.page.locator('.admin-filters-toggle')).toHaveAttribute(
      'aria-label',
      'Filtrlash va saralash (1 ta faol filtr)',
    );
    await expect(uz.page.locator('.admin-filter-count')).toHaveText('1');
    await capture(uz.page, 'list-active-filters-uz-390x844');
    await uz.page.getByRole('button', { name: T.uz.reset }).click();
    await expect(uz.page.locator('#admin-status-filter')).toHaveValue('all');
    await expect(uz.page.locator('.admin-filters-toggle')).toHaveAttribute(
      'aria-label',
      T.uz.filtersToggle,
    );
    await expect(uz.page.locator('.admin-filter-count')).toHaveCount(0);
    await capture(uz.page, 'list-reset-filters-uz-390x844');
    await uz.page.close();

    const ru = await openAdminPage(context, {
      locale: 'ru',
      viewport: { width: 390, height: 844 },
    });
    await waitListLoaded(ru.page, 'ru');
    await ru.page.getByRole('button', { name: T.ru.filtersToggle }).click();
    await expect(ru.page.locator('#admin-mobile-sort-field')).toBeVisible();
    await expectNoOverflow(ru.page, 'ru mobile sort open 390');
    await capture(ru.page, 'list-mobile-sort-open-ru-390x844');
    await ru.page.close();

    const longList = await openAdminPage(context, {
      locale: 'uz',
      viewport: { width: 320, height: 568 },
    });
    await waitListLoaded(longList.page, 'uz');
    const search = longList.page.getByPlaceholder(T.uz.search);
    await search.fill('Epsilon');
    await search.press('Enter');
    await expect(longList.page.getByText('1–1 / 1 ta diler')).toBeVisible();
    await expect(longList.page.locator('.admin-mobile-item').first()).toBeVisible();
    await expectNoOverflow(longList.page, 'long name list 320');
    await capture(longList.page, 'list-long-name-logo-fallback-uz-320x568');
    await longList.page.setViewportSize({ width: 1280, height: 800 });
    await capture(longList.page, 'list-long-name-logo-fallback-uz-1280x800');
    await longList.page.close();
  });

  test('list rate limit countdown', async ({ page }) => {
    test.setTimeout(60_000);
    const context = page.context();
    const { page: p } = await openAdminPage(context, {
      locale: 'uz',
      viewport: { width: 390, height: 844 },
      listHandler: () => errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
    });
    await expect(p.getByText(T.uz.rateLimitedTitle)).toBeVisible();
    await expectNoOverflow(p, 'list rate limit 390');
    await capture(p, 'list-rate-limit-uz-390x844');
    await p.close();
  });
});

test.describe('ADMIN-08 dealer detail visuals', () => {
  test('verified detail across all viewports and locales', async ({ page }) => {
    test.setTimeout(240_000);
    const context = page.context();
    for (const locale of LOCALES) {
      const { page: p } = await openDetail(context, locale, V_NAME);
      const errors = trackErrors(p);
      for (const vp of VIEWPORTS) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(120);
        await expectNoOverflow(p, `${locale} detail ${vp.width}`);
        await capture(p, `detail-verified-${locale}-${vp.width}x${vp.height}`);
        if (vp.width === 1280) {
          await capture(p, `detail-verified-${locale}-1280x800-full`, { fullPage: true });
        }
      }
      expect(errors).toEqual([]);
      await p.close();
    }
  });

  test('pending, rejected and suspended detail states in both locales', async ({ page }) => {
    test.setTimeout(180_000);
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
        await expect(
          p.locator('.admin-detail-header .admin-status-badge'),
        ).toBeVisible();
        await capture(p, `detail-${status}-${locale}-1280x800`);
        await p.close();
      }
    }
  });

  test('read-only, long name, missing fields, broken logo and shell variants', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const context = page.context();

    for (const locale of LOCALES) {
      const readOnly = await openDetail(context, locale, V_NAME, {
        permissions: ['dealer:read'],
        viewport: { width: 1280, height: 800 },
      });
      await expect(
        readOnly.page.getByText(
          locale === 'uz'
            ? 'Sizda faqat ko‘rish imkoni bor. Moderatsiya amallari mavjud emas.'
            : 'У вас есть только право просмотра. Действия модерации недоступны.',
        ),
      ).toBeVisible();
      await expect(readOnly.page.locator('button[data-action]')).toHaveCount(0);
      await capture(readOnly.page, `detail-readonly-${locale}-1280x800`, { fullPage: true });
      await readOnly.page.close();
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
    await longMobile.page.close();
    const longRu = await openDetail(context, 'ru', L_NAME, {
      viewport: { width: 390, height: 844 },
    });
    await expectNoOverflow(longRu.page, 'long name detail ru 390');
    await capture(longRu.page, 'detail-long-name-ru-390x844');
    await longRu.page.close();

    for (const locale of LOCALES) {
      const missing = await openDetail(context, locale, M_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      await capture(missing.page, `detail-missing-optional-${locale}-1280x800`);
      await missing.page.close();
    }

    const brokenUz = await openDetail(context, 'uz', B_NAME, {
      viewport: { width: 1280, height: 800 },
    });
    await expect(brokenUz.page.locator('.admin-detail-header')).toBeVisible();
    await capture(brokenUz.page, 'detail-broken-logo-uz-1280x800');
    await brokenUz.page.close();
    const brokenRu = await openDetail(context, 'ru', B_NAME, {
      viewport: { width: 390, height: 844 },
    });
    await expectNoOverflow(brokenRu.page, 'broken logo detail ru 390');
    await capture(brokenRu.page, 'detail-broken-logo-ru-390x844');
    await brokenRu.page.close();

    const collapsed = await openDetail(context, 'uz', V_NAME, {
      viewport: { width: 1280, height: 800 },
    });
    await collapsed.page.getByRole('button', { name: T.uz.collapse }).click();
    await expect(collapsed.page.locator('.admin-shell.is-collapsed')).toBeVisible();
    await capture(collapsed.page, 'detail-sidebar-collapsed-uz-1280x800');
    await collapsed.page.close();

    const drawer = await openDetail(context, 'uz', V_NAME, {
      viewport: { width: 390, height: 844 },
    });
    await drawer.page.getByRole('button', { name: T.uz.menuOpen }).click();
    await expect(drawer.page.getByRole('dialog')).toBeVisible();
    await capture(drawer.page, 'detail-mobile-drawer-uz-390x844');
    await drawer.page.keyboard.press('Escape');
    await drawer.page.close();
  });
});

test.describe('ADMIN-08 moderation visuals', () => {
  test('confirmation and validation dialogs in both locales', async ({ page }) => {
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
        if (scenario.needsReason) {
          await dialog.getByLabel(text.reasonLabel).fill(
            locale === 'uz' ? 'Tekshiruv sababi' : 'Причина проверки',
          );
        }
        await capture(p, `moderation-${scenario.name}-confirm-${locale}-1280x800`);

        if (scenario.needsReason) {
          // Separate fresh page for the empty-reason validation state.
          await p.close();
          const { page: validationPage } = await openDetail(context, locale, scenario.dealerName, {
            viewport: scenario.name === 'suspend' ? { width: 390, height: 844 } : { width: 1280, height: 800 },
          });
          await validationPage.getByRole('button', { name: scenario.action }).click();
          const validationDialog = validationPage.getByRole('dialog');
          await validationDialog.getByRole('button', { name: scenario.confirm }).click();
          await expect(validationDialog.getByText(locale === 'uz' ? 'Sababni kiriting.' : 'Укажите причину.')).toBeVisible();
          if (scenario.name === 'suspend') {
            await expectNoOverflow(validationPage, `${locale} suspend validation 390`);
          }
          await capture(
            validationPage,
            `moderation-${scenario.name}-validation-${locale}-${scenario.name === 'suspend' ? '390x844' : '1280x800'}`,
          );
          await validationPage.close();
        } else {
          await p.close();
        }
      }

      // Long Russian reason text must fit on the smallest viewport.
      if (locale === 'ru') {
        const { page: p } = await openDetail(context, 'ru', P_NAME, {
          viewport: { width: 320, height: 568 },
        });
        await p.getByRole('button', { name: text.actionReject }).click();
        const dialog = p.getByRole('dialog');
        await dialog.getByLabel(text.reasonLabel).fill(
          'Дилер не предоставил полный пакет документов и контактные данные для проверки, пожалуйста свяжитесь с ним повторно.',
        );
        const box = await dialog.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(321);
        await expectNoOverflow(p, 'ru long reason dialog 320');
        await capture(p, 'moderation-reject-long-reason-ru-320x568');
        await p.close();
      }
    }
  });

  test('pending, success, conflict, forbidden and rate-limit states', async ({ page }) => {
    test.setTimeout(240_000);
    const context = page.context();

    // Pending mutation.
    {
      const { page: p } = await openDetail(context, 'uz', P_NAME, {
        viewport: { width: 1280, height: 800 },
        mutationHandler: () => ({
          ...json({ data: { id: P_ID, status: 'verified' } }, 201),
          delayMs: 1200,
        }),
      });
      await p.getByRole('button', { name: T.uz.actionApprove }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByRole('button', { name: T.uz.confirmApprove }).click();
      await expect(dialog.getByRole('button', { name: T.uz.submitting })).toBeVisible();
      await expect(dialog.getByRole('button', { name: T.uz.submitting })).toBeDisabled();
      await capture(p, 'moderation-pending-approve-uz-1280x800');
      await p.close();
    }

    // Successful result and updated canonical status.
    for (const locale of LOCALES) {
      const { page: p } = await openDetail(context, locale, P_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      const text = T[locale];
      await p.getByRole('button', { name: text.actionApprove }).click();
      await p.getByRole('dialog').getByRole('button', { name: text.confirmApprove }).click();
      await expect(p.getByText(text.successApproved)).toBeVisible();
      await expect(p.locator('.admin-detail-header .admin-status-badge')).toBeVisible();
      await capture(p, `moderation-success-updated-${locale}-1280x800`);
      await p.close();
    }

    // Conflict recovery.
    {
      let currentStatus = 'verified';
      const detailFor = (id: string): MockReply => {
        const base = DEALER_BY_ID.get(id);
        if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
        return json({ data: detailDto({ ...base, status: currentStatus }) });
      };
      const { page: p } = await openDetail(context, 'uz', V_NAME, {
        viewport: { width: 1280, height: 800 },
        detailHandler: ({ path }) => detailFor(path.split('/')[3] ?? ''),
        mutationHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          const action = path.split('/')[4] ?? '';
          if (action === 'suspend' && currentStatus === 'verified') {
            currentStatus = 'suspended';
            return errorReply(409, 'CONFLICT');
          }
          return json({ data: { id, status: 'suspended' } }, 201);
        },
      });
      await p.getByRole('button', { name: T.uz.actionSuspend }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByLabel(T.uz.reasonLabel).fill('Tekshiruv');
      await dialog.getByRole('button', { name: T.uz.confirmSuspend }).click();
      await expect(p.getByText(T.uz.conflictTitle)).toBeVisible();
      await expect(p.getByRole('button', { name: T.uz.actionRestore })).toBeVisible();
      await capture(p, 'moderation-conflict-recovery-uz-1280x800');
      await p.close();
    }

    // Forbidden action stays in the dialog.
    {
      const { page: p } = await openDetail(context, 'uz', P_NAME, {
        viewport: { width: 1280, height: 800 },
        mutationHandler: () => errorReply(403, 'AUTH_FORBIDDEN'),
      });
      await p.getByRole('button', { name: T.uz.actionApprove }).click();
      const dialog = p.getByRole('dialog');
      await dialog.getByRole('button', { name: T.uz.confirmApprove }).click();
      await expect(dialog.getByText('Amalni bajarib bo‘lmadi')).toBeVisible();
      await capture(p, 'moderation-forbidden-uz-1280x800');
      await p.close();
    }

    // Detail rate limit in both locales.
    for (const locale of LOCALES) {
      const viewport = locale === 'uz' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport,
        detailHandler: () => errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '60' }),
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].rateLimitedTitle)).toBeVisible();
      if (locale === 'ru') await expectNoOverflow(p, 'detail rate limit ru 390');
      await capture(p, `moderation-rate-limit-detail-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }
  });
});

test.describe('ADMIN-08 system states visuals', () => {
  test('loading, 404, denied, network, timeout, recovery and focus', async ({ page }) => {
    test.setTimeout(300_000);
    const context = page.context();

    // Loading skeleton in both locales.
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
      if (locale === 'ru') await expectNoOverflow(p, 'loading ru 390');
      await capture(p, `system-detail-loading-${locale}-${viewport.width}x${viewport.height}`);
      await p.close();
    }

    // Generic 404. The ghost dealer is listed but its detail returns 404.
    for (const locale of LOCALES) {
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport: { width: 1280, height: 800 },
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: G_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].notFoundTitle).first()).toBeVisible();
      await capture(p, `system-detail-404-${locale}-1280x800`);
      await p.close();
    }

    // Access denied detail (moderate-only user, direct navigation).
    for (const locale of LOCALES) {
      const { page: p } = await openAdminPage(context, {
        locale,
        permissions: ['dealer:moderate'],
        returnTo: `/admin/companies/${V_ID}`,
        viewport: { width: 1280, height: 800 },
      });
      await expect(
        p
          .getByText(
            locale === 'uz'
              ? 'Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.'
              : 'Для этого раздела требуется право просмотра дилеров.',
          )
          .first(),
      ).toBeVisible();
      await capture(p, `system-detail-access-denied-${locale}-1280x800`);
      await p.close();
    }

    // Network error, timeout state and retry recovery.
    {
      let attempts = 0;
      const { page: p } = await openAdminPage(context, {
        locale: 'uz',
        viewport: { width: 1280, height: 800 },
        detailHandler: ({ path }) => {
          const id = path.split('/')[3] ?? '';
          attempts += 1;
          if (attempts === 1) return { abort: true };
          const base = DEALER_BY_ID.get(id);
          if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
          return json({ data: detailDto(base) });
        },
      });
      await waitListLoaded(p, 'uz');
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.getByText(T.uz.detailErrorTitle)).toBeVisible();
      await capture(p, 'system-detail-network-error-uz-1280x800');
      await p.getByRole('button', { name: 'Qayta urinish' }).click();
      await expect(p.getByRole('heading', { name: V_NAME, level: 1 })).toBeVisible();
      await capture(p, 'system-detail-retry-recovered-uz-1280x800');
      await p.close();
    }
    for (const locale of LOCALES) {
      const { page: p } = await openAdminPage(context, {
        locale,
        viewport: { width: 390, height: 844 },
        detailHandler: () => ({ abort: true }),
      });
      await waitListLoaded(p, locale);
      await p
        .locator('.admin-table-wrap, .admin-mobile-list')
        .getByRole('link', { name: V_NAME })
        .first()
        .click();
      await expect(p.getByText(T[locale].detailErrorTitle).first()).toBeVisible();
      if (locale === 'ru') {
        // The timeout UI is the same localized recovery screen as a network failure.
        await expectNoOverflow(p, 'timeout ru 390');
        await capture(p, 'system-detail-timeout-ru-390x844');
      } else {
        await capture(p, 'system-detail-network-error-uz-390x844');
      }
      await p.close();
    }

    // Keyboard focus and dialog focus behavior.
    {
      const { page: p } = await openDetail(context, 'uz', V_NAME, {
        viewport: { width: 1280, height: 800 },
      });
      // Move focus with the keyboard so the :focus-visible ring is rendered.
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
        return (
          active !== null &&
          dialogElement !== null &&
          dialogElement.contains(active)
        );
      });
      expect(focusInside, 'dialog keeps keyboard focus').toBe(true);
      await capture(p, 'system-dialog-focus-uz-1280x800');
      await p.keyboard.press('Escape');
      await expect(p.getByRole('dialog')).toHaveCount(0);
      await expect(p.getByRole('button', { name: T.uz.actionSuspend })).toBeFocused();
      await p.close();
    }
  });
});
