# Design

This is the low-level design: roles, states, tables, and the rules between them. It is the contract for the later schema and API. Those are not created yet.

## Roles

| Role | Can do | Cannot do |
| --- | --- | --- |
| Customer | Request a service, track their jobs, review a completed job | See a technician directory or pick a technician |
| Dispatcher | See category queues, run scheduling, confirm or override | Change a skill to approved by uploading a file |
| Admin | Review skill documents and approve or reject each skill | Silently change a completed job |
| Technician | Accept or reject an assigned job, update status, report delay or unavailability | Edit their verified skill status |

## Job states

`PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `UNASSIGNED`.

Unassigned work also has a reason class:

- `CURRENTLY_INFEASIBLE` — nothing fits right now; try again when someone frees up.
- `IMPOSSIBLE_WITH_CURRENT_RESOURCES` — no permitted technician can meet the requirement.
- `PENDING_REVIEW` — a person must decide or authorize overtime.

Illegal moves are rejected. A completed job does not return to pending. A cancelled job does not become completed. A technician cannot start a job that is not assigned and accepted.

Every move stores an actor, a timestamp, and a reason.

## Priority

The customer's urgency answer is an input. Rules set `EMERGENCY`, `HIGH`, `MEDIUM`, or `LOW` from safety, severity, impact, and the deadline. Inconsistent answers are flagged. A possible safety emergency is still escalated, with on-screen safety guidance, while the dispatcher reviews it.

Priority changes the order and the penalty for leaving a job unassigned. It does not skip skill, zone, or shift checks.

## Tables

One fact lives in one place. A job points at a customer and a service. An assignment points at a technician.

- `users`, `customers`, `technicians`
- `service_categories`, `services`, `skills`, `service_skill_requirements`
- `technician_skills` with status `PENDING`, `APPROVED`, `REJECTED`, or `EXPIRED`
- `technician_documents`, `skill_assessments`, `skill_verification_events`
- `service_zones` with polygons, `technician_service_zones`, technician location points
- `technician_shifts`, `technician_breaks`, `technician_unavailability`
- `jobs`, `job_requirements`, `job_attachments`, `job_status_history`, `priority_assessments`
- `assignments` with planned start, planned end, travel seconds, score, and source `OPTIMIZER` or `DISPATCHER_OVERRIDE`
- `scheduling_runs`, `scheduling_run_jobs`, `scheduling_run_assignments`, `scheduling_run_rejections`
- `notifications`, `feedback`, `feedback_tags`, `audit_logs`, `company_policies`, `travel_estimates`

Active assignments for one technician cannot overlap. That rule is a Postgres exclusion constraint on the time range, using `btree_gist`, not a check done only in JavaScript.

`travel_estimates` records whether the number came from `ROAD` or `ESTIMATE`.

## Notifications

Each alert is inserted before any delivery attempt.

| Event | Company | Technician | Customer |
| --- | --- | --- | --- |
| Request submitted | In-app | No message | In-app, WhatsApp, SMS. No technician name. |
| Assignment confirmed | In-app | In-app | In-app, WhatsApp, SMS, including ETA |
| Accept, delay, reassignment, complete, feedback | In-app when the dispatcher must act | In-app | In-app, WhatsApp, SMS |

WhatsApp uses approved templates on the official Cloud API. SMS uses a registered sender and a registered content template. Tests check the stored message. They do not call Meta.

## Scheduling snapshot

The optimizer receives a copy of the horizon, not a live database connection:

- open jobs and their windows, duration, priority, and required skills
- eligible technicians, shifts, breaks, and existing locked intervals
- travel minutes between consecutive stops
- weights from `company_policies`

It returns a proposal. Node rechecks the live database before confirm.

## Skill rule

Uploading a certificate does not approve a skill. Approval is per skill, with an audit row. Safety-critical work uses only skills the company policy marks as approved.

## Feedback

One review per completed job, from the customer on that job. Ratings cover quality, punctuality, professionalism, communication, and overall satisfaction. A single low rating does not remove a technician. Feedback may be a small soft weight in a later run.
