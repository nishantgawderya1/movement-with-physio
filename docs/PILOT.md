# Movement Pilot · Android field test

**Fictional cases only.** This is an offline evaluation build for one Android phone. Each installation has its own database. Even during a video visit, both participants are on this device. The exercise tracker provides unvalidated motion estimates. No clinical decisions, real patient records or reused passwords belong here.

## A five-minute test

1. Install the signed **Movement-Pilot.apk** on a test phone. Use a current Android System WebView. If Android blocks the install, stop and ask the distributor for a supported installation route. Keep security protections enabled.
2. Choose **Patient → Open patient demo** for Nishant. Choose **Therapist → Open therapist demo** for Doctor Ayush. The tabs at the top preserve the two sessions. **Pilot guide** explains the walkthrough. Opening it ends active camera use.
3. As the patient, choose **Book appointment → Home**. Pick a free time and use a fictional location. In the therapist menu, select **Appointments** and confirm the request. Check that the patient sees confirmation. Exchange a short test message.
4. Find the confirmed **Shoulder follow-up** in both roles. Choose **Join call** in each, then **Join with test feed** on both sides. Look for **Connected** and the other participant's moving timestamp. To test hardware, leave first and repeat with **Use camera and microphone** on only one side. Audio starts muted. Leave before opening an exercise.
5. As the therapist choose **Menu → Patients → Nishant → Assign exercise → Shoulder raise**. Set the target to one and send it. Return to Patient, choose the exercise on Home, then **Run pose model on one sample rep**. Save as replay and look for it in the therapist's **Practice history**. It should stay separate from daily completion.
6. Optionally select **Start camera** with a willing demonstrator. Keep the app visible and hips, shoulders and elbows in frame. Follow the prompts only within a comfortable range, or stop. Review any counted repetition before choosing **Save result**. Check for the **Camera** label in the therapist's history.
7. Sign out of both portals. Reopening the app keeps saved local records. Use Android's app storage controls to reset the pilot only when you want to discard those records.

## Feedback to share

Include phone model, Android version, WebView version if known, which role you selected and the step where a problem appeared. Specify whether it involved **test feed**, **live camera**, **model sample** or **replay**. Describe the expected and actual results. Omit names, medical histories, recordings and screenshots of people.

## For the developer

**Release checks on 17 December 2026** · Version 1.0.0-pilot (1) uses package `com.mwp.pilot`, minimum API 24 and target API 36. Gradle and release lint passed. The same local RSA key signed the release APK and AAB. The APK passed signature verification, 16 KB ZIP alignment and native library manifest checks. The AAB passed signature and signed-entry digest verification. Google Play has not reviewed either file.

| Artifact | Size in bytes | SHA-256 |
|---|---:|---|
| Movement-Pilot.apk | 48,865,244 | `e6b5b9aab6c012508ff8ed68fe459c5393a1c313844ebe09acc0dde521098114` |
| Movement-Pilot.aab | 28,687,784 | `dd8a17ebf08f9dc3f69aecb0dd380eb4bc514537503d8fe7a76be3c70dc2f313` |

An Android 15 x86-64 emulator with System WebView 124 reproduced a local-storage failure missed by desktop Chrome. Passing the SQLite bytes from the host document to a dedicated worker fixed it. The corrected build started both portals, connected the two test feeds, counted one synthetic movement in the pose model and saved the replay. After installing the final APK over the test build and signing in, the therapist’s practice history retained that result. The final APK also opened both role workspaces and reconnected a WebRTC test call. ARM phones, physical Android camera and microphone performance, external calls, Play-generated installs and clinical accuracy remain unverified.

On a second pass in the final installed APK, the model counted one animated shoulder raise and reported 72° of estimated travel over 2.9 sample seconds. The patient saved the result as a replay. These sample measurements check software execution only.

The laptop camera and the Android emulator use different hardware paths. The laptop video call used real webcam frames and a muted live audio track. Camera-based movement tracking started on the laptop but has no confirmed complete real repetition in this test record. The hardware check script leaves saving to the demonstrator.

The React Native app provides the role controls, pilot guide, Android media permission handling and lifecycle. The consultation UI and pose model are bundled locally inside an Android WebView. Both roles share the same SQLite worker. The APK does not need a laptop, Metro, a public API or an account with a service provider. A direct APK is a test distribution. The separate AAB format is for packaging tools and Google Play, and cannot be installed by tapping it.

Keep the test signing material in the workspace's private `work/pilot-signing` directory and back it up securely for updates. Send testers only the APK and guide. The production apps have different identities and separate signing arrangements. See [build verification](../pilot-android/BUILD.md), [local data architecture](../pilot-web/README.md), [original mobile release](ANDROID-RELEASE.md) and [server staging](../backend/docs/STAGING.md).
