# Campus Equipment Borrowing and Inventory System

A web system for Western Mindanao State University where students and staff request campus equipment and an Admin approves requests, releases equipment (with photo documentation) and confirms returns.

**Stack:** React + Vite + React Router + Axios + Lucide (client) · Node.js + Express REST API · PostgreSQL (`pg`) · bcrypt · JWT · Multer · dotenv.

---

## 1. What is included

| Folder | Contents |
|---|---|
| `database/migrations` | PostgreSQL schema (converted from the supplied MySQL file, plus photo, view and sequence additions) |
| `database/seeds` | 6 colleges, 31 programs, 8 categories, and clearly labelled sample equipment |
| `database/tests` | `schema_rules_test.sql` – checks the rules enforced by the database itself |
| `server` | Express API, migration / seed / admin-setup scripts, end-to-end test (`tests/e2e.mjs`) |
| `client` | React application |
| `tools` | Script that generated the sample equipment SQL and illustration images (not needed to run the system) |

## 2. Requirements

* Node.js 18 or newer
* PostgreSQL 13 or newer (developed against 16)

## 3. Setup

### 3.1 Create the database

```bash
psql -U postgres -c "CREATE DATABASE campus_equipment;"
```

### 3.2 Configure the server

```bash
cd server
cp .env.example .env        # Windows: copy .env.example .env
```

Edit `server/.env` and replace the database and JWT placeholders:

