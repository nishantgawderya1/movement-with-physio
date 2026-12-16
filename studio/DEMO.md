# Movement With Physios · five-minute demo

**On the presentation laptop**, double-click **Start Demo.cmd**. Leave its console open. It serves the app at [127.0.0.1:4173](http://127.0.0.1:4173/) with no provider credentials or Wi-Fi requirement. Use Chrome. This machine already has Node 24. If you move the ZIP to another computer, extract it into a writable folder and use Node 24 or newer.

Everything in the demo is fictional. The browser app is separate from the mobile API. Do not enter personal data, real patient information, reused passwords or cloud keys.

## Before presenting

1. Close other apps using the camera. Open the project in a normal browser window.
2. Click **Open patient demo**. From the side menu, use **Open therapist portal**. In that new tab, click **Open therapist demo**. Leave both tabs open. Use the tabs or drag one into a second window.
3. Confirm that Aarav Mehta and Dr Meera Rao see the same shoulder follow-up. If you previously completed or cancelled it, request another video visit and confirm it as the therapist. The rehearsal lets you join any confirmed video visit.
4. Use the demo buttons to skip typing. To show manual sign-in, use these public, fictional accounts only.

| Portal | Email | Demo password |
|---|---|---|
| Patient | aarav@example.test | Aarav-demo-27 |
| Therapist | meera@example.test | Meera-demo-27 |

## Walkthrough

| Minute | Actions | Point to make |
|---|---|---|
| 0–1 | In the patient window, show today's plan. Choose **Book appointment → Home**. Use a fictional address, select a time, add a reason and request the visit. | A patient can request home, video or clinic care. Bookings use Indian time. |
| 1–2 | In the therapist window, open **Appointments**. Confirm Aarav's new request. Return to the patient's Appointments to see it change. Send a message and show the reply. | Two accounts share the same visit. Updates normally arrive within a few seconds. |
| 2–3 | Join the existing **video** visit from both portals. For maximum reliability choose **Join with test feed** in both windows. The moving timestamps cross a real WebRTC connection. To show live video, choose **Use camera and microphone** on one side and the test feed on the other. Leave the call before tracking. | The test feed is simulated. A real camera needs browser permission. Microphones and speakers start muted to avoid feedback. |
| 3–4 | In **Patients**, select **Aarav Mehta → Assign exercise → Shoulder raise**, set 1 or 2 reps, add an instruction and send. Open the patient Home. Start the updated exercise. | The therapist can change a prescription and the patient gets it without reloading. |
| 4–5 | Choose **Start camera** with a willing demonstrator, or **Try sample replay** for a predictable demonstration. Review the result, add a note and save. Reopen the therapist's patient record. Show **Practice history**. | On-device pose estimation provides movement cues, count, range and pace. Replays use authored joint coordinates and never count toward the patient's daily goal. |

**Show the actual model without a webcam.** On Shoulder raise, choose **Run pose model on one sample rep**. The model estimates the joints from the animation pixels. The result is recorded as a replay. **Try sample replay** uses predefined joint positions to show the counter and is the most predictable fallback.

For the role bug demonstration, sign out of the therapist portal and enter the patient credentials there. Access is refused. Select Patient and enter the same credentials to show the correct home.

## Recovery

- **The link stops opening.** Double-click the launcher again. If port 4173 is occupied by another service, run `$env:STUDIO_PORT=4174; node server.mjs` from this folder in PowerShell and open [port 4174](http://127.0.0.1:4174/).
- **No camera or audio.** Use the test feed for the call and sample replay for movement. To hear a live peer, unmute their microphone and enable your speaker. Use headphones. Camera sharing by multiple apps can fail on Windows.
- **No repetitions.** Keep the requested joints visible in the active tab, or switch to the labelled replay. The counter is a prototype. A missed count is not an instruction to move farther.
- **A session is already in the room.** Close the other call or wait 45 seconds for the room to expire. Confirm both accounts selected the same appointment.
- **Need a fresh rehearsal.** Stop the server with Ctrl+C. Extract a fresh copy of the demo ZIP into a new folder. This preserves all previous work. The local records live in `data/rehearsal.sqlite`. Restarting the same copy retains records and clears login sessions.

The prototype does not process payments, dispatch clinicians, or connect to a live health service. The motion estimates are unvalidated for clinical use.
