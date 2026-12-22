'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { Button, Field, Input, Select } from '../../components/ui';
import { useLocale } from '../../providers/LocaleProvider';
import type { SearchSort, StoreSearchState } from './search-params';

export interface ProductSearchDraft {
  readonly q: string;
  readonly brand: string;
  readonly category: string;
  readonly barcode: string;
}

export interface ProductSearchFormProps {
  readonly state: StoreSearchState;
  readonly loading: boolean;
  readonly disabled?: boolean | undefined;
  readonly onSubmit: (draft: ProductSearchDraft) => void;
  readonly onClear: () => void;
  readonly onSortChange: (sort: SearchSort) => void;
}

export function ProductSearchForm({
  state,
  loading,
  disabled = false,
  onSubmit,
  onClear,
  onSortChange,
}: ProductSearchFormProps) {
  const { dict } = useLocale();
  const [q, setQ] = useState(state.q);
  const [brand, setBrand] = useState(state.brand);
  const [category, setCategory] = useState(state.category);
  const [barcode, setBarcode] = useState(state.barcode);

  // Keep the draft in sync when the URL changes (back/forward, clear, submit).
  useEffect(() => {
    setQ(state.q);
    setBrand(state.brand);
    setCategory(state.category);
    setBarcode(state.barcode);
  }, [state.q, state.brand, state.category, state.barcode]);

  const busy = loading || disabled;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy) {
      return;
    }
    onSubmit({
      q: q.trim(),
      brand: brand.trim(),
      category: category.trim(),
      barcode: barcode.trim(),
    });
  }

  return (
    <form className="search-form" onSubmit={handleSubmit} noValidate>
      <div className="search-form-grid">
        <Field label={dict.storeSearch.queryLabel} className="search-field-wide">
          <Input
            type="search"
            value={q}
            maxLength={100}
            disabled={disabled}
            placeholder={dict.storeSearch.queryPlaceholder}
            onChange={(event) => setQ(event.target.value)}
          />
        </Field>
        <Field label={dict.storeSearch.brandLabel}>
          <Input
            type="text"
            value={brand}
            maxLength={120}
            disabled={disabled}
            placeholder={dict.storeSearch.brandPlaceholder}
            onChange={(event) => setBrand(event.target.value)}
          />
        </Field>
        <Field label={dict.storeSearch.categoryLabel}>
          <Input
            type="text"
            value={category}
            maxLength={120}
            disabled={disabled}
            placeholder={dict.storeSearch.categoryPlaceholder}
            onChange={(event) => setCategory(event.target.value)}
          />
        </Field>
        <Field label={dict.storeSearch.barcodeLabel}>
          <Input
            type="text"
            inputMode="numeric"
            value={barcode}
            maxLength={64}
            disabled={disabled}
            placeholder={dict.storeSearch.barcodePlaceholder}
            onChange={(event) => setBarcode(event.target.value)}
          />
        </Field>
        <Field label={dict.storeSearch.sortLabel}>
          <Select
            value={state.sort}
            disabled={busy}
            onChange={(event) => onSortChange(event.target.value === 'name' ? 'name' : 'relevance')}
          >
            <option value="relevance">{dict.storeSearch.sortRelevance}</option>
            <option value="name">{dict.storeSearch.sortName}</option>
          </Select>
        </Field>
      </div>
      <div className="search-form-actions">
        <Button
          type="submit"
          loading={loading}
          loadingLabel={dict.storeSearch.searching}
          disabled={busy}
        >
          {loading ? dict.storeSearch.searching : dict.storeSearch.searchAction}
        </Button>
        <Button variant="secondary" onClick={onClear} disabled={busy}>
          {dict.storeSearch.clearFilters}
        </Button>
      </div>
    </form>
  );
}
