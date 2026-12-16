# Movement with Physios backend review

Review baseline `82f0169`. This report covers the existing mobile API and the changes in this checkout. The separate browser demo has its own persistence and authentication. A demo login does not provision a Clerk account or write to MongoDB.

**Use synthetic data for the presentation.** The isolated test run exercised the application code against temporary MongoDB databases. No deployed database, patient records, live identity account, cloud storage or billing account was accessed.

## Architecture

The patient and therapist clients use one Express API with two identities. Clerk supplies the authenticated subject. MongoDB stores its account role, therapist verification and relationships. A patient books a therapist's published time or responds to a session proposal. A video booking adds a call and assessment. A verified therapist can then prescribe a plan. The patient can retrieve and finish that plan.

| Source | Responsibility |
| --- | --- |
| [server.js](../src/server.js), [app.js](../src/app.js) | Load environment, connect MongoDB and Redis, initialize the provider container, mount Express and Socket.IO, register plugins before final handlers, warm caches, start job processing. |
| [config](../src/config), [container](../src/container) | Validate configuration, choose provider adapters, enforce allowed origins, manage feature flags and wire dependencies. |
| [core/middleware](../src/core/middleware), [core/utils](../src/core/utils) | Authentication, role checks, validation, rate limits, idempotency, audit records, pagination, identity mapping, error formatting and soft deletion. |
| [core/security](../src/core/security), [core/storage](../src/core/storage), [core/privacy](../src/core/privacy) | AES-GCM field encryption, signed links, local/S3-compatible file operations and partial account closure. |
| [core/cache](../src/core/cache), [core/jobs](../src/core/jobs) | Redis caching, BullMQ jobs for push notifications, PDF creation, audit, instant availability and proposal expiration. |
| [models](../src/models) | 17 Mongoose models. See the [field and index reference](SCHEMA.md) for nested paths, types, enum values, references, unique keys and TTL indexes. |
| [modules](../src/modules) | Auth, users, patient, therapist, admin, booking and proposals, assessment and tracking, plus the new assignment API. |
| [core/plugins](../src/core/plugins), [plugins](../src/plugins) | Discovery plus chat, notification, progress, session notes and video. See [route map](ROUTES.md) for the 91 module and plugin HTTP declarations and the three Socket.IO namespaces. |
| [providers](../src/providers) | Interfaces and implementations for Clerk, S3, MSG91, FCM, Resend, Socket.IO and WebRTC. The call controller also obtains relay credentials directly from Metered. |
| [scripts](../scripts), [tests](../tests) | Admin and catalog seeds, video fixture helper, isolated Jest config and client/server test harnesses. Co-located tests also live in `src/**/__tests__`. |
| [docs](.), `graphify-out` | Earlier plans, migration notes and generated dependency snapshots. The generated graph predates these edits and is excluded from the Docker build. |
| Repository-level backend files | Package and lockfile, Dockerfile, Compose configuration, Makefile, Jest configuration and integration diagnostics. The standalone `test-integrations.js` uses real providers when configured. It was not run. |

## Where the data lives

[database.js](../src/config/database.js) passes `MONGODB_URI` to Mongoose. No deployed hostname or working credentials were recoverable from a local backend environment file in this clone. The [Compose file](../docker-compose.yml) defines MongoDB 7 with the `mongo_data` volume at `/data/db`, and Redis 7.2 with `redis_data` at `/data`. Database ports bind to loopback. Redis also holds rate-limit counters, session-independent caches, booking locks, queue state, messaging sequence counters and short-lived TURN data. It requires protection alongside MongoDB.

- `User.clerkId` is the Clerk subject. `User._id` is the Mongo ObjectId. The patient and therapist for a booking, assignment, call or assessment are linked by Mongo ObjectIds. `SessionNote`, `OnboardingDraft` and `AuditLog` retain string IDs in some fields. Use the identity helpers at each boundary.
- `Availability` stores recurring local-time windows. `Booking` stores UTC instants, duration, display timezone and mode. `BookingProposal` tracks the invitation before acceptance. A confirmed video session links `Booking`, `VideoCall` and `Assessment`. Assessment questions are copied from `AssessmentQuestionTemplate` at creation.
- `Assignment` snapshots prescribed names, optional sets, reps and instructions, a start date, duration, frequency and time of day. `completedAt` is a single patient-reported program completion. `TrackingSession` separately records performed exercises, pain scores and durations against `Exercise` records. The native assignment endpoint does not save camera data or generate exercise-by-exercise tracking sessions.
- `ChatRoom` links participants and `Message` stores ordered text and read receipts. `Notification` has its own delivery metadata. `OTP` stores keyed digests with a TTL. Generated assessment PDFs are in `STORAGE_LOCAL_DIR` or the configured S3 bucket. MongoDB stores object keys.
- The User plugin encrypts phone numbers and the private intake string. Intake is excluded by default. This is partial field encryption. Appointment notes, assessments, messages, assignments and other medical content still need a deployment-specific confidentiality, retention and access review.

