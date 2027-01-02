import { expect, test, type Page } from '@playwright/test';

import {
  adminProfile,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  type MockApi,
  type MockRequestContext,
  type MockReply,
} from '../support/mock-api';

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

const STATUSES = ['verified', 'pending', 'rejected', 'suspended'] as const;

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

const DEALERS: DealerFixture[] = Array.from({ length: 45 }, (_, index) => {
  if (index === 0) {
    return dealer(index, { name: 'Alpha Dealer', status: 'verified' });
  }
  if (index === 1) {
    return dealer(index, { name: 'Beta Savdo', status: 'pending' });
  }
  if (index === 2) {
    return dealer(index, { name: 'Gamma Distribution', status: 'rejected' });
  }
  if (index === 3) {
    return dealer(index, { name: 'Delta Logistics', status: 'suspended' });
  }
  if (index === 4) {
    return dealer(index, {
      name: 'Epsilon Trading Company With A Very Long Name For Layout Testing',
      status: 'verified',
      logoUrl: 'https://example.test/broken-logo.png',
    });
  }
  if (index === 5) {
    return dealer(index, { name: 'Альфа Дистрибуция', status: 'pending' });
  }
  return dealer(index);
});

function listRequestQueries(api: MockApi): URLSearchParams[] {
  return api.requests
    .filter((request) => request.method === 'GET' && request.path.startsWith('/admin/companies'))
    .map((request) => new URL(request.path, 'http://localhost').searchParams);
}

function listRequestCount(api: MockApi): number {
  return listRequestQueries(api).length;
}

function dealerReply(url: URL, records: readonly DealerFixture[] = DEALERS): MockReply {
  const q = url.searchParams.get('q')?.toLowerCase();
  const status = url.searchParams.get('status');
  const page = Number(url.searchParams.get('page') ?? '1');
  const limit = Number(url.searchParams.get('limit') ?? '20');
  const sortBy = url.searchParams.get('sortBy') ?? 'createdAt';
  const sortOrder = url.searchParams.get('sortOrder') ?? 'desc';
  let items = records.filter((item) => item.type === 'dealer');
  if (q) {
    items = items.filter((item) => item.name.toLowerCase().includes(q));
  }
  if (status) {
    items = items.filter((item) => item.status === status);
  }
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

function dealerListHandler(records: readonly DealerFixture[] = DEALERS) {
  return ({ url }: MockRequestContext): MockReply => dealerReply(url, records);
}

async function openCompanies(
  page: Page,
  options: {
    readonly records?: readonly DealerFixture[];
    readonly permissions?: readonly string[];
    readonly handler?: (context: MockRequestContext) => MockReply | Promise<MockReply>;
    readonly extraHandlers?: Readonly<Record<string, (context: MockRequestContext) => MockReply | Promise<MockReply>>>;
  } = {},
): Promise<MockApi> {
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(options.permissions ?? ['dealer:read']) }),
      'GET /admin/companies': options.handler ?? dealerListHandler(options.records ?? DEALERS),
      ...(options.extraHandlers ?? {}),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  return api;
}

test('authorized dealer list navigation from admin home uses the list endpoint', async ({ page }) => {
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': dealerListHandler(),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Dilerlar' }).click();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  await expect(page.getByRole('heading', { name: 'Dilerlar', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dilerlar' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  await expect.poll(() => listRequestCount(api)).toBe(1);
  const query = listRequestQueries(api)[0]!;
  expect(query.get('page')).toBe('1');
  expect(query.get('limit')).toBe('20');
  expect(query.get('sortBy')).toBe('createdAt');
  expect(query.get('sortOrder')).toBe('desc');
  expect(query.get('q')).toBeNull();
  expect(query.get('status')).toBeNull();
  expect(api.requests.some((r) => r.method === 'GET' && r.path === '/auth/me')).toBe(true);
});

test('search and clear with the keyboard resets pagination and query parameters', async ({
  page,
}) => {
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('page')).toBe('2');

  const search = page.getByPlaceholder('Diler qidirish');
  await search.click();
  await search.pressSequentially('Dealer');
  // Wait for the 350ms debounce to dispatch the search request.
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('q')).toBe('Dealer');
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');

  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('page')).toBe('2');

  // Clear with keyboard selection + Backspace.
  await search.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('');
  await expect
    .poll(() => {
      const query = listRequestQueries(api).at(-1);
      return query?.get('q') === null ? query?.get('page') : 'pending';
    })
    .toBe('1');
  const finalQuery = listRequestQueries(api).at(-1)!;
  expect(finalQuery.get('q')).toBeNull();
  expect(finalQuery.get('page')).toBe('1');
});

