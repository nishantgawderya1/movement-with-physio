# Remote visits and continuity of care
Movement Connect · Product requirements · 18 December 2026

## Problem and scope

A patient who cannot easily travel to a clinic needs to reach a known physiotherapist, agree on care and ask follow-up questions from home. The demo follows one care relationship across invitation, appointment, conversation, exercise prescription and follow-up. A video consultation works remotely. A home-visit request records an address for the clinician to confirm. The app has no dispatch or travel-coverage service.

## What each person needs

| Journey | Acceptance criteria for the demo |
| --- | --- |
| Enter care | A clinician can issue or revoke a named patient invitation. One successful activation creates one account. A returning user enters the workspace assigned by the server. A second patient sees only their own appointments, prescriptions, results and messages. |
| Arrange care | The patient can request a video, clinic or home appointment and see times in IST. A home request requires an address. A reserved time cannot be booked twice. Both people see confirmation, cancellation or decline. The clinician can complete a confirmed visit with a summary the patient can read again. |
| Talk | Both people join the same confirmed video appointment, grant camera and microphone access and can hear and see each other. Mute, camera, speaker, hangup and permission-denial controls give visible feedback. Leaving the call keeps the appointment open until the clinician completes it. |
| Stay in touch | Each message belongs to the selected patient–therapist pair. Sending requires an explicit tap. The transcript survives sign-out and return. Discussing a result selects its author or clinician and lets the sender edit before sharing. |
| Continue when connectivity drops | Display a connection problem and provide a retry path. Retrying a delivered message, practice result or prescription must preserve the saved entry. An unsent message stays in the composer after a failed send while that conversation remains open. |
| Present on Android | Rehearse with the signed update, existing demo roles, camera permissions and the actual presentation network. Desktop and Android must reach the same deployment and records. |

## Product decisions and ownership

- **Account access.** The operator controls the initial clinician account. Invitations extend care to additional patients. Before a broad launch, the owner must establish clinician verification, account recovery and support for a lost device.
- **Availability.** The demo uses 30-minute IST slots. Multi-time-zone availability, travel routing, payments and automated matching need separate product decisions.
- **Network reach.** A direct WebRTC call covers networks that permit the route. A relayed call requires working TURN credentials. The engineering acceptance test for restrictive networks is two physical phones, different networks, decoded video and intelligible audio in each direction, and a verified relay route. Messaging remains an available way to contact the clinician when the service is reachable. [Cloudflare TURN service](https://developers.cloudflare.com/realtime/turn/)
- **Care record operations.** The service encrypts a revisioned workspace in libSQL and limits care history to 475,000 encoded bytes. For a larger practice, the engineering owner should migrate to per-record storage with pagination, verify backup restoration and define a retention and deletion process with the clinic.
- **Accessibility.** Keep patient tasks runnable at 320 CSS pixels, with a keyboard and visible focus. An accessibility trial should observe independent setup and booking, comprehension of manual versus camera results, and call recovery on the target handset.

## Measures for the trial

Track time from invitation to first signed-in visit, requests that reach a clinician decision, connected calls that deliver media in both directions, and time from a patient's saved result to a clinician response. Agree an observation period and a baseline with the participating clinic before setting targets. Keep clinical text, video and raw landmarks out of operational metrics.

## Presentation sequence

1. Put the therapist on a laptop and the patient on the Android app. Use the dedicated demo accounts and a fictional care scenario.
2. Show the patient requesting care and the therapist confirming the visit. For the video segment, use two devices with headphones.
3. Assign one shoulder raise to the demo patient. Show the setup instructions and the on-device tracker, then review and save the result. Use a willing demonstrator practicing within their clinician’s instructions.
4. On the laptop, open the patient’s practice history. Show the source, count and note. Select **Discuss this result**, edit the draft and send it. The phone shows the reply in the same conversation.
5. If physical tracking cannot see the required joints, demonstrate manual entry with its visible source label. Keep prerecorded or generated examples labeled when using the separate Studio rehearsal.
