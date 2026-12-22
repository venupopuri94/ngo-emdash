# NGO EmDash Blog

Isolated multi-NGO blogging platform built with **Astro 6**, **EmDash CMS**, and **PostgreSQL**. Each NGO runs its own isolated PostgreSQL database, uploads directory, branding, and admin users while sharing this single codebase.

## Prerequisites

- **Node.js** `>=22.12.0` (tested on `v22.23.2`)
- **pnpm**
- **PostgreSQL 17** (Homebrew default on macOS; configured on port `5433` here)

```bash
brew install postgresql@17
brew services start postgresql@17
```

## Quick Start

### 1. Install dependencies

```bash
pnpm install
```

### 2. Create an NGO database & `.env.<slug>`

If `createdb` / `psql` are not on your `PATH`, prefix the command with `PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"`.

```bash
# Hope Foundation (port 4321)
node scripts/create-ngo.mjs hope-foundation "Hope Foundation" "" "" "#1d4ed8" 4321

# Green Earth (port 4322)
node scripts/create-ngo.mjs green-earth "Green Earth" "" "" "#0f766e" 4322
```

Each run automatically:
1. Creates the PostgreSQL database (`ngo_<slug>`).
2. Writes `.env.<slug>` with `NGO_NAME`, `NGO_TAGLINE`, `NGO_BRAND_COLOR`, `DATABASE_URL`, and `UPLOADS_DIR`.
3. Runs all EmDash migrations.
4. Creates `admin_passwords` and `login_attempts` from `scripts/admin-passwords.sql`.
5. Sets `emdash:setup_complete`, `emdash:site_title`, and `emdash:site_url` in `options`.

*(To create an already-approved admin immediately, pass email and password instead of `"" ""`.)*

### 3. Run the dev servers

Run each NGO in its own terminal:

```bash
# Hope Foundation -> http://localhost:4321
pnpm dev:hope

# Green Earth -> http://localhost:4322
pnpm dev:green
```

## Admin Auth & Manual pgAdmin Approval

Admin login uses salted `scrypt` password hashes stored in PostgreSQL (`admin_passwords`). No passwords are stored in the codebase.

1. Register a new admin account:
   - Hope Foundation: `http://localhost:4321/admin/register`
   - Green Earth: `http://localhost:4322/admin/register`
2. Approve the user in **pgAdmin** (Query Tool on that NGO's database):
   ```sql
   -- View pending users
   SELECT u.email, u.name, u.disabled, p.approved
   FROM users u
   JOIN admin_passwords p ON p.user_id = u.id
   WHERE p.approved = FALSE;

   -- Approve user
   UPDATE admin_passwords
   SET approved = TRUE
   WHERE user_id = (SELECT id FROM users WHERE email = 'user@example.org');

   UPDATE users
   SET disabled = 0
   WHERE email = 'user@example.org';
   ```
3. Sign in at `/admin/login` (redirects to `/_emdash/admin`).
4. Signed-in admins can update their password at `/admin/change-password`.

### CLI alternative to create/reset an admin password

```bash
ENV_FILE=.env.hope-foundation node scripts/set-admin-password.mjs admin@hope-foundation.org 'YourStrongPassword' 'Hope Admin'
```

## Adding Another NGO

```bash
node scripts/create-ngo.mjs <slug> "<NGO Name>" "" "" "#7c3aed" 4323
ENV_FILE=.env.<slug> npx astro dev --port 4323
```

Optional: add a shortcut script to `package.json`:

```json
"dev:<slug>": "ENV_FILE=.env.<slug> astro dev --port 4323"
```

## Connecting in pgAdmin

- **Host:** `localhost`
- **Port:** `5433` (or your `PGPORT`)
- **Maintenance database:** `postgres` (or `ngo_hope_foundation` / `ngo_green_earth`)
- **Username:** your local PostgreSQL user (e.g. `venupopuri`)
- **Password:** blank for local Homebrew `trust` auth

## Routes

| Route | Description |
| --- | --- |
| `/` | NGO blog homepage (featured story, category pills, pagination) |
| `/<slug>` | Individual story page with Portable Text & related stories |
| `/category/<slug>` | Category archive page |
| `/search` | Public story search |
| `/rss.xml` | RSS 2.0 feed |
| `/sitemap.xml` | XML sitemap |
| `/api/posts` | Public JSON API (supports `?category=` and `?cursor=`) |
| `/admin/register` | Request admin access (pending manual approval) |
| `/admin/login` | Admin sign-in (Remember Me + DB-backed rate limiting) |
| `/admin/change-password` | Change password for signed-in admin |
| `/_emdash/admin` | EmDash CMS dashboard (protected, bfcache-guarded) |

## Environment Variables

See `.env.example`:

```env
NGO_NAME=Your NGO Name
NGO_TAGLINE=Short tagline describing your NGO
NGO_BRAND_COLOR=#0f766e
DATABASE_URL=postgres://user:password@localhost:5433/ngo_database_name
UPLOADS_DIR=./uploads/your-ngo-slug
```
