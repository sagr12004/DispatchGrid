# Architecture

DispatchGrid is a modular application with one product API and one optimizer process. It is not a set of microservices.

```mermaid
flowchart LR
  browser[React SPA] --> api[Node Express API]
  api --> db[(PostgreSQL and PostGIS)]
  api --> opt[Python FastAPI and CP-SAT]
  api --> route[pgRouting road graph in the same database]
  api --> wa[WhatsApp Cloud API]
  api --> sms[SMS provider]
  api --> sock[Socket.IO]
  sock --> browser
```

The browser never calls the optimizer, the database, WhatsApp, or the SMS provider. Node is the only public API.

## Responsibilities

| Piece | Owns | Does not own |
| --- | --- | --- |
| React SPA | Customer marketplace, dispatcher desk, technician schedule | Assignment decisions |
| Node API | Auth, jobs, validation, transactions, notifications | Solving the schedule |
| PostgreSQL | Records, zones, overlap protection | Road travel time |
| PostGIS | Zone membership and radius search | Drive time |
| pgRouting | Shortest road path and estimated duration over the OpenStreetMap graph | Live traffic, technician skill |
| Python CP-SAT | A feasible or optimal plan for the horizon | Saving that plan as confirmed |
| Socket.IO | Live in-app alerts after the database commit | WhatsApp or SMS |
| WhatsApp and SMS | Customer phone messages | Company or technician alerts |

## Request path

1. The customer submits a service request. Node validates it, stores a `PENDING` job, and writes notification rows.
2. The dispatcher app receives an in-app alert. The customer receives an acknowledgement in the app, on WhatsApp, and by SMS. The message has no technician name.
3. Opening the request loads technicians in that zone, or a neighboring zone, who have the required skill and a shift that could fit the job.
4. Node asks pgRouting for road minutes and caches them in `travel_estimates`. Before the road graph is imported, Node stores a labeled distance estimate and the screen says `ESTIMATE`.
5. Node sends a snapshot to `POST /optimize` on the local Python service: candidates, travel minutes, shifts, and jobs that must not move.
6. Python returns assignments, times, a status, and reasons. Status is `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, or `UNKNOWN`. A time limit is never reported as optimal.
7. Node saves the scheduling run. The previous confirmed schedule stays in place.
8. The dispatcher confirms, picks another eligible person, or overrides with a reason.
9. Confirm runs in a database transaction. Node locks the technician window and rechecks skill, zone, shift, and overlap.
10. After commit, the technician gets an in-app alert. The customer gets the assignment and an arrival estimate in the app, on WhatsApp, and by SMS.

## Why two processes

OR-Tools CP-SAT has a supported Python API. It does not have a supported Node API. Socket.IO and the React client stay in TypeScript. The optimizer is a localhost HTTP service, not a separately deployed platform.

## What stays frozen

Completed jobs and jobs already in progress are inputs to the solver, not decisions. Recovery may move only future jobs that have not started.

## Failure behavior

- If the solver crashes, the run is marked `UNKNOWN` and the confirmed schedule is unchanged.
- If WhatsApp or SMS is not configured, the customer message is stored on the notification row and is not sent over the network.
- If the road graph is missing, scheduling continues with a labeled distance estimate.
- Two dispatchers cannot commit overlapping work for the same technician. The database exclusion constraint rejects the second insert.

## Local shape

Everything runs natively on Windows 11 from PowerShell: PostgreSQL as a Windows service, plus `npm run dev` for the API, `npm run dev` for the UI, and `uvicorn` for the optimizer. Docker and containers are not used anywhere in this project, so road routing lives inside PostgreSQL through pgRouting rather than an OSRM container.
