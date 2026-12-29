# Rehearse a patient exercise over USB

This small Android test host opens the connected ReVive web app running on a laptop. The phone and the desktop use the same workspace, plan and exercise history. It supports the sign-in, embedded video and manual logging needed for the shoulder pendulum rehearsal. Native Google sign-in, camera capture, video calls and prescription printing belong to the full Android app.

## Prepare the laptop

1. Start an isolated, local ReVive workspace bound to `127.0.0.1:4425`. Use temporary rehearsal accounts. Build the web assets with `node connect/build.mjs` if needed.
2. In PowerShell 7, start the relay and keep it running. `./start-relay.ps1 -PublicCertificate "$env:TEMP/revive-usb-public.pem"` creates a seven-day certificate for loopback. The private key lives in process memory. Restarting this relay requires a new APK.
3. Set `JAVA_HOME` and `ANDROID_HOME` to the installed JDK and Android SDK. With SDK Platform 36 and Build Tools 36.0.0 available, run `python build.py "$env:TEMP/revive-usb-public.pem" ReVive-USB-Test.apk` from this directory. The build uses a disposable signing key and the separate package `com.mwp.connect.localtest`. To use a subsequent build signed with a fresh key, remove the previous USB test app from the phone first.
4. Connect one Android phone with an authorized USB debugging connection. Keep the APK and **Connect ReVive phone.cmd** together. Double-click the launcher to forward port 4543 and copy the APK to Downloads. Choose the APK on the phone to install it. On other platforms use `adb -d reverse tcp:4543 tcp:4543` and transfer the APK to the phone.

## Check both views

In the therapist’s local workspace assign **Shoulder pendulum** with a target of two repetitions. Sign in as the associated patient in **ReVive USB Test**. Open **Exercises → Shoulder pendulum → Start → Log by hand**, enter **2**, and choose **Save result**. Look for the patient, movement, count and manual logging source in **Recent practice** on the therapist’s Home. Keep the cable connected until the entry appears. After the rehearsal, `adb -d reverse --remove tcp:4543` removes this tunnel.
