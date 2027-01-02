import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_DEALER_B_ID,
  MOCK_DEALER_ID,
  MOCK_OFFER_A_ID,
  MOCK_OFFER_B_ID,
  dealerCompany,
  dealerOfferView,
  errorReply,
  installMockApi,
  json,
  loginMocked,
  type MockApi,
  type MockHandler,
} from '../support/mock-api';

/**
 * Dealer lifecycle regression gaps (V3.2-R2 Workstream B).
 */

async function openDetail(
  page: Page,
  options: {
    readonly handlers?: Readonly<Record<string, MockHandler>>;
    readonly companies?: readonly unknown[];
    readonly offers?: readonly unknown[];
  } = {},
): Promise<MockApi> {
  const api = await installMockApi(page, {
    ...(options.companies === undefined ? {} : { companies: options.companies }),
    ...(options.handlers === undefined ? {} : { handlers: options.handlers }),
  });
  if (options.offers !== undefined) {
    api.setOffers(options.offers);
  }
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));
  return api;
}

function patches(api: MockApi) {
  return api.requests.filter((request) => request.method === 'PATCH');
}

function posts(api: MockApi, suffix: string) {
  return api.requests.filter(
    (request) => request.method === 'POST' && request.path.split('?')[0]?.endsWith(suffix),
  );
}

test('B-01 invalid update input is rejected locally and backend 400 keeps the form usable', async ({
  page,
}) => {
  let patchCalls = 0;
  const api = await openDetail(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ request }) => {
        patchCalls += 1;
        if (patchCalls === 1) {
          return errorReply(400, 'VALIDATION_FAILED', 'Request validation failed.');
        }
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return json({ data: dealerOfferView(body) });
      },
    },
  });

  const price = page.getByRole('textbox', { name: 'Narx', exact: true });
  await price.fill('0');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByText('Kiritilgan ma’lumotlarda xatolar bor.')).toBeVisible();
  expect(patches(api)).toHaveLength(0);

  await price.fill('abc');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByText('Kiritilgan ma’lumotlarda xatolar bor.')).toBeVisible();
  expect(patches(api)).toHaveLength(0);

  await price.fill('9999');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByText('Kiritilgan ma’lumotlar tekshiruvdan o‘tmadi.')).toBeVisible();
  await expect(price).toHaveValue('9999');
  await expect(page.getByRole('button', { name: 'O‘zgarishlarni saqlash' })).toBeEnabled();
  expect(patches(api)).toHaveLength(1);
});

test('B-02 update conflict shows conflict feedback and allows a deliberate retry', async ({
  page,
}) => {
  let attempt = 0;
  const api = await openDetail(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ request }) => {
        attempt += 1;
        if (attempt === 1) {
          return errorReply(409, 'CONFLICT');
        }
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return json({ data: dealerOfferView(body) });
      },
    },
  });

  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('13100');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(
    page.getByText('Bu amal mavjud ma’lumot bilan ziddiyatga keldi.'),
  ).toBeVisible();
  expect(patches(api)).toHaveLength(1);

  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue('13100');
  await expect(
    page.getByText('Bu amal mavjud ma’lumot bilan ziddiyatga keldi.'),
  ).toHaveCount(0);
  expect(patches(api)).toHaveLength(2);
});

test('B-03 update network failure is uncertain, not retried automatically, and recovers on retry', async ({
  page,
}) => {
  let attempt = 0;
  const api = await openDetail(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ request }) => {
        attempt += 1;
        if (attempt === 1) {
          return { abort: true };
        }
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return json({ data: dealerOfferView(body) });
      },
    },
  });

  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('14100');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(
    page.getByText('Server bilan aloqa o‘rnatilmadi. Internet ulanishini tekshiring.'),
  ).toBeVisible();
  await expect(
    page.getByText('Aloqa natijasi tasdiqlanmadi. Qayta urinish ikkinchi aloqa hodisasini yaratishi mumkin.'),
  ).toBeVisible();
  expect(patches(api)).toHaveLength(1);
  await page.waitForTimeout(400);
  expect(patches(api)).toHaveLength(1);

  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue('14100');
  expect(patches(api)).toHaveLength(2);
});

