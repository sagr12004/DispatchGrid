# Test report

Only tests that were actually executed are marked Pass. Everything else says Not run, with the reason.

**Last run:** 30 Oct 2026, 18:43, by `$env:NODE_ENV="test"; npm test`, against PostgreSQL 18.6 with PostGIS 3.6.2.

| | Count |
| --- | --- |
| Executed and passing | 80 |
| Failing | 0 |
| Not run | 0 |
| Open defects | 0 (1 found and fixed, see below) |

Whole suite: 19.55s. The database tests dominate that, because each one truncates its tables and rebuilds fixtures so no case inherits another's state.

## Defect found during Phase 4 and 5 verification

| ID | Found in | Symptom | Cause | Fix | Retest |
| --- | --- | --- | --- | --- | --- |
| D-01 | `0000_initial_schema.sql` | `npm run db:migrate` failed on `CREATE TABLE service_zones` with "type geography(MultiPolygon, 4326) does not exist" | drizzle-kit does not know the PostGIS geography type, so it wrote it as a quoted identifier. PostgreSQL then searched for a type whose literal name was that whole string. | `src/db/fix-generated-sql.ts` unquotes geography types, and `npm run db:generate` now runs it automatically so the committed SQL is correct | Migration applied cleanly to both databases; all 16 constraint tests pass |

This is a good argument for running migrations rather than trusting generated output. The schema typechecked and the SQL looked right; only executing it exposed the problem.

## Executed: unit tests, no database

| ID | Module | Type | Scenario | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- | --- |
| PW-01 | Password | Unit | Hash a password | Stored value does not contain the password | As expected | Pass |
| PW-02 | Password | Unit | Verify the correct password | True | As expected | Pass |
| PW-03 | Password | Unit | Verify a wrong password and an empty one | False | As expected | Pass |
| PW-04 | Password | Unit | Hash the same password twice | Two different stored values, both verify | As expected | Pass |
| PW-05 | Password | Unit | Verify against a damaged stored value | False, not a thrown error | As expected | Pass |
| PW-06 | Password | Unit | Detect a hash written with weaker settings | Flagged for rehash | As expected | Pass |
| TK-01 | Tokens | Unit | Sign and verify an access token | User id and role survive the round trip | As expected | Pass |
| TK-02 | Tokens | Unit | Token signed with an attacker's secret | Rejected | As expected | Pass |
| TK-03 | Tokens | Unit | Payload edited to role ADMIN after signing | Rejected | As expected | Pass |
| TK-04 | Tokens | Unit | Expired access token | Rejected | As expected | Pass |
| TK-05 | Tokens | Unit | Token issued for another audience | Rejected | As expected | Pass |
| TK-06 | Tokens | Unit | Empty string and `a.b.c` | Rejected, not a crash | As expected | Pass |
| TK-07 | Tokens | Unit | Access token lifetime | 30 minutes or less | As expected | Pass |
| TK-08 | Tokens | Unit | Issue a refresh token | Hash stored differs from the token returned | As expected | Pass |
| TK-09 | Tokens | Unit | Issue 200 refresh tokens | 200 distinct values | As expected | Pass |
| TK-10 | Tokens | Unit | Refresh token expiry | Between 1 and 60 days | As expected | Pass |
| RB-01 | Permissions | Unit | Customer reads the technician directory | Denied | As expected | Pass |
| RB-02 | Permissions | Unit | Customer sees who is assigned to their own job | Denied | As expected | Pass |
| RB-03 | Permissions | Unit | Customer proposes or confirms an assignment | Denied | As expected | Pass |
| RB-04 | Permissions | Unit | Any customer permission mentioning "technician" | None exist | As expected | Pass |
| RB-05 | Permissions | Unit | Customer raises, tracks, cancels, reviews own work | Allowed | As expected | Pass |
| RB-06 | Permissions | Unit | Customer reads every job | Denied | As expected | Pass |
| RB-07 | Permissions | Unit | Dispatcher reads technicians, proposes, confirms | Allowed | As expected | Pass |
| RB-08 | Permissions | Unit | Dispatcher verifies a skill or edits policy | Denied | As expected | Pass |
| RB-09 | Permissions | Unit | Technician reads own work, updates status | Allowed | As expected | Pass |
| RB-10 | Permissions | Unit | Technician browses other technicians or the queue | Denied | As expected | Pass |
| RB-11 | Permissions | Unit | Technician assigns work to itself | Denied | As expected | Pass |
| RB-12 | Permissions | Unit | Admin holds every dispatcher permission | All allowed | As expected | Pass |
| RB-13 | Permissions | Unit | Admin verifies skills, reads audit, sets policy | Allowed | As expected | Pass |
| RB-14 | Permissions | Unit | An invented permission name | Denied | As expected | Pass |
| RB-15 | Permissions | Unit | Every declared permission reaches some role | No orphans | As expected | Pass |
| AZ-01 | Authorize | Integration | Dispatcher hits a guarded route | 200 | As expected | Pass |
| AZ-02 | Authorize | Integration | Customer hits the technician directory | 403 with code FORBIDDEN | As expected | Pass |
| AZ-03 | Authorize | Integration | Technician hits the technician directory | 403 | As expected | Pass |
| AZ-04 | Authorize | Integration | Nobody signed in | 401 with code UNAUTHENTICATED | As expected | Pass |
| AZ-05 | Authorize | Integration | Body of a 403 reply | Does not name the missing permission | As expected | Pass |
| AZ-06 | Authorize | Integration | Admin hits an admin-only route | 200 | As expected | Pass |
| AZ-07 | Authorize | Integration | Dispatcher hits an admin-only route | 403, role checked exactly | As expected | Pass |

