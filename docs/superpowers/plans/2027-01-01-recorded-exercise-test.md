# Recorded Exercise Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A patient records an assigned exercise with live rep counting and posture warnings, sends it, and their therapist reviews it.

**Architecture:** The browser records the raw camera stream beside the existing MediaPipe counter. The clip is uploaded in pieces to two new tables in the Connect database, encrypted per piece. It becomes visible only when the existing `record` action attaches it to a result.

**Tech Stack:** Node 24 ESM, libSQL/Turso, React 19, MediaRecorder, `node:test`, Playwright with Chrome.

**Spec:** [`docs/superpowers/specs/2027-01-01-recorded-exercise-test-design.md`](../specs/2027-01-01-recorded-exercise-test-design.md)

## Global Constraints

- No new service and no new npm dependency.
- Clips: at most 60 s, 800 kbit/s video, no audio, at most 10,000,000 bytes, pieces of at most 524,288 bytes.
- 10 uploads per patient per day. 1,000,000,000 clip bytes per workspace. A full workspace refuses and never evicts.
- Unsent uploads removed after 24 h. Clips expire after 30 days. Reps and warnings remain.
- Only the patient and the plan's assigning therapist may read a clip.
- Nothing uploads before the patient presses Send.
- Posture limits: trunk 12°, shoulders 10°, measured as change from the start; 0.5 s to raise; clears 2° inside the limit.
- Warning wording is descriptive, never asks the patient to move farther.
- All new UI is gated on `__CONNECTED_RELEASE__`. `studio/src` also builds the offline Studio.
- Video bytes and clip contents are never logged.

## Review Focus

1. Screen locks or the app is switched mid-recording: the partial clip is discarded and the patient is told. (Task 3)
2. No `MediaRecorder` or no supported format: ordinary camera practice still works. (Task 3)
3. Network drops halfway through upload: Send again yields one clip. (Task 4)
4. The browser ignores the bitrate and the clip exceeds 10 MB: refused before any upload, with a message. (Task 4)
5. The therapist retires the plan while the patient is reviewing: Send fails with a message and nothing becomes visible. (Task 2)

## Task 0: Branch and baseline

- [ ] `git switch -c feat/recorded-exercise-test`
- [ ] `git add -- docs/superpowers` then `git commit -m "docs: recorded exercise test design and plan"`
- [ ] `npm ci --prefix studio` and `npm ci --prefix connect`
- [ ] Run `npm test --prefix connect`, `npm test --prefix studio`, `npm run build --prefix connect`. Record any failure that exists before changes and report it before continuing.

## Task 1: Encrypted clip storage

**Files:** Create `connect/server/clips.mjs`, `connect/test/clips.test.mjs`. Modify `connect/server/store.mjs` (`createStore` also returns `client`).

**Produces:** `createClips({ client, secret, space })` with:

- `start({ patient, therapist, plan, mime, bytes, requestId }) → { id, chunks, existing }`
- `put(id, patient, seq, buffer) → void`
- `attach(id, patient, plan) → { id, expires }` (throws 409 unless every piece is present)
- `get(id, seq) → { mime, chunks, data: Buffer }`
- `remove(id) → void`
- `sweep(now) → void`
- Exports `PIECE = 524288`, `MAX_BYTES = 10_000_000`.

Errors are `Error` objects with `status`, as in `auth.check`.

Schema:

```sql
CREATE TABLE IF NOT EXISTS mwpc_clips (space TEXT NOT NULL, id TEXT NOT NULL,
  patient INTEGER NOT NULL, therapist INTEGER NOT NULL, plan INTEGER NOT NULL,
  mime TEXT NOT NULL, bytes INTEGER NOT NULL, chunks INTEGER NOT NULL,
  receipt TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
  attached INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (space, id), UNIQUE (space, receipt)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS mwpc_chunks (space TEXT NOT NULL, clip TEXT NOT NULL,
  seq INTEGER NOT NULL, payload BLOB NOT NULL,
  PRIMARY KEY (space, clip, seq)) WITHOUT ROWID;
```

