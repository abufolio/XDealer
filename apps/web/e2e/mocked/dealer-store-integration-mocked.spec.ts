import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_DEALER_B_ID,
  MOCK_DEALER_ID,
  MOCK_PRODUCT_ID,
  MOCK_STORE_ID,
  createSharedState,
  expectedNormalized,
  installSharedPage,
  offerCard,
  searchStoreProduct,
  sharedOffer,
  type SharedDealerStoreState,
} from '../support/dealer-store-fixture';
import { loginMocked } from '../support/mock-api';

/**
 * Dealer-to-Store cross-module browser tests (V3.2-R2 Workstream A).
 *
 * These use one shared stateful synthetic backend. It is mocked browser E2E,
 * not PostgreSQL-backed integration.
 */

async function openDealerOffers(page: Page, state: SharedDealerStoreState) {
  const api = await installSharedPage(page, state);
  await loginMocked(page);
  await page.getByRole('button', { name: /Dealer Co/ }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
  await page.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
  return api;
}

async function openDealerDetail(
  page: Page,
  state: SharedDealerStoreState,
) {
  const api = await openDealerOffers(page, state);
  await page.getByRole('button', { name: 'Taklifni tahrirlash' }).first().click();
  await expect(page.getByRole('heading', { name: 'Taklifni tahrirlash' })).toBeVisible();
  return api;
}

async function openStoreOffers(page: Page, state: SharedDealerStoreState) {
  const api = await installSharedPage(page, state);
  await loginMocked(page);
  await page.getByRole('button', { name: /Store Co/ }).click();
  await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
  await searchStoreProduct(page);
  return api;
}

async function refreshStoreSearch(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Qidiruvga qaytish' }).click();
  await page.waitForURL(/\/search/);
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
}

async function refreshStoreToOffers(page: Page): Promise<void> {
  await refreshStoreSearch(page);
  await page
    .locator('.search-product-card')
    .filter({ hasText: 'Coca-Cola 1.5 L' })
    .click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));
  await expect(page.locator('.offer-comparison-card').first()).toBeVisible();
}

