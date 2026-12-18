# Movement With Physios · mobile review

The two mobile projects are separate Expo SDK 54 apps using React 19.1, React Native 0.81.5, React Navigation 7, Clerk Expo, Socket.IO and react-native-webrtc. Each has its own package lock and Metro root. Run npm ci in each app directory. Neither Expo project is the browser demo. Neither has a native pose model.

## What changed

For these Expo apps, set `NOTIFICATION_PROVIDER=expo` in the native API. Each app needs its own linked EAS project with Android FCM or iOS APNs credentials. If enhanced push security is enabled, supply `EXPO_PUSH_ACCESS_TOKEN` on the API server. The adapter checks Expo's acceptance ticket. Physical delivery and receipt processing still need verification before native release. The Connect browser preview uses its own notification flow. [Expo push service](https://docs.expo.dev/push-notifications/sending-notifications/)

| Area | Legacy behavior | Current behavior |
| --- | --- | --- |
| Account boundary | A missing JWT, HTTP error or role conflict could mark the therapist bridge ready. Bootstrap defaulted to Dashboard, even while the conflict alert waited for confirmation. The pending review UI also offered a development shortcut. | A session-keyed gate checks the signed-in Clerk id, Mongo id and exact role from /auth/me/init. Only an approved therapist can mount the clinical stack or incoming-call modal. Failures lead to retry or sign-out. |
| Patient signup | A global deferred session left the early profile calls unauthenticated. Three overlapping profile reads and a mock intake write could lose answers or strand returning users on a blank screen. | Clerk becomes active immediately after email confirmation. The API account decides the route before navigation renders. One authenticated /patient/onboarding write stores name, primary pain location and a JSON intake in medicalHistory, followed by confirmation. |
| Identity changes | A sign-in Boolean did not change when one active session replaced another. The previous profile and socket could linger. | Both the Clerk user id and session id key the app. Cleanup closes chat and video, clears the in-memory identity and invalidates pending token reads. The patient and therapist sign-out paths both clear the persisted Clerk client token. |
| Booking | Video was hard-coded. The patient call action vanished at the exact start time. Available slots, language and ratings could appear without backend evidence. | A patient chooses video or a home visit, can cancel a future booking, and can reach the video lobby for 30 minutes on either side of the start. The lobby follows server eligibility, which can be narrower. Home visits use in_person with a request note. Confirm address and travel by chat. No address dispatch, billing or payment processing. |
| Exercise plans | Fake names and a success animation replaced assignment. The patient player always used five static exercises, skipped sets after a rest and showed a fixed name and pain comparison. | The therapist selects a booked patient, schedule, sets, repetitions and optional instructions. A real /assignments write must succeed. Home shows the patient's active plans. A session advances one set at a time. Whole-plan completion is explicitly self-reported, saved through the API and visible in Progress and the therapist roster. Individual sessions, partial progress, pain trends and adherence rates are not stored. |
| Video | A one-second fallback could send the only offer to an empty room. Early ICE candidates were dropped by the answerer. A second connect caller could receive a socket before the handshake finished. | Both clients await the same pending socket connection, subscribe before joining, wait for a room acknowledgment or peer event, check call id and sender, buffer early ICE, and release camera and microphone without waiting for HTTP. Retry is available after setup failures. |

An existing identity whose role was incorrectly stored before these changes stays blocked in the other app. Review any such account separately with the owner. Do not automatically change historical roles or reassign medical records.

## Mobile folder and screen map

