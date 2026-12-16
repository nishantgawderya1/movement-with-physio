# Delivery plan and verification

## Two-phone test, 17 December

Install the same signed Movement Connect APK on both phones, or use the deployed site. Each participant receives a separate private invitation. Read the [two-phone checklist](TWO-PHONES.md) and the [operator guide](../connect/README.md). The connected build uses the shared Studio interface with its own Vercel API and encrypted Turso storage. The Expo and MongoDB stack has its own deployment path.

| Check | Observed result |
|---|---|
| Service suite | 36 tests passed for credentials, roles, request handling, sessions, appointments, exercise history, signaling, invitation issuance and storage. The relay API test used a mock. |
| Two browser sessions on the deployed service | Activated disposable accounts, scheduled and confirmed a visit, verified decoded video and incoming audio energy in both directions, ended and completed the visit, then tested assignment, completion, chat and returning login. |
| Android 15 emulator with a desktop browser | Installed the signed APK and signed in against the deployed API. The initial connection with a generated browser track timed out. On retry with Chrome's simulated devices, the APK displayed the remote stream and the browser decoded emulator video and received audio packets. The APK displayed hangup. |
| Model on Android | The hosted model ran on the sample animation in the APK. It counted one repetition and saved it as sample history. This does not measure accuracy with a person. |
| Android navigation | Corrected a collapsed call dialog and menu when WebView reported a zero dynamic viewport height. Verified navigation, assignment details, progress and logout on the emulator. |
| Still to verify | A call on two physical phones with real microphones and cameras, network changes, and movement tracking under the actual presentation lighting. Direct connections may fail on restricted networks. |

Use fictional records only. Do not distribute keys or invitation files through Git. The Android test signing key and the service master must be preserved separately for upgrades and continued access. No public store release was made.

## Android follow-up, 17 December

The later engineering run passed 442 API tests in 45 suites, including the four staging and production checks, plus 17 mobile checks. The isolated Studio suite covers 17 cases. See the [Android test record](PILOT.md), [mobile release profiles](ANDROID-RELEASE.md) and [staging instructions](../backend/docs/STAGING.md). The counts further down refer to the earlier laptop handoff. The Android pilot is a separate package.

The physical laptop camera delivered a 960 × 540 stream to the patient session. Chrome decoded real video on the therapist side and a test feed on the patient side over a local peer connection. The microphone track was live and muted. Hangup was confirmed. The physical-camera tracker reached its framing cue. A counted movement from this user is a separate check from inference on a synthetic sample.

**Use Studio for the faculty presentation.** The original product is two native apps. Studio is a separate local build with its own API and database. It demonstrates the end-to-end product loop without authorizing access to any real account or data.

## Delivery phases

| Phase | Goal | Outcome |
|---|---|---|
| 1. Inventory | Establish what the old project actually does | Cloned main at 82f0169. Mapped mobile screens, server routes, schemas, provider keys, generated directories and historical plans. |
| 2. Correctness | Prevent the wrong workspace opening and remove simulated success paths | Added role checks to both clients and the API, repaired onboarding, saved prescriptions, visit decisions and call setup. Kept payments out of scope. |
| 3. Rehearsal | Keep one laptop usable without external services | Added a responsive React interface, a local Node and SQLite server, role-specific sessions, WebRTC and local landmark inference. |
| 4. Verification | Exercise both people in the same flow | Ran native bundle exports, unit and integration tests, two-window Chrome tests, and a separate pose pipeline evaluation. Packaged a Windows launcher and a captioned walkthrough. |
| 5. Pilot | Connect a controlled staging environment | Requires the real service configuration, a clinician approval process, tested migrations, security remediation, validation of camera results and device testing. |
| 6. Distribution | Release signed mobile builds | Prepare development builds for internal testers, then a small Android pilot. Complete the release review before Play Store or iOS distribution. |

## What runs where

