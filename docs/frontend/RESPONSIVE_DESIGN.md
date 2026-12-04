# Responsive Design

Mobile-first, since stores will often browse from a phone `[FROM_TZ §4.1, §16.3]`. The site must work on
phone, tablet and computer `[FROM_TZ §2.1]`.

## 1. Breakpoints (Tailwind defaults, proposed)

| Breakpoint | Min width | Primary use |
|---|---|---|
| base | 0 | Phones |
| `sm` | 640px | Large phones |
| `md` | 768px | Tablets |
| `lg` | 1024px | Laptops |
| `xl` | 1280px | Desktops |
| `2xl` | 1536px | Wide |

Target review widths: 360, 390, 768, 1024, 1440.

## 2. Mobile store rules `[FROM_TZ §16.3]`

- Search is on the **first screen**.
- Product cards are compact: image, name, size, price, dealer count.
- Call and Telegram buttons are easy to press (≥ 44px, full-width on mobile detail).
- Filters open in a bottom sheet, not a wide sidebar.
- Tables become stacked cards on mobile.
- Bottom navigation for store: Home, Search, Categories, Favorites, Account `[PROPOSED]`.

## 3. Layout patterns

| Area | Mobile | Desktop |
|---|---|---|
| Header | Logo + search icon + menu | Logo + search + language + account |
| Search | Full-screen overlay | Inline bar with filters |
| Product grid | 2 columns | 4–5 columns |
| Product detail | Single column, sticky contact bar | Two columns: info + offers |
| Dealer dashboard | Stacked metric cards | Sidebar + grid |
| Admin | Collapsible sidebar | Fixed sidebar + content |
| Data tables | Card list | Table with pagination |

## 4. Contact buttons

- On mobile, the Call/Telegram actions are a sticky bottom bar on the product/dealer page.
- On desktop, they appear inline in each offer row and in the dealer panel.
- Buttons have clear labels and icons; no ambiguity.

## 5. Tables and data density

- Server-side pagination on all lists.
- Horizontal scroll avoided; use stacked cards under `md`.
- Numeric columns right-aligned; prices with unit labels.

## 6. Images

- Responsive `srcset` with WebP/AVIF `[FROM_TZ §17.1]`.
- Lazy-load below the fold; fixed aspect ratio to prevent layout shift.
- Placeholder for missing images.

## 7. Telegram Mini App viewport

- Respect the Telegram WebApp viewport height (`100vh` issues) and safe area.
- Do not render a second header inside Telegram; use the Telegram header/back button.
- Sticky action bar accounts for the Telegram bottom inset.

## 8. Touch and accessibility

- Tap targets ≥ 44px.
- No hover-only actions.
- Focus states visible for keyboard users on desktop.
- Text ≥ 14px base; scalable.

## 9. Testing

- Manual review at 360/390/768/1024/1440.
- Playwright visual checks for key pages `[PROPOSED]`.
- No horizontal scroll on any supported width.
