# Events and queues

Broker: one durable RabbitMQ direct exchange, pariksha.v1. Each delivered message uses JSON `{id, kind, payload, createdAt}`; the UUID event ID is also the broker message ID. IDs trace outbox and broker stages. Broker events and vendor APIs stay on the internal network.

| Event | v1 payload | Producer | Queue / consumer |
|---|---|---|---|
| PaymentConfirmed.v1 | exam, application, charge, confirmedAt | Applications | ops.fees / exam operations |
| AdmitRequested.v1 | exam, candidate, revision | Exam Operations | ops.admit / admit worker |
| ScoreRevisionRequested.v1 | exam, version | Evaluation | evaluation.score / scoring worker |

Relay selects unsent outbox rows with row locks and SKIP LOCKED; it marks sent after a broker confirm. Duplicate delivery can follow a crash between the broker confirm and PG commit. Consumers own dedupe: one admission per exam/candidate, deterministic card key and version-specific upsert, and locked scoring revision state. Success is acknowledged only after handled state commits. Failures get 1s, 5s and 30s retry queues; after that they enter a durable dead-letter queue. Alert on age or depth of the backlog and dead-letter arrivals. Retry after explicit investigation, never by editing already published marks.

Payment callbacks check HMAC-SHA256 of the raw JSON body and are internal only. The department simulator's internal POST /department/events verifies the hex HMAC-SHA256 of the exact compact re-serialized JSON in x-event-signature; a production integration should sign raw bytes with date/nonce and replay controls. No automated department outbox/subscriber or notifications are wired yet.