~~~mermaid
flowchart TD
  subgraph Laptop
    P[Patient tab] --> S[Studio Node service]
    T[Therapist tab] --> S
    S --> D[(Local SQLite)]
    T <-->|WebRTC media| P
    P --> M[Local pose model]
    M -->|Reviewed summary| P
  end
  subgraph Native product
    A[Expo patient] --> B[Express API and Socket.IO]
    C[Expo therapist] --> B
    B --> U[(MongoDB)]
    B --> R[(Redis and BullMQ)]
    B --> K[Clerk, storage, relay and delivery providers]
    A <-->|WebRTC media| C
  end
~~~

The two sides have no shared login or data synchronization. The patient and therapist tabs share one SQLite database. Both Expo clients share the original MongoDB model. No deployment or patient database access was necessary.

| Capability | Laptop rehearsal | Native product |
|---|---|---|
| Identity | Patient registration, password login, preprovisioned clinician, tab-specific tokens | Clerk identity and persisted MongoDB role. Unverified therapists remain outside the clinical workspace. |
| Visits | Request, confirm, cancel and complete. Video, clinic and home. Address required for home. | Availability, bookings, proposals and instant video. Home uses an in-person booking with a request note. Travel is arranged separately. |
| Prescriptions | Current daily targets and per-set result reviews | Scheduled multi-exercise plans with sets and self-reported whole-plan completion |
| Movement | Local CPU inference for three exercises, manual entry and separate replay | No embedded camera model. The native product does not receive Studio results. |
| Calls | Local peer connection with booking-scoped signaling. Both roles on one computer. | Native WebRTC, Socket.IO and TURN integration. Setup was tested separately from native media. |
| Records | Synthetic sample history, typed notes, messaging and weekly activity | MongoDB entities for chat, assessment, sessions, progress, verification and documents. Some older screens remain prototypes. |

## Evidence

- The final API run passed 438 tests in 44 suites, including a new check that blocks startup when a required unique index is absent. Ten client regression tests and 17 Studio tests also passed. The browser walkthrough and four native bundle exports are separate checks. No signed application was produced.
- [Backend review](../backend/docs/REVIEW.md) records the isolated MongoDB suite and provider substitutes. [Mobile review](../MOBILE-REVIEW.md) records the ten client regression tests, bundle exports, device gaps and remaining dependencies.
- Studio passed 17 Node tests in both the working project and a freshly extracted copy of the demo ZIP. Tests include wrong-role rejection, cancellation and slot conflicts, session revocation, message isolation, invalid or retired plans, replay behavior, sample counts, missing landmarks and asset integrity.
- Chrome opened the second portal through the actual patient workspace link, with independent sign-in and a reload. A newly registered patient was refused at the therapist sign-in and admitted through the patient portal.
- The browser rehearsal exercised a test-feed pair, mixed synthetic camera and test feed, and two synthetic camera and audio inputs. Both pages decoded remote video. The automated test checked received audio energy for the generated sound, video controls and hangup. The Windows Chrome simulated camera driver occasionally ended early. The reproducible suite generates media tracks in the test harness. The app itself supports an explicit test feed and real devices. No physical camera or microphone quality claims follow from these tests.
- The same run covered assignment, replay isolation, a shared result, home request and approval, visit notes, messages, phone-width navigation and logout. The UI was inspected at 1366 and 390 pixels wide. The recorded walkthrough uses the app's sample feeds and replay.
- The [model test](../studio/MOTION.md) ran the bundled pose estimator on a reference photograph and on changing synthetic shoulder pixels. The patient interface also ran the real model on one synthetic shoulder raise without camera access. It estimated 73° of travel in 3.1 sample seconds on one run and kept the sample out of daily completion. Counter tests and replays cover all three movements. These are engineering checks. They do not measure clinical accuracy.
- Studio's production dependency audit returned zero findings. Review the separately vendored model runtime and notices during upgrades. The two native app reports and the API report are distinct. Audit totals count packages, including inherited dependencies. They do not certify the security of a deployment.

## Production dependency checks

