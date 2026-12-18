# Movement Connect · web checkpoint

Historical record of the December 18 presentation build. For the current deployed workspace, use the [account and care guide](TWO-PHONES.md) and [Connect deployment notes](../connect/README.md).

December 18, 2026. The [presentation site](https://mwp-react-pilot.vercel.app/?signin=1) has two invited presentation profiles. Nishant is the patient and Doctor Ayush is the therapist. Each role has a separate username, password and workspace. Their credentials are in the owner's private handoff. The two exercise assignments and appointment schedule are prepared for the walkthrough. The hosted measurement history starts empty and fills as the patient saves results.

## What runs where

| Part | Deployment |
| --- | --- |
| Web client | React 19. The Connect build combines the Studio workspaces with Connect sign-in, video, fonts and motion assets. The same HTTPS origin serves the web client and its API. |
| Hosting | Vercel project `mwp-react-pilot`, team `nishantgawderya1s-projects`. The Node 24 function uses the Mumbai region. The release is deployed from the generated bundle. A Git push by itself does not deploy it. |
| Database | A dedicated Turso Cloud Starter database named `mwp-react-pilot`, provisioned through Vercel Marketplace in Mumbai and connected to Production. `mwpc_state` holds encrypted, revisioned records. `mwpc_limits` holds request counters. |
| Accounts | The server assigns one patient role and one therapist role through single-use invitations. This deployment has both accounts activated. Signing in again with the same account ends its previous session. |
| Video and motion | WebRTC uses authenticated signaling. Camera and microphone are requested when the participant starts the call. The motion model runs on-device. Direct video was verified using simulated camera and microphone input. The optional Cloudflare TURN relay requires owner authorization for restricted networks. |
| Android | Movement Connect 1.1.0, package `com.mwp.connect`, version code 2. The signed React Native shell loads this web release. Installation requires a current Android System WebView. |
| Laptop fallback | Studio runs locally with two fictional accounts, bundled assets and SQLite. Both roles use the same computer. It has a separate database. |

The native Expo patient and therapist clients target the older Express API. Its services include MongoDB, Redis/BullMQ, Clerk, S3-compatible storage, MSG91, Resend, push delivery and a separate video provider configuration. Their credentials belong to that deployment. The connected presentation uses Vercel and Turso independently. See the [legacy environment and provider inventory](../backend/docs/REVIEW.md) and [mobile review](../MOBILE-REVIEW.md).

## Rebuild on a computer

Use Node 24.x and npm. From the repository root, run

```sh
npm ci --prefix studio
npm ci --prefix connect
npm test --prefix connect
npm run dev --prefix connect
```

Open [the local Connect workspace](http://127.0.0.1:4176/). First launch creates a local SQLite database, environment file and two private invitation files. On Windows, the default folder is `%LOCALAPPDATA%\MovementWithPhysios\connect-local`. The terminal prints the directory. Use one invitation per role and two separate browser sessions. Back up the database with its matching environment file.

## Rebuild or restore the hosted release

1. For an update, keep the current production database and `CONNECT_MASTER`. The master determines the encryption key, invitations and record namespace. The owner has a local recovery copy. See [the example environment](../connect/.env.example) for the setting names.
2. For a **new** isolated deployment, create a Vercel project and attach a dedicated Turso database. This provisions `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Set `CONNECT_MASTER` to 32 securely generated random bytes encoded as 64 hex characters and `CONNECT_INVITE_UNTIL` to an activation deadline in Unix milliseconds. Use Vercel Production environment variables and keep a private backup of the original master. [Vercel environment CLI](https://vercel.com/docs/cli/env)
3. From `connect`, run the commands below with a **fresh staging directory**. Check the selected Vercel account and project before deploying. Build a new staging directory for each release so retired assets cannot linger.

```sh
node build.mjs ../../movement-web-release
cd ../../movement-web-release
vercel link --project mwp-react-pilot --yes
vercel deploy --prod --yes
```

4. For a fresh pair, supply that project's master and deadline privately to `node scripts/issue-invitations.mjs <https-origin> <absolute-private-directory>` from `connect`. Give each participant their own invitation. An already-activated pair signs in with existing credentials.
5. Use `npm run build --prefix connect` and `node connect/test/browser.mjs` for local browser verification. Hosted regression tests consume both invitations and create records. Use a disposable database namespace for those tests. Verify the final site's client, CSS and model assets against the generated release, then sign in separately to both presentation roles.

The current public site stays online until the owner retires it. The activation deadline is January 1, 2027 at 05:06 UTC. Existing logins continue to work after that deadline. To retire the trial, archive any records you need, take the dedicated Vercel project offline, and remove its dedicated Turso database when ready.

## Review and verification

- Improved patient and therapist layouts, mobile navigation and keyboard focus. A temporary service error on reload can be retried while keeping the session. Role workspaces continue synchronizing after a failed poll.
- Retried messages and exercise submissions use request identifiers. Duplicate retries resolve to the existing entry. A slow send also preserves the next message the user starts typing.
- The original API now omits query strings from slow-request logging, prevents caching of private responses, handles chat deletion correctly, and validates therapist availability input. The Expo clients' notification tokens now have a matching push provider. Actual push delivery requires configured mobile credentials and device testing.
- The code and reachable Git history were screened for recognizable credential formats. The scan found templates, test fixtures and format checks. It cannot establish the absence of every possible secret.
- The connected browser rehearsal covered activation, both roles, a video request and confirmation, two-way audio and video with synthetic media, exercise assignment and logging, messaging and returning sign-in. The local Connect store also passed a restart/persistence test.
- Android 15 emulator testing verified the signed APK, cold start, portrait sign-in and invitation forms, keyboard handling, Android Back and resume. Its compiled origin is the presentation site, so it receives web UI and tracker updates from that address.
- The camera tracker processes fresh frames using their presentation times. After a 1.2-second stall it clears the stale frame and readout, keeps completed reps and reacquires a baseline. Chrome exercised both the video-frame callback and its fallback. The real model detected joints in a reference photograph and counted a generated shoulder-raise cycle. These are engineering checks. Physical-camera accuracy on the presenters' devices remains unmeasured.
- The connected server passed 39 tests. The original API passed 448 tests, mobile regression and release checks passed 19, and the offline Pilot browser check exercised role switching, persistence and signaling.
- The Connect production dependency audit reported zero findings at this checkpoint. The older API reported 18 moderate advisories. The native Expo dependency trees still include three high-severity advisories in their Metro/Expo tooling (`image-size`, `postcss`, `tar`). The available patched versions fall outside the locked SDK's supported ranges. Allow time for a coordinated SDK upgrade and platform testing before a store release.

This pilot serves a single pair and has no public registration, password recovery or clinician verification. Keep medical history private. A participant can choose camera tracking and review the result before sharing it. Replay results carry their own source label.

## Choosing a motion tracker

**Shipped.** The browser loads MediaPipe Pose Landmarker Lite from the same site and estimates joint landmarks from camera frames on the device. The app selects visible joints, smooths the estimated planar angle and checks the outward and return phases before counting a repetition. Nishant can review the count, estimated range and seconds per rep before Doctor Ayush sees the result. The same system supports shoulder raises, elbow curls and seated knee extension. [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) · [Implementation and test notes](../studio/MOTION.md)

**Candidate for lower-powered phones.** MoveNet Lightning supplies 17 body keypoints and is designed for latency-sensitive applications. A useful comparison would run the same consented recordings on the intended phones and measure frame time, missed reps and extra reps. [TensorFlow MoveNet](https://www.tensorflow.org/hub/tutorials/movenet)

**Candidate for camera-motion checks.** OpenCV's pyramidal Lucas–Kanade optical flow tracks image features between consecutive frames. A future version could use background features to flag a camera moving during a set. This would complement the existing joint estimates. [OpenCV optical flow](https://docs.opencv.org/4.x/db/d7f/tutorial_js_lucas_kanade.html)