Each piece: AES-256-GCM, key from `hkdfSync` with label `mwpc-clip-v1`, additional data `space:clip:seq`, layout nonce | tag | ciphertext.

- [ ] Write tests against `createClient({ url: 'file::memory:' })`:
  - `round trip`: 1,200,000 random bytes → `chunks === 3`; joined pieces equal the input; stored payloads do not contain the first 32 input bytes.
  - `swapped pieces fail`: exchange payloads of seq 0 and 1 in SQL → `get` rejects.
  - `retry`: same `requestId` → same `id`, `existing === true`; repeated `put` succeeds.
  - `refusals`: `bytes` 10,000,001 → 413; `mime` other than `video/webm` or `video/mp4` → 400; wrong patient on `put` → 404; piece over `PIECE`, `seq >= chunks`, or total over declared `bytes` → 400; `attach` with a missing piece → 409.
  - `workspace full`: declared clips summing past 1,000,000,000 → 409 and earlier rows remain.
  - `sweep`: unattached older than 24 h and any clip past `expires` lose both rows; an attached, unexpired clip stays; `get` on an expired, unswept clip → 404.
- [ ] Run `node --test connect/test/clips.test.mjs`. Expected: FAIL, module not found.
- [ ] Implement `clips.mjs`. `expires = created + 30 days`. A `mime` with parameters (`video/webm;codecs=vp8`) is accepted by its base type.
- [ ] Run again. Expected: PASS.
- [ ] Commit `feat(connect): encrypted clip storage`.

## Task 2: Care rules and HTTP actions

**Files:** Modify `connect/server/care.mjs`, `service.mjs`, `handler.mjs`, `connect/scripts/site.mjs`. Test `connect/test/care.test.mjs`, `connect/test/clips-http.test.mjs`.

**Consumes:** Task 1.

**Produces:**

- `assign` accepts `test: true`; plans expose `test`.
- `handleCare(db, user, action, body, sessionKey, context)`; `context.clip = { id, expires }` is server-supplied only. The client sends `clip: id` with `record`; the service verifies it with `clips.attach` and passes `context.clip`, and `handleCare` rejects a mismatch.
- `record` with `body.test` data: `flags` (`"3.5:side,12:tilt"`, ≤12 entries) and `flagTotals` (`"side:3,tilt:1"`), codes `side|tilt|fore`, strings so the existing retry comparison works. Saved result: `test: true, clip, clipExpires, flags, flagTotals`.
- Results in `state` omit `clip` once `clipExpires <= now`.
- `clipFor(db, user, resultId) → clipId` (exported from `care.mjs`).
- HTTP actions: `clipstart {plan, mime, bytes, requestId}` → `{id, chunks}`; `clipput` (binary body, headers `x-clip-id`, `x-clip-seq`) → `{}`; `clipget {result, seq}` → binary with headers `X-Clip-Mime`, `X-Clip-Chunks`; `clipdelete {result}` → state snapshot.

- [ ] Write care tests:
  - `test assignment needs a tracked exercise` (untracked + `test: true` → 400).
  - `test result may have zero reps` (0 accepted with `test` plan and clip; 0 rejected otherwise).
  - `clip is required for a test result`; a client-sent `body.clip` without `context.clip` → 400.
  - `only the two participants`: `clipFor` returns the id for patient 1 and therapist 2, throws 404 for patient 3 and another therapist.
  - `flags are validated`: 13 entries, unknown code, time over 60 → 400.
- [ ] Write HTTP tests, reusing the `setup` pattern of `http.test.mjs` with a therapist, a patient and a second patient:
  - full path `clipstart → clipput → record → clipget` returns the original bytes to the therapist; second patient gets 404.
  - clip is absent from therapist `state` before `record`.
  - `retired plan`: retire between upload and `record` → 409, clip row still `attached = 0`.
  - `clipput` over 524,288 bytes → 413; without a session → 401; foreign origin → 403.
  - `clipdelete` by therapist → 403; by patient removes pieces and keeps reps and flags.
  - 11th `clipstart` in a day → 429; a retried `requestId` does not count.
