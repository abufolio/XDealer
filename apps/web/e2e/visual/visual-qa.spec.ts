import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import {
  MOCK_DEALER_ID,
  MOCK_PRODUCT_ID,
  MOCK_STORE_ID,
  contactInitiation,
  dealerOfferView,
  installMockApi,
  json,
  loginMocked,
  pageEnvelope,
  productOffersResponse,
  productView,
  searchProduct,
  storeCompany,
  dealerCompany,
} from '../support/mock-api';

const ARTIFACT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../e2e-artifacts/visual',
);

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;

const LOCALES = ['uz', 'ru'] as const;

const LABELS = {
  uz: {
    openSearch: 'Mahsulot qidirish',
    phone: 'Telefon',
    confirmContact: 'Aloqani tasdiqlash',
    successTitle: 'Aloqa ma’lumotlari tayyor',
    dealerList: 'Takliflarni boshqarish',
    newOffer: 'Yangi taklif yaratish',
    price: 'Narx',
    edit: 'Taklifni tahrirlash',
    archive: 'Taklifni arxivlash',
    logout: 'Chiqish',
  },
  ru: {
    openSearch: 'Поиск товаров',
    phone: 'Телефон',
    confirmContact: 'Подтвердить контакт',
    successTitle: 'Контактные данные готовы',
    dealerList: 'Управление предложениями',
    newOffer: 'Создать новое предложение',
    price: 'Цена',
    edit: 'Редактировать предложение',
    archive: 'Архивировать предложение',
    logout: 'Выйти',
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

async function assertPricesNotClipped(page: Page, label: string): Promise<void> {
  const clipped = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>('.offer-price-value, .product-price'),
    );
    return nodes
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          text: (node.textContent ?? '').trim(),
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          right: rect.right,
          viewport: window.innerWidth,
        };
      })
      .filter(
        (item) =>
          item.scrollWidth > item.clientWidth + 1 || item.right > item.viewport + 1,
      );
  });
  expect(clipped, `${label}: clipped price elements`).toEqual([]);
}

async function capture(
  page: Page,
  dir: string,
  name: string,
  fullPage = true,
): Promise<void> {
  await page.screenshot({
    path: path.join(dir, `${name}.png`),
    fullPage,
    animations: 'disabled',
  });
}

function setupHandlers() {
  return {
    'GET /companies/:id/search': () => json(pageEnvelope([searchProduct()])),
    'GET /companies/:id/products/:productId/offers': () =>
      json(productOffersResponse()),
    'POST /companies/:id/offers/:offerId/contact': () =>
      json({ data: contactInitiation() }, 201),
    'GET /companies/:id/offers': () => json(pageEnvelope([dealerOfferView()])),
    'GET /companies/:id/offers/:offerId': () => json({ data: dealerOfferView() }),
    'POST /companies/:id/offers/:offerId/archive': () =>
      json({ data: dealerOfferView({ status: 'archived' }) }),
    'GET /products': () => json(pageEnvelope([productView()])),
  };
}

