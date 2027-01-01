# Home exercise practice
Movement Connect · Product requirements · 18 December 2026

## Patient and clinician outcome

A patient with an assigned movement can set up a phone at home, perform the exercise within their therapist’s instructions, review the measurement and decide what to share. A physiotherapist can identify the assignment, understand how the result was obtained and discuss it with the right patient.

## Demo scope and acceptance

| Moment | Product requirement | Acceptance check |
| --- | --- | --- |
| Prescribe | The clinician selects an enrolled patient, movement, repetition target and optional instructions. | The patient sees those instructions after the server acknowledges the assignment. Retrying the same submission creates one prescription. A replacement retains the previous history. |
| Set up | Give the viewing angle and three joints required by the assigned exercise. Camera access starts with the patient’s tap. | Shoulder raises use a front view of hip, shoulder and elbow. Elbow curls use a side view of shoulder, elbow and wrist. Seated knee extensions use a side view of hip, knee and ankle. |
| Measure | Estimate a repetition from the same limb moving away from the starting position and returning. | A half movement, an invisible joint, a change of side mid-cycle or repeated frozen frames cannot contribute a completed cycle. Stop or hide the page to release the camera. |
| Recover | Offer a way to complete practice when camera setup or recognition fails. | Permission denial leaves the patient able to retry or enter their own count. A manual entry has its own source label and stores no estimated range or tempo. |
| Review and share | Show what will be shared and who can read it. Leave the choice to save with the patient. | A saved camera result includes count and available estimated travel and timing. The patient's optional note and pain rating reach their therapist. Closing before Save creates no entry. |
| Follow up | Start a conversation from a specific practice result with the correct person. | Both roles can open an editable draft referring to the exercise and session time. It appears in the conversation only after Send. Selecting a different patient clears the draft. |

## Model decision

Use the bundled MediaPipe Pose Landmarker Lite for the demo. The WebView and browser load the same model and counter. The model estimates body landmarks. Movement Connect selects visible joints, measures the angle in the image plane, filters transient changes, and recognizes an excursion and return. Only the reviewed summary is submitted. Exercise video stays on-device, except a recorded test that the patient chooses to send (see the [design](superpowers/specs/2027-01-01-recorded-exercise-test-design.md)). During an explicitly joined video appointment, the call sends audio and video to the other participant. [MediaPipe repository](https://github.com/google-ai-edge/mediapipe) · [Pose Landmarker web implementation](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web)

MoveNet Lightning offers 17 keypoints, including the joints these three exercises need. For a future Android-native benchmark, evaluate it and the native MediaPipe or ML Kit tracker on the same phones and recordings. ML Kit provides a streaming Android API with 33 landmarks. A second model would add a second calibration and testing obligation to this release. [TensorFlow pose-detection repository](https://github.com/tensorflow/tfjs-models/tree/master/pose-detection) · [MoveNet variants](https://www.tensorflow.org/hub/tutorials/movenet) · [Android ML Kit sample](https://developers.google.com/ml-kit/vision/pose-detection/android)

## What earns a wider trial

The clinical lead defines safe test movements, labeling procedures and per-exercise agreement requirements. With consent, compare counts from the app against two independent clinician annotations. Record missed and extra repetitions separately. Break results down by exercise, range of motion, camera placement, lighting and phone. Measure cold start, sustained frame interval, recovery after losing the joint and time to first useful cue on a lower-end Android phone. Include people who complete their prescribed movement without reaching a software recognition threshold. Until this has been evaluated, offer manual logging and clinician review. A recognition gate should never become a target that asks a patient to move farther.

For the first supervised trial, the product team should record the fraction of attempted sessions reaching review, the fraction saved manually and where people abandon setup. Collect aggregate counts under an agreed consent process. A test-fixture pass or a model vendor’s benchmark cannot supply these outcome measures.