test('A-01 dealer creates an offer and store discovers it from the shared state', async ({
  page,
}) => {
  const state = createSharedState({ offers: [] });
  await openDealerOffers(page, state);
  await expect(page.getByText('Takliflar yo‘q')).toBeVisible();
  await page.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
  await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new$`));
  await expect(page.getByRole('button', { name: /Coca-Cola 1.5 L/ })).toBeVisible();
  await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
  await page.getByRole('textbox', { name: 'Narx', exact: true }).fill('15000');
  await page.getByLabel('Minimal buyurtma miqdori').fill('3');
  await page.getByRole('button', { name: 'Taklif yaratish' }).click();
  await expect(page.getByRole('heading', { name: 'Taklifni tahrirlash' })).toBeVisible();
  const createdId = page.url().split('/').pop() ?? '';
  expect(state.offers).toHaveLength(1);
  expect(state.offers[0]?.id).toBe(createdId);

  await openStoreOffers(page, state);
  const card = offerCard(page, 'Dealer Co');
  await expect(card).toBeVisible();
  await expect(card.getByText('15 000,00 UZS')).toBeVisible();
  await expect(card.getByText(/dona/)).toBeVisible();
  await expect(card.locator('.offer-facts dd').first()).toHaveText('3');
  await expect(card.getByText('10 000')).toBeVisible();
});

test('A-02 dealer price update is reflected in store and the old price disappears', async ({
  page,
}) => {
  const state = createSharedState();
  const storePage = page;
  await openStoreOffers(storePage, state);
  const card = offerCard(storePage, 'Dealer Co');
  await expect(card.getByText('60 000,00 UZS')).toBeVisible();

  // Update through the Dealer UI in a second page of the same browser context.
  const dealerPage = await storePage.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByRole('textbox', { name: 'Narx', exact: true }).fill('72000');
  await dealerPage.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(dealerPage.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '72000.00',
  );
  expect(state.offers[0]?.price).toBe('72000.00');

  await refreshStoreToOffers(storePage);
  const updatedCard = offerCard(storePage, 'Dealer Co');
  await expect(updatedCard.getByText('72 000,00 UZS')).toBeVisible();
  await expect(updatedCard.getByText('60 000,00 UZS')).toHaveCount(0);
  await expect(updatedCard.getByText('8 000 UZS', { exact: true })).toBeVisible();
});

test('A-03 minimum-order update does not change normalized price', async ({ page }) => {
  const state = createSharedState();
  await openStoreOffers(page, state);
  const before = expectedNormalized({
    price: '60000.00',
    sellingUnit: 'box',
    packQuantity: 6,
  });
  await expect(offerCard(page, 'Dealer Co').locator('.offer-facts dd').first()).toHaveText(
    '2',
  );

  const dealerPage = await page.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByLabel('Minimal buyurtma miqdori').fill('5');
  await dealerPage.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(
    dealerPage.getByRole('textbox', { name: 'Minimal buyurtma miqdori' }),
  ).toHaveValue('5');

  await refreshStoreToOffers(page);
  const card = offerCard(page, 'Dealer Co');
  await expect(card.locator('.offer-facts dd').first()).toHaveText('5');
  await expect(card.getByText('6 666,67')).toBeVisible();
  expect(expectedNormalized(state.offers[0]!).amount).toBe(before.amount);
});

test('A-04 confirming a stale offer refreshes store freshness', async ({ page }) => {
  const state = createSharedState({
    offers: [
      sharedOffer({
        freshness: 'stale',
        lastConfirmedAt: '2026-12-01T10:00:00.000Z',
      }),
    ],
  });
  await openStoreOffers(page, state);
  await expect(page.getByText('Bu taklifning narxi eskirgan')).toBeVisible();

  const dealerPage = await page.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await dealerPage.getByRole('dialog').getByRole('button', { name: 'Taklifni tasdiqlash' }).click();
  await expect(dealerPage.getByText('Yangi', { exact: true })).toBeVisible();
  expect(state.offers[0]?.freshness).toBe('fresh');

  await refreshStoreToOffers(page);
  await expect(page.getByText('Bu taklifning narxi eskirgan')).toHaveCount(0);
  await expect(offerCard(page, 'Dealer Co').getByText('Yangi', { exact: true }).first()).toBeVisible();
});

test('A-05 archived offer leaves the eligible store results', async ({ page }) => {
  const state = createSharedState();
  await openStoreOffers(page, state);
  await expect(offerCard(page, 'Dealer Co')).toBeVisible();

  const dealerPage = await page.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await dealerPage.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(
    dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }),
  ).toBeDisabled();
  expect(state.offers[0]?.status).toBe('archived');

  await refreshStoreSearch(page);
  await expect(page.getByText('Mahsulot topilmadi')).toBeVisible();
  await expect(page.locator('.search-product-card')).toHaveCount(0);
});

test('A-06 multiple dealers compare independently and one update leaves the other unchanged', async ({
  page,
}) => {
  const state = createSharedState({
    offers: [
      sharedOffer({ id: '30000000-0000-4000-8000-000000000101', price: '60000.00' }),
      sharedOffer({
        id: '30000000-0000-4000-8000-000000000102',
        companyId: MOCK_DEALER_B_ID,
        price: '67500.00',
        packQuantity: 6,
        minOrderQty: 1,
      }),
    ],
  });
  await openStoreOffers(page, state);
  await expect(page.locator('.offer-comparison-card')).toHaveCount(2);
  const first = offerCard(page, 'Dealer Co');
  const second = offerCard(page, 'Second Dealer');
  await expect(first.getByText('60 000,00 UZS')).toBeVisible();
  await expect(second.getByText('67 500,00 UZS')).toBeVisible();
  await expect(first.getByText('6 666,67')).toBeVisible();
  await expect(second.getByText('7 500,00')).toBeVisible();

  // Update only the first dealer through its own page.
  const dealerPage = await page.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByRole('textbox', { name: 'Narx', exact: true }).fill('63000');
  await dealerPage.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
  await expect(dealerPage.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
    '63000.00',
  );

  await refreshStoreToOffers(page);
  await expect(offerCard(page, 'Dealer Co').getByText('63 000,00 UZS')).toBeVisible();
  await expect(offerCard(page, 'Second Dealer').getByText('67 500,00 UZS')).toBeVisible();
  expect(
    state.offers.find((offer) => offer.id === '30000000-0000-4000-8000-000000000102')
      ?.price,
  ).toBe('67500.00');
});

test('A-07 piece and box offers present pack quantity and normalized price consistently', async ({
  page,
}) => {
  const state = createSharedState({
    offers: [
      sharedOffer({
        id: '30000000-0000-4000-8000-000000000101',
        price: '15000.00',
        sellingUnit: 'piece',
        packQuantity: null,
        minOrderQty: 4,
      }),
      sharedOffer({
        id: '30000000-0000-4000-8000-000000000102',
        companyId: MOCK_DEALER_B_ID,
        price: '60000.00',
        sellingUnit: 'box',
        packQuantity: 6,
        minOrderQty: 1,
      }),
    ],
  });
  await openStoreOffers(page, state);
  const pieceCard = offerCard(page, 'Dealer Co');
  const boxCard = offerCard(page, 'Second Dealer');
  await expect(pieceCard.getByText(/dona/)).toBeVisible();
  await expect(pieceCard.getByText('10 000')).toBeVisible();
  await expect(boxCard.getByText(/quti · Qutidagi miqdor: 6/)).toBeVisible();
  await expect(boxCard.getByText('6 666,67')).toBeVisible();
  // Independent expected values: 15 000 / 1.5 L and 60 000 / (6 * 1.5 L).
  expect(expectedNormalized({ price: '15000.00', sellingUnit: 'piece', packQuantity: null }).amount).toBe(
    '10000.00',
  );
  expect(expectedNormalized({ price: '60000.00', sellingUnit: 'box', packQuantity: 6 }).amount).toBe(
    '6666.67',
  );
});

test('A-09 contact after archive is rejected without exposing a destination', async ({
  page,
}) => {
  const state = createSharedState();
  await openStoreOffers(page, state);
  await expect(offerCard(page, 'Dealer Co')).toBeVisible();

  const dealerPage = await page.context().newPage();
  await openDealerDetail(dealerPage, state);
  await dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await dealerPage.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
  await expect(
    dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }),
  ).toBeDisabled();

  await offerCard(page, 'Dealer Co').getByRole('button', { name: 'Telefon', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
  await expect(page.getByText('Takliflar topilmadi')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('+998900000002')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Qo‘ng‘iroq qilish' })).toHaveCount(0);
  expect(state.contacts).toHaveLength(0);
});

test('A-10 complete mocked cross-module journey in separate authenticated contexts', async ({
  browser,
  baseURL,
}) => {
  const state = createSharedState({ offers: [] });
  const effectiveBaseURL = baseURL ?? 'http://127.0.0.1:3000';
  const dealerContext = await browser.newContext({ baseURL: effectiveBaseURL });
  const storeContext = await browser.newContext({ baseURL: effectiveBaseURL });
  try {
    const dealerPage = await dealerContext.newPage();
    const storePage = await storeContext.newPage();
    await installSharedPage(dealerPage, state);
    await installSharedPage(storePage, state);

    // Dealer login and offer creation.
    await loginMocked(dealerPage);
    await dealerPage.getByRole('button', { name: /Dealer Co/ }).click();
    await dealerPage.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
    await dealerPage.getByRole('button', { name: 'Takliflarni boshqarish' }).click();
    await dealerPage.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
    await dealerPage.getByRole('button', { name: 'Yangi taklif yaratish' }).click();
    await dealerPage.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
    await dealerPage.getByRole('combobox', { name: 'Sotish birligi' }).selectOption('box');
    await dealerPage.getByLabel('Qutidagi miqdor').fill('6');
    await dealerPage.getByRole('textbox', { name: 'Narx', exact: true }).fill('60000');
    await dealerPage.getByLabel('Minimal buyurtma miqdori').fill('2');
    await dealerPage.getByRole('button', { name: 'Taklif yaratish' }).click();
    await expect(
      dealerPage.getByRole('heading', { name: 'Taklifni tahrirlash' }),
    ).toBeVisible();
    const offerId = dealerPage.url().split('/').pop() ?? '';

    // Store login in a separate context and discover the offer.
    await loginMocked(storePage);
    await storePage.getByRole('button', { name: /Store Co/ }).click();
    await storePage.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
    await searchStoreProduct(storePage);
    const card = offerCard(storePage, 'Dealer Co');
    await expect(card.getByText('60 000,00 UZS')).toBeVisible();
    await expect(card.getByText(/quti · Qutidagi miqdor: 6/)).toBeVisible();
    await expect(card.locator('.offer-facts dd').first()).toHaveText('2');

    // Dealer updates the price on the detail screen opened after creation.
    await expect(dealerPage.getByRole('heading', { name: 'Taklifni tahrirlash' })).toBeVisible();
    await dealerPage.getByRole('textbox', { name: 'Narx', exact: true }).fill('66000');
    await dealerPage.getByRole('button', { name: 'O‘zgarishlarni saqlash' }).click();
    await expect(dealerPage.getByRole('textbox', { name: 'Narx', exact: true })).toHaveValue(
      '66000.00',
    );

    // Store refresh shows the updated comparison.
    await refreshStoreToOffers(storePage);
    await expect(offerCard(storePage, 'Dealer Co').getByText('66 000,00 UZS')).toBeVisible();
    await expect(offerCard(storePage, 'Dealer Co').getByText('7 333,33')).toBeVisible();

    // Authorized contact succeeds.
    await offerCard(storePage, 'Dealer Co')
      .getByRole('button', { name: 'Telefon', exact: true })
      .click();
    await storePage.getByRole('dialog').getByRole('button', { name: 'Aloqani tasdiqlash' }).click();
    await expect(storePage.getByText('Aloqa ma’lumotlari tayyor')).toBeVisible();
    await expect(storePage.getByText('+998900000002')).toBeVisible();
    expect(state.contacts).toEqual([
      {
        companyId: MOCK_STORE_ID,
        offerId,
        channel: 'phone',
        destination: '+998900000002',
      },
    ]);

    // Dealer archives; store refresh no longer returns the offer.
    await dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }).click();
    await dealerPage.getByRole('dialog').getByRole('button', { name: 'Taklifni arxivlash' }).click();
    await expect(
      dealerPage.getByRole('button', { name: 'Taklifni arxivlash' }),
    ).toBeDisabled();
    await refreshStoreSearch(storePage);
    await expect(storePage.getByText('Mahsulot topilmadi')).toBeVisible();
    expect(state.offers.find((offer) => offer.id === offerId)?.status).toBe('archived');
  } finally {
    await dealerContext.close();
    await storeContext.close();
  }
});

