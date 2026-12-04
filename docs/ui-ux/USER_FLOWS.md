# User Flows

Twelve flows required by the brief, each mapped to the TZ requirements and API endpoints.

## 1. Store registration `[FROM_TZ §9.1]`

```mermaid
flowchart TD
    A["Store opens app"] --> B["Enter phone"]
    B --> C["Receive SMS OTP"]
    C --> D["Verify OTP"]
    D --> E["Enter name"]
    E --> F["Choose user type: store"]
    F --> G["Fill store profile: name, region, district, address"]
    G --> H["Account created"]
    H --> I["Redirect to home"]
```

Failure paths: wrong OTP (retry + attempts), expired OTP, rate limited, resend cooldown.

## 2. Dealer registration `[FROM_TZ §5.1]`

```mermaid
flowchart TD
    A["Dealer opens registration"] --> B["Phone + OTP"]
    B --> C["Choose user type: dealer"]
    C --> D["Company data: name, STIR, legal address, activity region"]
    D --> E["Responsible person, phone, Telegram"]
    E --> F["Logo, description, product categories"]
    F --> G["Submit"]
    G --> H["Status = pending verification"]
    H --> I["Admin review queue"]
```

States: pending, verified, rejected, suspended, inactive. The dealer sees a pending screen until approved.

## 3. Dealer verification (admin) `[FROM_TZ §6.2]`

```mermaid
flowchart TD
    A["Admin opens dealer queue"] --> B["Review dealer data"]
    B --> C{"Decision"}
    C -->|"approve"| D["status=verified + audit + notify dealer"]
    C -->|"reject"| E["status=rejected + reason + notify"]
    C -->|"suspend"| F["status=suspended + hide offers"]
    D --> G["Dealer offers visible in public search"]
```

## 4. Product discovery `[FROM_TZ §4.2]`

```mermaid
flowchart TD
    A["Store opens home"] --> B{"How to find?"}
    B -->|"search"| C["Type name / brand / barcode"]
    B -->|"browse"| D["Category tree"]
    C --> E["Search results"]
    D --> E
    E --> F["Apply filters: region, district, price, min order, delivery"]
    F --> G["Sort: cheapest / newest / recommended"]
    G --> H["Open product detail"]
```

## 5. Price comparison `[FROM_TZ §4.5]`

```mermaid
flowchart TD
    A["Product detail"] --> B["Offers grouped by unit dimension"]
    B --> C["Each row: dealer, price, unit, min order, regions"]
    C --> D{"Same unit?"}
    D -->|"yes"| E["Show normalized price per piece"]
    D -->|"no"| F["Show separately; do not rank against"]
    E --> G["Store compares and chooses a dealer"]
```

## 6. Dealer contact `[FROM_TZ §4.7]`

```mermaid
flowchart TD
    A["Store chooses an offer"] --> B{"Channel"}
    B -->|"phone"| C["Tap Call"]
    B -->|"telegram"| D["Tap Telegram"]
    C --> E["Record contact event: store, dealer, offer, product, channel, time"]
    D --> E
    E --> F["Dealer sees the contact in analytics"]
    F --> G["No sale confirmation in the platform"]
```

## 7. Dealer offer creation `[FROM_TZ §5.3, §5.4]`

```mermaid
flowchart TD
    A["Dealer: add product"] --> B["Search canonical catalog"]
    B --> C{"Found?"}
    C -->|"yes"| D["Select product"]
    C -->|"no"| E["Submit product request"]
    E --> F["Moderator reviews"]
    F --> D
    D --> G["Enter offer: price, unit type, min order, units per box, delivery, validity, regions"]
    G --> H["Validation: price>0, unit conversion possible, region owned"]
    H --> I["Save offer + price history + freshness"]
```

## 8. Excel import `[FROM_TZ §5.5]`

```mermaid
flowchart TD
    A["Download template"] --> B["Fill products and prices"]
    B --> C["Upload file"]
    C --> D["Job queued (background)"]
    D --> E["Validation preview"]
    E --> F{"Errors?"}
    F -->|"yes"| G["Show row/column errors"]
    G --> H["Fix and re-upload"]
    F -->|"no"| I["Dealer confirms"]
    I --> J["Transaction: create offers + history"]
    J --> K["Job completed"]
```

Rules: no duplicate products; matching by barcode/size/brand; save only after confirmation.

## 9. Promotion creation `[FROM_TZ §5.6]`

```mermaid
flowchart TD
    A["Dealer: promotions"] --> B["Choose type"]
    B --> C["Pick product"]
    C --> D["Enter old/new price, dates, region, min quantity"]
    D --> E["Validate: new < old, end > start, region owned"]
    E --> F["Save"]
    F --> G{"Within date range?"}
    G -->|"yes"| H["Active"]
    G -->|"future"| I["Scheduled"]
    H --> J["Auto-expire at end date"]
```

## 10. Subscription management `[FROM_TZ §11]`

```mermaid
flowchart TD
    A["Dealer: plan page"] --> B["Compare plans and limits"]
    B --> C["Choose plan"]
    C --> D["Create subscription: pending payment"]
    D --> E["Pay outside platform (MVP)"]
    E --> F["Admin confirms payment"]
    F --> G["Plan active; limits applied"]
    G --> H{"Payment auto?"}
    H -->|"phase 2"| I["Provider webhook activates plan"]
```

## 11. Admin moderation `[FROM_TZ §6.3, §6.6]`

```mermaid
flowchart TD
    A["Admin panel"] --> B{"What to moderate?"}
    B -->|"dealer"| C["Review and approve/reject"]
    B -->|"product match"| D["Approve / merge / reject request"]
    B -->|"duplicate product"| E["Merge into canonical product"]
    B -->|"complaint"| F["Open complaint, set status, resolve"]
    C --> G["Audit log entry"]
    D --> G
    E --> G
    F --> G
```

## 12. Telegram Mini App access `[FROM_TASK_BRIEF]`

```mermaid
flowchart TD
    A["User taps bot menu / deep link"] --> B["Telegram opens Mini App URL"]
    B --> C["Frontend reads initData"]
    C --> D["POST /telegram/session"]
    D --> E{"Verified?"}
    E -->|"no"| F["Guest browsing"]
    E -->|"yes"| G{"Linked account?"}
    G -->|"yes"| H["Signed-in store experience"]
    G -->|"no"| I["Link/register step"]
    I --> H
```

Rules: same frontend and backend; verified initData; no trusted frontend identity.
