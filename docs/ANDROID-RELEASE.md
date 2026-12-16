# Original Android app release guide

## Choose the publisher first

Google lists [physical therapy and rehabilitation](https://support.google.com/googleplay/android-developer/answer/14738291) and telehealth in its health declaration. A service offering patient consultations and rehab needs a verified [organization developer account](https://support.google.com/googleplay/android-developer/answer/10788890?hl=en). Confirm the authorized publisher with the project owner before registration. The [account setup instructions](https://support.google.com/googleplay/android-developer/answer/13634885?hl=en-CA) explain D‑U‑N‑S verification. Prior research funding alone does not establish permission to publish in an institution's name.

For the weekend, use the [standalone test APK](../pilot-android/BUILD.md) with fictional records on one phone. Keep its package name and signing key separate. For the original two apps use a controlled staging deployment, followed by [internal testing](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en) for up to 100 people per app after enrollment. Production needs review and no particular release date is guaranteed. A new personal account's [closed testing rule](https://support.google.com/googleplay/android-developer/answer/14151465) is a different process.

## Build status

**Status on 17 December 2026** · Both React Native clients have local build profiles and offline release checks. Both currently fail the release check because the repository has no linked Expo project IDs, deployed API origins or production Clerk publishable keys. No build has been submitted to Expo or Google Play. No signing credentials were created or inspected. No physical-device run is claimed.

| Role | App directory | Android application ID | Expo slug |
| --- | --- | --- | --- |
| Patient | `movement-with-physios-patient` | `com.mwp.patient` | `mwp-patient` |
| Therapist | `movement-with-physios/apps/therapist` | `com.mwp.therapist` | `mwp-therapist` |

These apps use the original Node/MongoDB API, Clerk and Socket.IO. Studio’s loopback server, demonstration accounts and browser pose model are separate. The native patient records exercise completion manually. The native therapist needs an approved account.

## What is configured

- Each app uses Expo SDK 54 and React Native 0.81.5 with Android minimum SDK 24, compile SDK 36 and target SDK 36. This matches the [SDK 54 Android target](https://expo.dev/changelog/sdk-54) and [Play’s phone-app target requirement](https://developer.android.com/google/play/requirements/target-sdk). Confirm the generated manifest and recheck Play requirements before each release.
- The [EAS build profiles](https://docs.expo.dev/eas/json/) produce a directly installable APK for internal preview and a store AAB for production. Each profile reads its named Expo environment. No submission profile, Play service-account key or automatic upload to Play is configured.
- Each project uses [remote version management](https://docs.expo.dev/build-reference/app-versions/). The local Android version code of 1 is an initial seed. Production builds increment the remote value. Preserve the actual historical version sequence before an update.
- The repository-root [`.easignore`](https://docs.expo.dev/build-reference/easignore/) limits the archive to both mobile source trees, their required assets and build files, and `scripts/check-mobile-release.mjs`. It excludes the API, Studio, generated indexes, local environment files, signing materials and native directories. The current rules are for Android generation. Review the tracked iOS projects and archive rules before any iOS build.
- Both projects use the same dependency-free [pre-install hook](https://docs.expo.dev/build-reference/npm-hooks/). It checks the package ID, Expo project link, distinct project IDs, public API origin and Clerk key structure. Production requires a live publishable key. It rejects common private credential names in public variables. The hook reports missing variable names, never their values. It does not resolve DNS, contact Clerk, validate the server, prove key ownership or inspect a signing certificate.

## Offline verification

Keep the two app directories, the root scripts and root ignore files together. With Node 24 at the repository root, run the following.

```powershell
node --test tests/mobile-release.test.mjs tests/mobile-regression.test.mjs
```

Seven release checks plus ten mobile regressions passed locally. Expo’s installed config reader resolved both Android package IDs and SDK settings. Neither Metro export nor these tests compile native libraries. The original [mobile review](../MOBILE-REVIEW.md) describes remaining package advisories, authentication and call limits.

## Prepare staging

1. Confirm ownership of both package names and identify any existing Expo projects, Play entries and upload certificates. Work from one app directory at a time, as described in [Expo’s monorepo instructions](https://docs.expo.dev/build-reference/build-with-monorepos/). With the authorized Expo account, use `eas init --id <project-id>` for each existing project or use `eas init` interactively for a new project. Confirm each `app.json` has the correct, distinct `expo.extra.eas.projectId`. These steps interact with Expo and have not been performed.
2. Use a separate staging deployment, test identities, a test data store and a matching Clerk instance. Provision HTTPS, the REST API under `/api/v1`, Socket.IO on the same origin for `/chat` and `/video`, and authenticated TURN for calls across networks. Verify email-code authentication, role access, therapist approval and cancellation using synthetic records.
3. Set `EXPO_PUBLIC_API_BASE_URL` to the HTTPS server origin without an API path, credentials, query or fragment. Set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` to the matching instance’s publishable key. `EXPO_PUBLIC_COMMIT_SHA` is optional. Configure the same staging pair for each app’s **preview** environment in [Expo’s environment settings](https://docs.expo.dev/eas/environment-variables/). Public values ship in the client. Keep server credentials, TURN secrets, database URLs, signing keys and service-account JSON outside the mobile bundle.
4. For a local dry check, provide the staging variables through the shell or an ignored `.env.preview` in each app root. From that app directory run `npm run check:preview` for shell variables. For a file, run `node --env-file=.env.preview ../scripts/check-mobile-release.mjs preview` in the patient app or `node --env-file=.env.preview ../../../scripts/check-mobile-release.mjs preview` in the therapist app. Local environment files are excluded from the EAS archive.
5. Inspect each prospective upload locally with `eas build:inspect -p android -s archive -e preview -o <new-directory-outside-repo>`. Review the two included source trees and the shared hook. Verify that the archive contains no credentials or clinical data. See the [EAS CLI reference](https://docs.expo.dev/eas/cli/).
6. After approval to upload source and use Expo builds, run `eas build -p android --profile preview` in each app directory. A preview APK uses the corresponding production application ID. Use separate test devices or profiles to avoid replacing an existing install. Verify both sign-in directions, wrong-role denial, pending therapist approval, bookings, assignment, logout and two-way video on physical devices. Test camera and microphone denial, a mobile-network change and call cleanup. Check the [device rehearsal](../MOBILE-REVIEW.md#device-rehearsal-still-required) for details.

## Prepare production

1. Set the real origin and a matching live Clerk publishable key in each project's **production** environment. Supply the same values locally via the shell and run `npm run check:production` from each app. Repeat the archive inspection with `-e production`. Validate actual roles and endpoint connectivity independently.
2. Review [Expo-managed signing](https://docs.expo.dev/app-signing/managed-credentials/) with `eas credentials -p android`. For an existing Play app, verify that its upload certificate matches the one registered in Play Console. Preserve that key and follow the authorized recovery process if it is unavailable. [Play App Signing](https://developer.android.com/studio/publish/app-signing) manages a separate distribution key. Never commit either key.
3. For an existing app, compare the remote version sequence with the highest version code used across Play tracks. Initialize or correct the remote value with `eas build:version:set -p android -e production` before building. Verify the next AAB has a higher code.
4. With authorization for a cloud build, run `eas build -p android --profile production` per app. Inspect the signed AAB, its permissions, target API and certificate. Verify [16 KB page-size support](https://developer.android.com/guide/practices/page-sizes) for native libraries including WebRTC. Test a Play-generated install before considering a public rollout.
5. Complete release review for the [Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291), privacy policy, Data safety disclosures, retention and [in-app and web account deletion](https://support.google.com/googleplay/android-developer/answer/10144311). Verify reviewer access, store assets, permission disclosures and the tester requirements shown for the actual Play account. Treat these as outstanding until evidenced. Publishing is a separate, manual decision.