- [ ] Run `node --test connect/test/care.test.mjs connect/test/clips-http.test.mjs`. Expected: new tests FAIL.
- [ ] Implement. In `configure`, build `runtime.clips` with `secret: mac(secret, 'clips:v1')` and the store's client and space. Clip actions read the session through `store.transact(..., changed: false)`. For `record` on a test plan, check session, plan ownership and that the plan is still active, then `clips.attach`, then run the transaction with `context.clip`. `clipdelete` updates state before `clips.remove`. Call `clips.sweep` on sign-in and clip actions. Only `clipput` accepts `application/octet-stream`, with its own 524,288 limit; apply the same rule in `site.mjs`, keeping the body a `Buffer`.
- [ ] Run `npm test --prefix connect`. Expected: PASS.
- [ ] Commit `feat(connect): recorded test actions`.

## Task 3: Posture warnings and recording

**Files:** Create `studio/public/motion/posture.js`, `recorder.js`, `studio/test/posture.test.mjs`, `recorder.test.mjs`. Modify `counter.js` (export the existing joint validity check as `visible(point)`), `camera.js`.

**Produces:**

- `createPosture(exerciseId) → update(points, width, height, now) → { active: Code[], started: Code[] }`
- `createMarkers() → { add(code, seconds), value() → { flags, flagTotals } }`, keeping the first 12 markers and counting all.
- `createRecorder(stream, { Recorder = globalThis.MediaRecorder }) → { start(), finish() → Promise<{blob, mime}>, discard() } | null`
- `startMotion` gains `record: boolean`, `onClip({ blob, mime, flags, flagTotals })`, `onRecording(false)` when unsupported. Frames gain `warnings: Code[]` and `seconds` while recording.

Views: front = `raise`, `stick-assisted-sideways-arm-raise`; side = `curl`, `active-elbow-bend-and-straighten`, `neutral-grip-elbow-curl`, `knee`, `standing-hamstring-curl`; all others none. Angles are image-plane, from source pixels. Baseline is the mean of the first 0.5 s with the needed joints visible. Side view locks to the more visible side.

- [ ] Write posture tests with synthetic landmarks at 960×540, 20 fps:
  - front: 13° sideways lean held 0.6 s → `started` once with `side`; 0.3 s → none; back to 11° stays active; 9° clears.
  - front: 11° shoulder change → `tilt`; a constant 11° from the first frame → none (baseline).
  - side: 13° forward lean → `fore`; mirrored points give the same result.
  - lost joints produce nothing and reset the 0.5 s hold; `two-legged-bridge` never warns.
  - markers: 15 additions → 12 in `flags`, totals 15.
- [ ] Write recorder tests with a fake `Recorder`:
  - `finish` resolves one blob with the chosen type (`video/webm;codecs=vp8` preferred, then `video/webm`, `video/mp4`), built with `videoBitsPerSecond: 800000`.
  - `discard` never resolves a clip.
  - no class or no supported type → `null`.
- [ ] Run `node --test studio/test/posture.test.mjs studio/test/recorder.test.mjs`. Expected: FAIL.
- [ ] Implement both modules, then wire `camera.js`: start recording when tracking is ready (first processed frame), so warning times match the clip. On target, 60 s, or `stop()`, finish the recorder **before** stopping tracks. On `fail()` (hidden tab, disconnect, tracker error) discard.
- [ ] Run `npm test --prefix studio` and `npm run build --prefix connect`. Expected: PASS and a clean build.
- [ ] Commit `feat(motion): posture warnings and clip recording`.

## Task 4: Patient screens

