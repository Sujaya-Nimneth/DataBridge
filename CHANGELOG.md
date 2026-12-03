# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **Admin user lifecycle endpoints & UI (`PATCH /api/admin/users/{id}`, `POST /api/admin/users/{id}/revoke-sessions`).**
  Administrators can promote/demote roles, activate/deactivate accounts (which
  immediately revokes all outstanding refresh tokens), and revoke user sessions
  from `/admin/users` (with self-demotion/self-deactivation blocked with 400).
- **Transfer history cleanup (`DELETE /api/transfers/{id}`), pagination, and one-click re-run.**
  Terminal transfers (`completed`, `failed`, `cancelled`) can be deleted from the
  list or detail view, `Transfers` adds a `Pending` tab + `Load more` pagination,
  and `TransferDetail` adds a `Re-run transfer` action that pre-fills the wizard.
- **Root `Makefile`** (`check`, `test`, `lint`, `format`, `dev`, `demo`) plus expanded
  discovery/script/admin/page test suites raising the backend coverage floor from
  70% to **80%**.

### Changed

- **Completed full Astryx migration and retired `frontend/src/index.css`.**
  Migrated `Dashboard`, `Monitoring`, `Connections`, `Explorer`, `Transfers`,
  `TransferDetail`, and `ErrorBoundary` onto `@astryxdesign/core` primitives and
  replaced the legacy stylesheet with a minimal token-backed `frontend/src/app.css`
  (`@layer reset, astryx-base, astryx-theme, app;`).
- **Connection deletion preserves transfer history.** Deleting idle connections
  (`pending`/`running` transfers still block with 409) now succeeds cleanly while
  preserving `source_connection_name` / `target_connection_name` snapshots on
  historical `transfer_jobs` (`SET NULL` FKs, Alembic revision `0003`).
- **Performance & worker reliability.** Batched schema table-count queries,
  fixed LRU eviction in `EngineCache`, added missing FK/timestamp indexes and
  `BigInteger` row counters (Alembic revision `0004`), typed monitoring response
  schemas, added Celery `acks_late`/`reject_on_worker_lost`, and added scheduled
  expired refresh-token cleanup.

### Fixed

- **Auth, transfers, monitoring, and explorer correctness fixes.** Added single-flight
  401 token refresh lock, real server-side logout revocation, email normalization,
  bcrypt 72-byte length guard, commit-before-Celery dispatch, PostgreSQL-to-MySQL
  JSONB/ARRAY/UUID serialization and TEXT PK chunking, UTC-safe 7-day Monitoring
  buckets, `"All time"` status distribution label, and inline failed connection
  test messages.
- **Node 22 alignment & security dependencies.** Updated Dockerfiles, Compose dev
  config, and CI to Node 22; patched frontend `cross-spawn` / `react-router`
  advisories (`npm audit --audit-level=high` clean).

### Security (Audit Hardening)

- **Configurable SSRF protection** on remote database connections (`app/network_safety.py`):
  always blocks link-local cloud metadata (`169.254.0.0/16`, `fe80::/10`,
  `metadata.google.internal`) and blocks private/loopback hosts + DataBridge's own
  database/Redis in production unless `ALLOW_PRIVATE_NETWORK_HOSTS=true` or listed
  in `ALLOWED_INTERNAL_HOSTS`.
- **SQL filter & session safety.** Parenthesized WHERE validation (`sql_utils.py`),
  read-only transactions, and `REMOTE_QUERY_TIMEOUT_MS` session timeouts for
  discovery/preview/source reads.
- **Proxy-aware Redis rate limiting & CSP.** `TRUSTED_PROXY_IPS`-validated forwarded
  headers for IP throttling (`app/rate_limit.py`) and hardened security/CSP headers
  in `frontend/nginx.conf`.

## [1.0.0-rc1] - Astryx Adoption & Design Terminal Refresh

### Changed

- **React 19, React Router v7, and Astryx component migration (`Data Terminal`).**
  Upgraded the frontend runtime to React 19 and React Router v7 and adopted
  `@astryxdesign/core` + `@astryxdesign/theme-neutral` (`0.7.16`) as the
  component system. Encoded the dark *Data Terminal* tokens (`IBM Plex Sans` +
  `JetBrains Mono` for literal code, `#171719`/`#131217` surfaces, `#4a8ad6` 1px
  selection bar, tabular figures, pale status pills, and no gradients, glass, or
  resting shadows) via a custom `defineTheme` build (`frontend/src/themes/databridge.ts`)
  and explicit CSS cascade layers (`layers.css`: `@layer legacy, reset, astryx-base, astryx-theme, app`).
  Migrated shell navigation (`AppShell`/`SideNav`), shared primitives (`Dialog`,
  `TabList`, `Badge`, `EmptyState`, `Skeleton`, `Banner`), and all eight routes
  while preserving URL state, polling, business logic, and WCAG 2.2 AA
  accessibility behaviors. See [`design/DESIGN-SYSTEM.md`](design/DESIGN-SYSTEM.md)
  and [`docs/adr/0005-react19-astryx-adoption.md`](docs/adr/0005-react19-astryx-adoption.md).
