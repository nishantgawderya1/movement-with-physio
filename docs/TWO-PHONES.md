# Two-phone rehearsal

Use **Movement Connect** for this test. The organizer provides a deployed link and two separate invitations. Only the Android installer is shared. Keep the patient code on the patient's phone and send just the therapist file to the physiotherapist through a private channel.

Use fictional identities and notes. Anyone holding an unused code can claim that role. The test demonstrates communication and movement tracking. It has no clinician verification, prescribing safeguards or clinical validation.

## First sign-in

1. On each Android phone, install the same verified Connect APK from the organizer. Alternatively, open the invitation's HTTPS link in an up-to-date browser. Avoid opening the link inside a messaging app.
2. Choose **Use an invitation** if the sign-in form appears. Enter that person's code, a screen name, a unique username and a new password of at least 12 characters. Save the username and password privately. The code expires at the time in the file and works once.
3. Select **Activate invitation**. Check that the patient sees **Exercises** and the therapist sees **Patients** in the menu. The first person waits for the second. Once both have joined, a confirmed video appointment appears automatically.
4. On later visits choose **Sign in instead**. Only one session per role stays active. Signing in to the browser replaces that person's APK session. There is no self-service password reset.

## Run the visit

- For the first check, keep both apps in the foreground and use headphones. A shared ordinary home Wi-Fi network is a good starting point. Keep both phones unlocked.
- Open **Appointments** on each phone. For the same confirmed visit, tap **Join call**, then **Use camera and microphone**. Allow camera and microphone access. Test that each person sees and hears the other, including after muting and resuming.
- Tap **Leave** before practicing. A call ending does not mark the appointment complete. You can rejoin a confirmed visit.
- To rehearse scheduling, have the patient request another available time and the therapist confirm it. Times are shown in India Standard Time. Use a fictional address for any home-visit test.

## Check different networks

Keep the first phone on Wi-Fi and turn Wi-Fi off on the second phone. Check that the second phone has mobile data and is not using the first phone's hotspot. Join the same confirmed visit, exchange a spoken phrase in both directions, and check for moving video. Check mute, camera off/on and hangup. Repeat with the networks exchanged if possible.

Look next to **Connected**. **Via relay** means the selected WebRTC path uses TURN. **Direct** means the participants connected without the relay. Either can work across networks. The label can change when the route changes. Browsers that do not expose the selected path show only the call status.

If the call fails, record the device models, app or browser versions, network types, time to connect and error text. Avoid screenshots with faces, private details, addresses or credentials. A same-Wi-Fi retest helps distinguish a routing problem from a camera or account issue.

## Assign and review

1. On the therapist phone, open **Patients**, choose the patient, then **Assign exercise**. Select a movement, enter a fictional target and a short test note, then tap **Send to patient**.
2. On the patient phone, open **Exercises**. Check the target and note, start the assigned movement and choose **Try sample replay**. Save with **Save as replay**. Confirm that the therapist sees the replay label. Replays do not count toward daily totals.
3. For a camera check, start the movement again and select **Start camera**. Check the framing cue. Follow only the physiotherapist's guidance. Review the count before saving. Camera estimates are experimental. **Log by hand** tests the record transfer independently.
4. Check the entry in **Progress** and the therapist's patient history. Send a fictional message and confirm receipt. Sign out on both devices, sign in again and verify the plan is still present.

## If something stops

| Symptom | Next check |
|---|---|
| The app still asks for the second participant | Check that two different invitations were activated. Reopen both screens with a working connection. |
| Activation says the code is used | Sign in with the username and password created during activation. |
| The camera is blank | Close other camera apps, allow camera and microphone access for Connect or the browser, then rejoin. |
| Waiting or reconnecting on different networks | Try the same non-guest Wi-Fi. If that works, a TURN relay may be needed for the separate networks. |
| The app was backgrounded | Return to the confirmed visit and rejoin. Wait about 45 seconds if a stale session is still closing. |
| The visit was marked complete | Request and confirm a new video appointment. |
| The demo network is unreliable | Use the [laptop rehearsal](../studio/DEMO.md) or [one-phone pilot](PILOT.md). These have separate storage and accounts. |
