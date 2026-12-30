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

## Visual system

The public site introduces physiotherapy through two ordinary goals, climbing a step and reaching a shelf. The original illustration sits beside the patient's invitation and the clinician's route into the practice overview. A second illustration shows the clinician's side of a visit. Keep these figures on public pages. Inside the app, give that space to the prescribed action, time or conversation.

Samvaad's English headings use Crimson Pro, with Inter Tight and Open Runde among its interface families. Perit declares DM Sans and DM Mono. ReVive uses its own self-hosted Lora and Instrument Sans. Both packages ship the SIL Open Font License. Use true Lora italic for a short phrase in a public display heading, Instrument Sans for reading and clinical work, and system monospace with tabular figures for dates and measurements. Each stack has installed fallbacks. [Samvaad](https://samvaad.perit.ai/) · [Perit](https://perit.ai/)

### Foundations

The shared stylesheet is `connect/client/design-system.css`. Both the connected workspace and the static public documents load it. Choose a semantic role before choosing a colour.

| Foundation | Use |
| --- | --- |
| Paper, surface, ink and muted ink | Warm paper is the default. Primary ink carries names, instructions and measurements. Secondary ink carries supporting context. |
| Accent, sage, sky and gold | Turquoise highlights the invitation. Deep petrol marks other actions on paper. Pale aqua groups the next exercise, sky anchors dates, and warm gold calls attention to a visit request. Each state also has a text label. |
| Rules and spacing | Use a fine rule to separate successive records. The eight spacing steps run from 4 to 64 pixels at default text size. Reserve the largest intervals for section changes. |
| Shape and motion | The radius scale distinguishes a field, a working panel and a chip. The shared transition duration is 160 ms. The public particle trace responds to scrolling where supported and stays still with reduced motion or unsupported scroll timelines. |

Charcoal is an explicit account preference. `:root[data-charcoal]` supplies alternate semantic colours. Use the original turquoise folded cross and wordmark on paper and charcoal, including the footer. The invitation pairs the signature turquoise with dark text. Workspace controls use deeper petrol on paper and light turquoise on charcoal. Preserve the bottom navigation on phones, the navigation rail on tablets and the sidebar on wide screens.

### Composable patterns

| Pattern | Implementation and application |
| --- | --- |
| Public hero and story section | Pair a heading and an action group with a responsive picture. The illustration's movement labels are decorative because the adjacent copy and image description communicate the same information. Below the introduction, a three-step ordered list explains the patient journey. |
| Actions, chips and figures | Use `.rv-action` for public CTAs, `.rv-chip` for short annotations, and `.rv-measure` for comparable numbers. Use real links for destinations and buttons for in-place actions. |
| Scannable clinical summary | Show the exercise name, prescribed repetitions and therapist instructions together on patient Home. On the practice desk, group appointments by date, align time and status, and keep the next action near the request. Summary values come from saved assignments and records. |
| Search and dates | `CareSearch` supplies one labelled search control for rosters and conversations. `VisitDate` gives visits a consistent date mark alongside the appointment's readable date and time. |
| Patient record and conversation | Separate record sections with rules. The conversation selector shows the sender, preview and unread count. Keep the composer visible while the message history scrolls. Mobile Back returns to the inbox. |
| States and disclosure | An empty view explains what will populate it. A loading view announces its work. Restore failures keep a retry action reachable. FAQs use native `details` and `summary` so they also work with the keyboard and without JavaScript. |

The patient controls camera access and reviews the result before saving. The manual logging path remains available. Clinical decisions stay with the therapist.

## Next pilot priorities

| Proposed addition | Who benefits | What to validate before wider rollout |
|---|---|---|
| Optional practice reminders | A patient chooses a reminder time and can pause reminders or turn them off. | Can patients adjust the schedule independently? Track first assigned exercise to first saved session with consent. |
| Follow-up worklist | A therapist sees patients with missed planned check-ins and can contact them from the list. | Agree on the check-in rule with pilot therapists. Show the reason and latest activity for each entry and keep clinical decisions with the therapist. |

For the first usability sessions, observe a patient getting from an invitation to the first consultation and a therapist getting from a visit request to a saved exercise assignment. Record where either person needs assistance.
