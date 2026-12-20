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
| Start the day | Filter the visit queue to open requests or confirmed appointments. Use the patient count to open the roster. |
| First consultation | Open the intake and use the body-part questions during the video visit. The therapist records the patient's responses and selects the exercises. |
| Prescribing and follow-up | Search the roster, open a patient file and review daily targets, logged repetitions, reported pain and completed visits. Assign from the file or share an exercise in the conversation. |
| Messages | Use the unread counts and searchable conversation list. A laptop can display the list and selected thread together. Android Back returns from a thread to the list. |

## Visual and interaction choices

- Use the supplied Revive folded-cross symbol and wordmark together in the portal header. Center the symbol within the adaptive Android launcher mask and use the symbol alone as the browser favicon.
- Use Lora for page titles and Nunito for instructions, controls and measurements. Everyone starts in Warm White. Profile → Settings → Appearance saves Warm White or Charcoal to the signed-in account across sessions and devices. On phones the home-practice photograph spans the content width above the main action. Dividers separate home sections. Deep teal marks actions and selection. Each visit status has a text label.
- Use Home, Exercises (Patients for therapists), Visits, Messages and Profile on phones. Profile opens directly and contains account details, location, role-specific shortcuts and sign-out. Tablets use a navigation rail and wider screens use a sidebar. Keep touch controls easy to reach with one hand and preserve visible keyboard focus, text scaling and the saved appearance.
- Show the consent and camera controls before recording a practice result. Label camera and manual sessions at review. Charts and exercise counts use saved data.
- The sign-in and patient home photograph depicts a fictional home-practice session. The app bundles the photograph, logo and fonts.

The Android layout follows guidance on navigation, accessibility and touch targets from the project-reviewed mobile-design skill. The revision is pinned so a future design review can use the same guidance. [Skill and references on GitHub](https://github.com/RubenGlez/mobile-design/tree/fac8ab400594e278c1580e8e8e8c7deece1f161a)

## Next pilot priorities

| Proposed addition | Who benefits | What to validate before wider rollout |
|---|---|---|
| Optional practice reminders | A patient chooses a reminder time and can pause reminders or turn them off. | Can patients adjust the schedule independently? Track first assigned exercise to first saved session with consent. |
| Follow-up worklist | A therapist sees patients with missed planned check-ins and can contact them from the list. | Agree on the check-in rule with pilot therapists. Show the reason and latest activity for each entry and keep clinical decisions with the therapist. |

For the first usability sessions, observe a patient getting from an invitation to the first consultation and a therapist getting from a visit request to a saved exercise assignment. Record where either person needs assistance.