## Configuration and keys

[.env.example](../.env.example) is a template. [env.js](../src/config/env.js) validates process-level settings. Direct Node startup and most seed scripts load `.env.<NODE_ENV>`, defaulting to `.env.development`. Compose injects `.env.local`. The app also accepts externally injected environment variables. Git and Docker ignore the local secret files. Never put private credentials in a mobile bundle, demo assets, repository, screenshots or logs. The names below are configuration identifiers only.

| Area | Private or potentially sensitive settings | Other settings and behavior |
| --- | --- | --- |
| HTTP | Allowed internal origins or hostnames may identify infrastructure | `NODE_ENV`, `PORT`, `API_BASE_URL`, `ALLOWED_ORIGINS` |
| Database and jobs | `MONGODB_URI`, `REDIS_URL` may include credentials | Set hostnames for the actual runtime, e.g. Compose uses `mongo` and `redis` on its own network. |
| Clerk | `CLERK_SECRET_KEY` and `CLERK_WEBHOOK_SECRET` | `AUTH_PROVIDER`. Both mobile apps and this API must use the same Clerk project. The mobile publishable key is a separate client setting. |
| Admin | Restrict access to the seed environment | `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_CLERK_ID`. Only the seed needs the last setting. It checks the verified primary email and refuses to repurpose a patient or therapist. |
| Encryption | `FIELD_ENCRYPTION_KEY`, 32 random bytes encoded as 64 hexadecimal characters | Also used to derive local file signing and SMS digests. Preserve existing keys for older data. Replacing the key without a migration can make encrypted records unreadable. The repeated-character sample key is rejected. |
| Original media adapter | `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` | `AWS_REGION`, `STORAGE_PROVIDER`, `S3_BUCKET`. Legacy startup still requires these fields when assessment file storage is local. |
| Assessment documents | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` when `STORAGE_DRIVER=s3` | `STORAGE_LOCAL_DIR`, `STORAGE_PUBLIC_BASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_PUBLIC_BASE_URL`, `S3_FORCE_PATH_STYLE`, `ASSESSMENT_PDF_PREFIX` |
| SMS and push | `MSG91_AUTH_KEY`, `FIREBASE_SERVICE_ACCOUNT` including private key material | `SMS_PROVIDER`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`, `NOTIFICATION_PROVIDER`. An empty Firebase object disables push initialization. |
| Email | `RESEND_API_KEY` | `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_FROM_NAME`. Configure the verified sending identity and matching address together before enabling delivery. Only Resend is wired. |
| Video and messaging | `TURN_SECRET`, `METERED_SECRET_KEY` | `TURN_SERVER_URL`, `TURN_TTL`, `METERED_DOMAIN`, `METERED_REGION`, `METERED_CREDENTIAL_TTL_SECONDS`, `METERED_CACHE_TTL_SECONDS`, `VIDEO_CALL_JOIN_WINDOW_MINUTES`, `VIDEO_CALL_TIMEOUT_MINUTES`, `MESSAGING_PROVIDER`, `VIDEO_PROVIDER` |

The deployment may inject values through a hosting platform or secret manager. Its account, project ID, rotation history and credential validity cannot be verified from this checkout. A path-only review of tracked backend history showed the environment example and validation module. This is not a forensic scan of every historical blob or third-party account.

## Changes and compatibility

