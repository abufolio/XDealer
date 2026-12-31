'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingIndicator,
  Pagination,
  Select,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import type { PaginationMeta } from '../../lib/api/contracts';
import { getCompany, type Company } from '../../lib/api/companies';
import { createOffer, type CreateOfferInput } from '../../lib/api/dealer-offers';
import { listProducts, type ProductView } from '../../lib/api/products';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';

export interface DealerOfferCreateScreenProps {
  readonly companyId: string;
  readonly client?: ApiClient | undefined;
}

const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/;

function validatePrice(value: string): string | null {
  const trimmed = value.trim();
  if (!PRICE_PATTERN.test(trimmed)) return 'invalidPrice';
  const parts = trimmed.split('.');
  const integerPart = parts[0] ?? '';
  if (integerPart.length === 0 || integerPart.length > 12) return 'invalidPrice';
  if (trimmed === '0' || trimmed === '0.0' || trimmed === '0.00') return 'invalidPrice';
  // Compare as strings to avoid Number.
  if (/^0+(\.0+)?$/.test(trimmed)) return 'invalidPrice';
  return null;
}

function validatePositiveInt(value: string): boolean {
  return /^\d+$/.test(value.trim()) && Number(value.trim()) > 0 && !/^0+$/.test(value.trim());
}

