# SMS Integration

SMS is required for phone verification and OTP login `[FROM_TZ §9.1, §10]`. It is also the fallback notification
channel `[FROM_TZ §2.1]`.

## 1. Provider abstraction

```ts
interface SmsProvider {
  send(to: string, template: string, params: Record<string, string>): Promise<{ messageId: string }>;
}
```

- The provider is behind an interface so it can change.
- `[OPEN_QUESTION]` Which Uzbek SMS aggregator (e.g. Eskiz.uz, Playmobile) is used is not named in the TZ.
- Fallback provider is `[PROPOSED]` for resilience.

## 2. Message templates

| Template | Purpose |
|---|---|
| `otp_register` | Registration code |
| `otp_login` | Login code |
| `dealer_verified` | Dealer approved |
| `dealer_rejected` | Dealer rejected |
| `price_stale` | Price going stale |

Templates are localized (uz-Latn, ru). SMS text length stays within limits (single segment where possible).

## 3. Rules

| Rule | Value |
|---|---|
| OTP TTL | 5 min `[PROPOSED]` |
| Resend cooldown | 60 s |
| Hourly cap per phone | 5 `[PROPOSED]` |
| Max wrong attempts | 5 |
| Block duration after attempts | 15 min `[PROPOSED]` |
| Normalize phone to E.164 | mandatory |

- OTP is stored hashed, never plaintext.
- SMS is not sent to blocked users.
- All sends are logged with status, not with the code.

## 4. Flow

```mermaid
sequenceDiagram
    participant API
    participant SMS as SmsProvider
    participant DB

    API->>DB: insert otp_codes(hash, expires, attempts=0)
    API->>SMS: send(phone, otp_register, {code})
    SMS-->>API: messageId
    API->>DB: log notification(queued→sent)
    Note over API: failure → retry with backoff
    API->>DB: mark failed after max attempts
```

## 5. Configuration

| Key | Purpose |
|---|---|
| `SMS_PROVIDER` | Provider identifier |
| `SMS_API_KEY` | Credential |
| `SMS_SENDER_NAME` | Sender string |
| `SMS_BASE_URL` | Provider endpoint |

Secrets are backend-only and never exposed to the frontend.

## 6. Delivery reporting

- The provider's delivery callback (if supported) updates notification status `[PROPOSED]`.
- Without callbacks, status is `sent` on acceptance by the provider.

## 7. Testing

- Mock provider in unit tests.
- Sandbox provider in staging.
- Assertions: OTP stored hashed, resend limits, wrong-attempt block.
- Failure: provider 5xx → retry → `DEPENDENCY_UNAVAILABLE` after max attempts.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Provider outage | Fallback provider `[PROPOSED]` |
| SMS delivery delay | Allow resend after cooldown; show wait |
| Abuse (SMS bombing) | Per phone/IP caps + rate limiting |
