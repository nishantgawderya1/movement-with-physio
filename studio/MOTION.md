# Motion tracking in Studio

## Rehearsal

For a short demonstration, assign one or two shoulder raises. In the patient view, select **Start** for that exercise. Choose **Start camera** in Chrome on the same computer as Studio. Grant camera access. Face the camera with the hips, both shoulders and the moving elbow in frame. The overlay marks the three points used by the counter. Finish the movement and return to the starting position. Review before saving.

To demonstrate the real model without a camera, open a shoulder raise and select **Run pose model on one sample rep**. Studio draws a shoulder raise on a hidden canvas, passes the unmarked pixels to the local model and uses only the detected joints for the overlay, measurements and repetition counter. The sample timeline advances by at most 100 ms per processed frame, so playback can slow down on a busy computer. If nine seconds of sample movement pass without a count, Studio stops and suggests a replay.

For all three movements, **Try sample replay** animates authored landmarks through the same repetition counter without running the model. Both sample options request no camera access. Studio labels both as samples and saves them as replays excluded from daily completion. **Log by hand** is available when automatic measurement is unsuitable.

Use fictional profiles in this prototype. It has no clinical validation. It cannot diagnose an injury, verify that an exercise is appropriate or evaluate technique beyond the tracked movement. Follow the treating clinician's instructions. A missed repetition does not imply that the person should move farther or faster.

## What the software measures

The camera path runs Google's pretrained [MediaPipe Pose Landmarker Lite](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) locally with WebAssembly. It estimates a single person's landmarks. Studio computes planar angles from source pixels before mirroring the display. It does not require Python, OpenCV, a cloud key or a separate inference server. There is no new medical training dataset.

| Assignment | Camera view | Measured points | Start gate | Opposite gate |
|---|---|---|---|---|
| Elbow curl | Side | Shoulder, elbow, wrist | ≥145° | ≤78° |
| Shoulder raise | Front | Hip, shoulder, elbow | ≤28° | ≥72° |
| Seated knee extension | Side | Hip, knee, ankle | ≤110° | ≥150° |

These are software recognition thresholds for the demo. They have no clinical target status. The displayed knee and elbow numbers are included angles, so a straight limb approaches 180°.

- Each point must be inside the frame with at least 0.65 model visibility. Collapsed segments are discarded. A time-based filter smooths the angle.
- On supported browsers, the camera advances inference on presented video frames and measures elapsed time from their media timestamps. Older browsers sample the video timeline in the animation loop. A 1.2-second interruption clears the last camera image and angle, keeps completed reps, and displays a pause cue. Fresh frames resume tracking from the start of a movement. Loss of the selected limb prompts the user to bring that side back into view. [Browser video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)
- A repetition requires a stable start, an excursion to the opposite gate and a return to the start. Each gate requires at least 100 ms of observations. Gaps over 450 ms discard the unfinished repetition. Completed repetitions remain counted.
- The first moving side locks for the set. A switch of limbs cannot complete an unfinished repetition. After a completed repetition, start another set to switch sides.
- The overlay marks the estimated angle at the tracked joint. **Side** identifies the selected limb. **Range** shows observed excursion during the first movement, then the mean excursion of completed repetitions. **Sec / rep** averages active time from departure from rest to the confirmed return. The demo filters cycles shorter than 0.8 seconds or longer than 20 seconds. The cue describes the last cycle as quick under two seconds, slow over five seconds, or steady in between.
- Camera angle, occlusion, multiple people in frame, loose clothing, lighting, foreshortening and slow devices can affect detection. The software cannot distinguish every compensating movement. It does not evaluate pain or measure force.

## Data and integration