The npm registry audit used `--omit=dev`. Counts describe affected package entries at the time of testing, including transitive dependencies. The final API version requires a database compatibility check before migration. Review each native dependency report alongside the Expo toolchain before signing releases.

| Component | Original critical / high | Updated critical / high | Other findings after updates |
|---|---|---|---|
| API | 5 / 17 | 0 / 0 | 18 moderate |
| Patient app | 3 / 20 | 0 / 3 | 27 moderate, 1 low |
| Therapist app | 3 / 20 | 0 / 3 | 24 moderate, 1 low |
| Studio | New | 0 / 0 | None in the production npm tree |

The three remaining high entries in each native dependency tree are image-size, postcss and tar. They are inherited from Metro and Expo tooling. The two clients also have a pre-existing React and Clerk peer-version mismatch. The mobile report identifies affected versions and compatibility constraints. The audit does not cover the separate MediaPipe binary assets or establish whether any reported package issue is reachable in the applications.

## Repository and credential inventory

The original clone contained 9,519 tracked files. The three generated graph directories contained 9,067 of them, including 8,842 under the therapist parent. They describe older snapshots. The source ZIP leaves out these indexes, device metadata, local databases, dependency folders and build scratch files.

The source review searched the working tree, including generated text, for recognizable provider key prefixes, private-key markers, signed token patterns and credential-bearing database URLs. The matches were placeholders in the backend environment example and a private-key format check in the integration diagnostic. A filename review of Git history found the backend template and two iOS Xcode environment scripts. No working provider key or deployed database address was established. This check does not cover all possible key formats, private deployment settings or every past file revision.

The [backend key inventory](../backend/docs/REVIEW.md) explains the server-only settings, storage paths, required providers and secret injection points. The [mobile inventory](../MOBILE-REVIEW.md) covers public variables embedded by Expo. The new browser app needs neither set of keys. The administrator seed, provider diagnostics and real notification services were not run against a deployment.

## Laptop storage and access

[store.mjs](../studio/server/store.mjs) creates five tables in the ignored file `studio/data/rehearsal.sqlite`. Only the public asset directory is served. The ZIP carries the empty schema and seed code. It excludes local records.

| Table | Ownership and links |
|---|---|
| users | One unique email, salted scrypt password hash, role, display name, goal or specialty |
| bookings | One patient and one therapist, timestamp, modality, state, reason, optional visit address and summary |
| plans | A prescribed exercise, target and instructions for a patient and therapist. New prescriptions retire matching previous ones. |
| results | One plan, timestamp, source, repetitions, optional travel, tempo, pain and note |
| messages | Patient, therapist, sender, body and timestamp |

Each tab keeps its own session token in sessionStorage. The server stores tokens in memory for up to 12 hours. Restarting the server requires sign-in again. The local service is single-process, loopback-only, and intended for fictional data. Demo credentials are deliberately public. It is unsuitable for a shared clinical environment. No payment, email, storage, SMS or TURN secret is needed for Studio.

## Pilot exit criteria

1. Configure a dedicated staging Clerk instance, verified administrator, MongoDB, Redis, approved storage, messaging and relay services. Test password or OTP recovery and session revocation with two consenting test identities. Review historical role mismatches without silently rewriting users.
2. Rehearse index and database migrations against a backup, exercise contested bookings and partial failures, and resolve remaining dependency findings. Verify access control for every role and care relationship, including chat, assessment files and notification delivery.
3. Use signed native development builds on Android and iOS. Test permissions, a real call across two networks, foreground and background transitions, relay operation and cleanup. Confirm secret values never enter bundles or logs.
4. Decide on a shared results contract and authenticated API before porting the browser model to native capture. Validate timing and joint estimates with clinicians at the intended device frame rates. Establish consent, retention, withdrawal and escalation procedures before collecting any patient records.
5. Only after the release checks pass, plan store distribution, clinician onboarding at scale and payments. No external account was modified or repository update pushed during this handoff.
