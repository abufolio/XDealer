# Maps Integration

Map requirements are limited in the MVP `[FROM_TZ §12]`: show a dealer's location and service districts,
search by store region, filter by region/district, and go from the map to the dealer profile. Complex routing
and delivery logistics are excluded `[FROM_TZ §12, §15]`.

## 1. Provider `[OPEN_QUESTION]`

The TZ does not name a map provider. Candidates: 2GIS (strong Uzbekistan coverage), Yandex Maps, Google Maps.
- Decision deferred to implementation; the abstraction keeps it swappable.
- `[ASSUMPTION]` 2GIS is a good default for Uzbekistan coverage; to be validated during stage 1.

## 2. MVP behavior

| Feature | In MVP |
|---|---|
| Dealer location marker | Yes |
| Dealer service regions display | Yes |
| Store searches by its region/district | Yes |
| Region/district filters | Yes |
| Open dealer profile from map | Yes |
| Route planning | No |
| Delivery logistics | No |
| Live tracking | No |

## 3. Data

- Dealer coordinates come from `dealers`/`company_branches` (`lat`, `lng`) `[ARCHITECTURE_DECISION]` — add
  nullable `latitude`/`longitude` columns to the dealer/branch profile.
- Region/district IDs come from `regions`/`districts`.
- No real-time location.

## 4. UI

- `/map` with a map panel and a dealer list.
- Clusters when many dealers `[PROPOSED]`.
- Clicking a marker shows a dealer card with a link to the profile and contact buttons.
- Mobile: list-first, with a map toggle.

## 5. Configuration

| Key | Purpose |
|---|---|
| `NEXT_PUBLIC_MAP_PROVIDER` | `2gis` / `yandex` / `google` |
| `NEXT_PUBLIC_MAP_API_KEY` | Public client key |
| `MAP_SERVER_KEY` | Optional server-side geocoding |

## 6. Geocoding

- Dealers can enter coordinates manually or pick a pin on the map `[PROPOSED]`.
- Server-side geocoding (if used) is rate-limited and cached.
- Address strings are never trusted as coordinates.

## 7. Privacy

- Exact store location is not published; only the dealer's public location.
- No tracking of store movement.

## 8. Failure handling

- Map tiles fail → show dealer list without map.
- Provider key missing → map disabled, list still works.

## 9. Testing

- Region filter returns correct dealers.
- Marker links to the right profile.
- Map renders on mobile without overflow.
