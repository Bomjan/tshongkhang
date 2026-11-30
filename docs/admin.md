# Admin workspace

The admin workspace lives at `/admin` (also linked in the marketplace footer). It uses the existing Express server and PostgreSQL database, with no additional runtime dependencies.

## Setup

1. Configure `DATABASE_URL` in `.env` and run `npm start`. Startup applies pending migrations and provisions the owner account defined in `db/bootstrap-admin.js`.
2. Open `/admin` and use `admin@tshongkhang.local` with the password supplied separately to the site owner. The repository stores only a salted scrypt hash. Render's Start Command stays `npm start`; this account does not use `ADMIN_NAME`, `ADMIN_EMAIL`, or `ADMIN_PASSWORD`.
3. Startup creates this owner if missing or reapplies the configured hash if changed, revoking that owner's sessions only when credentials change. Repeated starts with the same hash preserve sessions. Other admin accounts are preserved. To rotate the fixed owner's credentials permanently, update the email/hash in `db/bootstrap-admin.js`; a CLI password reset for this account is replaced at the next normal startup.

For an additional admin, set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`, then run `npm run admin:create`. Passwords must contain 12–128 characters. This command refuses duplicate admin emails and never changes an existing account.

In zsh, use a hidden prompt to keep the password out of shell history:

```sh
export ADMIN_NAME='Your name'
export ADMIN_EMAIL='admin@example.com'
read -rs 'ADMIN_PASSWORD?Admin password (12+ characters): '
export ADMIN_PASSWORD
npm run admin:create
unset ADMIN_PASSWORD ADMIN_NAME ADMIN_EMAIL
```

In bash, the prompt line is `read -rs -p 'Admin password (12+ characters): ' ADMIN_PASSWORD`.

There is no public admin registration. Additional admins are provisioned from the terminal by the database/site owner. A seller cannot register as or promote themselves to an admin. For local development, the optional seller demo remains a separate account.

On Render, the app detects Render's automatic `RENDER=true` environment variable and trusts the nearest reverse proxy. This lets HTTPS logins pass the website-origin check even though Render forwards requests to Node over HTTP. Cross-origin writes remain blocked. Local runs do not trust proxy headers by default; other hosting providers need proxy settings appropriate to their network.

## Reset an existing admin password

For an additional admin, set `ADMIN_EMAIL` to the existing email and `ADMIN_PASSWORD` to the new password (12–128 characters), then run `npm run admin:reset` against the intended database. The reset hashes the password and revokes that admin's sessions in one transaction. It leaves the admin's name and other accounts unchanged and refuses unknown emails. There is no public reset endpoint. `ADMIN_NAME` is not needed for a reset. The fixed startup owner uses the code-defined hash described above.

On Render, add `ADMIN_EMAIL` and `ADMIN_PASSWORD` to the web service's Environment page. If Shell is unavailable, save the original Start Command and temporarily use `sh -c 'npm run admin:reset; exec npm start'`, then deploy. Look for `Admin password reset for ...` in the logs and verify login at `/admin`. Restore the original Start Command, remove the two credential variables, and redeploy afterward. Setting environment variables alone does not update an existing password; `admin:create` still refuses existing emails.

## Included behavior

- Overview: all-time shop/product/order counts, order value, low-stock product count (stock ≤ 5), latest five orders, and the last seven calendar days of orders in Bhutan time. Empty days show zero. Order value includes placed orders; the app does not collect payments.
- Shops: create seller accounts, read/search profiles, update contact details and descriptions, and delete empty shops. Shop addresses remain stable on edit. An optional password reset revokes all existing seller sessions; leaving it blank preserves access. Existing legacy sellers can be given a password here.
- Products: create products for a chosen shop, read/search the catalog, edit details/price/stock, and delete products across shops. The shop picker supports search and pagination. Existing products stay with their original shop. Images accept HTTP(S) URLs or existing `/images/uploads/…` URLs.
- Orders: search by customer, shop or order reference, and view saved contact details, delivery note, item snapshots and totals. Orders are read-only in this basic dashboard.
- Destructive actions require confirmation. Shops with products or any order history cannot be deleted. Deleting a product preserves its saved order snapshots.

Changes and sessions survive server restarts because PostgreSQL stores them. Migration `005_admin.sql` adds `admins`, `admin_sessions`, and indexes without changing existing marketplace records. Back up PostgreSQL and the existing uploads directory when deploying.

## Authentication and API

Admin passwords use the existing salted scrypt implementation. Eight-hour sessions use random opaque tokens; only their SHA-256 hashes are saved. The `tshongkhang_admin` cookie is HttpOnly, SameSite=Strict, scoped to `/api/admin`, and Secure in production (HTTPS required). Login rotates the current session; logout revokes it. Login is limited to 10 attempts per IP per 15 minutes on the single server. Cross-origin writes are rejected by the existing request middleware. No session token is stored in browser local storage.

All routes below are under `/api/admin`. All except login/logout require a valid admin session. Seller cookies do not grant admin access and admin cookies do not grant seller access. JSON responses never return password hashes or session tokens.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/auth/login` | `{email, password}`; starts a session |
| GET | `/auth/me` | Current admin identity |
| POST | `/auth/logout` | Revokes current session |
| GET | `/analytics` | Counts, decimal order value, seven daily totals, recent orders |
| GET | `/shops`, `/products`, `/orders` | Search/pagination using `?q=…&page=1` |
| POST | `/shops` | Seller registration fields: `business_name`, `email`, `password`; optional contact/profile fields and `slug` |
| GET / PUT / DELETE | `/shops/:id` | Read/update/delete a shop |
| POST | `/products` | `seller_id`, `name`, decimal-string `price`; optional `stock`, `description`, `image_url` |
| GET / PUT / DELETE | `/products/:id` | Read/update/delete a product |
| GET | `/orders/:uuid` | Order contact details and item snapshots |

Lists return `{items, total, page, page_size}` with 12 items per page. Search treats `%` and `_` literally. PUT accepts a full shop/product record; profile optional fields default to empty/null. Shop PUT requires `business_name` and `email` and accepts an optional new `password`; product PUT requires `name` and a positive two-decimal price string. IDs are decimal strings and money stays in PostgreSQL NUMERIC/string form through the API. Analytics use a consistent database snapshot.

## Verification

```sh
pg_virtualenv -t -v 16 npm test
pg_virtualenv -t -v 16 npm run test:browser
```

Run the commands sequentially because disposable cluster startup can select the same port when launched simultaneously. Alternatively, set `TEST_DATABASE_URL` to a dedicated test database. The suites isolate data in temporary schemas. Admin tests cover role isolation, provisioning, session expiry/logout/restart persistence, validation, CRUD, password-reset revocation, pagination, decimal analytics, deletion constraints and order snapshots, plus desktop/mobile workflows and screenshots.