For the web demonstration, keep MediaPipe Pose Landmarker Lite for its 33-landmark output and the bundled offline WebAssembly runtime. For a future mobile performance comparison, benchmark MoveNet Lightning on the intended phone with the same three movements. Its 17 landmarks cover the elbows, shoulders, wrists, hips, knees and ankles used here. Compare visible-joint coverage, missed and extra repetitions, and frame processing time on consented recordings. [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) · [TensorFlow MoveNet](https://www.tensorflow.org/hub/tutorials/movenet)

The legacy service has an exercise catalog and a tracking-session schema in `backend/src/models/Exercise.model.js` and `TrackingSession.model.js`. Its assessment service accepts reported repetitions, duration and pain. The original sources contain no camera pose estimator. These new modules belong to the browser Studio and write to its local result schema through the review form. They are independent of the native clients and the MongoDB deployment.

| File under `public/motion` | Responsibility |
|---|---|
| `index.js` | Camera consent, lazy model load, frame processing, cancellation and cleanup |
| `counter.js` | Movement descriptors, angle calculation, side selection and repetition state |
| `replay.js` | Deterministic landmark samples with four-second cycles |
| `render.js` | Mirrored video, measured joints, angle overlay and labelled replay |
| `vendor/` | Offline model, runtime, Apache license and third-party notices |

The tracker requests video only. It stops the camera on completion, manual stop, tab hiding, page exit or failure. A pending permission grant is released if the screen was closed. Frames and coordinates stay in the browser. Only summary values reach the UI. On save the form submits the plan ID, source, repetition count, range, tempo, optional pain score and note to the local Studio service. No video file is created. The application records no pain score for a replay.

### Verification

From the Studio directory, with dependencies installed and Chrome available, run the following in PowerShell.

```powershell
node --test test/motion.test.mjs
node test/motion-browser.mjs
```

The first command checks all three counters, irregular frame timing, missing or uncertain landmarks, side changes, partial movements, measurement units and file hashes. The second starts the Studio server on a free loopback port with an in-memory database. It exercises a generated video source, camera denial and cancellation, release, all three replays and the absence of off-origin requests. It does not open the host camera.

Set `MOTION_ANIMATED=1` to pass generated shoulder raises, elbow curls and seated knee extensions through the camera input and the shipped pose model. The test requires a counted repetition and automatic camera release for each exercise. Set `MOTION_FIXTURE` to a local JPEG of a visible person to require a detected angle on a still image as well. The [MediaPipe benchmark photograph](https://storage.googleapis.com/mediapipe-assets/pose.jpg) used in development is excluded from the application.

```powershell
$env:MOTION_ANIMATED = '1'
$env:MOTION_FIXTURE = 'C:\path\to\pose.jpg'
node test/motion-browser.mjs
```

In headless Chrome the still image yielded a shoulder angle of 98°. The camera-free model sample detected a full repetition from 46 offscreen frames with zero camera requests, an estimated 73° range and 3.1 seconds of active sample time. The separate animated camera stream produced a complete shoulder repetition and automatic release. These checks establish that the data path works. They do not establish accuracy with a real person. In an exploratory test, the model intermittently lost the wrist when fed a drawing of the elbow curl. All three direct landmark replays passed. Physical webcam testing, a consented human evaluation and validation against reference measurements remain outstanding.

### Offline assets and upgrades

The [Lite model card](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite) identifies the model as Apache-2.0 and lists its SHA-256. The bundled [FP16 model, version 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) matches that hash. The JavaScript, WebAssembly, LICENSE and NOTICE files come from [@mediapipe/tasks-vision 1.4.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.4.0).

The upstream JavaScript bundle attempted to send runtime metrics to Google. Studio's same-origin policy blocked that request. The vendored module also disables the metrics transport directly. Its header marks the change. The original `vision_bundle.mjs` SHA-256 was `17897aaa970254b67480e15e574a07eefff881b837e64e686e0b09ccd1db80e6`. In this pinned version the metrics transport class `_h` was replaced with a no-op sink with `this.error=true` to prevent buffering. The unused source-map reference was removed. Inference code, model weights and WASM are unchanged.

When upgrading, review the new SDK's metrics behavior, retain the license and notices, verify the pinned hashes in `test/motion.test.mjs`, and rerun the browser tests. Keep the model and runtime same-origin. Browser policy needs `'wasm-unsafe-eval'` to compile the local runtime.
