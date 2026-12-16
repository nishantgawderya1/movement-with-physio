# PRD 1 · Consultations and continuity of care

The faculty demonstration succeeds when a patient and a therapist can complete a visit on one laptop, and each action taken in one portal changes what the other person sees. This is a research prototype. Use fictitious details.

## Who does what

| Person | Entry and intent | Completion |
|---|---|---|
| Patient | Signs in or creates a profile, requests a video, clinic or home visit | Sees the therapist's decision, attends and receives notes |
| Physiotherapist | Signs in with a provisioned account and reviews requests | Confirms or declines, conducts the visit, records a shared summary |
| Returning pair | Opens messages, reviews history, agrees next steps | Can find prior results and the current plan without asking the patient to repeat them |

## Key decisions

A role picker selects the intended portal. Only an authenticated identity with the matching stored role can enter. Pending clinicians have a separate onboarding path in the mobile product. The laptop rehearsal provides a preprovisioned therapist and patient registration. The researcher can demonstrate both with separate tab sessions. Payments and store distribution are deferred.

| Surface | Primary task | Required states and acceptance checks |
|---|---|---|
| Account | Enter the correct workspace | A wrong portal returns a useful error. A profile lookup failure offers recovery. Reload restores the current identity. Logout revokes the session and removes private state. |
| Patient home | Start today's plan or join the next appointment | A new user has a booking action and an empty plan. The sample account has a confirmed video visit, exercise targets and history. |
| Booking | Select clinician, format, day and time | Show IST, 30-minute duration and unavailable slots. A home visit requires an address. A video request can be immediate. Reject a conflicting submission and keep the form editable. |
| Therapist schedule | Review the reason and decide | A new request has confirm and decline actions. Confirming opens the care relationship. Cancelling frees the slot. A second decision on a closed visit fails. |
| Video lobby | Choose devices and join | Entry requires a confirmed video booking and one of its two participants. A test feed needs no device. Explain permission errors and allow a retry. |
| Call | See the peer, control sound and camera | Local preview and remote video must be distinguishable. Both microphones and speakers start muted for the laptop. Leaving closes the peer connection and releases devices. A dropped call does not complete the appointment. |
| Patient record | Review goals and assign movements | Access requires a confirmed or completed visit. Show active exercises and dated results. Preserve prior results on reassignment. |
| Messages | Exchange a question and reply | The conversation belongs to the two participants. Empty conversations invite a first message. Failed sends retain the text. |
| Visit history | Review agreed next steps | Only the therapist can mark a confirmed visit complete. A shared note is required in Studio. The patient can find it in History. |

## State model and priorities

A request reserves the slot. A therapist can confirm it. Either participant may cancel before completion. A therapist can complete a confirmed visit. Cancellation and completion are terminal. To change a time in this rehearsal, cancel and book a new slot. Studio permits opening any confirmed video appointment for rehearsals. Native join windows belong to the backend.

P0 means both roles can complete the whole demonstration without provider access. P1 means live account recovery and verification, clinician credential review, availability exceptions, push delivery, rescheduling with consent, TURN traversal and two-device verification. P2 covers payment, store submission and broader distribution.

## Release evidence

Pass the role matrix, cancellation and overlap tests, a two-window booking and message exchange, media received at both ends, and a recorded plan result. Before a pilot, test real permissions, physical devices, separate networks, failure recovery, service access, deletion and data retention. Review consent, clinician oversight and accessibility with the research team. Do not use this demo as a clinical record system.