test('B-04 archive failures are never displayed as successful archival', async ({ page }) => {
  type ArchiveMode = '503' | '403' | '404' | '409' | 'abort';
  let mode: ArchiveMode = '503';
  const api = await openDetail(page, {
    handlers: {
      'POST /companies/:id/offers/:offerId/archive': () => {
        if (mode === '503') return errorReply(503, 'SERVICE_UNAVAILABLE');
        if (mode === '403') return errorReply(403, 'AUTH_FORBIDDEN');
        if (mode === '404') return errorReply(404, 'RESOURCE_NOT_FOUND');
        if (mode === '409') return errorReply(409, 'CONFLICT');
        return { abort: true };
      },
    },
  });
  const archiveButton = page.getByRole('button', { name: 'Taklifni arxivlash' });

  const cases: ReadonlyArray<{ mode: ArchiveMode; message: string }> = [
    { mode: '503', message: 'Xizmat vaqtincha mavjud emas. Keyinroq qayta urinib ko‘ring.' },
    { mode: '403', message: 'Bu amalni bajarish huquqingiz yo‘q.' },
    { mode: '404', message: 'So‘ralgan ma’lumot topilmadi.' },
    { mode: '409', message: 'Bu amal mavjud ma’lumot bilan ziddiyatga keldi.' },
    {
      mode: 'abort',
      message: 'Server bilan aloqa o‘rnatilmadi. Internet ulanishini tekshiring.',
    },
  ];

  for (const testCase of cases) {
    mode = testCase.mode;
    await archiveButton.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Taklifni arxivlash' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(testCase.message)).toBeVisible();
    await expect(archiveButton).toBeEnabled();
    await expect(
      page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }),
    ).toBeEnabled();
  }
  expect(posts(api, '/archive')).toHaveLength(cases.length);
});

test('B-05 failed confirmation does not fabricate freshness and can be retried', async ({
  page,
}) => {
  let confirmAttempt = 0;
  const stale = dealerOfferView({
    freshness: 'stale',
    lastConfirmedAt: '2026-12-01T10:00:00.000Z',
  });
  const api = await openDetail(page, {
    handlers: {
      'GET /companies/:id/offers/:offerId': () => json({ data: stale }),
      'POST /companies/:id/offers/:offerId/confirm': () => {
        confirmAttempt += 1;
        if (confirmAttempt === 1) {
          return errorReply(503, 'SERVICE_UNAVAILABLE');
        }
        return json(
          {
            data: dealerOfferView({
              freshness: 'fresh',
              lastConfirmedAt: '2026-12-24T10:00:00.000Z',
            }),
          },
          201,
        );
      },
    },
  });

  await expect(page.getByText('Eskirgan', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await expect(
    page.getByText('Xizmat vaqtincha mavjud emas. Keyinroq qayta urinib ko‘ring.'),
  ).toBeVisible();
  await expect(page.getByText('Eskirgan', { exact: true })).toBeVisible();
  expect(page.url()).not.toContain('2026-12-24');
  expect(posts(api, '/confirm')).toHaveLength(1);

  await page.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await expect(page.getByText('Yangi', { exact: true })).toBeVisible();
  await expect(page.getByText(/2026/)).toBeVisible();
  expect(posts(api, '/confirm')).toHaveLength(2);
});

test('B-06 duplicate mutation prevention sends one update and one archive request', async ({
  page,
}) => {
  const api = await openDetail(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ request }) => {
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return { status: 200, body: { data: dealerOfferView(body) }, delayMs: 500 };
      },
      'POST /companies/:id/offers/:offerId/archive': () => ({
        status: 201,
        body: { data: dealerOfferView({ status: 'archived' }) },
        delayMs: 500,
      }),
    },
  });

  const save = page.getByRole('button', { name: 'O‘zgarishlarni saqlash' });
  await save.click();
  await save.click({ force: true }).catch(() => undefined);
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '12500.00',
  );
  await page.waitForTimeout(700);
  expect(patches(api)).toHaveLength(1);

  await page.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(page.getByRole('button', { name: 'Taklifni arxivlash' })).toBeDisabled();
  expect(posts(api, '/archive')).toHaveLength(1);
});

test('B-07 numerical input boundaries follow the existing DTO and form rules', async ({
  page,
}) => {
  const api = await openDetail(page, {
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ request }) => {
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return json({ data: dealerOfferView(body) });
      },
    },
  });
  const price = page.getByRole('textbox', { name: 'Narx', exact: true });
  const minOrder = page.getByLabel('Minimal buyurtma miqdori');
  const pack = page.getByLabel('Qutidagi miqdor');
  const save = page.getByRole('button', { name: 'O‘zgarishlarni saqlash' });

  const invalidCases: ReadonlyArray<{
    readonly price: string;
    readonly minOrder: string;
    readonly pack?: string;
  }> = [
    { price: '  ', minOrder: '2' },
    { price: '1234567890123', minOrder: '2' },
    { price: '12500.123', minOrder: '2' },
    { price: '12500', minOrder: '0' },
    { price: '12500', minOrder: '2.5' },
    { price: '12500', minOrder: '-3' },
    { price: '12500', minOrder: '  ' },
    { price: '12500', minOrder: '2', pack: '1.5' },
  ];
  for (const testCase of invalidCases) {
    await price.fill(testCase.price);
    await minOrder.fill(testCase.minOrder);
    if (testCase.pack !== undefined) {
      await pack.fill(testCase.pack);
    } else {
      await pack.fill('6');
    }
    await save.click();
    await expect(page.getByText('Kiritilgan ma’lumotlarda xatolar bor.')).toBeVisible();
  }
  expect(patches(api)).toHaveLength(0);

  await price.fill('12500.50');
  await minOrder.fill('7');
  await pack.fill('6');
  await save.click();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '12500.50',
  );
  expect(patches(api)).toHaveLength(1);
  const payload = JSON.parse(patches(api)[0]?.body ?? '{}') as Record<string, unknown>;
  expect(payload['price']).toBe('12500.50');
  expect(payload['minOrderQty']).toBe(7);
  expect(payload['packQuantity']).toBe(6);
});

