# Recorded exercise test

Design, 1 January 2027. Status: waiting for approval.

## Intent

A therapist should be able to judge how a patient performs an exercise without being there live. The patient records the exercise at home with live rep counting and posture warnings, then chooses to send it.

## Goals

- A therapist can ask for a recorded test when assigning an exercise.
- A patient can record, watch back, and send or discard the clip.
- The therapist can play the clip beside the rep count, movement range, tempo, pain, note and posture warnings, and jump to each warning.

## Non-goals

A fixed first assessment, measurements during video calls, sound, automatic scoring, clinical judgement, iOS app work, and the older Expo/MongoDB apps.

## Anti-goals

- A clip leaving the device before the patient presses Send.
- Anyone other than the patient and the assigning therapist seeing a clip.
- A warning that reads as a diagnosis or asks the patient to move farther.

## Approaches

| Approach | Trade-off | Decision |
|---|---|---|
| Encrypted pieces in the current Turso database | No new service or keys. Suits a pilot, not a large practice. | **Chosen** |
| Private file storage (Vercel Blob) | Built for files. New service, cost and security-rule changes. | Move here later |

Keeping only numbers on the server was ruled out, because the therapist must watch the movement.

## Flow

1. **Assign.** The therapist ticks "Ask for a recorded test" (`test: true` on the plan). Only camera-tracked exercises offer it. Assigning from a clinical chart is unchanged in this version.
2. **Record.** The patient sees **Record test** and a line saying who will see the clip if sent. The existing camera screen shows reps and warnings, plus a recording timer. Recording starts with the camera and ends on Stop, on reaching the target, or at 60 seconds. Starting over discards the clip.
3. **Review.** The patient plays the clip, sees the warnings, adds pain and a note, then presses **Send** or **Discard**. A test can also be sent with fewer reps than the target, including zero, so the therapist can see why counting failed.
4. **Therapist.** The history entry is marked as a test and opens the player, readings and warning list. The existing "Discuss this result" action covers feedback.
5. **Delete.** The patient can delete a sent clip. Clips expire after 30 days. Reps and warnings remain in history, marked "Video removed".

If the camera works but recording is unsupported, the patient is told, and can still practise and save numbers as today. Manual logging stays available and does not count as a test.

## Posture warnings

These come from the Physio project's lean and tilt rules, rewritten in JavaScript beside the existing counter.

| Camera view | Exercises | Warns on |
|---|---|---|
| Front | Shoulder raise, stick-assisted sideways raise | Trunk leaning sideways (12°), shoulders tilting (10°) |
| Side | Elbow curls (3), seated knee extension, standing hamstring curl | Trunk leaning forward or back (12°) |
| Lying | The other five tracked exercises | None |

- Angles are measured as **change from the starting position**, so a tilted camera or a natural stance does not trigger a warning.
- A warning needs 0.5 s of sustained, clearly visible joints. It clears when the angle returns 2° inside the limit.
- Thresholds are Physio's defaults and are not clinically validated. A one-arm sideways raise naturally tilts the shoulders somewhat, so 10° needs tuning on real people.
- Wording is descriptive, for example "Your trunk is leaning."
- Physio's slouch score is left out. By reading its code, it only fires when the head drops near hip height. Forward lean in side view covers part of the need.

## Data

**Result (in the encrypted workspace record).** Adds `clip` (id), `test: true`, and `flags`: at most 12 entries of `[seconds, code]`, plus a total count per code. The 475 KB history cap still applies.

**Clip tables (new).**

- `mwpc_clips(space, id, patient, therapist, plan, mime, bytes, chunks, created, expires)`
- `mwpc_chunks(space, clip, seq, payload)`

Each piece is at most 512 KB, encrypted with AES-256-GCM using a key derived from `CONNECT_MASTER`. The space, clip id and piece number are authenticated, so pieces cannot be swapped.

**Limits.** About 800 kbit/s, no audio, 10 MB per clip, 10 uploads per patient per day, 1 GB of clips per workspace. A full workspace refuses new uploads and says so. It never deletes older clips to make room.

## Server

| Action | Who | What it does |
|---|---|---|
| `clipstart` | Patient, own active test plan | Checks limits, returns a clip id. Safe to retry. |
| `clipput` | Same patient | Stores one binary piece. Safe to retry. |
| `record` (extended) | Patient | Attaches a complete clip to the result. This is the moment it becomes visible. |
| `clipget` | That patient or the plan's therapist | Returns one piece. |
| `clipdelete` | Patient | Detaches the clip and deletes its pieces. |

- `clipput` and `clipget` carry binary data. The request handler and the local server (`connect/scripts/site.mjs`) currently accept only 64 KB of JSON, so they need a separate, authenticated binary path with its own size limit.
- Uploads that no saved result points to are removed after 24 hours, and expired clips after 30 days. The sweep runs on ordinary use, at most hourly per server instance, and an expired clip is refused even before it is swept.
- A failed upload keeps the review screen and the clip so the patient can retry. Closing the screen loses it, and the app warns first.

## Client

| Part | Change |
|---|---|
| `studio/public/motion/camera.js` | Record the raw camera stream and finish the recording before the camera is released |
| `studio/public/motion/posture.js` (new) | Baseline, lean, tilt, warning timing |
| `studio/src/exercises.jsx` | Record test, review playback, send, therapist player. Move the new screens into their own file. |
| `connect/server/` | New `clips.mjs` for storage; permission checks in `care.mjs` |

The clip has no overlay drawn on it and is not mirrored, so left and right are true for the therapist. The player fetches all pieces and plays them from memory, which the current security policy already allows.

## Wording to update

"Video stays on this device" on the practice screen stays true for ordinary practice only. The test screen, the public pages, `studio/MOTION.md` and the two exercise requirement documents need to describe what Send does.

## Testing

- Unit: posture rules with synthetic joints (baseline, brief wobble, lost joints, lying exercises).
- Server: another patient or therapist is refused; missing or swapped pieces fail; retries create one clip; expiry and delete work; limits hold.
- Browser: record, send and play back with the existing synthetic camera fixtures.
- By hand: a real Android phone in the app and a browser, and playback of an Android recording on an iPhone or Mac. Neither is verified yet.

## Before real patients

The project already says it is not ready for real patient data. Video of people at home raises that bar: agree consent wording and retention with the practice, and note that database backups may hold deleted clips longer than 30 days.

## Left to the builder

Screen layout within the existing design system, exact wording, and file and function names.
