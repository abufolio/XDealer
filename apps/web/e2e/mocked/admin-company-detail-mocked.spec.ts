import { expect, test, type Page } from '@playwright/test';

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

const A_ID = '10000000-0000-4000-8000-000000000002';
const B_ID = '10000000-0000-4000-8000-000000000003';
const C_ID = '10000000-0000-4000-8000-000000000004';
const D_ID = '10000000-0000-4000-8000-000000000005';
const A_NAME = 'Alpha Dealer';
const B_NAME = 'Beta Savdo';
const C_NAME = 'Gamma Distribution';
const D_NAME = 'Delta Logistics';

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

const DEFAULT_DEALERS: DealerFixture[] = [
  dealer(A_ID, A_NAME, 'pending'),
  dealer(B_ID, B_NAME, 'verified'),
  dealer(C_ID, C_NAME, 'rejected'),
  dealer(D_ID, D_NAME, 'suspended'),
];

function detailOf(item: DealerFixture): Record<string, unknown> {
  return {
    ...item,
    maskedPhone: '+**********33',
    maskedStir: '*******01',
  };
}

interface AdminMockOptions {
  readonly dealers?: readonly DealerFixture[];
  readonly permissions?: readonly string[];
  readonly detailDelayMs?: Readonly<Record<string, number>>;
  readonly detailHandler?: MockHandler;
  readonly listHandler?: MockHandler;
  readonly mutationHandler?: MockHandler;
}

interface AdminMockState {
  readonly api: MockApi;
  readonly statuses: Map<string, string>;
  readonly dealers: readonly DealerFixture[];
}

const ACTION_RESULT: Record<string, string> = {
  approve: 'verified',
  reject: 'rejected',
  suspend: 'suspended',
  restore: 'verified',
  reconsider: 'pending',
};

