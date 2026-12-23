import { expect, test, type Page } from '@playwright/test';

import { createBaseFixture, sql } from '../support/db';
import {
  apiRequest,
  errorCode,
  escapeRegExp,
  login,
} from '../support/integration';

interface TrackedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
}

interface TrackedResponse {
  readonly url: string;
  readonly method: string;
  readonly status: number;
}

function trackApiTraffic(page: Page): {
  requests: TrackedRequest[];
  responses: TrackedResponse[];
} {
  const requests: TrackedRequest[] = [];
  const responses: TrackedResponse[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/')) {
      requests.push({
        url: request.url(),
        method: request.method(),
        headers: request.headers(),
      });
    }
  });
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/')) {
      responses.push({
        url: response.url(),
        method: response.request().method(),
        status: response.status(),
      });
    }
  });
  return { requests, responses };
}

function expectNoCompanyHeader(requests: readonly TrackedRequest[]): void {
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request.headers['x-company-id']).toBeUndefined();
  }
}

test('store user cannot manage dealer offers, 403 keeps the selected company, and no X-Company-Id is sent', async ({ page }) => {
  const fixture = createBaseFixture();
  const traffic = trackApiTraffic(page);
  try {
    const session = await login(page, fixture.storeUser.phone, {
      returnTo: `/dealer/${fixture.dealerCompanyId}/offers`,
    });

    await expect(page.getByText('Ruxsat yetarli emas')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/dealer/${fixture.dealerCompanyId}/offers`);
    const denied = traffic.responses.find(
      (response) =>
        response.method === 'GET' &&
        response.url.includes(`/companies/${fixture.dealerCompanyId}/offers`) &&
        !response.url.includes(`/offers/`),
    );
    expect(denied?.status).toBe(403);

    const direct = await apiRequest(`/companies/${fixture.dealerCompanyId}/offers`, {
      accessToken: session.accessToken,
    });
    expect(direct.status).toBe(403);
    expect(errorCode(direct.body)).toBe('AUTH_FORBIDDEN');
    expectNoCompanyHeader(traffic.requests);
  } finally {
    await fixture.cleanup();
  }
});

test('dealer user cannot use store search', async ({ page }) => {
  const fixture = createBaseFixture();
  const traffic = trackApiTraffic(page);
  try {
    const session = await login(page, fixture.dealerUser.phone, {
      returnTo: `/store/${fixture.storeCompanyId}/search`,
    });

    await expect(
      page.getByText('Kompaniyaga kirish yoki qidiruv ruxsati mavjud emas'),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/store/${fixture.storeCompanyId}/search`);
    const denied = traffic.responses.find(
      (response) =>
        response.method === 'GET' &&
        response.url.includes(`/companies/${fixture.storeCompanyId}/search`),
    );
    expect(denied?.status).toBe(403);

    const direct = await apiRequest(`/companies/${fixture.storeCompanyId}/search`, {
      accessToken: session.accessToken,
    });
    expect(direct.status).toBe(403);
    expect(errorCode(direct.body)).toBe('AUTH_FORBIDDEN');
    expectNoCompanyHeader(traffic.requests);
  } finally {
    await fixture.cleanup();
  }
});

