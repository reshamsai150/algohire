# Operations plan

Current build: twelve local Compose services, one published loopback web port. PostgreSQL separates service databases/users; commands and business decisions are owned by their respective service. Redis caches only a positive fee receipt. RabbitMQ and object storage persist in local volumes; no stateful port is published. Only fabricated records and test tokens are safe in this mode.

## Measured locally

On the development machine the 900,000-applicant in-memory allocation check ran twice in about 6.3 seconds in one measured run; this excludes writes, broker delivery, and PDF work. PDF kill/restart was validated with 120 files, not 900,000. On the Windows Docker build, all 12 services started with PostgreSQL and RabbitMQ healthy; the small smoke test passed (3 seats, PDF, one deduplicated sheet, and key revision 2). This was the build before the monitoring addition. The smoke test is not a large-scale runtime acceptance test.

The scaled result-lookup probe used 240 authorised requests per concurrency tier against the Express evaluation API with embedded PostgreSQL, a single demo candidate and no network latency beyond loopback:

| Concurrency | Fetches/s | p95 | Errors |
|---|---:|---:|---:|
| 1 | 664 | 2 ms | 0 |
| 4 | 1123 | 6 ms | 0 |
| 8 | 1256 | 11 ms | 0 |
| 16 | 1271 | 22 ms | 0 |

Throughput flattened while p95 doubled from 8 to 16. These are not production or Compose measurements. The production target of 2,000,000 lookups/hour corresponds to roughly 556/s **average**, before burst margin. Results should be served via an independently deployed immutable read model in a production version, with a controlled pointer to the published revision. The demo still reads the evaluation service's persisted rows; no survival guarantee after taking the whole evaluation service offline.

## Bottlenecks and response

- Admit cards: 900,000 downloads over 48h average about 5.2/s, but the release burst dominates. Use immutable card keys, storage delivery, controlled auth, and watch S3 latencies, pending job age and recoveries. Measure PDF generation and first-minute download peaks separately.
- Results: publish only after a complete revision commits; gate by server time. Monitor p95, failures and connection pool saturation. Limit effective concurrency before a stampede saturates the database.
- Notification capacity: 100 SMS/sec × 1,800s = 180,000 sends in 30 minutes, at most 20% of 900,000 recipients before drops. Production requires another channel or contractual throughput, plus reconciliation/dedupe from durable ledgers. The demo uses inert simulators and does **not** claim notification SLA.
- Payment and scoring: inspect outbox lag, duplicate rate, pending intent age, and interrupted revision jobs. Reconcile ambiguous payment intents rather than issuing a new key. Re-run a job against the same versioned inputs and never edit an already published result.
- Backups: preserve Postgres and object metadata together; restore to a separate test deployment and replay only idempotent jobs. Docker volume deletion is not a restart test.

Local demo direct infrastructure budget: ₹0 with existing hardware. No review-duration free live host has been verified. Public review needs an explicitly approved host, no-card/no-charge setup, rotated service credentials, a private admin boundary or disposable sandbox, HTTPS, and independent uptime verification. A rough credible production quote needs observed traffic distribution, object sizes and retention, runner rates, and an SMS/WhatsApp contract; no production budget is implied by the ₹0 demo target.

## Admin monitoring demo

The panel reads successful/error API request counts and a rolling last-60-second count from the three service processes; it excludes monitoring polls and has no personal identifiers. Missing services are labeled unavailable. The isolated message simulator records attempted, accepted, duplicate, rate-limited, capacity-rejected, delivered, pending, and dropped events. Settings are bounded (1–100 SMS per second, 1–60 seconds of WhatsApp simulated receipt delay); changes and counters reset when their process restarts. One manual burst is capped at 250 synthetic messages, using no phone numbers or external channels. This is not an automatic result publication notification pipeline. Its dashboard calculation is a 30-minute upper bound, not traffic measured at that scale.
