# DispatchGrid

Intelligent workforce scheduling and recovery for a field-service company. Customers request electrical, plumbing, or AC work. They do not choose a technician. The dispatcher confirms every assignment.

Built so far: the design documents, the database schema and migrations, and the authentication and access-control layer. The scheduling engine and the three dashboards are not built yet.

## Documents

| Document | What it answers |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | How the pieces connect |
| [docs/design.md](docs/design.md) | Data, states, and module boundaries |
| [docs/tech-stack.md](docs/tech-stack.md) | Chosen tools, versions, and what was rejected |
| [docs/system-design.md](docs/system-design.md) | Scale, reliability, and what we deliberately leave out |
| [docs/how-it-works.md](docs/how-it-works.md) | The business workflow from request to recovery |
| [docs/authentication.md](docs/authentication.md) | Passwords, tokens, and the permission matrix as built |
| [docs/test-report.md](docs/test-report.md) | Which tests exist, which have actually run |

## What is already on this laptop

Checked on 30 Oct 2026:

| Tool | Status |
| --- | --- |
| Node.js 24.19.0 and npm 11.17.0 | Installed |
| Git 2.55.0 | Installed |
| Python 3.14.7 via `py -3` | Installed. The `python` command still points at the Microsoft Store alias. Use `py -3` or `.venv\Scripts\python.exe`. |
| PostgreSQL 18, service `postgresql-x64-18` | Installed and running |
| PostGIS 3.6.2 and pgRouting 4.0.1 | Installed into the PostgreSQL extension folder |
| Project virtualenv `.venv` | Created for FastAPI and OR-Tools |

OR-Tools 9.15 supports Python 3.9 through 3.14, so the installed 3.14 interpreter is acceptable. A separate Python 3.12 install is not required.

## Still to set up before the app can schedule on a map

1. **Road graph import** with `osm2pgrouting`, which ships inside the same PostGIS bundle. Load a clipped Mysore and Bengaluru map, not a full India extract. Until the graph is loaded, travel figures must be labeled as estimates, not road routes. No Docker is involved.
2. **WhatsApp Cloud API and an SMS sender account**, only for live customer texts. Without those keys, customer messages are stored locally and shown in the app.

## No containers

This project runs natively on Windows 11 through PowerShell. Docker, Docker Compose, containers, and cloud deployment are not used. PostgreSQL runs as the Windows service `postgresql-x64-18`. Road routing runs inside PostgreSQL through pgRouting instead of an OSRM container.

## Local Python packages

From this folder:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -c "import fastapi, ortools; print('optimizer deps ok')"
```

`requirements.txt` pins FastAPI, Uvicorn, and OR-Tools.

## Database layer (Phase 4)

The schema lives in `backend/src/db/schema/` as eight files grouped by subject, with the generated SQL in `backend/src/db/migrations/0000_initial_schema.sql`.

Two rules are enforced by PostgreSQL itself rather than by JavaScript, because only the database can stop a race between two dispatchers:

- `assignments_no_overlap`, an `EXCLUDE USING gist` constraint, so one technician cannot hold two overlapping live assignments.
- `jobs_idempotency_unique`, so a double-tapped submit creates one job.

Both `dispatchgrid` and `dispatchgrid_test` are created and migrated. To rebuild from scratch:

```powershell
cd "c:\Users\upadh\OneDrive\Desktop\DispatchGrid\backend"
npm install              # once
npm run db:setup         # creates dispatchgrid and dispatchgrid_test
npm run db:migrate       # extensions, tables, then the exclusion constraint

$env:NODE_ENV="test"; npm run db:migrate   # prepare the test database
$env:NODE_ENV="test"; npm test             # the whole suite
```

`npm run db:migrate` applies `0001_extensions.sql`, then the generated tables, then `0002_constraints.sql`. Tests run against `dispatchgrid_test` so development data is never touched.

`npm run db:generate` also runs `src/db/fix-generated-sql.ts`, because drizzle-kit does not know the PostGIS geography type and writes it as a quoted identifier that PostgreSQL rejects.

If the postgres password is ever lost, `scripts/reset-postgres-password.ps1` resets it and writes the new one into `.env`. It needs an Administrator PowerShell.

## Authentication (Phase 5)

Passwords use scrypt from Node's own crypto module. Sessions are a 15-minute access token in the `Authorization` header plus a rotating 30-day refresh token in an httpOnly cookie, stored server side as a hash so a leaked database row cannot be replayed. Access rules live in one permission matrix, `backend/src/auth/permissions.ts`, and routes ask for a permission rather than a role.

A customer holds no technician permission of any kind, which is where the project's central rule is enforced. [docs/authentication.md](docs/authentication.md) explains the reasoning.

```powershell
cd "c:\Users\upadh\OneDrive\Desktop\DispatchGrid\backend"
npm run dev       # API on http://localhost:4000
```

## Notification rule

- Customer: in-app, WhatsApp, and SMS.
- Company dispatcher: in-app only.
- Technician: in-app only, and only after the dispatcher confirms the assignment.

## What this repository does not claim yet

**80 tests have actually run and all pass**, against PostgreSQL 18.6 with PostGIS 3.6.2: password hashing, token handling, the permission matrix, the database constraints, and the whole login flow. See [docs/test-report.md](docs/test-report.md); nothing there is marked Pass unless it was executed.

There is no scheduling engine, no notification delivery and no user interface yet. The documents describe the system that will be built as later phases are approved.
