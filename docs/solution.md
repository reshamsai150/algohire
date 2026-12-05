# Reliability decisions and current evidence

The brief asks for a working core, not polished screens. We start at the failure boundaries that could otherwise duplicate a charge or lose a candidate's work. Development and hosting are capped at ₹0. All participants, bookings, transactions and uploads in this project are synthetic. The assignment allows AI help; AI assisted with implementation, references and tests. Verification is by executed tests and observable counts. The candidate should run these herself and be able to explain/change the implementation before submitting.

| Scenario | Executed evidence | Not yet proven |
|---|---|---|
| 1. Payment timeout + duplicate callback | Real local HTTP, separate persistent app/gateway databases, dropped response after ledger commit, app DB reopened, concurrent retries, callbacks replayed at +3600 simulated seconds. One fee, one gateway charge, one transactional confirmation outbox row. | Broker delivery, production PostgreSQL concurrency, reconciliation after provider expiry; simulator only. |
| 2. Seats | 900,000 generated applicant records twice, reversed input the second time, same SHA-256 assignment digest. No missing candidates, capacity overfills or inaccessible assignments in this fixture. | Persistent service allocation, independent worker, operational scale with real DB. |
| 4. Admit-card restart | Killed an OS worker process at 60 of 120 PDFs. Restart wrote the remaining 60; all expected files were checked. | 900,000 PDF run, broker redelivery, photo/QR, deployed S3. |
| 7. Upload resume and dedupe | Four chunks; DB reopened after two recorded parts; verify the bits/hashes, resume and dedupe identical completed bytes from two hubs to one row and object key. | Public HTTP and S3 adapter, whole batch/file-manifest fixture, logical conflicting rescans and cleanup for orphaned objects. |
| 10. Revised key | 18 synthetic sheets, three shifts, three changed answers and one dropped question. Recomputed every shift, verified trace fields and per-question reasons; unaffected raw scores stayed the same while normalized values changed. | Asynchronous scoring and durable revision publication, corrections and several other scenarios. |

## Decisions

**One charge, not merely one row.** The application commits a random opaque fee intent under a unique exam/application key before the first charge request. Every retry reuses it, even when the client never got a response. The gateway simulator also persists a unique charge per intent, separately from application state. A timeout is unknown, never a reason to allocate a new key. A confirmed fee cannot be downgraded by a later failure. Confirmation and its outbox event commit together. In a real provider adapter we would status-query before considering retries across idempotency retention. [Stripe's own idempotency contract](https://docs.stripe.com/api/idempotent_requests)

**Prefer district rank, then earlier application time.** Do three preference rounds and then a clearly labeled fallback round. Seats are modeled per centre/shift. Reserve disjoint ground-floor and ground-floor-plus-scribe pools; do not offer those seats to general demand in this pass. This makes capacity preflight sound for the implemented rule, but may leave accessible seats unused. Fall back across districts only if that pool is feasible. Candidate ID and slot order stabilize ties; reject infeasible input before returning or publishing partial seats.

**Object keys are derived from domain identity.** Candidate/revision gives one card key; changing content under the same revision is a conflict. Test simulates a crash without inventing a successful publish or downloading someone else's data. Upload progress is reported from stored part receipts; each receipt points to a SHA-256-addressed part, and final output is idempotent by exam/digest. The current prototype assembles at most 10 MiB per sheet and leaves written but unreferenced objects for future cleanup. [S3 multipart guidance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)

**Scoring is explainable.** Compute raw marks with integer quarter-points, normalize with population standard deviation, and round only final normalized marks. A zero-variance shift maps to global mean. Rank by normalized marks, fewest wrong answers, earliest birth date, then candidate ID. Version the key and normalization separately; the code never declares a revision published.

**Integration.** Application/fee, exam operations, and evaluation each have their own database and role. The fake gateway ledger is separate too. The Compose configuration wires RabbitMQ persistent queues with confirms, redelivery and bounded retries; transport is at-least-once, not exactly-once. The relay and consumers implement idempotency; direct service tests invoke the handler from durable outbox payloads. Redis is a cache, not the source of truth. Full Docker startup and RabbitMQ integration have not been executed on this development machine. The scoring service's demo endpoint accepts seeded interpreted answers alongside file hashes; actual machine reading, ambiguous-scan review, and end-to-end physical scanning are not implemented. The card contains a generated sample image and QR; it does not support user photo changes. [RabbitMQ acknowledgements and confirms](https://www.rabbitmq.com/docs/confirms) Distinguish phases: tested local code, Docker Compose integration, deployment. Do not claim that one is evidence of another.


```mermaid
flowchart LR
 W[React portal] --> A[Applications]
 W --> O[Exam Ops]
 W --> E[Evaluation]
 A --> G[Fake gateway ledger]
 A --> Q[RabbitMQ]
 Q --> O
 O --> Q
 E --> Q
 Q --> P[Admit worker]
 Q --> S[Score worker]
 P --> B[Object store]
 E --> B
 A --> D1[(Payments DB)]
 O --> D2[(Operations DB)]
 P --> D2
 E --> D3[(Evaluation DB)]
 S --> D3
```
