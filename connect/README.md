# Revive

[Revive](https://movement-connect-care.vercel.app/) serves a physiotherapist and their enrolled patients on the web and in the signed Android app. Patients can request appointments, join confirmed video visits, message their therapist, and save an assigned exercise using camera tracking or manual entry. The [account and care guide](../docs/TWO-PHONES.md) explains both roles.

## Run locally

### Clinical records and prescriptions

In the connected app, a patient can search the nearby therapist directory by area or name, choose a visit purpose and request a slot. The assigned clinician opens **Appointments → Assessment and prescription** on a confirmed or completed visit. **Review intake and interview history** previews dated patient-reported details and identifies blank history or goals to clarify. The clinician can add the excerpt to the private patient report, edit it and save the draft. The clinician reviews and approves the patient instructions, exercise targets and follow-up.

The patient can open **View approved prescription → Open printable prescription** from that visit. Private notes stay in the treating clinician’s view. The printable page requires the participant’s existing signed-in session and displays the issued snapshot. Use the browser print dialog or a compatible Android release with native printing. Patients can book a linked follow-up, practise assigned exercises, log repetitions manually or review the camera estimate, and discuss results in Messages.

Notes and approvals use the existing transactional care database. Existing visits require no migration. Production Google entry uses the configured OAuth clients. Clinician and patient enrollment use the existing account and invitation flows.

**Dictate a note** is available when the browser confirms it can recognise the selected language on device. The clinician starts and stops capture, edits the transcript and selects **Add to draft**. Audio stays on the device. Devices without verified support use the same typed note fields. ReVive does not install language packs. Test the care and review logic with `node --test connect/test/clinical-notes.test.mjs connect/test/visit-assist.test.mjs`. After building Connect, `node connect/test/browser-clinical.mjs` exercises the interface with an in-memory case and a test-only recogniser.

### Development server

Use Node 24.x, npm and Chrome. From the repository root, run

```sh
npm ci --prefix studio
npm ci --prefix connect
npm run dev --prefix connect
```

Open the local address printed in the terminal. The server binds to loopback and creates a persistent private SQLite database, an environment file and two bootstrap invitations. Keep the database with its matching environment file. The therapist can issue additional patient invitations from **Patients** after activation.

## First consultation

New patients can share their concern, main body area, affected side, current pain, age, relevant medical history and goals on activation or later from Home. The assigned therapist and therapists with a confirmed or completed visit can open the latest intake from the patient's profile.

When both participants first join a confirmed video visit for a selected body area, a compact question panel opens over the therapist’s video. The therapist can hide it. The same patient and area retain one initial interview across clinicians. Follow-ups have no panel. Selecting another area makes its first attended video visit eligible. A legacy visit with no identifiable area does not consume a new area’s interview. The first saved answer preserves the intake and questionnaire used for this visit. The treating therapist can revisit the answers in **Patients** after the call. Completing the visit can open that patient's exercise plan, where the therapist selects a movement, daily repetition target and instructions. The patient receives the plan after the therapist sends it.

The starter interview collects patient-reported information for clinician review. The bank is in `server/consultation.mjs`. Have the practice's clinical lead review the wording, choices and suitability for remote use before collecting real clinical histories.

## Verify a release

```sh
cd connect
npm test
npm run build
node test/browser.mjs
```

The browser test uses a temporary libSQL database and isolated Chrome sessions. It verifies registration, video, booking, exercise logging, messages and separation between two patients. Generated media is provided by the test harness. The connected client loads its live pose tracker and model from the same origin.

For a disposable hosted workspace, set `CONNECT_QA_URL` and provide the matching `CONNECT_QA_SECRET` privately to the test process. A run creates accounts and writes test records. Use the default local fixture for routine testing. A repeat hosted run with existing test accounts requires `CONNECT_QA_RETURNING=1`.

## Deploy

The linked Vercel project is `mwp-react-pilot`. Both the branded web address and the origin compiled into the existing APK serve this project. Vercel runs the Node 24 API in Mumbai. Turso provides a separate libSQL database for this deployment. A commit to GitHub alone does not publish the generated release.

From `connect`, build to a fresh directory, link it to the intended Vercel project, then deploy that directory:

```sh
node build.mjs ../../movement-connect-release
cd ../../movement-connect-release
vercel link --project mwp-react-pilot --yes
vercel deploy --prod --yes
```

| Production setting | Purpose |
| --- | --- |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Private database connection supplied by the Turso integration. The server initializes its tables on first use. |
| `CONNECT_MASTER` | 32 random bytes encoded as 64 hex characters. Keep the same key across releases. It selects the existing workspace and derives its data key. Keep a private recovery copy. |
| `CONNECT_INVITE_UNTIL` | Unix milliseconds for the original two bootstrap invitations. Existing accounts continue to sign in. Invitations issued by the therapist have their own seven-day expiry. |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | Optional Cloudflare TURN credentials. The server issues a short-lived grant to a participant with a confirmed video visit. |
| `TURN_URLS`, `TURN_SHARED_SECRET` | Alternative for an operator-owned coturn relay using REST shared-secret authentication. Supply comma-separated TURN URIs and the server's shared secret. Each authorized request gets its own one-hour credential. |

For a new installation, supply its master and deadline privately and run `node scripts/issue-invitations.mjs <https-origin> <absolute-private-directory>` from `connect`. Keep each bootstrap file with its intended recipient. Maintain the current Vercel environment and database when updating an existing installation.

## Data and operation

- The original clinician is provisioned by the operator. The lead clinician can invite additional therapists. Each therapist can create and revoke their own enrollment invitations for patients. One-time invitation codes are generated on the server, shown on creation and stored as digests. Patients join under the issuing therapist. The invitation reference is for the therapist's list.
- Browser sessions expire after twelve hours. Android Connect 1.3 and later can restore a session on the same device for 30 days after sign-in. The device keeps its session secret in a first-party Secure, HttpOnly cookie. Signing out or signing in again retires the previous session on the server. Access checks scope plans, history, messages, appointment details and video rooms to their participants. Other patients' booked slots appear only as unavailable times.
- The exercise model and tracking runtime use content-versioned asset URLs so repeat sessions can reuse the device HTTP cache. Private API responses use `no-store`.
- New workspaces start without appointments, plans or recorded movement. The server accepts camera and manual entries. Historical synthetic results stay outside activity totals and visible history. Archived fixtures retain their provenance in storage.
- **Discuss this result** opens the patient's and therapist's conversation with an editable draft identifying that exercise session. The sender reviews it before sending. The web client uses a request identifier when saving a prescription, practice result or message so a retried submission can recover its original entry.
- `mwpc_state` stores encrypted, revisioned workspace snapshots. `mwpc_limits` stores request counters. Revision checks prevent concurrent saves from overwriting each other. The current care-history budget is 475,000 encoded bytes across the workspace. Plan a storage migration for a larger practice. Back up the database and master together.
- The deployment has no self-service password recovery, identity verification for clinicians, or clinical accuracy validation. The owner manages retention and any data export or removal. Assess the practice’s privacy and operational requirements before storing clinical records.
- Direct WebRTC works on compatible networks. To validate optional TURN, provide both relay variables privately, keep `CONNECT_QA_URL` unset, set `CONNECT_TEST_TURN=1` and run `node test/browser.mjs`. The test uses real provider traffic and isolated local accounts. [Cloudflare relay setup](https://developers.cloudflare.com/realtime/turn/generate-credentials/)

The [December presentation checkpoint](../docs/WEB-CHECKPOINT.md) records the original setup. The separate [Studio laptop rehearsal](../studio/DEMO.md) has its own data and runtime.

### Google sign-in

Create a Web application client in Google Auth Platform and register the HTTPS origin of each production hostname, including the one compiled into the APK. Configure the consent screen and test audience as appropriate. Set the public client ID as GOOGLE_WEB_CLIENT_ID in Vercel Production and redeploy. The web sign-in button completes the flow in the existing Revive page. Android 1.7 uses Credential Manager. Register an Android OAuth client for com.mwp.connect with the release certificate SHA-1, and set its public ID as GOOGLE_ANDROID_CLIENT_ID in the same project. Version 1.6 retains its browser handoff until the user updates.

Existing users sign in with their username, open Profile and choose Link Google account. Invited users can use Google at activation. Their invitation determines their role. The provider subject attaches to the existing account ID and the care records stay with that account.

For an Android release, verify the signature and package of the final APK and copy it to the staged deployment's public/downloads directory with a versioned filename. The hosted APK uses the same account database as the browser. See the [movement datasets and therapist video references](../docs/REVIVE-MOVEMENT-RESOURCES.md) for third-party resources.
