# Storage Integration

S3-compatible object storage `[FROM_TZ §2.1]` for product images, logos, import files and exports.

## 1. Buckets

| Bucket | Contents | Access |
|---|---|---|
| `xdealer-public` | product images, dealer logos, ad images | Public read via CDN `[PROPOSED]` |
| `xdealer-private` | Excel imports, exports | Private, signed URLs |

## 2. Key naming

```
public/products/{productId}/{imageId}.webp
public/brands/{brandId}/logo.webp
public/dealers/{companyId}/logo.webp
public/ads/{adId}/{imageId}.webp
private/imports/{dealerCompanyId}/{jobId}/source.xlsx
private/exports/{requesterId}/{jobId}/export.xlsx
```

- Keys are random, not user-supplied names.
- The original filename is stored in the DB, not used as the key.
- Keys never contain PII.

## 3. Upload rules

| Rule | Value |
|---|---|
| Max image size | 5 MB `[PROPOSED]` |
| Allowed image types | `image/jpeg`, `image/png`, `image/webp` |
| Max Excel size | 20 MB `[PROPOSED]` |
| Allowed Excel types | `.xlsx`, `.csv` |
| Virus scan | Hook before processing `[PROPOSED]` |

- Server validates MIME and size.
- Images are resized/converted to WebP server-side `[PROPOSED]`.
- Uploads go through the API, not directly from the browser with credentials `[PROPOSED]`.

## 4. Access patterns

| Reader | Access |
|---|---|
| Public catalog images | Public URL / CDN, no expiry |
| Import files | Signed URL, short TTL (e.g. 10 min) |
| Export downloads | Signed URL, short TTL, owner only |
| Admin inspection | Signed URL, audited `[PROPOSED]` |

## 5. Configuration

| Key | Purpose |
|---|---|
| `S3_ENDPOINT` | Endpoint (local MinIO / provider) |
| `S3_REGION` | Region |
| `S3_BUCKET_PUBLIC` | Public bucket |
| `S3_BUCKET_PRIVATE` | Private bucket |
| `S3_ACCESS_KEY_ID` | Credentials |
| `S3_SECRET_ACCESS_KEY` | Credentials |
| `S3_PUBLIC_BASE_URL` | CDN/base URL for public files |

## 6. Processing

- Image pipeline: validate → strip metadata → resize (multiple sizes) → convert WebP → store.
- Store `width`, `height` in `product_images`.
- Original retained if needed `[OPEN_QUESTION]`.

## 7. Retention and deletion

- Unreferenced public files are cleaned by a periodic job `[PROPOSED]`.
- Import source files retained for a limited period (e.g. 30 days) `[ASSUMPTION]`.
- Deleting a product archives its images; it does not physically delete them immediately.

## 8. Backup

- Bucket versioning enabled `[PROPOSED]`.
- Cross-region replication `[OPEN_QUESTION]` — depends on provider.
- Backups include the bucket inventory.

## 9. Failure handling

- Upload failure → retry client-side once, then show error.
- Processing failure → job marked failed, image not linked.
- Service unavailable → `DEPENDENCY_UNAVAILABLE`.
