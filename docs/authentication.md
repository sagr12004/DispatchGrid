# Authentication and access control

This describes what is built in `backend/src/auth` and `backend/src/http`. Unlike the earlier documents, this one describes code that exists.

## Passwords

Passwords are hashed with **scrypt**, which is built into Node. Nothing extra is installed and there is no native module to compile on Windows.

scrypt is *memory-hard*: each guess needs a block of memory, not just processor time. That matters because an attacker with a graphics card can try billions of plain SHA-256 guesses per second, but cannot give each of those thousands of parallel cores 16 MB of its own.

| Setting | Value | Meaning |
| --- | --- | --- |
| N | 16384 | Cost. Roughly 16 MB and a few hundred milliseconds per hash. |
| r | 8 | Block size. |
| p | 1 | No parallelism, so one login uses one core. |

Stored as `scrypt$N$r$p$salt$hash`. The parameters travel with the hash, so they can be raised later without locking anyone out: `needsRehash` spots an old row and the password is re-hashed the next time that person signs in successfully.

Each hash has its own random 16-byte salt, so two people with the same password get different stored values and neither fact is visible.

Comparison uses `timingSafeEqual`, which always reads every byte. A normal `===` returns early at the first difference, and the time that saves is enough to leak the answer one byte at a time.

The minimum is **12 characters with no composition rules**. Forcing a symbol and a digit pushes people towards `Password1!`, which is predictable. Length is the property that actually resists guessing.

## Two kinds of token

| | Access token | Refresh token |
| --- | --- | --- |
| Form | Signed JWT | 32 random bytes |
| Lifetime | 15 minutes | 30 days |
| Sent in | `Authorization: Bearer` header | httpOnly cookie |
| Stored on the server | No | Yes, as a SHA-256 hash |
| Can be revoked | No | Yes |

The access token is short precisely because nothing can revoke it. A signed token stays valid until it expires, so 15 minutes is the longest an already-issued token can outlive a change.

The refresh token is long-lived but each one works **once**. Using it returns a new one and revokes the old, which is called rotation.

Hashing matters differently for the two secrets. A password needs a slow, memory-hard hash because people choose from a small set of likely passwords. A refresh token is 256 random bits, so there is no small set to guess through and plain SHA-256 is enough. The reason for hashing it at all is that someone reading the database still cannot use what they find.

## Replay means the token leaked

If a token that has already been used comes back, there are only two explanations: a copy was stolen, or there is a bug. Neither is safe to continue through, so **every session for that user is revoked** and they must sign in again.

This is intentionally harsh. The alternative is letting a thief and the real user take turns refreshing indefinitely, with nothing in the logs to separate them.

## Why the refresh token lives in a cookie

A cookie marked `httpOnly` cannot be read by JavaScript, so a script injected into the page cannot steal it. A token kept in `localStorage` can be read by any script that runs on the page.

`sameSite: lax` stops another website from triggering a refresh in the background using your browser's cookies. `secure` is switched on only in production, because local development has no HTTPS.

The access token is deliberately *not* in a cookie. It is held in memory by the web app and attached by hand to each request, which is what makes the API immune to cross-site request forgery: an attacker's page can make the browser send cookies, but cannot make it add a header.

## Permissions, not roles

Routes ask for a permission such as `assignment:confirm`, never for a role. `backend/src/auth/permissions.ts` is the only place that maps roles to permissions, so a rule change is one edit rather than a search through handlers.

Nothing is granted by default. There is no wildcard, and no ranking where a senior role silently inherits a junior one — admin repeats the dispatcher list explicitly.

| Role | Holds |
| --- | --- |
| Customer | Raise a request, track and cancel their own, leave feedback, read their own notifications |
| Technician | Read assigned work, accept or reject it, update status, report availability, declare a skill |
| Dispatcher | Read every job, read technicians, propose, confirm and override assignments, run recovery, read analytics |
| Admin | Everything a dispatcher holds, plus skill verification, user management, policy and the audit log |

**A customer holds no technician permission of any kind.** They cannot list technicians, cannot see who is assigned to their own job, and cannot request a particular person. This is the project's central rule, and the matrix is where it is enforced rather than hidden in a query. A test asserts that no customer permission so much as contains the word "technician", so the rule cannot be weakened by accident.

Two permissions a technician does **not** hold are `assignment:propose` and `assignment:confirm`. A technician cannot give work to themselves; allocation is the dispatcher's alone.

## Checked on every request

`authenticate` verifies the token and then loads the user row. That costs one indexed lookup, and it buys two things: a suspended or deleted account is shut out immediately rather than when the token expires, and the **role is taken from the database rather than from the token**, so an admin demoted a minute ago stops being an admin at once.

## What the replies reveal

An unknown email and a wrong password produce an identical reply — same status, same body. Otherwise the login form becomes a tool for discovering which addresses have accounts. When the email is unknown the server also hashes a throwaway value, so the rejection does not come back noticeably faster.

A suspended account is only reported **after** the password is checked, so only the actual account holder learns the account is suspended.

A 403 does not name the permission that was missing, because that tells an attacker the shape of the system.

A thrown error that is not a deliberate `AppError` is reported as a plain 500 with no detail. A stack trace or a PostgreSQL message never reaches the browser.

## Endpoints

| Method | Path | Who | Does |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Anyone | Creates a customer account |
| POST | `/api/auth/login` | Anyone | Returns an access token, sets the refresh cookie |
| POST | `/api/auth/refresh` | Refresh cookie | Rotates the session |
| POST | `/api/auth/logout` | Anyone | Revokes the session, always succeeds |
| GET | `/api/auth/me` | Access token | The signed-in user and their permissions |
| GET | `/api/health` | Anyone | Liveness and current routing mode |

Self-signup is always a customer. The request body is parsed, not spread, so a `role` field sent by a caller is dropped rather than honoured. Dispatchers, admins and technicians are created by an admin.

The permission list returned at login is a convenience so a dashboard can hide what the user cannot do. It is not a security measure: every request is checked again on the server.