* `DATABASE_URL` – your PostgreSQL user, password and database name
* `JWT_SECRET` – a long random string (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
* `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_FIRST_NAME`, `ADMIN_LAST_NAME` – the one initial Admin. The provided `.env.example` values are development-only defaults; replace the password before production.
* `CLIENT_ORIGIN` – the browser address of the client (default `http://localhost:5174`)

### 3.3 Install, migrate, seed, create the Admin

```bash
cd server
npm install
npm run db:setup      # = db:migrate + db:seed + admin:setup
```

Individual commands are also available: `npm run db:migrate`, `npm run db:seed`, `npm run admin:setup`.
All three are safe to run again: migrations are tracked, seeds are idempotent, and `admin:setup` does nothing if an Admin already exists (the database also allows only one Admin).

`db:setup` creates the initial Admin in PostgreSQL without requiring registration. Its password is bcrypt-hashed before storage; the database enforces one Admin, and the setup command is safe to repeat.

> The seed includes 50 demo equipment items (codes `SMP-…`, descriptions prefixed `[SAMPLE DATA]`). Set `SEED_SAMPLES=false` in `server/.env` to skip them. Demo inventory is illustrative and should be replaced with verified campus stock before production use.

### 3.4 Run

```bash
# terminal 1
cd server && npm run dev        # API on http://localhost:4000

# terminal 2
cd client && npm install && npm run dev    # app on http://localhost:5174
```

Open http://localhost:5174 and sign in with the development default Admin credentials:

| Field | Value |
|---|---|
| Email | `admin@gmail.com` |
| Password | `admin12345` |
| Role | Admin |

These credentials are for development only. Change the Admin password under **Profile and Settings** and replace the default before production deployment. The password is configured on the server and is not included in frontend code or returned by the API.
The Vite dev server proxies `/api` and `/uploads` to the API, so no client configuration is needed. If the API is hosted elsewhere, set `VITE_API_URL` in `client/.env` (see `client/.env.example`).

### 3.5 Production-style single server

```bash
cd client && npm run build
cd ../server && NODE_ENV=production npm start     # serves the API and client/dist on port 4000
```

## 4. Roles and workflow

Roles: **Admin**, **Student**, **Staff**. Staff borrow exactly like students. Only the Admin manages accounts and inventory, approves requests, releases equipment and confirms returns.

1. Student or Staff registers (separate forms). The account stays **pending** until the Admin approves it (or rejects it with an optional reason).
2. Borrower browses the catalog, adds equipment to a request and submits it. **Stock is not reduced.**
3. Admin approves or rejects the request (with remarks).
4. **Borrower uploads before-borrowing photos** for each requested equipment line (multiple photos, previews, remove/replace, confirmation checkbox). Each line is reviewed independently; a returned line can be resubmitted without changing other lines.
5. Admin reviews and **verifies** each line (or sends only that line back with a reason). Preparation and release are blocked until every line is verified.
6. Admin prepares the equipment and marks it **ready for release**.
7. Admin **records the release** – one database transaction that checks stock, reduces inventory and marks individual units as borrowed.
8. When returning, the **borrower uploads after-borrowing photos**.
9. Admin physically checks the equipment and **confirms the return** per item (quantity, condition, unusable quantity). Partial and multiple returns are supported. Damaged or unusable equipment is **not** added back to available stock.

Photos are private: they are stored outside the public folders and only the Admin and the owning borrower can open them (through an authenticated endpoint). Before and after photos are shown side by side on desktop and stacked on phones.

## 5. Feature summary

* Admin: Dashboard, Account Management (All / Students / Staff / Pending), Equipment Management (Catalog / Categories / Inventory Monitoring, units with asset tags and serial numbers, stock adjustment with a recorded reason), Borrowing Management (Requests / Active Borrowings / Releases / Returns), Overdue Monitoring, Notifications, Reports (10 reports with CSV export and printing), Audit Logs (append-only), Profile and Settings.
* Student / Staff: Dashboard, Equipment Catalog (detail panel and request form), My Borrowings (My Requests / Active Borrowings / Borrowing History), Notifications, My Profile.
* Search, filters, sorting and pagination run **on the server**, with debounced search, removable filter chips, “Clear all” and result counts. Filter state lives in the URL.
* Overdue status is calculated from due dates (end of the due day, `APP_TIMEZONE`) – it is never stored, so it cannot go stale. A background job creates due-soon and overdue notifications without duplicates.
* Security: bcrypt password hashing, JWT, role-based access on every route, the account status is re-checked on every request (suspension is immediate), server-side validation, parameterised SQL, image content checked by file signature, random file names, size/count limits, login throttling, CSV formula-injection protection, no secrets in the repository.
* Data integrity (enforced by PostgreSQL itself): one Admin, case-insensitive unique email, no negative stock, available ≤ total, returned ≤ released, one release per request, append-only audit log, normalised (3NF) transaction items.

## 6. MySQL → PostgreSQL notes

* `AUTO_INCREMENT` → identity columns; `ENUM` → `CHECK` constraints; `DATETIME` → `timestamptz`; JSON → `jsonb`.
* `ON UPDATE CURRENT_TIMESTAMP` → a `set_updated_at()` trigger.
* Email uniqueness uses a `lower(email)` unique index.
* `equipment_id` was removed from the transaction-item table (it was derivable through the request item); the view `v_transaction_item_details` exposes it again, and `v_transaction_summary` provides released / returned / outstanding quantities and the overdue flag.
* Added: photo submissions and photos, brand/model, release-preparation fields, notification de-duplication, code sequences.

## 7. Testing

What was verified while building (in an offline environment):

| Check | Result |
|---|---|
| SQL migrations and seeds on a real PostgreSQL 16 | applied cleanly, idempotent |
| `database/tests/schema_rules_test.sql` | all database-rule checks pass |
| API route logic against real PostgreSQL 16 (`server/tests/e2e.mjs` run through an in-process harness) | **183 / 183 checks passed** – registration, approval, permissions, search/filter, request, photos, release, partial returns, damaged stock, overdue, concurrency, notifications, dashboards, reports, audit log |
| React client bundled and loaded in headless Chromium with stubbed API responses | every page, drawer and form rendered without console errors; desktop and phone layouts inspected |

What could **not** be run there (no network, so no `npm install`): the real Express/pg/multer/bcrypt/jsonwebtoken packages and the real Vite build. Please run these on your machine:

```bash
cd server && npm run dev          # in one terminal
cd server && npm run test:e2e     # in another – drives the real HTTP API through the full lifecycle
```

`test:e2e` creates its own uniquely named users and equipment, so run it against a development database. Use the browser afterwards for a visual walkthrough of the same flow.

## 8. Troubleshooting

* **`ECONNREFUSED` / password errors** – check `DATABASE_URL` in `server/.env` and that PostgreSQL is running.
* **CORS errors** – make `CLIENT_ORIGIN` match the exact address shown in the browser.
* **Cannot sign in as a new user** – the Admin must approve the account first (Account Management → Pending Approval).
* **Admin not created** – check the server output and `DATABASE_URL`. The documented default password is accepted only outside production; production setup requires a strong password with upper-case, lower-case and a number.
* **Photos show “Unavailable”** – you are signed in as someone other than the Admin or the owner of those photos.
