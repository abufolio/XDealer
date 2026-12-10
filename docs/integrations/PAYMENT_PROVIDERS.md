# Payment Providers

Only **dealer subscription** payments exist in the MVP `[FROM_TZ §11.2]`. There is **no** payment for goods,
orders or delivery `[FROM_TZ §15]`. Manual confirmation is acceptable in the MVP, but the schema and backend must
be ready for automatic integration.

## 1. Providers `[FROM_TZ §11.2]`

| Provider | Status |
|---|---|
| Payme | Planned integration |
| Click | Planned integration |
| Uzum Bank | Planned integration |
| Manual (bank transfer / cash) | MVP |

## 2. MVP behavior (manual)

```mermaid
sequenceDiagram
    participant D as Dealer
    participant API
    participant ADM as Admin
    participant DB

    D->>API: POST /dealer/subscription {planId}
    API->>DB: subscription(status=pending_activation) + payment(status=pending)
    API-->>D: instructions to pay
    ADM->>API: POST /admin/payments/:id/confirm
    API->>DB: payment(paid) + subscription(active) + period
    API-->>D: notification
```

- `subscription_payments.provider = manual`.
- `confirmed_by` records the admin.
- Admin confirmation is audited.
- "Awaiting payment" is subscription status `pending_activation` plus payment status `pending`; `pending_payment`
  is never a subscription status (DATABASE_RULES §11).

## 3. Automated flow (phase 2)

```mermaid
sequenceDiagram
    participant D as Dealer
    participant P as Provider
    participant API
    participant DB

    D->>P: pay
    P->>API: webhook (signed)
    API->>API: verify signature + resolve provider event identity
    API->>DB: transactionally deduplicate event, update payment + activate plan
    API-->>P: 200
```

## 4. Payment model readiness

| Field | Purpose |
|---|---|
| `provider` | manual, payme, click, uzum |
| `external_id` | Provider transaction id, unique per provider |
| `status` | pending, paid, failed, refunded |
| `amount`, `currency` | DECIMAL + ISO code |
| `confirmed_by` | Manual confirmer |
| `paid_at` | When settled |

These fields are what the **manual MVP** needs. They do not by themselves make the schema provider-ready: an
automated provider integration also needs the event-identity and receipt elements described in §5, which are
unresolved and unimplemented. So the schema does not change to ship the manual MVP, but adding a provider may
require a receipt keyed by `(provider, event_id)`. Do not describe the current schema as provider-ready until §5
is resolved.

## 5. Webhook rules

- Verify provider signature (per provider docs).
- `external_id` identifies a provider transaction and is unique per provider; it does not necessarily identify each
  webhook event. Event-level deduplication requires a stable provider event id, payload fingerprint and a persisted
  receipt keyed by `(provider, event_id)` in the same transaction as payment/subscription changes. The event-id
  availability and receipt schema are unresolved and not implemented; until resolved, do not claim reliable webhook
  idempotency.
- **Provider event deduplication is not the same as client command idempotency.** Client retry safety (same tenant/actor
  scope and key with the same payload replaying a committed result) is a separate API contract documented in
  `api/API_CONVENTIONS.md` §8. Neither mechanism can be assumed to satisfy the other, and no provider webhook
  processing exists in the MVP.
- Return the provider-required response format.
- Never activate a plan on an unverified webhook.
- Log the event, not the secret.

## 6. Plan activation/deactivation

- Successful payment → subscription active for the period → limits applied.
- Expiry → restrictions per plan `[FROM_TZ §11.2]`; data is never deleted.
- Refund → plan downgraded `[PROPOSED]`; policy `[OPEN_QUESTION]`.

## 7. Configuration

| Key | Purpose |
|---|---|
| `PAYME_MERCHANT_ID` / `PAYME_KEY` | Payme credentials |
| `CLICK_SERVICE_ID` / `CLICK_MERCHANT_ID` / `CLICK_SECRET` | Click credentials |
| `UZUM_MERCHANT_ID` / `UZUM_SECRET` | Uzum credentials |
| `PAYMENT_WEBHOOK_BASE_URL` | Public webhook base |

No provider credential is exposed to the frontend.

## 8. Testing

- Manual confirmation activates the plan.
- Duplicate webhook does not double-activate.
- Invalid signature rejected.
- Expiry applies limits.
- Failed payment keeps subscription pending.

## 9. Legal/regulatory `[OPEN_QUESTION]`

Payment provider integration and any fiscalization/receipt requirements are not specified in the TZ. Requires
legal/accounting confirmation before phase 2.