## Executed: database rules, against the real test database

Deliberately not mocked. An exclusion constraint and refresh-token rotation are about what PostgreSQL actually stores, so a mock would prove nothing about the behaviour we depend on.

| ID | Module | Type | Scenario | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- | --- |
| DB-01 | Extensions | Integration | PostGIS, btree_gist and pgRouting present | All three installed | As expected | Pass |
| DB-02 | Assignments | Integration | Second overlapping assignment for one technician | Rejected by the database | As expected | Pass |
| DB-03 | Assignments | Integration | Work that ends exactly when the next begins | Allowed | As expected | Pass |
| DB-04 | Assignments | Integration | Two technicians in the same hour | Allowed | As expected | Pass |
| DB-05 | Assignments | Integration | Overlap with a rejected assignment | Allowed, rejected work is ignored | As expected | Pass |
| DB-06 | Assignments | Integration | Assignment ending before it starts | Rejected | As expected | Pass |
| DB-07 | Assignments | Integration | Dispatcher override with no reason | Rejected | As expected | Pass |
| DB-08 | Assignments | Integration | Two simultaneous transactions confirm the same slot | Exactly one commits | As expected | Pass |
| DB-09 | Jobs | Integration | Same idempotency key sent twice | Second rejected | As expected | Pass |
| DB-10 | Jobs | Integration | UNASSIGNED job carrying a reason class | Accepted | As expected | Pass |
| DB-11 | Notifications | Integration | In-app to the company, WhatsApp to a customer | Both allowed | As expected | Pass |
| DB-12 | Notifications | Integration | WhatsApp addressed to the company | Rejected | As expected | Pass |
| DB-13 | Spatial | Integration | Technician inside a radius via ST_DWithin | Found | As expected | Pass |
| DB-14 | Spatial | Integration | Technician outside the radius | Excluded | As expected | Pass |
| DB-15 | Jobs | Integration | Time window order and positive duration | Enforced | As expected | Pass |
| DB-16 | Jobs | Integration | UNASSIGNED job with no reason class | Rejected | As expected | Pass |

DB-08 is the one worth re-reading. Two transactions open at once, both pick the same technician and the same hour, and both try to commit. One succeeds and one is refused. No amount of checking in JavaScript can promise that, because both requests would pass their check before either committed.

## Executed: login flow end to end

| ID | Module | Type | Scenario | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- | --- |
| AU-01 | Register | Integration | Create a customer | Account and profile row created | As expected | Pass |
| AU-02 | Register | Integration | Response body | Contains no password hash | As expected | Pass |
| AU-03 | Register | Integration | Stored row | Holds a hash, not the password | As expected | Pass |
| AU-04 | Register | Integration | Second account on the same email | 409, still one account | As expected | Pass |
| AU-05 | Register | Integration | Same email in different letter case | 409 | As expected | Pass |
| AU-06 | Register | Integration | Password under 12 characters | 400 VALIDATION_FAILED | As expected | Pass |
| AU-07 | Register | Integration | Malformed email | 400 | As expected | Pass |
| AU-08 | Register | Integration | Caller sends `role: ADMIN` | Ignored, stored as CUSTOMER | As expected | Pass |
| AU-09 | Login | Integration | Correct credentials | Access token plus httpOnly cookie | As expected | Pass |
| AU-10 | Login | Integration | Response body | Refresh token absent from it | As expected | Pass |
| AU-11 | Login | Integration | Stored session row | Hash differs from the token sent | As expected | Pass |
| AU-12 | Login | Integration | Wrong password | 401 | As expected | Pass |
| AU-13 | Login | Integration | Unknown email versus wrong password | Identical status and body | As expected | Pass |
| AU-14 | Login | Integration | Suspended account, correct password | 403 ACCOUNT_NOT_ACTIVE | As expected | Pass |
| AU-15 | Current user | Integration | Valid access token | User and permission list returned | As expected | Pass |
| AU-16 | Current user | Integration | No token | 401 | As expected | Pass |
| AU-17 | Current user | Integration | Suspended after signing in | 403 at once, not at token expiry | As expected | Pass |
| AU-18 | Current user | Integration | Account deleted after signing in | 401 | As expected | Pass |
| AU-19 | Refresh | Integration | Valid refresh cookie | New access token | As expected | Pass |
| AU-20 | Refresh | Integration | Reuse the rotated-away token | 401 | As expected | Pass |
| AU-21 | Refresh | Integration | Replay a used token | Every session for that user revoked | As expected | Pass |
| AU-22 | Refresh | Integration | No cookie | 401 | As expected | Pass |
| AU-23 | Refresh | Integration | Invented token | 401 | As expected | Pass |
| AU-24 | Refresh | Integration | Expired token | 401 | As expected | Pass |
| AU-25 | Logout | Integration | Refresh after logout | 401 | As expected | Pass |
| AU-26 | Logout | Integration | Logout with no session | 204, so the client can always clear state | As expected | Pass |

## To run them again

```powershell
cd "c:\Users\upadh\OneDrive\Desktop\DispatchGrid\backend"
$env:NODE_ENV="test"; npm test
```

## Notes on coverage

Line coverage is not reported, because it measures which lines ran rather than which rules hold. The cases above are chosen by risk: every one of them corresponds to a way the system could cause real harm — a technician double-booked, a customer shown a technician's identity, a stolen session continuing to work, a login form used to discover which email addresses have accounts.
