# AlgoHire readiness checklist (evidence, not promises)

| Brief item | Status | Next verification |
|---|---|---|
| One-command launch | Dockerfile/Compose included; Windows pulled and built all images after registry correction. After correcting the RabbitMQ startup check and permissions, all 12 services started. | Verify a fresh clone outside this laptop or CI before publishing. |
| At least 3 services, 2 worker kinds, broker and queues | Wired in source/Compose; Windows smoke verified the actual payment event in Ops, ready PDF and completed scoring job. | Repeat smoke on the exact release commit. |
| Scenario 1 | Embedded PostgreSQL and real HTTP paths run with timeouts, persist/retry and replayed callbacks; run `npm run scenario -- 1 42 callback-first` for signed callback as the first confirmation. | Broker-backed demo smoke, optional separate demonstration of delayed callback. |
| Scenario 2 | 900,000 engine allocation dry run twice, with capacity/access checks and identical digest. | Running service intentionally caps the synchronous demo request at 5,000 candidates; do not claim a live 900,000-row run. |
| Scenario 4 | Kill/restart proved with 120 local PDFs. Queue worker and S3 adapter included. | Verify broker-backed kill/re-delivery; 900,000 PDF throughput not measured. |
| Scenario 7 | Upload restart and cross-hub same-byte dedupe proved in embedded PG/local objects. Broker-stack HTTP exposes resume and verifies SHA-256. | Smoke the S3-compatible paths and document same-hash scope. Physical scan/OCR is not implemented. |
| Scenario 10 | 18 synthetic sheets; revised answers, dropped question, all three shifts recalculated, and reason exposed in tests. | Verify deployed/configured scoring worker finishes both revisions and returns explanation. |
| Load test and operations notes | Bounded localhost result probe ran; output recorded in operations notes. | Run against the Compose portal; distinguish local observations from production. |
| API, events, architecture, README | Included as implementation docs; tests and sample role commands documented. | Check links, any known limitations, and references before release. |
| Public repo + live demo + video | Pending; no public deployment or submission. | Verify healthy local runtime before approving publication. Test the final three links in a private browser and attach only the résumé file in the form. |
| Strong/Outstanding scenarios | Not claimed as complete. | Prefer verified minimum and explicitly list gaps. |

After a successful Docker startup, the smoke check needs no Windows Node install:

```powershell
docker compose exec -e PARIKSHA_BASE_URL=http://web applications node scripts/live-smoke.mjs
```

The script creates only known synthetic demo data. A successful output reports fee event, seats, PDF, dedupe, and revised scoring. It does not independently establish production scale or all fault injection cases.