- Transfer detail is now a deep-linkable route (`/transfers/:id`) with live
  progress, computed rows/sec, a freshness/stale state, and execution logs,
  replacing the modal. Admin users moved from a Monitoring tab to
  `/admin/users`. The transfers list (`?status=`, `?new=1`), explorer
  (`?conn=&schema=&table=&tab=`) and monitoring (`?view=`) now keep their
  state in the URL.
- Rebuilt the dashboard, login, connections, explorer, transfers, transfer
  detail, monitoring and admin screens around one question each, with
  reusable loading/empty/error/stale/zero states, inline form validation,
  `Intl` formatting, module-scoped formatters, `:focus-visible` form states,
  and consistent copy.
- Accessibility tier committed to WCAG 2.2 AA
  ([`design/accessibility-requirements.md`](design/accessibility-requirements.md)):
  skip link, labelled main landmark, `aria-live` toasts, focus-visible
  everywhere, inline errors tied with `aria-describedby`, Escape/reduced
  motion, keyboard-operable backdrops and dialogs.
- Refreshed all nine `docs/screenshots/` captures from the redesigned
  production build (`1440×900`, including the transfer detail route, admin
  users route, and column-mapping wizard step), updated `design/ux/`,
  `design/VALIDATION.md`, `README.md`, and `docs/ARCHITECTURE.md`, and added a
  Node 22 `frontend-theme` job (`npm run theme:check` + `astryx doctor --built dist`)
  to `.github/workflows/ci.yml`.

### Fixed

- MySQL connections work again — PyMySQL was used everywhere but never
  declared as a dependency (`ModuleNotFoundError` on any MySQL path).
- `docker compose up --build` on a fresh clone now runs Alembic before
  serving traffic (one-shot `migrate` service); previously the API came
  up against an empty schema and the first login returned 500.
- README secret setup used a quoted heredoc, writing literal `$(...)`
  commands into `.env` as the actual secrets.
- Cancelled transfers can no longer be overwritten to `completed` by a
  late worker; status transitions are guarded.
- Invalid `status` filter on `GET /api/transfers` returns 422 instead of
  500.

### Security

- Replaced `python-jose` 3.3.0 (CVE-2024-33663/33664) with PyJWT, and
  upgraded all runtime dependencies with known advisories (pip-audit and
  npm audit both clean).
- SQL identifiers (schemas, tables, columns, mapping names) are
  validated against a conservative pattern and quoted with the target
  dialect's preparer — including in the Celery worker, which previously
  hand-built quoted SQL from unvalidated strings.
- Filter denylist extended with dangerous functions (`pg_sleep`,
  `benchmark`, `waitfor`, `load_file`, …).
- Rate limiting on register/login/refresh (disabled in DEBUG).
- Refresh tokens rotate on every use; reuse revokes all sessions;
  `POST /api/auth/logout` revokes server-side.
- Driver exception details no longer reach clients or the stored
  connection-test message.
- Startup fails fast on an invalid Fernet `ENCRYPTION_KEY` (previously
  silently derived a key from any input) and rejects placeholder-ish
  secrets outside DEBUG.

### Changed

- Transfers are atomic: rows stage in a per-job table and publish only
  on full success (rename, or transactional DELETE+INSERT); failures and
  cancellations leave the target untouched.
- MySQL sources stream with SSCursor instead of buffering whole tables.
- Cross-dialect type mapping (ARRAY/JSONB → JSON, UUID → CHAR(36)) and
  primary keys are carried to auto-created tables.
- Remote engines honour `ssl_enabled` and connect timeouts in the worker.
- `/health` probes PostgreSQL and Redis and returns 503 when they are
  down; production logs are structured JSON with request IDs.
- Compose: Postgres/Redis bound to localhost, `POSTGRES_PASSWORD`
  required, restart policies, memory limits, healthchecks, Celery Beat
  service reaping orphaned jobs.

### Added

- Column mapping UI in the transfer wizard (skip/rename columns).
- Confirmation dialogs for cancelling transfers and deleting connections.
- Inline per-field 422 error rendering; Explorer retry state.
- Connection activation (deactivate/reactivate; inactive connections are
  refused by discovery and transfers).
- Admin role enforcement with `GET /api/admin/users` and a Monitoring
  "Users" tab for admins.
- Quality gates: ruff (lint+format), mypy, ESLint, Prettier, pre-commit,
  pytest-cov (70% floor), Vitest frontend suite, pip-audit/npm-audit CI
  jobs, Dependabot.
- Demo stack (`docker-compose.demo.yml`) with seeded source/target
  databases.
- ADRs (docs/adr), CONTRIBUTING, SECURITY policy, testing guide, MIT
  LICENSE file.
