export interface ProductView {
  readonly id: string;
  readonly name: string;
  readonly nameUz: string;
  readonly nameRu: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly dimension: string;
  readonly baseUnit: string;
  readonly baseQuantity: string;
  readonly barcode: string | null;
  readonly packagingType: string | null;
  readonly description?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProductListEnvelope {
  readonly data: readonly ProductView[];
  readonly meta: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface ProductDetailEnvelope {
  readonly data: ProductView;
}