| Location | Contents |
| --- | --- |
| movement-with-physios-patient | Patient app, bundle id com.mwp.patient. Expo AppEntry loads App.jsx. Assets contain icon, splash and favicon files. docs/audits contains historical audit notes. .expo contains a tracked README. |
| movement-with-physios | Parent folder with a minimal manifest, ARCHITECTURE.md, CLAUDE.md, apps and a generated graphify-out index. Its 8,842 graph files are generated analysis artifacts. |
| movement-with-physios/apps/therapist | Therapist app, bundle id com.mwp.therapist. index.js registers App.jsx. assets contains branding. docs contains previous architecture, features, development logs and a video smoke checklist. |
| Both project roots | app.json configures Expo plugins, device permissions and ids. package.json, package-lock.json and .npmrc pin dependencies and peer resolution. metro.config.js applies the WebRTC event-target-shim and native React DOM compatibility overrides. The iOS trees contain Xcode projects, workspaces, CocoaPods files, app delegates, resource catalogs, entitlements, Info.plist and Expo configuration. No Android project was tracked. |
| Both src/lib and src/hooks | ClerkTokenBridge, accountPolicy, tokenProvider, tokenCache and sessionReset handle identity. apiClient appends /api/v1 and a bearer token. chatSocket, videoSocket, callSignaling and useVideoCall own transport. navigationRef is used by notification taps. Patient planSession implements progression. Therapist useLoginForm is legacy. |
| Both src/constants and src/components | Route names, colors and typography. Reusable auth controls, navigation, chat, proposals, booking and assignment surfaces. Therapist components include a video assessment panel, calendar, patient picker and incoming request modal. src/utils holds therapist validators. |
| Patient src/context, src/navigation and src/screens | PatientContext and OnboardingContext. Splash, Login, ClerkAuth, PersonalInfo, PainLocation, PainSeverity, PainDuration, TreatmentHistory, RecoveryGoals, Availability, OnboardingComplete. Main tabs are Home, Book, Messages, Progress and Profile. HomeStack opens Session. BookStack has AppointmentsRoot, BookTherapist, SlotSelection and BookingConfirmed. MessagesStack includes Messages, ChatRoom, WaitingForTherapist, PreCallLobby, VideoCall and SessionEnded. |
| Therapist src/navigation and src/screens | Splash, Login and ClerkAuth. The gate can show PersonalInfo or PendingVerificationDashboard. The verified stack includes Dashboard, AllClients, ExerciseLibrary, ExerciseDetail, Messages, Chat, Bookings, BookingDetail, ProposeSession, AvailabilityEditor, PreCallLobby, VideoCall and SessionEnded. AssignFlow contains SelectClient, SetSchedule and ReviewAssignment. |
| Historical therapist screens | ProfessionalCredentials, GovernmentIDVerification, ProfilePhoto, ScheduleVerificationCall and BookingConfirmed remain in source. Their prototype workflow is disconnected because no credential-review submission pipeline was verified. Real approval must happen through an administrator. |
| Both src/services | Booking, chat, notifications, proposals and video-call adapters. Patient auth/patientService handles body-part mapping and profile edits. Therapist includes assessment, availability and legacy schedule adapters. |
| Patient graphify-out and shared historical files | Cached graphs, generated HTML and audit notes describe earlier states. Keep these and all device/build metadata out of public hosting. |

## Configuration and secrets

Use a separate ignored .env in each mobile root, starting with its blank .env.example. The following keys are public bundle parameters.

| Variable | Consumer | Value type |
| --- | --- | --- |
| EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY | App.jsx | Publishable key for the Clerk instance used by the backend. Enable email codes for signup and sign-in. Other mandatory factors or extra required signup fields need additional UI. |
| EXPO_PUBLIC_API_BASE_URL | src/lib/apiClient.js, chatSocket.js and videoSocket.js | Device-reachable server origin, preferably HTTPS, without /api/v1 or namespace suffix. The same host must serve the REST API and Socket.IO. |
| EXPO_PUBLIC_COMMIT_SHA | App.jsx | Optional build identifier. |

The mobile code references no database connection string or server API secret. No tracked mobile .env, private signing credential or matching common live key pattern was identified in the working tree. This source review excludes historical revisions, EAS builds, cloud accounts and installed devices. Both mobile .npmrc files set legacy-peer-deps. The .xcode.env files belong to the native build. Do not put private credentials in any EXPO_PUBLIC variable.

Clerk client sessions use expo-secure-store with a volatile fallback. The sign-out helper also deletes the SDK's private __clerk_client_jwt cache key. Recheck this key on SDK upgrades. Session JWTs authenticate REST and both socket namespaces. TURN credentials come from the protected join response. Expo push tokens are registered through /users/me/fcm-token. Real notifications require a configured EAS project and APNs or FCM credentials. No provider credentials were requested, printed, provisioned or tested.

## Dependency review