test('cross-company offer access is denied while the own company remains allowed', async ({ page }) => {
  const fixture = createBaseFixture();
  const traffic = trackApiTraffic(page);
  try {
    const otherOwner = fixture.createUser('Other Owner');
    const otherCompany = fixture.createDealerCompany({
      ownerUserId: otherOwner.id,
      name: `Other Dealer ${fixture.suffix}`,
      withOffer: true,
    });

    const session = await login(page, fixture.dealerUser.phone, {
      returnTo: `/dealer/${otherCompany.companyId}/offers`,
    });

    await expect(page.getByText('Ruxsat yetarli emas')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/dealer/${otherCompany.companyId}/offers`);
    const denied = traffic.responses.find(
      (response) =>
        response.method === 'GET' &&
        response.url.includes(`/companies/${otherCompany.companyId}/offers`) &&
        !response.url.includes(`/offers/`),
    );
    expect(denied?.status).toBe(403);

    const cross = await apiRequest(`/companies/${otherCompany.companyId}/offers`, {
      accessToken: session.accessToken,
    });
    expect(cross.status).toBe(403);
    expect(errorCode(cross.body)).toBe('AUTH_FORBIDDEN');

    const own = await apiRequest(`/companies/${fixture.dealerCompanyId}/offers`, {
      accessToken: session.accessToken,
    });
    expect(own.status).toBe(200);
    expectNoCompanyHeader(traffic.requests);
  } finally {
    await fixture.cleanup();
  }
});

test('missing permission returns 403 and a removed membership is denied immediately', async ({ page }) => {
  const fixture = createBaseFixture();
  const traffic = trackApiTraffic(page);
  try {
    const noPermissionRoleId = fixture.createNoPermissionRole();
    const noPermissionUser = fixture.createUser('No Permission User');
    const noPermissionCompany = fixture.createDealerCompany({
      ownerUserId: fixture.dealerUser.id,
      name: `No Permission Dealer ${fixture.suffix}`,
      memberUserId: noPermissionUser.id,
      memberRoleId: noPermissionRoleId,
      membershipStatus: 'active',
      withOffer: true,
    });

    const noPermissionSession = await login(page, noPermissionUser.phone, {
      returnTo: `/dealer/${noPermissionCompany.companyId}/offers`,
    });
    await expect(page.getByText('Ruxsat yetarli emas')).toBeVisible();
    const noPermissionDirect = await apiRequest(
      `/companies/${noPermissionCompany.companyId}/offers`,
      { accessToken: noPermissionSession.accessToken },
    );
    expect(noPermissionDirect.status).toBe(403);
    expect(errorCode(noPermissionDirect.body)).toBe('AUTH_FORBIDDEN');

    await page.getByRole('button', { name: 'Chiqish' }).click();
    await page.waitForURL(/\/login/);

    const memberUser = fixture.createUser('Active Member User');
    const memberCompany = fixture.createDealerCompany({
      ownerUserId: fixture.dealerUser.id,
      name: `Active Member Dealer ${fixture.suffix}`,
      memberUserId: memberUser.id,
      membershipStatus: 'active',
      withOffer: true,
    });

    const memberSession = await login(page, memberUser.phone, {
      returnTo: `/dealer/${memberCompany.companyId}/offers`,
    });
    await expect(page.getByRole('heading', { name: 'Takliflarni boshqarish' })).toBeVisible();
    const beforeRemoval = await apiRequest(`/companies/${memberCompany.companyId}/offers`, {
      accessToken: memberSession.accessToken,
    });
    expect(beforeRemoval.status).toBe(200);

    fixture.setMembershipStatus(memberCompany.companyId, memberUser.id, 'removed');
    const afterRemoval = await apiRequest(`/companies/${memberCompany.companyId}/offers`, {
      accessToken: memberSession.accessToken,
    });
    expect(afterRemoval.status).toBe(403);
    expect(errorCode(afterRemoval.body)).toBe('AUTH_FORBIDDEN');

    const deniedResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().includes(`/companies/${memberCompany.companyId}/offers`) &&
        response.status() === 403,
    );
    await page.getByLabel('Holat').selectOption('active');
    await deniedResponse;
    await expect(page.getByText('Ruxsat yetarli emas')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/dealer/${memberCompany.companyId}/offers`);
    expectNoCompanyHeader(traffic.requests);
  } finally {
    await fixture.cleanup();
  }
});

test('logout during a refresh cannot restore the old session', async ({ page }) => {
  const fixture = createBaseFixture();
  try {
    await login(page, fixture.dealerUser.phone);
    await page.waitForURL(/\/select-company/);

    let resolveRefreshGate: () => void = () => {};
    const refreshGate = new Promise<void>((resolve) => {
      resolveRefreshGate = resolve;
    });

    await page.route(`**/api/v1/companies/${fixture.dealerCompanyId}`, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 401,
          headers: {
            'content-type': 'application/json',
            'access-control-allow-origin': '*',
          },
          body: JSON.stringify({
            error: {
              code: 'AUTH_INVALID_TOKEN',
              message: 'Authentication is required.',
            },
          }),
        });
      } else {
        await route.continue();
      }
    });
    await page.route('**/api/v1/auth/refresh', async (route) => {
      await refreshGate;
      await route.continue();
    });

    const refreshRequested = page.waitForRequest(
      (request) => request.url().includes('/auth/refresh') && request.method() === 'POST',
    );
    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(fixture.dealerCompanyName)) })
      .click();
    await refreshRequested;

    await page.getByRole('button', { name: 'Chiqish' }).click();
    resolveRefreshGate();

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByLabel('Telefon raqami')).toBeVisible();
    await page.waitForTimeout(1200);
    expect(new URL(page.url()).pathname).toBe('/login');
    await expect(page.getByLabel('Telefon raqami')).toBeVisible();

    const activeSessions = Number(
      sql(
        `SELECT count(*) FROM user_sessions WHERE user_id = '${fixture.dealerUser.id}' AND revoked_at IS NULL`,
      ),
    );
    expect(activeSessions).toBe(0);
  } finally {
    await fixture.cleanup();
  }
});