async function setupAdminMock(
  page: Page,
  options: AdminMockOptions = {},
): Promise<AdminMockState> {
  const dealers = options.dealers ?? DEFAULT_DEALERS;
  const statuses = new Map(dealers.map((item) => [item.id, item.status]));
  const byId = new Map(dealers.map((item) => [item.id, item]));

  const listReply = (url: URL): MockReply => {
    const q = url.searchParams.get('q')?.toLowerCase();
    const status = url.searchParams.get('status');
    const pageNumber = Number(url.searchParams.get('page') ?? '1');
    const limit = Number(url.searchParams.get('limit') ?? '20');
    const sortBy = url.searchParams.get('sortBy') ?? 'createdAt';
    const sortOrder = url.searchParams.get('sortOrder') ?? 'desc';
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
    items = [...items].sort((left, right) => {
      const a = String((left as unknown as Record<string, unknown>)[sortBy] ?? '');
      const b = String((right as unknown as Record<string, unknown>)[sortBy] ?? '');
      const cmp = a.localeCompare(b);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    const total = items.length;
    const start = (pageNumber - 1) * limit;
    return json(
      pageEnvelope(items.slice(start, start + limit), {
        page: pageNumber,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      }),
    );
  };

  const detailDefault: MockHandler = async ({ path }) => {
    const id = path.split('/')[3] ?? '';
    const delay = options.detailDelayMs?.[id];
    if (delay !== undefined && delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    const found = byId.get(id);
    if (found === undefined) {
      return errorReply(404, 'RESOURCE_NOT_FOUND');
    }
    return json({
      data: detailOf({ ...found, status: statuses.get(id) ?? found.status }),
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
      'GET /admin/companies':
        options.listHandler ?? (({ url }) => listReply(url)),
      'GET /admin/companies/:id': options.detailHandler ?? detailDefault,
      'POST /admin/companies/:id/:action': options.mutationHandler ?? mutationDefault,
    },
  });
  return { api, statuses, dealers };
}

function listRequests(api: MockApi) {
  return api.requests.filter(
    (request) => request.method === 'GET' && /^\/admin\/companies(\?|$)/.test(request.path),
  );
}

function listQuery(api: MockApi, index = -1): URLSearchParams {
  const requests = listRequests(api);
  const target = index < 0 ? requests.at(index) : requests[index];
  if (target === undefined) {
    throw new Error('No list request recorded.');
  }
  return new URL(target.path, 'http://localhost').searchParams;
}

function detailGets(api: MockApi, id: string) {
  return api.requests.filter(
    (request) =>
      request.method === 'GET' &&
      request.path.split('?')[0] === `/admin/companies/${id}`,
  );
}

function mutationRequests(api: MockApi) {
  return api.requests.filter(
    (request) =>
      request.method === 'POST' &&
      request.path.startsWith('/admin/companies/'),
  );
}

function authMeCount(api: MockApi) {
  return api.requests.filter(
    (request) => request.method === 'GET' && request.path === '/auth/me',
  ).length;
}

function trackUnexpectedErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Failed to load resource|net::ERR_FAILED|401|403|409|429|503/i.test(text)) return;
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

async function openList(
  page: Page,
  options: AdminMockOptions & { readonly returnTo?: string } = {},
): Promise<AdminMockState> {
  const state = await setupAdminMock(page, options);
  await loginMocked(page, '+998901234567', {
    returnTo: options.returnTo ?? '/admin/companies',
  });
  return state;
}

async function openDealerFromList(page: Page, name: string): Promise<void> {
  await page
    .locator('.admin-mobile-list, .admin-table-wrap')
    .getByRole('link', { name })
    .first()
    .click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test('admin home to dealer list to dealer detail and return restores list query and page', async ({
  page,
}) => {
  const errors = trackUnexpectedErrors(page);
  const many = Array.from({ length: 25 }, (_, index) =>
    dealer(
      `10000000-0000-4000-8000-0000000002${String(index + 1).padStart(2, '0')}`,
      `Dealer ${index + 1}`,
      'pending',
    ),
  );
  const state = await setupAdminMock(page, { dealers: many });
  await loginMocked(page, '+998901234567', { returnTo: '/admin' });
  await expect(page.getByRole('heading', { name: 'Boshqaruv paneli', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Dilerlar' }).click();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  await expect(page.getByText('1–20 / 25 ta diler')).toBeVisible();

  const search = page.getByPlaceholder('Diler qidirish');
  await search.fill('Dealer');
  await search.press('Enter');
  await expect.poll(() => listQuery(state.api).get('q')).toBe('Dealer');
  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect.poll(() => listQuery(state.api).get('page')).toBe('2');
  await expect(page.getByText('21–25 / 25 ta diler')).toBeVisible();

  await page
    .locator('.admin-table-wrap')
    .getByRole('link', { name: 'Dealer 21' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/companies/${many[20]!.id}$`));
  await expect(page.getByRole('heading', { name: 'Dealer 21', level: 1 })).toBeVisible();
  const breadcrumb = page.getByRole('navigation', { name: 'Navigatsiya yo‘li' });
  await expect(breadcrumb.getByRole('link', { name: 'Dilerlar' })).toHaveAttribute(
    'href',
    '/admin/companies',
  );
  await expect(breadcrumb.getByText('Dealer 21')).toBeVisible();
  expect(detailGets(state.api, many[20]!.id)).toHaveLength(1);

  await page.getByRole('link', { name: 'Dilerlar ro‘yxatiga qaytish' }).click();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  await expect(page.getByText('21–25 / 25 ta diler')).toBeVisible();
  await expect(search).toHaveValue('Dealer');
  await expect.poll(() => listQuery(state.api).get('q')).toBe('Dealer');
  expect(listQuery(state.api).get('page')).toBe('2');
  expect(listQuery(state.api).get('limit')).toBe('20');

  // Browser Back/Forward keep the in-memory session and list query.
  await page
    .locator('.admin-table-wrap')
    .getByRole('link', { name: 'Dealer 21' })
    .click();
  await expect(page.getByRole('heading', { name: 'Dealer 21', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  await expect(page.getByText('21–25 / 25 ta diler')).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Dealer 21', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('approve dealer from detail sends minimal request and refreshes canonical state', async ({
  page,
}) => {
  const state = await openList(page);
  await openDealerFromList(page, A_NAME);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Tasdiqlash' })).toBeVisible();
  await expect(dialog.getByText(/Diler tasdiqlanadi/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Ha, tasdiqlash' }).click();

  await expect(page.getByText('Diler tasdiqlandi.')).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Tasdiqlangan',
  );
  await expect(page.getByRole('button', { name: 'Faoliyatini to‘xtatish' })).toBeVisible();
  await expect.poll(() => detailGets(state.api, A_ID)).toHaveLength(2);
  const posts = mutationRequests(state.api);
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toBe(`/admin/companies/${A_ID}/approve`);
  expect(posts[0]!.body).toBeNull();
});

test('reject dealer validates the reason and sends a trimmed body', async ({ page }) => {
  const state = await openList(page);
  await openDealerFromList(page, A_NAME);
  await page.getByRole('button', { name: 'Rad etish' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Rad etish' }).click();
  await expect(dialog.getByText('Sababni kiriting.')).toBeVisible();
  expect(mutationRequests(state.api)).toHaveLength(0);

  await dialog.getByLabel(/Sabab/).fill('   ');
  await dialog.getByRole('button', { name: 'Rad etish' }).click();
  await expect(dialog.getByText('Sababni kiriting.')).toBeVisible();
  expect(mutationRequests(state.api)).toHaveLength(0);

  await dialog.getByLabel(/Sabab/).fill('  Incomplete documents  ');
  await dialog.getByRole('button', { name: 'Rad etish' }).click();
  await expect(page.getByText('Diler rad etildi.')).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Rad etilgan',
  );
  const post = mutationRequests(state.api)[0]!;
  expect(post.path).toBe(`/admin/companies/${A_ID}/reject`);
  expect(post.body).toBe(JSON.stringify({ reason: 'Incomplete documents' }));
});

test('suspend dealer requires a reason and shows destructive confirmation', async ({ page }) => {
  const state = await openList(page);
  await openDealerFromList(page, B_NAME);
  await page.getByRole('button', { name: 'Faoliyatini to‘xtatish' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/takliflari foydalanuvchilarga ko‘rinmaydi/)).toBeVisible();
  await dialog.getByLabel(/Sabab/).fill('Compliance review');
  await dialog.getByRole('button', { name: 'Faoliyatni to‘xtatish' }).click();

  await expect(page.getByText('Diler faoliyati to‘xtatildi.')).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'To‘xtatilgan',
  );
  await expect(page.getByRole('button', { name: 'Faoliyatini tiklash' })).toBeVisible();
  const post = mutationRequests(state.api)[0]!;
  expect(post.path).toBe(`/admin/companies/${B_ID}/suspend`);
  expect(post.body).toBe(JSON.stringify({ reason: 'Compliance review' }));
});

test('restore dealer uses the restore endpoint and returns to verified', async ({ page }) => {
  const state = await openList(page);
  await openDealerFromList(page, D_NAME);
  await page.getByRole('button', { name: 'Faoliyatini tiklash' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Faoliyatni tiklash' }).click();
  await expect(page.getByText('Diler faoliyati tiklandi.')).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Tasdiqlangan',
  );
  const post = mutationRequests(state.api)[0]!;
  expect(post.path).toBe(`/admin/companies/${D_ID}/restore`);
  expect(post.body).toBeNull();
});

test('reconsider dealer returns a rejected dealer to pending', async ({ page }) => {
  const state = await openList(page);
  await openDealerFromList(page, C_NAME);
  await page.getByRole('button', { name: 'Qayta ko‘rib chiqish' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Qayta ko‘rib chiqish' }).click();
  await expect(page.getByText('Diler qayta ko‘rib chiqishga yuborildi.')).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Kutilmoqda',
  );
  await expect(page.getByRole('button', { name: 'Tasdiqlash' })).toBeVisible();
  const post = mutationRequests(state.api)[0]!;
  expect(post.path).toBe(`/admin/companies/${C_ID}/reconsider`);
  expect(post.body).toBeNull();
});

test('read-only user views detail without moderation actions or requests', async ({ page }) => {
  const state = await openList(page, { permissions: ['dealer:read'] });
  await openDealerFromList(page, A_NAME);
  await expect(page.getByText(/Sizda faqat ko‘rish imkoni bor/)).toBeVisible();
  await expect(page.locator('button[data-action]')).toHaveCount(0);
  expect(mutationRequests(state.api)).toHaveLength(0);
  expect(detailGets(state.api, A_ID)).toHaveLength(1);
});

test('moderate-only user gets denied detail UX with zero dealer requests', async ({ page }) => {
  const state = await setupAdminMock(page, { permissions: ['dealer:moderate'] });
  await loginMocked(page, '+998901234567', {
    returnTo: `/admin/companies/${A_ID}`,
  });
  await expect(
    page.getByText('Bu bo‘lim uchun dilerlarni ko‘rish ruxsati kerak.'),
  ).toBeVisible();
  await page.waitForTimeout(250);
  expect(listRequests(state.api)).toHaveLength(0);
  expect(detailGets(state.api, A_ID)).toHaveLength(0);
  expect(mutationRequests(state.api)).toHaveLength(0);
  expect(authMeCount(state.api)).toBe(1);
});

test('forbidden moderation operation stays in the dialog without a refresh loop', async ({
  page,
}) => {
  const state = await openList(page, {
    mutationHandler: () => errorReply(403, 'AUTH_FORBIDDEN'),
  });
  await openDealerFromList(page, A_NAME);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Ha, tasdiqlash' }).click();
  await expect(dialog.getByText('Amalni bajarib bo‘lmadi')).toBeVisible();
  await expect(dialog.getByText('Bu amalni bajarish huquqingiz yo‘q.')).toBeVisible();
  await page.waitForTimeout(300);
  expect(mutationRequests(state.api)).toHaveLength(1);
  expect(authMeCount(state.api)).toBe(1);
  await dialog.getByRole('button', { name: 'Bekor qilish' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('conflict refetches canonical state and requires a fresh confirmation', async ({ page }) => {
  let currentStatus = 'verified';
  const state = await openList(page, {
    detailHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      const base = DEFAULT_DEALERS.find((item) => item.id === id);
      if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
      return json({ data: detailOf({ ...base, status: currentStatus }) });
    },
    mutationHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      const action = path.split('/')[4] ?? '';
      if (action === 'suspend' && currentStatus === 'verified') {
        // Another moderator already suspended this dealer.
        currentStatus = 'suspended';
        return errorReply(409, 'CONFLICT');
      }
      if (action === 'restore') {
        currentStatus = 'verified';
        return json({ data: { id, status: 'verified' } }, 201);
      }
      return errorReply(409, 'CONFLICT');
    },
  });
  await openDealerFromList(page, B_NAME);
  await page.getByRole('button', { name: 'Faoliyatini to‘xtatish' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Sabab/).fill('Compliance review');
  await dialog.getByRole('button', { name: 'Faoliyatni to‘xtatish' }).click();

  await expect(page.getByText('Diler holati o‘zgargan')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => detailGets(state.api, B_ID)).toHaveLength(2);
  await expect(page.getByRole('button', { name: 'Faoliyatini tiklash' })).toBeVisible();
  expect(mutationRequests(state.api)).toHaveLength(1);
  await expect(page.getByText('To‘xtatilgan').first()).toBeVisible();

  // A fresh deliberate confirmation is required for the newly valid action.
  await page.getByRole('button', { name: 'Faoliyatini tiklash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Faoliyatni tiklash' }).click();
  await expect(page.getByText('Diler faoliyati tiklandi.')).toBeVisible();
  expect(mutationRequests(state.api)).toHaveLength(2);
});

test('detail 429 respects Retry-After and recovers on deliberate retry', async ({ page }) => {
  let attempts = 0;
  const state = await openList(page, {
    detailHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      attempts += 1;
      if (attempts === 1) {
        return errorReply(429, 'RATE_LIMITED', 'Too many requests.', {
          'Retry-After': '1',
        });
      }
      const base = DEFAULT_DEALERS.find((item) => item.id === id);
      if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
      return json({ data: detailOf(base) });
    },
  });
  await page
    .locator('.admin-mobile-list, .admin-table-wrap')
    .getByRole('link', { name: A_NAME })
    .first()
    .click();
  await expect(page.getByText('Juda ko‘p so‘rov yuborildi')).toBeVisible();
  const retry = page.getByRole('button', { name: 'Qayta urinish' });
  await expect(retry).toBeDisabled();
  expect(detailGets(state.api, A_ID)).toHaveLength(1);
  await page.waitForTimeout(500);
  expect(detailGets(state.api, A_ID)).toHaveLength(1);
  await expect(retry).toBeEnabled({ timeout: 5000 });
  await retry.click();
  await expect(page.getByRole('heading', { name: A_NAME, level: 1 })).toBeVisible();
  expect(detailGets(state.api, A_ID)).toHaveLength(2);
});

test('detail network failure recovers on retry', async ({ page }) => {
  let attempts = 0;
  const state = await openList(page, {
    detailHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      attempts += 1;
      if (attempts === 1) return { abort: true };
      const base = DEFAULT_DEALERS.find((item) => item.id === id);
      if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
      return json({ data: detailOf(base) });
    },
  });
  await page
    .locator('.admin-mobile-list, .admin-table-wrap')
    .getByRole('link', { name: A_NAME })
    .first()
    .click();
  await expect(page.getByText('Diler ma’lumotlarini yuklab bo‘lmadi')).toBeVisible();
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByRole('heading', { name: A_NAME, level: 1 })).toBeVisible();
  expect(detailGets(state.api, A_ID)).toHaveLength(2);
});

test('mobile moderation flow works at 390px without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await openList(page);
  await page.locator('.admin-mobile-list').getByRole('link', { name: A_NAME }).click();
  await expect(page.getByRole('heading', { name: A_NAME, level: 1 })).toBeVisible();
  await expectNoOverflow(page, 'detail 390');

  await page.getByRole('button', { name: 'Rad etish' }).click();
  const dialog = page.getByRole('dialog');
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(box!.y + box!.height).toBeLessThanOrEqual(845);
  await dialog.getByLabel(/Sabab/).fill('Mobile reason');
  await dialog.getByRole('button', { name: 'Rad etish' }).click();
  await expect(page.getByText('Diler rad etildi.')).toBeVisible();
  await expectNoOverflow(page, 'detail after moderation 390');
  const post = mutationRequests(state.api)[0]!;
  expect(post.path).toBe(`/admin/companies/${A_ID}/reject`);
  expect(post.body).toBe(JSON.stringify({ reason: 'Mobile reason' }));
});

test('rapid navigation ignores a slow dealer A detail response after opening dealer B', async ({
  page,
}) => {
  const state = await openList(page, {
    detailDelayMs: { [A_ID]: 500 },
  });
  await page
    .locator('.admin-mobile-list, .admin-table-wrap')
    .getByRole('link', { name: A_NAME })
    .first()
    .click();
  await expect.poll(() => detailGets(state.api, A_ID)).toHaveLength(1);
  // The loading state keeps the return action available.
  await page.getByRole('link', { name: 'Dilerlar ro‘yxatiga qaytish' }).click();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  await page
    .locator('.admin-mobile-list, .admin-table-wrap')
    .getByRole('link', { name: B_NAME })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: B_NAME, level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByRole('heading', { name: B_NAME, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: A_NAME, level: 1 })).toHaveCount(0);
});

test('unauthenticated direct detail navigation redirects without dealer requests', async ({
  page,
}) => {
  const state = await setupAdminMock(page);
  await page.goto(`/admin/companies/${A_ID}`);
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.waitForTimeout(250);
  expect(listRequests(state.api)).toHaveLength(0);
  expect(detailGets(state.api, A_ID)).toHaveLength(0);
  expect(mutationRequests(state.api)).toHaveLength(0);
});

test('successful moderation with failed canonical refresh blocks stale actions until retry', async ({
  page,
}) => {
  let currentStatus = 'pending';
  let detailCount = 0;
  let failNextRefetch = true;
  const state = await openList(page, {
    detailHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      if (id === A_ID) {
        detailCount += 1;
        if (detailCount > 1 && failNextRefetch) {
          failNextRefetch = false;
          return errorReply(503, 'SERVICE_UNAVAILABLE');
        }
      }
      const base = DEFAULT_DEALERS.find((item) => item.id === id);
      if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
      return json({
        data: detailOf({
          ...base,
          status: id === A_ID ? currentStatus : base.status,
        }),
      });
    },
    mutationHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      const action = path.split('/')[4] ?? '';
      if (action === 'approve') {
        currentStatus = 'verified';
        return json({ data: { id, status: 'verified' } }, 201);
      }
      return errorReply(404, 'RESOURCE_NOT_FOUND');
    },
  });
  await openDealerFromList(page, A_NAME);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ha, tasdiqlash' }).click();

  await expect(page.getByText('Diler tasdiqlandi.')).toBeVisible();
  await expect(
    page.getByText('Amal bajarildi, lekin ma’lumotlar yangilanmadi'),
  ).toBeVisible();
  await expect(page.getByText(/Joriy holat eskirgan bo‘lishi mumkin/).first()).toBeVisible();
  await expect(page.locator('button[data-action]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tasdiqlash' })).toHaveCount(0);
  expect(mutationRequests(state.api)).toHaveLength(1);
  expect(detailGets(state.api, A_ID)).toHaveLength(2);

  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByRole('button', { name: 'Faoliyatini to‘xtatish' })).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'Tasdiqlangan',
  );
  await expect(page.getByText(/Joriy holat eskirgan bo‘lishi mumkin/)).toHaveCount(0);
  expect(mutationRequests(state.api)).toHaveLength(1);
  expect(detailGets(state.api, A_ID)).toHaveLength(3);
});

test('conflict with failed canonical refresh stays blocked until retry and fresh confirmation', async ({
  page,
}) => {
  let currentStatus = 'verified';
  let detailCount = 0;
  let failNextRefetch = true;
  const state = await openList(page, {
    detailHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      if (id === B_ID) {
        detailCount += 1;
        if (detailCount > 1 && failNextRefetch) {
          failNextRefetch = false;
          return errorReply(503, 'SERVICE_UNAVAILABLE');
        }
      }
      const base = DEFAULT_DEALERS.find((item) => item.id === id);
      if (base === undefined) return errorReply(404, 'RESOURCE_NOT_FOUND');
      return json({
        data: detailOf({ ...base, status: id === B_ID ? currentStatus : base.status }),
      });
    },
    mutationHandler: ({ path }) => {
      const id = path.split('/')[3] ?? '';
      const action = path.split('/')[4] ?? '';
      if (action === 'suspend') {
        currentStatus = 'suspended';
        return errorReply(409, 'CONFLICT');
      }
      if (action === 'restore') {
        currentStatus = 'verified';
        return json({ data: { id, status: 'verified' } }, 201);
      }
      return errorReply(409, 'CONFLICT');
    },
  });
  await openDealerFromList(page, B_NAME);
  await page.getByRole('button', { name: 'Faoliyatini to‘xtatish' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Sabab/).fill('Compliance review');
  await dialog.getByRole('button', { name: 'Faoliyatni to‘xtatish' }).click();

  await expect(page.getByText('Diler holati yangilanmadi')).toBeVisible();
  await expect(page.getByText(/Joriy holat eskirgan bo‘lishi mumkin/).first()).toBeVisible();
  await expect(page.locator('button[data-action]')).toHaveCount(0);
  expect(mutationRequests(state.api)).toHaveLength(1);
  expect(detailGets(state.api, B_ID)).toHaveLength(2);

  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  const restore = page.getByRole('button', { name: 'Faoliyatini tiklash' });
  await expect(restore).toBeVisible();
  await expect(page.locator('.admin-detail-header .admin-status-badge')).toHaveText(
    'To‘xtatilgan',
  );
  await expect(page.getByText('Diler holati o‘zgargan')).toBeVisible();
  await expect(page.getByText(/Joriy holat eskirgan bo‘lishi mumkin/)).toHaveCount(0);

  await restore.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Faoliyatni tiklash' }).click();
  await expect(page.getByText('Diler faoliyati tiklandi.')).toBeVisible();
  expect(mutationRequests(state.api)).toHaveLength(2);
  expect(mutationRequests(state.api)[1]!.path).toBe(`/admin/companies/${B_ID}/restore`);
});

test('unknown mutation outcome blocks moderation until a canonical refresh succeeds', async ({
  page,
}) => {
  const state = await openList(page, {
    mutationHandler: () => ({ abort: true }),
  });
  await openDealerFromList(page, A_NAME);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ha, tasdiqlash' }).click();

  await expect(page.getByText('Amal natijasi noaniq')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tasdiqlash' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Rad etish' })).toBeDisabled();
  expect(mutationRequests(state.api)).toHaveLength(1);

  await page.getByRole('button', { name: 'Holatni yangilash' }).click();
  await expect(page.getByText('Amal natijasi noaniq')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tasdiqlash' })).toBeEnabled();
  expect(mutationRequests(state.api)).toHaveLength(1);
  expect(detailGets(state.api, A_ID)).toHaveLength(2);
});

test('every moderation dialog identifies the target company', async ({ page }) => {
  const state = await openList(page);
  const cases: readonly {
    readonly dealerName: string;
    readonly action: string;
  }[] = [
    { dealerName: A_NAME, action: 'Tasdiqlash' },
    { dealerName: A_NAME, action: 'Rad etish' },
    { dealerName: B_NAME, action: 'Faoliyatini to‘xtatish' },
    { dealerName: D_NAME, action: 'Faoliyatini tiklash' },
    { dealerName: C_NAME, action: 'Qayta ko‘rib chiqish' },
  ];
  for (const testCase of cases) {
    if (page.url().endsWith('/admin/companies')) {
      await openDealerFromList(page, testCase.dealerName);
    } else {
      await page.getByRole('link', { name: 'Dilerlar ro‘yxatiga qaytish' }).first().click();
      await openDealerFromList(page, testCase.dealerName);
    }
    await page.getByRole('button', { name: testCase.action }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Diler', { exact: true })).toBeVisible();
    await expect(dialog.getByText(testCase.dealerName)).toBeVisible();
    await dialog.getByRole('button', { name: 'Bekor qilish' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(mutationRequests(state.api)).toHaveLength(0);
});

test('long company name stays readable inside a 320px moderation dialog', async ({ page }) => {
  const longName =
    'Epsilon Trading Company With A Very Long Name For Layout Testing And Wrapping';
  const longId = '10000000-0000-4000-8000-000000000009';
  await page.setViewportSize({ width: 320, height: 568 });
  const state = await openList(page, { dealers: [dealer(longId, longName, 'pending')] });
  await page
    .locator('.admin-mobile-list')
    .getByRole('link', { name: longName })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: longName, level: 1 })).toBeVisible();
  await expectNoOverflow(page, 'long name detail 320');
  await page.getByRole('button', { name: 'Rad etish' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(longName)).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(321);
  await expectNoOverflow(page, 'long name dialog 320');
  await dialog.getByRole('button', { name: 'Bekor qilish' }).click();
  expect(mutationRequests(state.api)).toHaveLength(0);
});

test('desktop detail keeps moderation controls within the first 1280x800 viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await openDealerFromList(page, B_NAME);
  const header = await page.locator('.admin-detail-header').boundingBox();
  expect(header).not.toBeNull();
  expect(header!.height).toBeLessThanOrEqual(130);
  const actions = await page.locator('.admin-moderation-actions').boundingBox();
  expect(actions).not.toBeNull();
  expect(actions!.y + actions!.height).toBeLessThanOrEqual(800);
  await expect(page.getByRole('button', { name: 'Faoliyatini to‘xtatish' })).toBeVisible();
});