for (const locale of LOCALES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`${locale} ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });

      test('captures all required screens and passes visual QA checks', async ({ page }) => {
        await page.addInitScript((selectedLocale) => {
          try {
            window.localStorage.setItem('xdealer.landing.locale', selectedLocale);
          } catch {
            // Ignore storage restrictions.
          }
        }, locale);
        const labels = LABELS[locale];
        const tracker = trackQuality(page);
        const dir = path.join(ARTIFACT_DIR, locale, `${viewport.width}x${viewport.height}`);
        mkdirSync(dir, { recursive: true });

        await installMockApi(page, {
          companies: [storeCompany(), dealerCompany()],
          handlers: setupHandlers(),
        });

        // 1. Login.
        await page.goto('/login');
        await expect(page.locator('html')).toHaveAttribute(
          'lang',
          locale === 'uz' ? 'uz-Latn' : 'ru',
        );
        await page.keyboard.press('Tab');
        const firstFocusedTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
        expect(['A', 'BUTTON', 'INPUT', 'SELECT']).toContain(firstFocusedTag);
        await assertNoHorizontalOverflow(page, 'login');
        await capture(page, dir, '01-login');

        // 2. Company selection.
        await loginMocked(page);
        await expect(page.getByRole('button', { name: /Store Co/ })).toBeVisible();
        await assertNoHorizontalOverflow(page, 'company-selection');
        await capture(page, dir, '02-company-selection');

        // 3. Store search.
        await page.getByRole('button', { name: /Store Co/ }).click();
        await page.waitForURL(new RegExp(`/store/${MOCK_STORE_ID}`));
        await page.getByRole('button', { name: labels.openSearch }).click();
        await page.waitForURL(/\/search/);
        await page.locator('input[type="search"]').fill('Coca-Cola');
        await page.locator('.search-form button[type="submit"]').click();
        await expect(
          page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page, 'store-search');
        await assertPricesNotClipped(page, 'store-search');
        await capture(page, dir, '03-store-search');

        // 4. Product comparison.
        await page.locator('.search-product-card').first().click();
        await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));
        await expect(page.locator('.offer-comparison-card')).toHaveCount(2);
        await assertNoHorizontalOverflow(page, 'product-comparison');
        await assertPricesNotClipped(page, 'product-comparison');
        await capture(page, dir, '04-product-comparison');

        // 5. Contact success, including dialog focus checks.
        await page
          .locator('.offer-comparison-card')
          .first()
          .getByRole('button', { name: labels.phone, exact: true })
          .click();
        const contactDialog = page.getByRole('dialog');
        await expect(contactDialog).toBeVisible();
        expect(
          await page.evaluate(
            () => document.activeElement?.closest('[role="dialog"]') !== null,
          ),
        ).toBe(true);
        for (let i = 0; i < 3; i += 1) {
          await page.keyboard.press('Tab');
          expect(
            await page.evaluate(
              () => document.activeElement?.closest('[role="dialog"]') !== null,
            ),
          ).toBe(true);
        }
        await contactDialog
          .getByRole('button', { name: labels.confirmContact })
          .click();
        await expect(page.getByText(labels.successTitle)).toBeVisible();
        await assertNoHorizontalOverflow(page, 'contact-success');
        await capture(page, dir, '05-contact-success');

        // Log out and log in again as the dealer (session is memory-only).
        await page.getByRole('button', { name: labels.logout }).click();
        await page.waitForURL(/\/login/);
        await loginMocked(page, '+998901234568');
        await expect(page.getByRole('button', { name: /Dealer Co/ })).toBeVisible();

        // 6. Dealer offer list.
        await page.getByRole('button', { name: /Dealer Co/ }).click();
        await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}`));
        await page.getByRole('button', { name: labels.dealerList }).click();
        await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
        await expect(page.getByText('Coca-Cola 1.5 L').first()).toBeVisible();
        await assertNoHorizontalOverflow(page, 'dealer-offer-list');
        await assertPricesNotClipped(page, 'dealer-offer-list');
        await capture(page, dir, '06-dealer-offer-list');

        // 7. Offer creation.
        await page.getByRole('button', { name: labels.newOffer }).click();
        await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/new`));
        await expect(page.getByRole('button', { name: /Coca-Cola 1.5 L/ })).toBeVisible();
        await page.getByRole('button', { name: /Coca-Cola 1.5 L/ }).click();
        await page
          .getByRole('textbox', { name: labels.price, exact: true })
          .fill('12500.00');
        await assertNoHorizontalOverflow(page, 'offer-creation');
        await capture(page, dir, '07-offer-creation');

        // 8. Offer detail.
        await page.getByRole('button', { name: labels.dealerList }).click();
        await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers$`));
        await page.getByRole('button', { name: labels.edit }).first().click();
        await page.waitForURL(new RegExp(`/dealer/${MOCK_DEALER_ID}/offers/[0-9a-f-]{36}`));
        await expect(
          page.getByRole('heading', { name: labels.edit }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page, 'offer-detail');
        await capture(page, dir, '08-offer-detail');

        // 9. Archive confirmation dialog, with keyboard focus checks.
        const archiveButton = page
          .getByRole('button', { name: labels.archive, exact: true })
          .first();
        await archiveButton.click();
        const archiveDialog = page.getByRole('dialog');
        await expect(archiveDialog).toBeVisible();
        expect(
          await page.evaluate(
            () => document.activeElement?.closest('[role="dialog"]') !== null,
          ),
        ).toBe(true);
        for (let i = 0; i < 3; i += 1) {
          await page.keyboard.press('Tab');
          expect(
            await page.evaluate(
              () => document.activeElement?.closest('[role="dialog"]') !== null,
            ),
          ).toBe(true);
        }
        await assertNoHorizontalOverflow(page, 'archive-confirmation');
        await capture(page, dir, '09-archive-confirmation', false);
        await page.keyboard.press('Escape');
        await expect(archiveDialog).toHaveCount(0);
        const focusReturned = await page.evaluate(
          () => (document.activeElement?.textContent ?? '').trim(),
        );
        expect(focusReturned).toContain(labels.archive);

        expect(tracker.consoleErrors, 'console errors').toEqual([]);
        expect(tracker.pageErrors, 'page errors').toEqual([]);
        expect(tracker.failedRequests, 'failed requests').toEqual([]);
        expect(tracker.errorResponses, 'HTTP error responses').toEqual([]);
      });
    });
  }
}
