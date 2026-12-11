# LUMEN API

FastAPI backend for local LUMEN accounts, game saves, companion data and
PostgreSQL persistence. Unity, Flutter and the PWA use the same API and account;
Keycloak is not required.

## Run PostgreSQL and API with Docker Compose

Copy `.env.example` to `.env`. Set a URL-safe PostgreSQL password and a random
`LUMEN_JWT_SECRET` of at least 32 characters. Generate values with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Set `LUMEN_CORS_ORIGINS` to the exact browser origins you use, then run:

```powershell
docker compose up --build -d --wait
```

The API is available at `http://localhost:8000`; PostgreSQL is exposed on port
5433 for local tools. Compose persists database files in the
`lumen-postgres-data` volume. Do not commit `.env` or use development secrets
for a public deployment. Public deployments require HTTPS, a secure secret
manager and an exact `LUMEN_CORS_ORIGINS` allowlist. The Docker image respects
Render's `PORT` environment variable and checks `/health`.

Uvicorn writes each HTTP request and its status code to the API log. To follow
requests while the stack is running in detached mode, use:

```powershell
docker compose logs -f api
```

Alternatively, run `docker compose up --build` without `-d` to see live logs
directly in the terminal.

To serve the PWA locally, run `python -m http.server 5000 --bind 0.0.0.0` from
`lumen_pwa` and add its origin to `LUMEN_CORS_ORIGINS`. Update
`lumen_pwa/config.js` to the API address reachable by the browser.

## Run the API from Python

If running Uvicorn directly, start PostgreSQL with `docker compose up -d
--wait postgres`, activate a virtual environment, install requirements, and
set `DATABASE_URL`, `LUMEN_JWT_SECRET` and `LUMEN_CORS_ORIGINS` in the same
PowerShell session:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
$env:DATABASE_URL = "postgresql://postgres:<password>@127.0.0.1:5433/lumen"
$env:LUMEN_JWT_SECRET = "<random value of at least 32 characters>"
$env:LUMEN_CORS_ORIGINS = "http://localhost:5000,http://127.0.0.1:5000"
uvicorn extended_api:app --reload --host 0.0.0.0 --port 8000 --access-log
```

`extended_api:app` creates the required account/session tables at startup.
`main:app` is a legacy development entrypoint with unauthenticated test
behavior; do not expose it or use it for the game clients.

Unit tests use a temporary SQLite database and do not require PostgreSQL:

```powershell
python -m unittest -v test_extended_api.py
```

For local PWA testing, create loginable demo accounts and game saves in the
configured database:

```powershell
docker compose exec -T api python seed_demo.py --create-login-accounts 2
```

The command uses reserved `example.test` email addresses, random passwords,
and demo-only game progress. It refuses to overwrite an existing demo email
and prints each password once; keep the output private. Use only with a
development database.

## Authentication and persistence

- `POST /auth/register` creates a local account and returns access/refresh
  tokens.
- `POST /auth/login` verifies email and password.
- `POST /auth/refresh` rotates a single-use refresh token.
- `POST /auth/logout` revokes the submitted refresh token.
- `GET /auth/me` returns the authenticated account.
- `PUT /auth/password` changes the password for the authenticated account.

Passwords are hashed with scrypt; refresh tokens are stored as hashes.
Access tokens are signed using `LUMEN_JWT_SECRET` and expire after 15 minutes.
Refresh tokens rotate and expire after 30 days. Password recovery by email is
not enabled until an SMTP delivery service is configured.

The API scopes accounts, game saves, companion data and settings by the local
account's UUID. Initial companion data and preferences are stored in PostgreSQL
when the account is first accessed; subsequent reads in Flutter, the PWA and
Unity use the persisted API data. The game's save data is the source for scene,
checkpoint, level, experience, unlocked zones and playtime in `/me/progress`;
the response includes the IDs of unlocked zones for client-side notifications.
The PWA polls the save timestamp every five seconds while visible and downloads
inventory and achievements when a new save is detected.

Push subscriptions are stored per account in PostgreSQL. With
`LUMEN_VAPID_PRIVATE_KEY` and `LUMEN_VAPID_SUBJECT` configured, the API sends a
generic notification after a game save is updated. Stale subscriptions (HTTP
410/404) are removed. Subscriptions are accepted only from the known FCM,
Mozilla, Apple and Windows Push endpoint hosts. Push delivery is disabled until
the base64-encoded DER private key and matching public key in the PWA are
configured. Generate the pair with `python generate_vapid_keys.py`; copy the
private key value to the API's `LUMEN_VAPID_PRIVATE_KEY` environment variable.
Keep the private key only in the API's secret manager.

## REST routes

Protected routes require `Authorization: Bearer <access_token>`.

| Method | Route | Use |
| --- | --- | --- |
| GET | `/health` | API status |
| GET | `/version` | API/client versions |
| POST | `/auth/register` | Create account |
| POST | `/auth/login` | Sign in |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/logout` | Revoke refresh token |
| GET | `/auth/me` | Current account |
| PUT | `/auth/password` | Change password |
| GET | `/me` | Account associated with the player |
| GET | `/items` | Item catalog |
| GET, POST | `/me/saves` | List/create game saves |
| GET, PUT, DELETE | `/me/saves/{id}` | Read/update/delete a save |
| GET, PUT | `/me/settings` | Read/update preferences |
| GET, PUT | `/me/mobile/{feature}` | Read/update companion feature data |
| PUT, DELETE | `/me/push-subscriptions` | Register/remove browser Push subscription |
| GET | `/me/progress` | Game progress summary |
| GET | `/leaderboard?scope=global\|friends\|weekly` | Leaderboard |

Save updates include `{ "version": <version_read>, "data": <game_state> }`.
The server increments the version and returns `409 Conflict` if another session
saved first. The game sends `unlocked_achievements` in its save; the API reflects
those IDs in `/me/mobile/achievements` and `/me/progress`. Inventory updates only
accept item IDs present in `/items`.
Unity generates `items.json`; include it beside `main.py` when the catalog is
needed in the API container.

## Configure clients

Set every client to the same API host:

- PWA: `lumen_pwa/config.js` → `apiBaseUrl`.
- Flutter: `--dart-define=LUMEN_API_BASE_URL=http://<PC-IP>:8000`.
- Unity: `Assets/Scripts/Services/ApiConfig.asset` → API URL.

Create accounts in Flutter or the PWA; Unity currently supports signing into
an existing account. Unity stores its refresh token in `PlayerPrefs` for this
development setup, so replace that with platform secure storage before
distributing a production build.

For Flutter on a physical Android device attached over USB, either use the
computer's LAN IP or create a reverse tunnel:

```powershell
adb reverse tcp:8000 tcp:8000
```

The local HTTP setup is for development only. Use HTTPS and a managed
`LUMEN_JWT_SECRET` for deployments. See `lumen_pwa/README.md` for the Netlify
and Render deployment checklist and VAPID key handling.
