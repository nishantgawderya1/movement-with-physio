# Backend route map

HTTP endpoints from route declarations, grouped by source. All module and plugin paths below start with `/api/v1`. The app also serves `GET /health`, development/staging Swagger at `/api/v1/docs` and signed files under `/static` for local storage. Swagger annotations cover a subset of the contract. For payloads see the Joi schemas and controllers in each linked directory.

## [Admin](../src/modules/admin/admin.routes.js)

| Method | Path |
| --- | --- |
| GET | `/admin/users` |
| GET | `/admin/therapists/pending` |
| GET | `/admin/stats` |
| GET | `/admin/audit-logs` |
| GET | `/admin/flags` |
| POST | `/admin/flags` |

## [Assessment](../src/modules/assessment/assessment.routes.js)

| Method | Path |
| --- | --- |
| GET | `/assessments/body-parts` |
| GET | `/assessments/questions/:bodyPart` |
| GET | `/assessments/history` |
| POST | `/assessments` |
| GET | `/assessments` |
| GET | `/assessments/:id` |
| POST | `/assessments/:id/respond` |
| PATCH | `/assessments/:id/complete` |
| GET | `/assessments/:id/pdf` |
| GET | `/assessments/tracking/sessions` |
| POST | `/assessments/tracking/sessions` |
| PATCH | `/assessments/tracking/sessions/:id/complete` |

## [Assignment](../src/modules/assignment/assignment.routes.js)

| Method | Path |
| --- | --- |
| GET | `/assignments` |
| POST | `/assignments` |
| PATCH | `/assignments/:id/complete` |

## [Auth](../src/modules/auth/auth.routes.js)

| Method | Path |
| --- | --- |
| POST | `/auth/send-otp` |
| POST | `/auth/verify-otp` |
| POST | `/auth/me/init` |
| GET | `/auth/profile` |
| DELETE | `/auth/profile` |
| POST | `/auth/webhook/clerk` |

## [Booking](../src/modules/booking/booking.routes.js)

| Method | Path |
| --- | --- |
| GET | `/bookings/slots` |
| GET | `/bookings` |
| POST | `/bookings` |
| POST | `/bookings/instant` |
| GET | `/bookings/:id` |
| PATCH | `/bookings/:id/cancel` |
| PATCH | `/bookings/:id/complete` |
| POST | `/bookings/:id/accept` |
| POST | `/bookings/:id/decline` |

## [Booking proposals](../src/modules/booking/proposal.routes.js)

| Method | Path |
| --- | --- |
| POST | `/bookings/proposals` |
| POST | `/bookings/proposals/:id/accept` |
| POST | `/bookings/proposals/:id/decline` |
| GET | `/bookings/proposals` |
| DELETE | `/bookings/proposals/:id` |

## [Patient](../src/modules/patient/patient.routes.js)

| Method | Path |
| --- | --- |
| GET | `/patient/profile` |
| PATCH | `/patient/profile` |
| POST | `/patient/onboarding` |
| GET | `/patient/dashboard` |
| GET | `/patient/assigned-therapist` |
| DELETE | `/patient/account` |

## [Therapist](../src/modules/therapist/therapist.routes.js)

| Method | Path |
| --- | --- |
| GET | `/therapists/me/profile` |
| PATCH | `/therapists/me/profile` |
| GET | `/therapists/me/clients` |
| GET | `/therapists/me/availability` |
| PUT | `/therapists/me/availability` |
| PATCH | `/therapists/me/instant-availability` |
| GET | `/therapists/me/dashboard` |
| DELETE | `/therapists/me/account` |
| GET | `/therapists` |
| GET | `/therapists/search` |
| GET | `/therapists/:id` |
| POST | `/therapists/:id/verify` |

## [Users](../src/modules/users/users.routes.js)

| Method | Path |
| --- | --- |
| PATCH | `/users/me/fcm-token` |

## [Chat](../src/plugins/chat/index.js)

| Method | Path |
| --- | --- |
| GET | `/chat/rooms` |
| POST | `/chat/rooms` |
| GET | `/chat/rooms/:roomId` |
| DELETE | `/chat/rooms/:roomId` |
| GET | `/chat/rooms/:roomId/messages` |
| POST | `/chat/rooms/:roomId/messages` |
| POST | `/chat/rooms/:roomId/read` |

## [Notification](../src/plugins/notification/index.js)

| Method | Path |
| --- | --- |
| GET | `/notifications` |
| GET | `/notifications/unread-count` |
| GET | `/notifications/preferences` |
| PATCH | `/notifications/preferences` |
| PATCH | `/notifications/mark-all-read` |
| PATCH | `/notifications/:id/read` |

## [Progress](../src/plugins/progress/index.js)

| Method | Path |
| --- | --- |
| GET | `/progress/summary` |
| GET | `/progress/exercises` |
| GET | `/progress/trends` |
| GET | `/progress/export` |
| GET | `/therapists/me/patients/:patientId/progress/summary` |
| GET | `/therapists/me/patients/:patientId/progress/exercises` |
| GET | `/therapists/me/patients/:patientId/progress/trends` |
| GET | `/therapists/me/patients/:patientId/progress/export` |

## [Session](../src/plugins/session/index.js)

| Method | Path |
| --- | --- |
| POST | `/session/notes` |
| GET | `/session/notes` |
| GET | `/session/notes/booking/:bookingId` |
| PATCH | `/session/notes/:noteId` |

## [Video](../src/plugins/video/index.js)

| Method | Path |
| --- | --- |
| POST | `/video/calls` |
| GET | `/video/calls/:callId` |
| POST | `/video/calls/:callId/end` |
| GET | `/video/ice-config` |
| POST | `/video/calls/:callId/join` |
| POST | `/video/calls/:callId/leave` |

## Real-time channels

| Namespace | Contract |
| --- | --- |
| `/` | Session-authenticated root connection and user room |
| `/chat` | Client events `join_room`, `typing`, `send_message` and `mark_read`. Server events include `new_message`, `typing`, `read_by` and `error`. |
| `/video` | `join_call` accepts `{ callId }` and returns `{ ok, peerPresent }` on success. Signaling events `offer`, `answer`, `ice_candidate` include `callId` and the sender’s Mongo user ID. `end_call` emits `call_ended`. A transport disconnect emits `user_left` for reconnect handling. |
