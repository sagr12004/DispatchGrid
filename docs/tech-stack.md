# Tech stack

Chosen on 30 Oct 2026 for a local prototype on an 8 GB Windows laptop. Prices and licenses below are from the project pages cited. They are not guesses about a vendor quote.

## Selected

| Layer | Choice | Version on this machine or pin | License | Local |
| --- | --- | --- | --- | --- |
| UI | React, TypeScript, Vite, Tailwind, shadcn/ui, React Router, TanStack Query | React 19, Vite 8, TypeScript 5.9+ when the app is created | MIT | Yes |
| Maps | Leaflet and OpenStreetMap tiles | Leaflet 1.9 | BSD-2-Clause. Map data is ODbL. Attribute OpenStreetMap. | Yes, for light demo use |
| API | Node.js, Express, Zod, Socket.IO | Node 24.19.0 is installed | MIT | Yes |
| Optimizer | Python, FastAPI, Uvicorn, OR-Tools CP-SAT | Python 3.14.7 via `py -3`. `ortools==9.15.6755` in `requirements.txt` | FastAPI MIT. OR-Tools Apache-2.0 | Yes, in `.venv` |
| Database | PostgreSQL | 18 is installed at `C:\Program Files\PostgreSQL\18` | PostgreSQL License | Yes |
| Spatial | PostGIS | Not installed yet. Installer index: [postgis.net/windows_downloads](https://postgis.net/windows_downloads/) | GPL-2.0 as a separate database extension | Yes, after install |
| Data access | Drizzle ORM and drizzle-kit, with SQL for geography | Added when the API is created | Apache-2.0 | Yes |
| Road time | pgRouting inside PostgreSQL, loaded with `osm2pgrouting` | pgRouting 4.0.1, shipped in the PostGIS 3.6.2 bundle | GPL-2.0, same as the PostGIS bundle | Yes, native Windows. No container |
| Shortest path in tests | Our own binary-heap Dijkstra | Written with the optimizer | Project code | Yes |
| Auth | Password hash in Node `scrypt`, httpOnly JWT, refresh-token hash in Postgres | When auth is built | Built into Node | Yes |
| Customer phone | WhatsApp Cloud API and an SMS provider | Keys in environment, never committed | Meta charges per delivered business message. See [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). Indian SMS needs TRAI registration: [advice to senders](https://trai.gov.in/advice-to-senders). | Calls the internet when keys exist |
| Files | Local `uploads/`, downloaded through an authorized route | — | — | Yes |
| Tests | Vitest, Supertest, pytest, Playwright | When the app is built | MIT | Yes |

OR-Tools status values and the integer-only model are documented at [CP-SAT solver](https://developers.google.com/optimization/cp/cp_solver). PostGIS radius checks use [ST_DWithin](https://postgis.net/docs/ST_DWithin.html). For geography, the distance is in meters and the call can use a spatial index. That distance is not a road time.

## Why these, briefly

- **PostgreSQL instead of MongoDB.** Overlapping assignments must fail inside a transaction. Postgres exclusion constraints do that. Documented at [exclusion constraints](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-EXCLUSION).
- **Drizzle instead of Prisma 6.** Geography columns in Prisma 6 are `Unsupported` and block normal writes. Prisma 8's PostGIS support was still a release candidate on 28 Oct 2026.
- **CP-SAT instead of Timefold or a greedy picker.** Skills, shifts, frozen in-progress jobs, and optional unassigned jobs are constraints. Timefold is Apache-2.0 but a Java runtime this laptop does not need. A score only builds a shortlist of about five technicians per job.
- **pgRouting instead of OSRM or Google Maps.** You ruled out Docker, and OSRM publishes no supported native Windows build. pgRouting arrives with the PostGIS bundle, runs inside the database we already need, and computes shortest paths over a real OpenStreetMap road graph loaded by `osm2pgrouting`. Its travel times come from road classes and assumed speeds, not live traffic. It is slower per query than OSRM, so results are cached in `travel_estimates`.
- **Socket.IO for the company and the technician. WhatsApp and SMS for the customer only.**
- **No Redis and no RabbitMQ.** One API process and a `scheduling_runs` row are enough for 20 technicians and 100 jobs.

## Rejected for this prototype

Docker, Docker Compose, and every container or cloud deployment. Your instruction on 30 Oct 2026: build and run everything natively on Windows 11 through PowerShell. Nothing in this project may require a container.

Also rejected: MongoDB, Google Maps, OSRM and its public demo server, Redis, RabbitMQ, Kafka, Kubernetes, Next.js, NestJS, unofficial WhatsApp Web clients, Firebase, and Auth0.

A full India map extract is rejected too. Karnataka's OpenStreetMap PBF was about 123 MB on 29 Oct 2026, and the road import still clips that down to the Mysore and Bengaluru boxes before `osm2pgrouting` runs.

## Hardware

Windows already uses several gigabytes; a live reading showed only 0.7 GB free of 7.3 GB. Postgres, Node, Vite, and the solver all run as ordinary Windows processes. No Docker Desktop and no WSL, so neither takes memory. The road graph lives in Postgres, which is running anyway.

## Packages downloaded in this step

`requirements.txt` installs FastAPI, Uvicorn, and OR-Tools into `.venv`. Node application packages are not installed yet, because the React and Express apps are not created yet.