test('B-08 dealer company isolation uses the active company id and keeps offers separate', async ({
  page,
}) => {
  const offerA = dealerOfferView({ id: MOCK_OFFER_A_ID, companyId: MOCK_DEALER_ID });
  const offerB = dealerOfferView({
    id: MOCK_OFFER_B_ID,
    companyId: MOCK_DEALER_B_ID,
    price: '9900.00',
    sellingUnit: 'piece',
    packQuantity: null,
  });
  const api = await installMockApi(page, {
    companies: [
      dealerCompany({ id: MOCK_DEALER_ID, name: 'Dealer A' }),
      dealerCompany({
        id: MOCK_DEALER_B_ID,
        name: 'Dealer B',
        primaryUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      }),
    ],
    handlers: {
      'PATCH /companies/:id/offers/:offerId': ({ path, request }) => {
        const companyId = path.split('/')[2];
        const offerId = path.split('/')[4];
        const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
        return json({
          data: dealerOfferView({
            id: offerId,
            companyId,
            price: body['price'],
            sellingUnit: body['sellingUnit'] ?? 'piece',
            packQuantity: (body['packQuantity'] as number | null) ?? null,
            minOrderQty: body['minOrderQty'] ?? 2,
          }),
        });
      },
    },
  });
  api.setOffers([offerA, offerB]);
  await loginMocked(page);

  await page.getByRole('button', { name: /Dealer A/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/${MOCK_OFFER_A_ID}$`));
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '12500.00',
  );

  await page.goBack();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await page.goBack();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}$`));
  await page.goBack();
  await page.waitForURL(/\/select-company$/);

  await page.getByRole('button', { name: /Dealer B/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_B_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_B_ID}/offers$`));
  await expect(page.getByText(/12\s?500/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_B_ID}/offers/${MOCK_OFFER_B_ID}$`));
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '9900.00',
  );

  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('10500');
  await page.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(page.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '10500',
  );
  const updateRequests = patches(api);
  expect(updateRequests).toHaveLength(1);
  expect(updateRequests[0]?.path.split('?')[0]).toBe(
    `/companies/${MOCK_DEALER_B_ID}/offers/${MOCK_OFFER_B_ID}`,
  );
  expect(api.requests.some((request) => request.path.includes(MOCK_DEALER_ID) && request.method === 'PATCH')).toBe(false);
});

test('B-10 dealer lifecycle works in Russian with localized validation and dialogs', async ({
  page,
}) => {
  const api = await installMockApi(page);
  await loginMocked(page);
  await page.getByRole('button', { name: 'RU' }).click();
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Управление предложениями' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  await expect(
    page.getByRole('heading', { name: 'Управление предложениями' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Редактировать предложение' }).first().click();

  await expect(
    page.getByRole('heading', { name: 'Редактировать предложение' }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Цена', exact: true }).fill('0');
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByText('В введённых данных есть ошибки.')).toBeVisible();

  await page.getByRole('textbox', { name: 'Цена', exact: true }).fill('13500');
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('textbox', { name: 'Цена', exact: true })).toHaveValue(
    '13500',
  );

  await page.getByRole('button', { name: 'Подтвердить предложение' }).click();
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Подтвердить предложение' }).click();
  await expect(confirmDialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Архивировать предложение' }).click();
  const archiveDialog = page.getByRole('dialog');
  await expect(archiveDialog.getByText('Архивное предложение не показывается магазинам.')).toBeVisible();
  await archiveDialog.getByRole('button', { name: 'Архивировать предложение' }).click();
  await expect(page.getByRole('button', { name: 'Архивировать предложение' })).toBeDisabled();
  expect(
    api.requests.filter((request) => request.method === 'PATCH'),
  ).toHaveLength(1);
});
