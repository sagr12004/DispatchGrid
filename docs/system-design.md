# System design

This note separates three sources:

1. Topics checked against Ankit Jain's published episode descriptions.
2. Industry practice from official engineering docs.
3. The choice for DispatchGrid.

`https://github.com/xDAnkit/system-design` returned 404 on 30 Oct 2026. His GitHub account [github.com/xDAnkit](https://github.com/xDAnkit) exists and does not contain that repository. The series used here is his System Design S1 material:

- Playlist: [System Design S1](https://www.youtube.com/playlist?list=PLSvDIozU0pRk)
- Episode 1 description: HLD versus LLD, how to pick a database, CAP, vertical versus horizontal scaling, backup, archival, and security basics. Video: [Episode 1](https://www.youtube.com/watch?v=DCYaJb8Bzdk). His write-up: [LinkedIn](https://www.linkedin.com/posts/xdankit_ankitsays-systemdesign-claude-activity-7512489607029006336-MizS).
- Episode 2 description: vertical scaling, k6 load tests, Express versus Fastify versus NestJS versus Go, PM2 cluster mode, compression, and Nginx caching. Video linked from episode 1: [Episode 2](https://www.youtube.com/watch?v=PMD1fat6QdY). His write-up: [LinkedIn](https://www.linkedin.com/posts/xdankit_ankitsays-systemdesign-ai-activity-7511307916524728320-Pi0m).
- Episode 4 description: Bloom, Cuckoo, XOR, and binary fuse filters for huge membership tests. [LinkedIn](https://www.linkedin.com/posts/xdankit_systemdesign-ankitsays-systemdesign-activity-7515269115624816641-EexZ).

These notes come from his episode descriptions, not from a full transcript.

## Verified from his material, and what we do with it

| Concept | Meaning | DispatchGrid now | Later |
| --- | --- | --- | --- |
| HLD versus LLD | HLD is the boxes and the flows. LLD is states, tables, and rules. | [architecture.md](architecture.md) is HLD. [design.md](design.md) is LLD. | Keep them updated when the schema changes. |
| Pick the database, including CAP | Choose the store for the consistency the business needs. | Assignments must not overlap. We pick a single PostgreSQL primary: consistent for that constraint. We do not pick an eventually consistent store. | A read replica only if dispatchers outgrow one machine. |
| Vertical versus horizontal scaling | Vertical means a bigger machine or more cores. Horizontal means more machines. | One laptop. Give CP-SAT a small worker count inside one Python process. Do not start a Node cluster. | Measure with k6 before adding processes. His episode 2 shows that more cores do not help a single Node process until you measure. |
| Backup and archival | Keep a copy, and move old data out of the hot path. | A `pg_dump` of the local database is the backup. | Archival of old completed jobs after the prototype. |
| Security basics | Auth, secrets, and limiting who can see data. | Role checks on the server. Secrets in environment variables. Uploads are not public URLs. | Rate limits and a security review when the API exists. |
| Compression and Nginx cache | Shrink responses and cache them at a proxy. | Not installed. Schedule payloads for 100 jobs are small. | Nginx only if a load test shows the network is the bottleneck. |
| PM2, Grafana, Prometheus, k6 | Run and measure a Node process. | Not installed. They would compete for the 8 GB. | A short k6 script after the API exists. Dashboards wait. |
| Bloom-style filters | Fast "maybe present" checks on huge sets. | Not used. The technician table is small and must be exact. | Only if the directory reaches a size where an exact index is no longer enough. |

## Industry practice, with sources

| Practice | Source | Use now |
| --- | --- | --- |
| Few slow end-to-end tests, many smaller tests | [Google Testing Blog](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html) | Unit tests on rules, integration tests on a real test database, two browser journeys. |
| Timeouts and honest solver status | [CP-SAT](https://developers.google.com/optimization/cp/cp_solver) returns `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `MODEL_INVALID`, or `UNKNOWN` | A 10 second limit. Timeout is not called optimal. |
| Idempotency | Same client retry must not create two jobs | An idempotency key on job create. |
| Single points of failure | [AWS Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html) describes failure isolation. We are not deploying on AWS. | The laptop is one machine. We isolate failure by not letting a crashed solver overwrite the confirmed schedule. |
| Index the geo filter | [ST_DWithin](https://postgis.net/docs/ST_DWithin.html) uses bounding-box indexes | GiST indexes on zone polygons and technician points. |

## Our recommendations

- Start with one Node process and one Python process. Horizontal scaling, sharding, and a load balancer are future options, not prototype features.
- Cache travel minutes in `travel_estimates`. Do not add Redis to cache a few hundred pairs.
- Confirm uses a transaction, row locks, and an exclusion constraint. That is the concurrency design.
- Health is simple: Node checks Postgres with a query, and checks the optimizer with a localhost `/health` call, each with a timeout.
- The system can evolve by splitting read traffic or running a second API instance. Socket.IO would then need a shared adapter. That is the point where Redis becomes justified. It is not justified now.

## Scale at which the simple design stops being enough

| Change | When it becomes useful | Cost |
| --- | --- | --- |
| More CP-SAT workers | Solver time dominates on a larger horizon | Uses the CPU the UI also needs |
| Read replica | Many people only viewing calendars | Lag and another Postgres process |
| Second API instance | One Node process saturates | Sticky sessions or a Socket.IO adapter |
| Partitioning old jobs | Years of history slow the hot queries | More migration complexity |
| Sharding | Far beyond one city and one company | The wrong demo for this project |

None of those are part of the first build.
