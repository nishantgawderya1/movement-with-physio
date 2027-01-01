# PRD 2 · Guided movement and therapist review

A therapist should be able to answer “Which movement did I assign, how much was completed, and how did it feel?” A patient should be able to practice privately and decide whether to share a summary. No participant should mistake synthetic data for a measured session.

## Minimum research workflow

1. The therapist opens an eligible patient's record, selects an exercise and a target, adds an optional instruction, and waits for server acknowledgement.
2. The patient sees the current exercise on Home and Exercises. Each item carries the prescribed number of repetitions. Replacing an exercise starts a new assignment. Old results remain attached to the prior prescription.
3. The setup screen explains the camera view. The patient can choose the camera, a labelled sample replay or manual logging. The shoulder exercise also offers model inference on a synthetic animation. The camera opens only on request.
4. Live tracking overlays the selected joints. Clear cues describe the current phase. The patient sees current angle, repetitions, observed travel and time per repetition. Losing visibility must prevent accidental counting. Stop and review remain accessible.
5. The patient reviews results and can add an optional pain score and note. Only Save writes a result. A replay can be saved as a replay, with no pain score. It never satisfies a daily goal.
6. The therapist sees the result type, time, reps, movement range where available, tempo where available, and any feedback. They can message the patient or update the next target.

## What counts

| Measure | Definition |
|---|---|
| Repetition | Stable start, observed excursion to the other gate and return for one tracked limb |
| Travel | Mean difference between largest and smallest observed joint angle per completed cycle, in image-plane degrees |
| Tempo | Mean active seconds per completed cycle. Feedback on the last cycle is descriptive. |
| Daily completion | One saved, non-replay set reaching the active assignment's target that day in India |
| Activity | Total recorded non-replay repetitions per IST day, including partial sets. Example history belongs to the fictional account. |
| Manual result | Patient-entered count with no inferred travel or tempo |

The three movements are shoulder raise, elbow curl and seated knee extension. The browser uses pretrained MediaPipe landmarks. [Model notes](../studio/MOTION.md) describe the implementation, cutoffs and tests. Camera data stays in memory on the device, unless the therapist asked for a [recorded test](superpowers/specs/2027-01-01-recorded-exercise-test-design.md) and the patient presses Send. Actual video visits send media to the other participant independently of the exercise tracker.

## Failure paths

- Denied permission, a busy camera, an interrupted model load or a hidden tracking tab must stop capture and explain how to resume.
- Poor visibility or a limb switch must never turn half a movement into a repetition. A missed count is not a prompt to exceed the prescribed movement.
- A plan retired or replaced during practice must reject a stale save. A submission error should leave the review open.
- A user who has no assigned plan should see the booking path. A clinician with no confirmed relationships cannot assign to an arbitrary account.

## Before research use

Collect consented reference videos under an approved study protocol, with clinician labels for timing, count and visibility. Report per-exercise count error, missed repetitions, false counts, angle disagreement and latency by camera position, lighting, clothing, device and mobility profile. Set acceptance thresholds with the clinical team before evaluation. Investigate a per-person calibration step and a therapist-configured movement envelope. The current prototype has no clinical validation and makes no diagnosis or treatment recommendation.
