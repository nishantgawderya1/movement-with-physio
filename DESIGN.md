# Revive interface

Patients use Revive to meet a therapist and carry out an assigned plan at home. Therapists use it to review intake, conduct a consultation, prescribe exercises and respond to progress. The connected Android APK opens the same hosted interface as the browser. The offline Studio edition also includes clearly labeled rehearsal tools.

## Patient journey

| Moment | Patient action |
|---|---|
| Before the first visit | Open the intake and record symptoms, history and a personal goal. Review what the therapist will see. |
| Consultation | Request a visit, see its status and join from Home when a confirmed video visit is due. Microphone, camera and Leave stay within the call view. |
| At home | Start the first unfinished exercise from Home. Find the full prescription and the To do and Completed filters in Exercises. Review a camera session before sharing it. |
| Between appointments | Review the last seven days of practice, open a conversation or find therapists listed in the patient's city. |

The Home action follows the care state. A confirmed video visit in its joining window takes priority over a daily plan. A patient with a daily plan can start practice or review progress after completing it. Before an exercise is assigned, intake and upcoming appointments determine the action. Empty states explain how to get started.

## Therapist journey

| Moment | Therapist action |
|---|---|
| Start the day | Filter the visit queue to open requests or confirmed appointments. Search the roster by name, open a care record, or resume notes for a completed visit. |
| First consultation | Open the intake and use the body-part questions during the video visit. The therapist records the patient's responses and selects the exercises. |
| Prescribing and follow-up | Search the roster, open a patient file and review daily targets, logged repetitions, reported pain and completed visits. Assign from the file or share an exercise in the conversation. |
| Messages | Use the unread counts and searchable conversation list. A laptop can display the list and selected thread together. Android Back returns from a thread to the list. |

## Visual and interaction choices

- Use the supplied Revive folded-cross symbol and wordmark together in the portal header. Center the symbol within the adaptive Android launcher mask and use the symbol alone as the browser favicon.
- The connected dashboards and their navigation use the same locally hosted Instrument Sans as the public site. Warm White is the initial appearance. Profile → Settings → Appearance saves Warm White or Charcoal to the signed-in account. On the patient dashboard, the next exercise, prescribed target and clinician’s instructions stay together. The next visit sits beside that action on desktop and underneath it on a phone. On the therapist dashboard, a pending request opens directly in the visit queue. The roster sits beside the queue on desktop and below it on a phone. Each visit status has a text label.
- Use Home, Exercises (Patients for therapists), Visits, Messages and Profile on phones. Profile opens directly and contains account details, location, role-specific shortcuts and sign-out. Tablets use a navigation rail and wider screens use a sidebar. Keep touch controls easy to reach with one hand and preserve visible keyboard focus, text scaling and the saved appearance.
- Show the consent and camera controls before recording a practice result. Label camera and manual sessions at review. Charts and exercise counts use saved data.
- The public website uses locally served Instrument Sans, warm clay and ink, and editorial imagery of everyday movement and a therapist at work. Invitation holders can activate their accounts directly. Clinics evaluating the service can read or print the practice overview. The connected sign-in, patient and therapist dashboards use the supplied logo and local app typefaces without decorative photographs.

The Android layout follows guidance on navigation, accessibility and touch targets from the project-reviewed mobile-design skill. The revision is pinned so a future design review can use the same guidance. [Skill and references on GitHub](https://github.com/RubenGlez/mobile-design/tree/fac8ab400594e278c1580e8e8e8c7deece1f161a)

## Next pilot priorities

| Proposed addition | Who benefits | What to validate before wider rollout |
|---|---|---|
| Optional practice reminders | A patient chooses a reminder time and can pause reminders or turn them off. | Can patients adjust the schedule independently? Track first assigned exercise to first saved session with consent. |
| Follow-up worklist | A therapist sees patients with missed planned check-ins and can contact them from the list. | Agree on the check-in rule with pilot therapists. Show the reason and latest activity for each entry and keep clinical decisions with the therapist. |

For the first usability sessions, observe a patient getting from an invitation to the first consultation and a therapist getting from a visit request to a saved exercise assignment. Record where either person needs assistance.