export function DealerOfferCreateScreen({ companyId, client }: DealerOfferCreateScreenProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession(`/dealer/${encodeURIComponent(companyId)}/offers/new`);

  const [company, setCompany] = useState<Company | null>(null);
  const [loadingCompany, setLoadingCompany] = useState(true);

  // Product picker state.
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<readonly ProductView[]>([]);
  const [productMeta, setProductMeta] = useState<PaginationMeta | null>(null);
  const [productLoading, setProductLoading] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<ProductView | null>(null);
  const [productPage, setProductPage] = useState(1);

  // Form state.
  const [price, setPrice] = useState('');
  const [sellingUnit, setSellingUnit] = useState<'piece' | 'box'>('piece');
  const [packQuantity, setPackQuantity] = useState('');
  const [minOrderQty, setMinOrderQty] = useState('1');
  const [availabilityStatus, setAvailabilityStatus] = useState<'in_stock' | 'out_of_stock'>('in_stock');
  const [priceValidUntil, setPriceValidUntil] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const viewGenerationRef = useRef(0);
  const searchRequestRef = useRef<{ id: number; controller: AbortController } | null>(null);
  const searchRequestIdRef = useRef(0);

  const hasSession = session.accessToken !== null;

  // Clear the form before switching to another company. In-flight mutation
  // responses from the previous view or after unmount are ignored by
  // generation. Cleanup also runs on unmount and Strict Mode re-mount.
  useEffect(() => {
    viewGenerationRef.current += 1;
    setSelectedProduct(null);
    setPrice('');
    setSellingUnit('piece');
    setPackQuantity('');
    setMinOrderQty('1');
    setAvailabilityStatus('in_stock');
    setPriceValidUntil('');
    setFieldErrors({});
    setFormError(null);
    setSubmitting(false);
    return () => {
      viewGenerationRef.current += 1;
    };
  }, [companyId]);

  useEffect(() => {
    if (!hasSession) return;
    const controller = new AbortController();
    setLoadingCompany(true);
    void getCompany(companyId, { ...(client !== undefined ? { client } : {}), signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCompany(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompany(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCompany(false);
      });
    return () => controller.abort();
  }, [client, companyId, hasSession]);

  const searchProducts = useCallback(
    async (page: number) => {
      if (!hasSession) return;
      searchRequestRef.current?.controller.abort();
      const requestId = searchRequestIdRef.current + 1;
      searchRequestIdRef.current = requestId;
      const controller = new AbortController();
      searchRequestRef.current = { id: requestId, controller };
      const isStale = () => controller.signal.aborted || searchRequestRef.current?.id !== requestId;
      setProductLoading(true);
      setProductError(null);
      try {
        const result = await listProducts(
          {
            page,
            limit: 20,
            q: productQuery.trim() === '' ? undefined : productQuery.trim(),
          },
          { ...(client !== undefined ? { client } : {}), signal: controller.signal },
        );
        if (isStale()) return;
        setProductResults(result.data);
        setProductMeta(result.meta);
      } catch (caught) {
        if (isStale()) return;
        setProductError(
          isApiError(caught) ? getLocalizedApiErrorMessage(caught, locale) : dict.apiErrors.generic,
        );
      } finally {
        if (!isStale()) setProductLoading(false);
      }
    },
    [client, dict.apiErrors.generic, hasSession, locale, productQuery],
  );

  useEffect(() => {
    if (!hasSession) return;
    void searchProducts(productPage);
    return () => {
      searchRequestRef.current?.controller.abort();
    };
  }, [hasSession, productPage]);

  const canManage = company !== null && (company.status === 'pending' || company.status === 'verified');

  function validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (selectedProduct === null) errors.product = dict.validation.required;
    const priceError = validatePrice(price);
    if (priceError !== null) errors.price = dict.validation[priceError as 'invalidPrice'];
    if (!validatePositiveInt(minOrderQty)) errors.minOrderQty = dict.validation.invalidQuantity;
    if (sellingUnit === 'box') {
      if (!validatePositiveInt(packQuantity)) errors.packQuantity = dict.validation.invalidQuantity;
    } else {
      if (packQuantity.trim() !== '') errors.packQuantity = dict.validation.invalidQuantity;
    }
    if (priceValidUntil.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(priceValidUntil.trim())) {
      errors.priceValidUntil = dict.validation.invalidDate;
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFormError(null);
    if (!validateForm() || selectedProduct === null) {
      setFormError(dict.validation.formErrors);
      return;
    }
    if (submitting) return;
    const generation = viewGenerationRef.current;
    setSubmitting(true);
    const input: CreateOfferInput = {
      productId: selectedProduct.id,
      price: price.trim(),
      sellingUnit,
      minOrderQty: Number(minOrderQty.trim()),
      availabilityStatus,
      packQuantity: sellingUnit === 'box' ? Number(packQuantity.trim()) : null,
      priceValidUntil: priceValidUntil.trim() === '' ? null : priceValidUntil.trim(),
    };

    try {
      const created = await createOffer(companyId, input, { ...(client !== undefined ? { client } : {}) });
      if (viewGenerationRef.current !== generation) return;
      router.push(`/dealer/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(created.id)}`);
    } catch (caught) {
      if (viewGenerationRef.current !== generation) return;
      if (isApiError(caught)) {
        if (caught.code === 'OFFER_DUPLICATE') {
          setFormError(dict.dealer.duplicateOffer ?? 'Duplicate offer');
        } else {
          setFormError(getLocalizedApiErrorMessage(caught, locale));
        }
      } else {
        setFormError(dict.apiErrors.generic);
      }
    } finally {
      if (viewGenerationRef.current === generation) setSubmitting(false);
    }
  }

  if (!authenticated) {
    return (
      <div className="app-shell">
        <AppHeader client={client} />
        <main className="app-main">
          <div className="app-container app-narrow">
            <LoadingIndicator label={dict.loading.default} />
          </div>
        </main>
      </div>
    );
  }

  const companyPending = company?.status === 'pending';

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <div className="search-page-head">
            <div>
              <h1 className="app-title">{dict.dealer.createTitle}</h1>
              {company !== null && <p className="app-description">{company.name}</p>}
            </div>
            <div className="app-actions">
              <Button variant="secondary" size="sm" onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers`)}>
                                  {dict.dealer.listTitle}
              </Button>
            </div>
          </div>

          {loadingCompany && (
            <div className="app-notice-list" aria-busy="true">
              <LoadingIndicator label={dict.loading.default} />
            </div>
          )}

          {company !== null && companyPending && (
            <div className="app-notice-list">
              <Alert tone="warning">{dict.companies.pendingDealerNotice}</Alert>
            </div>
          )}

          {company !== null && !canManage && (
            <div className="app-notice-list">
              <Alert tone="danger">{dict.permissions.offerManageDenied}</Alert>
            </div>
          )}

          <section className="app-card" aria-label={dict.dealer.createTitle}>
            <form className="app-form" onSubmit={handleSubmit} noValidate>
              <Field label={dict.dealer.productLabel} error={fieldErrors.product} required>
                <div className="app-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <Input
                    value={productQuery}
                    placeholder={dict.storeSearch.queryPlaceholder}
                    disabled={!canManage || submitting}
                    onChange={(event) => setProductQuery(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!canManage || submitting || productLoading}
                    onClick={() => {
                      if (productPage === 1) void searchProducts(1);
                      else setProductPage(1);
                    }}
                  >
                    {dict.storeSearch.searchAction}
                  </Button>
                </div>
              </Field>

              {productLoading && (
                <div className="app-notice-list" aria-busy="true">
                  <LoadingIndicator label={dict.storeSearch.loadingSearch} />
                </div>
              )}

              {productError !== null && (
                <div className="app-notice-list">
                  <ErrorState title={dict.storeSearch.errorTitle} description={productError} />
                </div>
              )}

              {!productLoading && productResults.length === 0 && productQuery.trim() !== '' && (
                <EmptyState title={dict.empty.productsTitle} description={dict.empty.productsDescription} />
              )}

              {productResults.length > 0 && (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                  {productResults.map((product) => (
                    <li key={product.id}>
                      <button
                        type="button"
                        className="app-card"
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          border: selectedProduct?.id === product.id ? '2px solid var(--color-accent, #2563eb)' : undefined,
                          cursor: 'pointer',
                        }}
                        disabled={!canManage || submitting}
                        onClick={() => setSelectedProduct(product)}
                      >
                        <strong>{product.name}</strong>
                        <p className="app-description" style={{ margin: '4px 0 0' }}>
                          {product.brand ?? ''} {product.category ?? ''} · {product.dimension} · {product.baseQuantity} {product.baseUnit}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {productMeta !== null && productMeta.totalPages > 1 && (
                <div style={{ marginTop: 12 }}>
                  <Pagination
                    page={productMeta.page}
                    totalPages={productMeta.totalPages}
                    onPageChange={(page) => {
                      setProductPage(page);
                    }}
                    labels={{
                      navigation: dict.pagination.navigation,
                      previous: dict.pagination.previous,
                      next: dict.pagination.next,
                      page: (page, totalPages) => fillTemplate(dict.pagination.page, { page, totalPages }),
                    }}
                    disabled={productLoading}
                  />
                </div>
              )}

              {selectedProduct !== null && (
                <Alert tone="info">
                  {dict.dealer.productLabel}: {selectedProduct.name}
                </Alert>
              )}

              <Field label={dict.dealer.priceLabel} error={fieldErrors.price} required>
                <Input
                  value={price}
                  placeholder={dict.dealer.pricePlaceholder}
                  disabled={!canManage || submitting}
                  onChange={(event) => setPrice(event.target.value)}
                />
              </Field>

              <Field label={dict.dealer.sellingUnitLabel} required>
                <Select
                  value={sellingUnit}
                  disabled={!canManage || submitting}
                  onChange={(event) => {
                    const next = event.target.value === 'box' ? 'box' : 'piece';
                    setSellingUnit(next);
                    if (next === 'piece') setPackQuantity('');
                  }}
                >
                  <option value="piece">{dict.dealer.unitPiece}</option>
                  <option value="box">{dict.dealer.unitBox}</option>
                </Select>
              </Field>

              <Field
                label={dict.dealer.packQuantityLabel}
                error={fieldErrors.packQuantity}
                required={sellingUnit === 'box'}
              >
                <Input
                  value={packQuantity}
                  disabled={!canManage || submitting || sellingUnit === 'piece'}
                  onChange={(event) => setPackQuantity(event.target.value)}
                />
              </Field>

              <Field label={dict.dealer.minOrderLabel} error={fieldErrors.minOrderQty} required>
                <Input
                  value={minOrderQty}
                  disabled={!canManage || submitting}
                  onChange={(event) => setMinOrderQty(event.target.value)}
                />
              </Field>

              <Field label={dict.offers.availabilityLabel} required>
                <Select
                  value={availabilityStatus}
                  disabled={!canManage || submitting}
                  onChange={(event) =>
                    setAvailabilityStatus(event.target.value === 'out_of_stock' ? 'out_of_stock' : 'in_stock')
                  }
                >
                  <option value="in_stock">{dict.offers.inStock}</option>
                  <option value="out_of_stock">{dict.offers.outOfStock}</option>
                </Select>
              </Field>

              <Field label={dict.dealer.priceValidUntilLabel} error={fieldErrors.priceValidUntil}>
                <Input
                  type="date"
                  value={priceValidUntil}
                  disabled={!canManage || submitting}
                  onChange={(event) => setPriceValidUntil(event.target.value)}
                />
              </Field>

              {formError !== null && (
                <div className="app-notice-list">
                  <Alert tone="danger">{formError}</Alert>
                </div>
              )}

              <div className="app-actions">
                <Button
                  type="submit"
                  loading={submitting}
                  loadingLabel={dict.loading.submitting}
                  disabled={!canManage || submitting}
                >
                  {dict.dealer.create}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers`)}
                >
                  {dict.contact.cancel}
                </Button>
              </div>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}