The npm registry flagged the installed Clerk Expo 2.19.31 as high severity in [GHSA-w24r-5266-9c3c](https://github.com/advisories/GHSA-w24r-5266-9c3c). Both manifests now pin 2.19.36. Both installed copies still use __clerk_client_jwt. The npm package is deprecated. Plan a separate [Clerk Core 3 migration](https://clerk.com/docs/guides/development/upgrading/upgrade-guides/core-3), with account switching, OTP and sign-out checks on device.

Three transitive updates addressed the critical findings. Expo, React and React Native retain their original versions.

| Dependency | Old | New | Critical advisory checked |
| --- | --- | --- | --- |
| cross-spawn | 7.0.6 | 7.1.2 | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) |
| shell-quote | 1.8.3 | 1.12.0 | [GHSA-w7jw-789q-3m8p](https://github.com/advisories/GHSA-w7jw-789q-3m8p) |
| tar | 7.5.15 | 7.5.24 | [GHSA-23hp-3jrh-7fpw](https://github.com/advisories/GHSA-23hp-3jrh-7fpw) |

Production-tree npm audit counts include build tooling pulled in through the Expo and React Native packages. They are dependency findings and do not establish device exploitability. Before patching, npm counted 54 affected packages in the patient app and 51 in the therapist app, including three critical and 20 high in each. Both audits omit development dependencies.

Both lockfiles also received compatible indirect updates. These included @clerk/shared 3.48.1, js-cookie 3.0.7, socket.io-parser 4.2.7, undici 6.29.2 and ws 6.2.8, 7.5.15, 8.23.1 and 8.23.3. Updating engine.io-client and viem within their parent ranges removed the final two ws 8.18.3 copies. The React Navigation core update removed query-string and decode-uri-component.

The final npm audit --omit=dev results were as follows.

| App | Critical | High | Moderate | Low | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Patient | 0 | 3 | 27 | 1 | 31 |
| Therapist | 0 | 3 | 24 | 1 | 28 |

No direct dependency remained critical or high. Each app still has three high findings. The dependency ranges required by the installed build tools exclude patched releases.

| Installed package | Required by | Allowed range | Example advisory |
| --- | --- | --- | --- |
| image-size 1.2.1 | metro | ^1.0.2 | [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) |
| postcss 8.4.49 | @expo/metro-config | ~8.4.32 | [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) |
| tar 7.5.24 | @expo/cli | ^7.5.2 | [GHSA-9239-v992-p74f](https://github.com/advisories/GHSA-9239-v992-p74f) |

Review these before deployment. Upgrade Expo, React Native and the build tools together, then repeat both platform builds. The original and updated lockfiles also share a peer mismatch. On the 19.1 line, @clerk/clerk-js, @clerk/clerk-react and @clerk/shared declare React ~19.1.4, while each project pins 19.1.0. The existing legacy-peer-deps setting allows installation. Reconcile this version range during the Expo and Clerk migration and retest authentication on device.

## Reproduction and verification

Use Node 24 or a compatible recent Node release. In each app directory run npm ci, supply the two required public parameters and use npm run android or npm run ios with the platform toolchain. Use an Expo development build with the native WebRTC module. The existing web scripts are not a supported path to this native module. iOS compilation requires Xcode.

From the repository root run the following command.

~~~sh
node --test tests/mobile-regression.test.mjs
~~~

The 10 passing regression cases cover mismatched roles, malformed account responses, unapproved therapists, replacement of a session during token retrieval, manual set progression, early ICE, both peer arrival orders, unrelated-room events and rejected joins. The signaling tests use deterministic socket and peer doubles. The Node ESM inference warning is expected in these Expo projects.

Each project initially installed with npm ci --ignore-scripts --no-audit --no-fund. Both updated lockfiles passed npm ci --dry-run --offline in separate clean directories. All four final offline Metro/Hermes exports passed. The patient bundle resolved 1,450 Android modules and 1,451 iOS modules. The therapist bundle resolved 1,337 Android modules and 1,339 iOS modules. The following commands reproduce the export inside each app. The result includes platform-specific JavaScript and assets. Compiling a signed package is a separate step.

~~~sh
npx expo export --platform android --max-workers 2
npx expo export --platform ios --max-workers 2
~~~

## Device rehearsal still required

1. Use an isolated backend and two synthetic Clerk identities. Register a patient and complete intake. Register a therapist and verify that only the review screen appears until admin approval.
2. Try the patient's email in the therapist app and the therapist's in the patient app. After email confirmation neither may reach the wrong dashboard. Test logout, restart, network loss during initialization and a second account on the same device.
3. Set therapist availability. Book a video slot and a separate home visit. Check both calendars, cancel the home visit and confirm each calendar updates. Send and accept a new proposal.
4. Start the video lobby on two devices in the allowed window. Test both join orders, a delayed peer, denied permission, headset audio, front/rear cameras, mute, camera off, hang-up, retries and a network change that requires TURN. Confirm each camera indicator switches off when leaving. Check whether a remote hang-up ends both screens.
5. Assign a plan from Exercise Library. Confirm the patient and dose before submitting. Refresh patient Home, complete the sets, keep the plan if the schedule continues, and mark it complete at the end. Confirm the therapist sees the recorded result and an unrelated account does not.

No physical iOS or Android device, live Clerk OTP, production medical record, live TURN relay, actual native call, notifications, PDF flow or real-world clinician credential check was exercised. Use the separate local browser demo for the presentation until those checks pass. The static exercise library still needs clinical review. Mobile lists currently fetch bounded recent results. Older records need pagination in the UI.