test('explicit clear button removes the search and resets to page 1', async ({ page }) => {
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  const search = page.getByPlaceholder('Diler qidirish');
  await search.fill('Dealer');
  await search.press('Enter');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('q')).toBe('Dealer');
  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('page')).toBe('2');

  await page.getByRole('button', { name: 'Qidiruvni tozalash' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('q')).toBeNull();
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');
  await expect(search).toHaveValue('');
});

test('status filter narrows results and reset restores defaults', async ({ page }) => {
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  await page.locator('#admin-status-filter').selectOption('pending');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('status')).toBe('pending');
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');
  // Pending rows exist in the fixture and verified-only label is not shown for them.
  await expect(page.getByText('Beta Savdo').first()).toBeVisible();

  await page.getByRole('button', { name: 'Filtrlarni tozalash' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('status')).toBeNull();
  const query = listRequestQueries(api).at(-1)!;
  expect(query.get('page')).toBe('1');
  expect(query.get('limit')).toBe('20');
  expect(query.get('sortBy')).toBe('createdAt');
  expect(query.get('sortOrder')).toBe('desc');
});

test('desktop table sorts in both directions with server-side parameters', async ({ page }) => {
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();

  // createdAt is the active default sort (desc); clicking toggles to asc.
  const created = page.getByRole('button', { name: /Yaratilgan/ });
  await created.click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('asc');
  expect(listRequestQueries(api).at(-1)?.get('sortBy')).toBe('createdAt');
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');

  const company = page.getByRole('button', { name: /Diler kompaniyasi/ });
  await company.click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('sortBy')).toBe('name');
  expect(listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('asc');
  await expect(page.getByText('Alpha Dealer').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Diler kompaniyasi/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );

  await company.click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('desc');
  expect(listRequestQueries(api).at(-1)?.get('sortBy')).toBe('name');
  await expect(page.getByRole('columnheader', { name: /Diler kompaniyasi/ })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
});

test('pagination and page-size changes send correct parameters', async ({ page }) => {
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sahifalash' })).toBeVisible();

  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('page')).toBe('2');
  expect(listRequestQueries(api).at(-1)?.get('limit')).toBe('20');
  await expect(page.getByText('21–40 / 45 ta diler')).toBeVisible();

  await page.locator('#admin-page-size').selectOption('50');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('limit')).toBe('50');
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');
  await expect(page.getByText('1–45 / 45 ta diler')).toBeVisible();
  // One page remains, so previous/next navigation is hidden but the summary stays.
  await expect(page.getByRole('navigation', { name: 'Sahifalash' })).toHaveCount(0);
});

test('mobile sorting is available and uses the same server-side contract', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await openCompanies(page);
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  await expect(page.locator('.admin-table-wrap')).toBeHidden();
  // Compact filters are behind an accessible disclosure on mobile.
  const filtersToggle = page.getByRole('button', { name: 'Filtrlash va saralash' });
  await expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#admin-mobile-sort-field')).toBeHidden();
  await filtersToggle.click();
  await expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
  const sortField = page.locator('#admin-mobile-sort-field');
  await expect(sortField).toBeVisible();

  await sortField.selectOption('name');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('sortBy')).toBe('name');
  expect(listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('asc');
  expect(listRequestQueries(api).at(-1)?.get('page')).toBe('1');
  await expect(page.locator('.admin-mobile-list').getByText('Alpha Dealer')).toBeVisible();

  await page.getByRole('button', { name: 'O‘sish tartibida' }).click();
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('desc');
  const query = listRequestQueries(api).at(-1)!;
  expect(query.get('sortBy')).toBe('name');
  expect(query.get('sortOrder')).toBe('desc');
  await expect(page.getByRole('button', { name: 'Kamayish tartibida' })).toBeVisible();

  // Changing the sort keeps the active status filter.
  await page.locator('#admin-status-filter').selectOption('verified');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('status')).toBe('verified');
  expect(listRequestQueries(api).at(-1)?.get('sortBy')).toBe('name');
  expect(listRequestQueries(api).at(-1)?.get('sortOrder')).toBe('desc');
});

