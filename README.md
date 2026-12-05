# ParikshaHub

Reliability-first demo for AlgoHire's fictional exam platform. Development is capped at ₹0 and all data and providers are simulated. Windows Docker startup and the small Compose smoke test were verified on the preceding build. The latest monitoring work has local tests; rerun the smoke test after updating your copy. **A public deployment has not been verified.**

## Start from this folder

```powershell
docker compose up --build -d
docker compose ps
```

Open [http://localhost:8080](http://localhost:8080). The React portal has candidate, admin and scanning hub demo logins. The **Use demo login** button selects the fake local account. In the Candidate view, you can submit a new synthetic application (unique identity, DOB, 3 distinct districts, accessibility need, optional fee waiver) or use the preloaded `demo-0001` account. The Admin view also has a **Traffic and messaging** panel with measured request counts, simulator settings and a bounded fake-message test. Only the web gateway is exposed, on loopback. Do not put real data into these demo accounts or expose them as production credentials. [Windows installation and troubleshooting](docs/windows-setup.md).

### Verify the demo

Run these from the folder containing `package.json` (host Node.js 22+):

```sh
npm ci
npm run check
npm test
npm run build:web
npm run test:compose
npm run load
```

The first four commands work without Docker. The last two expect the running Compose stack, in order. No load test targets a public service. Run `npm run load:local` for the embedded PostgreSQL benchmark without Docker.

The standalone runners are `npm run scenario -- 1 42`, and the same command with `2`, `4`, `7` or `10`. They are repeatable local checks at the scope shown in the [solution](docs/solution.md); they are **not** the same as the Compose smoke test. Scenario 2 defaults to 900,000 inputs; optional final argument sets a smaller count.

```sh
docker compose logs -f ops evaluation admit-worker score-worker
docker compose up -d --scale admit-worker=2 --scale score-worker=2
docker compose down
```

Normal `down` preserves volumes. Add `-v` only if you intend to erase every synthetic test record and start fresh. The payment simulator drops its first response by design. Use the app's payment action again to retry, and check that the payment event appears in the admin portal.

## Submission materials and status

- [Solution and scenario evidence](docs/solution.md)
- [API spec](docs/openapi.yaml) and [event catalog](docs/events.md)
- [Operations, load-test numbers, and cost](docs/operations.md)
- [Walkthrough recording checklist](docs/walkthrough.md)
- Public URL and video link: **not available yet**. Do not submit placeholder links.