**Files:** Create `studio/src/clip-upload.mjs`, `studio/src/test-clip.jsx`, `studio/test/clip-upload.test.mjs`, `connect/test/browser-recorded-test.mjs`. Modify `studio/src/common.jsx`, `exercises.jsx`, `camera-practice.css`.

**Consumes:** Tasks 2 and 3.

**Produces:**

- `common.jsx`: `apiBinary(action, body, headers)` for `clipput` and `apiBytes(action, payload) → { data: ArrayBuffer, mime, chunks }`, sharing `api`'s session headers; 30 s timeout.
- `uploadClip({ blob, mime, plan, requestId, call, put }) → clipId`
- `<ClipReview clip flags />` (local playback with warning list)

- [ ] Write `clip-upload` tests with fake `call`/`put`: 1,200,000 bytes → three pieces in order; failure on piece 2 then a second run with the same `requestId` returns the same id; 10,000,001 bytes rejects with a size message and zero calls.
- [ ] Run `node --test studio/test/clip-upload.test.mjs`. Expected: FAIL.
- [ ] Implement, then update `Tracker` for `plan.test`:
  - Setup: button **Record test**, and "If you press Send, your therapist can watch this video. It is deleted after 30 days."
  - Live: recording timer, and warnings from `Trunk leaning sideways`, `Shoulders uneven`, `Trunk leaning forward or back`.
  - Review: `ClipReview`, pain, note, **Send to therapist**, **Discard recording**. Allowed with zero reps. `requestId` for the upload is fixed per recording.
  - Closing with an unsent clip asks "Discard this recording?" inside the dialog (no `window.confirm`).
  - Unsupported recording: "This browser can't record video. You can still practise and save your numbers."
  - Manual logging saves an ordinary result, not a test.
- [ ] Write the browser test on the pattern of `browser-motion-coach.mjs`, with a canvas camera and real `/api` calls to an in-memory runtime: assign a test, record, press Stop, check no `clip*` request was made, press Send, check one result with a clip.
- [ ] Run `npm run build --prefix connect` and `node connect/test/browser-recorded-test.mjs`. Expected: PASS.
- [ ] Commit `feat(connect): record and send an exercise test`.

## Task 5: Therapist screens and wording

**Files:** Modify `studio/src/exercises.jsx`, `test-clip.jsx`, `connect/test/browser-recorded-test.mjs`, `studio/MOTION.md`, `docs/PRD-HOME-PRACTICE.md`, `docs/PRD-EXERCISES.md`, `connect/client/welcome/home-practice.html`.

**Produces:** `<ClipPlayer result />`: fetches pieces on demand via `apiBytes('clipget')`, plays from an object URL and revokes it on unmount.

- [ ] Extend the browser test: therapist sees the checkbox only for tracked exercises; history shows **Recorded test**, **Watch video** loads a video with `videoWidth > 0`; a warning button sets `currentTime`; patient **Delete video** leaves "Video removed" for both.
- [ ] Run it. Expected: FAIL at the checkbox.
- [ ] Implement: checkbox **Ask for a recorded test** in `Assignment` (`test: fields.test === 'on'`); `PlanList` marks test plans; `History` shows the label, player, warning list and totals. Clip is not mirrored. "Video removed" when a test result has no `clip`.
- [ ] Run `grep -rn "stays on this device\|stays on-device\|stay in the browser" studio connect/client docs` and update each place that would now be false for tests.
- [ ] Rebuild the offline Studio (`npm run build --prefix studio`), then run `npm test --prefix studio`, `npm test --prefix connect`, `npm run build --prefix connect`, `node connect/test/browser.mjs`, `node connect/test/browser-motion-coach.mjs`, `node connect/test/browser-recorded-test.mjs`. Expected: PASS.
- [ ] Commit `feat(connect): therapist review of recorded tests`.

## Not covered here

Manual checks on a real Android phone (app and browser), playback on iPhone or Mac, and tuning the posture limits on real people. Deployment is a separate, explicit step.