| Priority | Change | Consequence for testing and migration |
| --- | --- | --- |
| P0 | `POST /auth/me/init` exclusively provisions new patient or therapist profiles from a verified Clerk primary email. The signed creation webhook cannot choose a default role. Existing and concurrent records both undergo a role check. | Wrong app returns HTTP 409. The clients must block navigation until initialization succeeds. Existing wrongly assigned records are never reassigned automatically. Reconcile any affected account against its actual identity and clinical relationships before changing data. |
| P0 | [Shared session lookup](../src/core/utils/resolveSession.js) checks the current active Mongo user before protected HTTP routes and socket connections. Pending therapists can maintain their profile. Clinical access requires verification. | Update clients and backend together. The pre-sign-in `/auth/email-status` endpoint was removed. SMS verification now requires the provisioned account and consumes each short-lived code once. It does not create a session. |
| P0 | The directory lists verified therapists. The client roster and its pagination retain confirmed or completed booking filters. Chat history and joins require room membership. New therapist-initiated chats require a care relationship. | A patient can start a chat with a verified therapist before booking. Therapists no longer get a directory of unrelated patients. |
| P0 | Corrected video call validation and Mongo identity handling, namespace routing, immediate join handling, explicit peer presence, call-scoped signaling and end notifications. Both socket and HTTP entry check the call window. | `join_call` acknowledges the peer state. Wait for the peer or `user_joined` before negotiating. A dropped connection reports `user_left`. Live media still depends on native builds, device permissions and network traversal. |
| P1 | Booking confirmation rechecks the published hours and duration against existing appointments. Cancellation closes a linked call. A cancelled session cannot be completed. | `in_person` covers the home-visit request in mobile. The participants still arrange travel details separately. There is no dispatch system. |
| P1 | [Assignments](../src/modules/assignment) support therapist creation, scoped listing and patient completion with stable timestamps on retry. | Keep the mobile schedule labels synchronized with the Joi schema. Completion covers the whole prescription. |
| P1 | The patient intake can be submitted without a phone. The audit logger omits raw request bodies. Logging avoids signed query strings, key fragments and SMS details. The server no longer offers public provider diagnostics. | Existing audit records and cloud logs were untouched. Review historical retention separately. |
| P1 | Restored the missing proposal notification template and corrected push fallback handling. Sender identity supplies the signature. | No messages were sent. Provider credentials, sender verification and mobile device tokens must still be checked in staging. |

## Mobile assignment contract

Send the Clerk session as `Authorization: Bearer <token>`. The API infers the current user and role. All identifiers in this contract refer to MongoDB documents.

| Request | Result |
| --- | --- |
| `GET /api/v1/therapists/me/clients?limit=100` | Therapist sees patients with confirmed or completed bookings. Use `data[]._id` as the patient identifier. |
| `POST /api/v1/assignments` | A verified therapist sends the sample shape below. Returns HTTP 201 with the plan in `data`. An unrelated patient returns 403 and invalid inputs return 422. |
| `GET /api/v1/assignments` | Lists the signed-in user's plans, newest first, with `pagination`. Therapist callers can filter by `patientId`. A patient-supplied identifier never changes the account scope. |
| `PATCH /api/v1/assignments/:id/complete` | Patient sends an empty body. Returns the plan with `completedAt`. Repeating the request retains the first timestamp. |

```json
{
  "patientId": "000000000000000000000001",
  "exercises": [{ "name": "Sample movement", "sets": 1, "reps": 2 }],
  "schedule": {
    "startDate": "2026-12-17T00:00:00.000Z",
    "duration": "1 week",
    "frequency": "Daily",
    "timeOfDay": "Morning"
  }
}
```

This request illustrates data shape only. The patient ID must come from the live roster. The example counts carry no therapeutic meaning.

## Rehearsal and testing

Use Node 24 and run from `backend/`. The tests use synthetic keys generated by [tests/env.js](../tests/env.js). No live credentials are necessary. The first run needs the OS-specific MongoDB binary. For offline use, set `MONGOMS_SYSTEM_BINARY` to an existing trusted `mongod` executable. The isolated run here used Node 24.16 and MongoDB 7.0.24.

```sh
npm ci --ignore-scripts
npm test -- --maxWorkers=2
```

For a configured development API, supply a dedicated development environment, connect isolated MongoDB and Redis instances, and populate required provider settings. From `backend/` run `npm run seed:assessment-questions` and `npm run seed:exercises` against a new development database, then `npm start`. Seed scripts can change data. For Docker, create `.env.local` first, then use `docker compose up -d mongo redis` for just the dependencies and a host-side `.env.development` for Node. The Docker engine was unavailable during this run. The app's `GET /health` indicates the HTTP server is up. It does not verify Clerk, delivery providers or media.

1. Use a dedicated verified Clerk admin identity with `npm run seed`. Sign in separately as the intended therapist. Check the pending therapist profile and verify it with an admin token via `POST /api/v1/therapists/:id/verify`.
2. Publish weekly availability and sign in as a separate patient. Open and close the patient app, then try the same account in the therapist app. Confirm that it stays blocked without exposing clinical content.
3. Pick a published time and book a session. Check both participants' booking lists. Verify cancellation, an occupied interval and an unavailable time. Keep the `Idempotency-Key` header stable when retrying a single booking submission.
4. Assign a plan from the confirmed patient's record. Complete it as the patient. Confirm the same timestamp in the therapist's list.
5. On two native devices within the join window, exercise microphone, camera, permissions denial, cellular versus Wi-Fi, late join, reconnect and hang-up. Confirm that neither participant can reopen an ended call.