test('empty results and non-matching searches show localized states', async ({ page }) => {
  const api = await openCompanies(page, { records: [] });
  await expect(page.getByText('Hozircha dilerlar mavjud emas.')).toBeVisible();
  expect(listRequestCount(api)).toBe(1);

  const search = page.getByPlaceholder('Diler qidirish');
  await search.fill('zzz');
  await search.press('Enter');
  await expect(page.getByText('Qidiruv bo‘yicha diler topilmadi.')).toBeVisible();
  expect(listRequestQueries(api).at(-1)?.get('q')).toBe('zzz');
});

test('network failure shows a retry state and recovers after retry', async ({ page }) => {
  let calls = 0;
  const api = await openCompanies(page, {
    handler: ({ url }) => {
      calls += 1;
      if (calls === 1) {
        return { abort: true };
      }
      return dealerReply(url);
    },
  });
  await expect(page.getByText('Dilerlar ro‘yxatini yuklab bo‘lmadi')).toBeVisible();
  await expect(page.getByText('Server bilan aloqa o‘rnatilmadi. Internet ulanishini tekshiring.')).toBeVisible();
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  expect(listRequestCount(api)).toBe(2);
});

test('persistent 403 reaches a stable denied state without repeated requests', async ({ page }) => {
  let meCalls = 0;
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => {
        meCalls += 1;
        return json({ data: adminProfile(['dealer:read']) });
      },
      'GET /admin/companies': () => errorReply(403, 'FORBIDDEN'),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await expect(page.getByText('Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.')).toBeVisible();
  await expect.poll(() => listRequestCount(api)).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(400);
  const listCount = listRequestCount(api);
  const meCount = meCalls;
  expect(listCount).toBeLessThanOrEqual(2);
  expect(meCount).toBeLessThanOrEqual(2);
  await page.waitForTimeout(400);
  expect(listRequestCount(api)).toBe(listCount);
  expect(meCalls).toBe(meCount);
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('moderate-only user is denied the dealer list without any list request', async ({ page }) => {
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:moderate']) }),
      'GET /admin/companies': dealerListHandler(),
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await expect(page.getByText('Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dilerlar', level: 1 })).toBeVisible();
  await expect(page.getByText('Sizda faqat moderatsiya ruxsati bor')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(listRequestCount(api)).toBe(0);
  expect(api.requests.filter((r) => r.method === 'GET' && r.path === '/auth/me')).toHaveLength(1);
});

test('rate limiting shows Retry-After countdown before retry is permitted', async ({ page }) => {
  let calls = 0;
  const api = await installMockApi(page, {
    handlers: {
      'GET /auth/me': () => json({ data: adminProfile(['dealer:read']) }),
      'GET /admin/companies': ({ url }) => {
        calls += 1;
        if (calls === 1) {
          return errorReply(429, 'RATE_LIMITED', 'Too many requests.', { 'Retry-After': '1' });
        }
        return dealerReply(url);
      },
    },
  });
  await loginMocked(page, '+998901234567', { returnTo: '/admin/companies' });
  await expect(page.getByText('Juda ko‘p so‘rov yuborildi')).toBeVisible();
  const retry = page.getByRole('button', { name: 'Qayta urinish' });
  await expect(retry).toBeDisabled();
  expect(listRequestCount(api)).toBe(1);
  await expect(retry).toBeEnabled({ timeout: 4000 });
  await retry.click();
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  expect(listRequestCount(api)).toBe(2);
});

test('delayed responses do not overwrite newer search results', async ({ page }) => {
  let releaseSlow: ((reply: MockReply) => void) | undefined;
  const api = await openCompanies(page, {
    handler: ({ url }) => {
      const q = url.searchParams.get('q');
      if (q === 'Slow') {
        return new Promise<MockReply>((resolve) => {
          releaseSlow = resolve;
        });
      }
      if (q === 'Fast') {
        return json({
          data: [DEALERS[0]!],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      return dealerReply(url);
    },
  });
  await expect(page.getByText('1–20 / 45 ta diler')).toBeVisible();
  const search = page.getByPlaceholder('Diler qidirish');
  await search.fill('Slow');
  await search.press('Enter');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('q')).toBe('Slow');
  await search.fill('Fast');
  await search.press('Enter');
  await expect.poll(() => listRequestQueries(api).at(-1)?.get('q')).toBe('Fast');
  await expect(page.getByText('Alpha Dealer').first()).toBeVisible();
  await expect(page.getByText('1–1 / 1 ta diler')).toBeVisible();

  releaseSlow?.(
    json({
      data: [DEALERS[1]!],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }),
  );
  await page.waitForTimeout(150);
  await expect(page.getByText('Beta Savdo')).toHaveCount(0);
  await expect(page.getByText('Alpha Dealer').first()).toBeVisible();
});
