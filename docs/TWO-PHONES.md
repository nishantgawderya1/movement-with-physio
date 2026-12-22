# Movement Connect on phone and web

Use the existing Movement Connect Android app or [open the web app](https://movement-connect-care.vercel.app/). Each participant uses their own login. A new sign-in replaces that account’s previous session.

## Invite a patient

1. As the therapist, open **Patients → Invite patient**. Enter a private reference for the invitation and select **Create invitation**.
2. Copy the link or the code before closing the dialog. Share it privately with the intended patient. The link works once and expires after seven days. **Patients → Invitations** lists pending invitations and lets you revoke an unused one.
3. The patient opens the link in a browser. In the Android app, the patient can instead select **Use an invitation** and enter the code. Choose a display name, a unique username and a password, then select **Activate invitation**.
4. Once enrolled, the patient appears in the therapist’s **Patients** and **Messages** lists. Select the patient by name before assigning an exercise or sending a message.

## Invite a therapist and find local clinicians

The lead therapist uses **Patients → Invite therapist** to create a private, single-use colleague invitation. The recipient installs the same APK or opens the site, chooses **Use an invitation**, and creates their own account. The invitation determines their role. They can then invite their own patients.

During activation, either role can enter a city and area. Existing members can edit them under **My profile**. A therapist who enters a city appears in that city’s directory. Patients can open **Messages → Find a therapist nearby**, select a listed clinician to start a separate thread, and choose **Book visit**. Matching areas appear first. Clear the city to remove a therapist’s directory listing.

**Messages** opens the conversation list. Counts on the tab and next to each contact show incoming unread messages. Open a thread to read it, then select **Inbox** to return. A conversation does not expose other clinicians’ patient records.

## Assign and review movement

1. The therapist opens **Patients**, selects the patient, then chooses **Assign exercise**. Choose a movement, enter a repetition target and instructions, and select **Send to patient**.
2. The patient opens **Exercises** and starts the assigned movement. **Start camera** requests permission and estimates movement from the live camera on the device. **Log by hand** accepts the patient's own count. A manual entry records no camera-derived range or speed.
3. Review the count and select **Save result**. The patient can see the saved session in **Progress**. The therapist can find its source and details in **Patients → [patient name] → Practice history**. Camera estimates have no clinical accuracy validation.

## Record a visit outcome

Choose **Complete visit** and select **Visit completed** or **Follow-up needed**. Review or edit the suggested note before sharing it. **Reschedule → Request new time** releases the old slot and records the request in both histories. The patient books a new time separately.

## Request and join a visit

The patient chooses **Book appointment**, fills out the visit details and submits the request. Times are shown in India Standard Time. The therapist confirms a request from **Appointments**. Both participants can then select **Join call** on the same confirmed video visit and choose **Use camera and microphone**.

**Leave** ends the call on the device. The therapist separately marks the visit complete and can share a summary. **Direct** and **Via relay** indicate how the media connection was established. Cross-network calls can require a configured TURN relay.

## If something stops

| What you see | Action |
| --- | --- |
| An invitation has expired, was revoked, or has already been used | Sign in if you previously activated it. Otherwise ask the therapist for a new invitation. |
| No assignments yet | The therapist can select the enrolled patient and send the first exercise. |
| Camera permission denied | Allow the camera in browser or Android settings, or enter the completed repetitions manually. |
| A visit has no join button | Check that both participants are viewing the same confirmed video visit. |
| A call cannot connect on separate networks | Try another network. The service owner can configure and test the TURN relay. |
| Your other device was signed out | Sign in on the device you intend to use for that account. |