## Dependency review and test evidence

The production-only npm audit reported the following dependency counts on 16–17 December 2026. Counts include transitive packages. They do not measure independent defects or establish reachability in the running service.

| Lockfile | Critical | High | Moderate | Low | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 5 | 17 | 22 | 2 | 46 |
| Compatible refresh | 2 | 0 | 18 | 0 | 20 |
| Mongoose 9 migration | 0 | 0 | 18 | 0 | 18 |

The refresh used `npm audit fix --package-lock-only --ignore-scripts` without forcing a major migration, followed by compatible form-data and BullMQ updates. Direct versions changed within the original dependency ranges. Some nested dependencies changed majors through their upstream packages.

| Dependency | Original | Compatible refresh |
| --- | --- | --- |
| Axios | 1.16.1 | 1.22.0 |
| BullMQ | 5.76.2 | 5.81.6 |
| ioredis | 5.10.1 | 5.11.1 |
| Joi | 17.13.3 | 17.13.9 |
| Mongoose | 8.23.1 | 8.24.15 |
| Morgan | 1.10.1 | 1.12.1 |
| swagger-jsdoc | 6.2.8 | 6.3.0 |

The subsequent [Mongoose 9 migration](MIGRATIONS.md) pinned `mongoose@9.13.6` and moved the API to `mongodb@7.9.1`. Production `npm audit --omit=dev --package-lock-only` now reports zero critical and high findings. The 18 moderate entries include Firebase Admin, Resend, UUID, BullMQ, Swagger and their transitive packages. The separate development test harness still resolves `mongodb@6.22.0` through `mongodb-memory-server@10.4.3`. Keep it isolated from real databases and credentials. The Docker build omits development dependencies. Recheck both dependency trees before release.

All 435 Jest tests passed in 44 suites both before and after the compatible dependency refresh. The first Mongoose 9 runs exposed a Jest loader issue and a race between accepting writes and creating the unique email index. Both are covered by the [migration notes](MIGRATIONS.md).

A separate clean install with `npm ci --omit=dev --ignore-scripts` installed 614 packages. With synthetic settings and a stub for Redis rate-limiter script registration, Node loaded the Express factory, the final error handlers and all 64 OpenAPI paths. The production driver connected to an isolated MongoDB instance. All 17 models initialized and MongoDB reported 95 indexes including the 17 automatic `_id` indexes. An intake round trip confirmed encrypted storage and default omission in a normal user lookup.

**The final Mongoose 9 run passed all 438 tests in 44 suites in 116.3 seconds with two workers.** The additional cases cover bulk encryption, soft-delete filtering and missing unique indexes on a late-loaded model. Jest used the repository’s force-exit setting, so this run does not check resource leaks at shutdown. Tests used MongoDB 7.0.24 locally, synthetic Clerk identities, fake SMS/Redis/queue providers in the mounted HTTP tests, and two real Socket.IO clients with sample signaling frames. [Care-flow tests](../tests/care-flow.test.js) cover identity races, authorization, onboarding, SMS binding, roster scoping, assignment flow, video access, published slots, cancellation, chat privacy and account closure. [Video tests](../src/plugins/video/__tests__/gateJoinCall.security.test.js) verify offer, answer, ICE routing, call termination and rejection of early or unauthorized joins. This evidence does not cover media capture or a real TURN relay.

## Remaining release work

- Test real Clerk sign-in, session revocation, production webhook delivery, TURN relay and audio/video on both mobile platforms. Complete an external-provider sandbox run for PDF storage, Redis jobs, push, SMS and mail. No provider operation is implied by a passing stub.
- Plan upgrades for deprecated dependencies, including the legacy Multer package reported during installation, and validate them on an isolated staging system.
- Review older indexes. `OTP.identifier` now has a unique index. Existing deployments with a non-unique index of the same name need a controlled migration after legacy codes expire. Verify field keys and back up data before any migration.
- Make multi-document booking, call and assessment changes transactional or recoverable. Different start times can still contend during simultaneous overlapping submissions. Add concurrent network and failure tests. Notification preferences and some older profile inputs still need alignment with their Mongoose schemas.
- Confirm retention, consent, audit access, backups, deletion and recovery with the responsible institution before accepting real records. Local account closure leaves historical records and does not by itself revoke all external sessions. This work does not certify clinical validity, regulatory compliance or production security.
