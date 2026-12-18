# Movement With Physios

**Movement Connect** is the live patient and physiotherapist workspace. Sign in on the web or use the signed Android Connect app. A physiotherapist can invite patients, assign exercises, confirm appointments, exchange messages and review saved practice. [Open Movement Connect](https://movement-connect-care.vercel.app/) · [Setup and deployment](connect/README.md)

**For patients and therapists** the [account and care guide](docs/TWO-PHONES.md) covers joining by invitation, booking a visit and sharing a movement result.

The current release requirements cover [at-home camera practice](docs/PRD-HOME-PRACTICE.md) and [remote visits and follow-up](docs/PRD-REMOTE-CARE.md). Either participant can start a private follow-up from the saved practice result.

**For the laptop** use [Start Demo.cmd](studio/Start%20Demo.cmd). In this developer checkout, [Check live call.cmd](studio/Check%20live%20call.cmd) and [Check movement.cmd](studio/Check%20movement.cmd) start isolated Chrome rehearsals with two accounts. The camera requires your permission and the practice check waits for you to start. Review and save one rep to bring the therapist record forward. The test database only lives until that Chrome test closes. The guided scripts require the developer dependencies in Studio.

**For one phone offline** see [the therapist testing guide](docs/PILOT.md). The [React Native shell](pilot-android/BUILD.md) runs both Studio roles in a bundled WebView and shares one [offline database](pilot-web/README.md) on that phone. The original Expo apps have their own [release profiles](docs/ANDROID-RELEASE.md) and [server deployment checks](backend/docs/STAGING.md).

[Open the rehearsal guide](studio/DEMO.md) · [Browser prototype](studio/) · [Mobile review](MOBILE-REVIEW.md) · [Backend review and configuration](backend/docs/REVIEW.md)

This checkout starts at `82f0169`. The project serves patients and physiotherapists through two native Expo applications and an Express API. An additional offline browser build demonstrates the shared workflow without cloud credentials or app-store distribution. It uses separate identities and storage.

## Project map

| Path | What to inspect |
|---|---|
| [movement-with-physios-patient](movement-with-physios-patient/) | Patient Expo entry, intake, plan, practice, progress, booking, chat and video |
| [movement-with-physios/apps/therapist](movement-with-physios/apps/therapist/) | Clinician Expo entry, verification, schedule, patients, assignments, booking, chat and assessment |
| [backend](backend/) | Express, MongoDB, Redis, job queues, provider integrations, HTTP and Socket.IO |
| [connect](connect/) | Clinician and enrolled-patient accounts, care plans, encrypted libSQL records and WebRTC signaling |
| [pilot-android](pilot-android/) | Android builds for the online Connect test and the offline Pilot |
| [pilot-web](pilot-web/) | SQLite WebAssembly worker for the offline Android test |
| [studio](studio/) | React laptop client, loopback service, SQLite, WebRTC, local pose model and offline build |
| [tests](tests/) | Cross-client account, exercise progression and signaling regressions |
| [docs](docs/) | Product requirements, implementation phases and verification notes |
| [implementation_plan.md](implementation_plan.md), [implementation_phasewise](implementation_phasewise) | Historical design intent. Deployed resources cannot be inferred from those plans. |
| graphify-out in each original project | Generated dependency snapshots. 9,067 of the original 9,519 tracked files were in these directories. They are not part of the live applications. |

## Running the rehearsal

From `studio`, run `node server.mjs` with Node 24 or newer, then open [the local app](http://127.0.0.1:4173). On Windows, [Start Demo.cmd](studio/Start%20Demo.cmd) also opens the browser. The checked-in browser assets require no package installation to run. Never expose this sample service through a public tunnel.

For development use `npm ci`, `npm run build`, `npm test`, `npm run test:e2e` and `node test/motion-browser.mjs` from `studio`. The browser tests use Chrome, a temporary in-memory database and synthetic media. To exercise Chrome's simulated hardware driver set `CHROME_FAKE_MEDIA=1`. The default media test uses generated pixels and audio in a real peer connection. See [motion validation](studio/MOTION.md) for additional fixtures. Rebuild after changes under `studio/src`. The files under `public/motion` are loaded directly. Do not edit minified bundles.

## Native and API path

See [native configuration](MOBILE-REVIEW.md) and [backend setup](backend/docs/REVIEW.md). Install dependencies separately in each app and in the API. Native WebRTC requires a development build. The browser server cannot stand in for the native API. In the root run `node --test tests/mobile-regression.test.mjs`. In `backend` run `npm test -- --maxWorkers=2` with the isolated Mongo test binary available.

## Handoff

- [Plan and verification](docs/DELIVERY.md)
- [Consultations PRD](docs/PRD-CONSULTATIONS.md) and [exercise tracking PRD](docs/PRD-EXERCISES.md)
- [MongoDB field and index reference](backend/docs/SCHEMA.md) and [HTTP and socket map](backend/docs/ROUTES.md)
- [Product](PRODUCT.md) and [interface design](DESIGN.md)
- [Motion model, limitations and asset provenance](studio/MOTION.md)

No production migrations, provider calls, app publishing or repository pushes are required for this demonstration.
