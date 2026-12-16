# MongoDB field and index reference

Snapshot of the Mongoose schemas in this checkout. This describes the model declarations, including plugin fields. It does not assert that an existing deployment has built every index. A path ending in [] identifies an embedded array element. MongoDB also creates the standard unique _id index on each collection.

## Assessment (`assessments`)

[Source](../src/models/Assessment.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `patientId` | ObjectId | Required / ref `User` |
| `therapistId` | ObjectId | ref `User` |
| `bodyParts` | String[] |  |
| `questions` | Document[] |  |
| `questions[].questionId` | String | Required |
| `questions[].questionText` | String | Required |
| `questions[].answerType` | String | `text`, `scale`, `boolean`, `multiselect` |
| `questions[].options` | String[] |  |
| `questions[]._id` | ObjectId |  |
| `responses` | Document[] |  |
| `responses[].questionId` | String | Required |
| `responses[].answer` | Mixed |  |
| `responses[].answeredAt` | Date |  |
| `responses[].answeredBy` | ObjectId | ref `User` |
| `responses[]._id` | ObjectId |  |
| `status` | String | `pending`, `in_progress`, `completed` |
| `completedAt` | Date |  |
| `painScore` | Number | min 0 / max 10 |
| `notes` | String |  |
| `mode` | String | Required / `patient_self`, `therapist_driven` |
| `bookingId` | ObjectId | ref `Booking` |
| `videoCallId` | ObjectId | ref `VideoCall` |
| `pdfKey` | String |  |
| `pdfGeneratedAt` | Date |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"patientId":1}`
- `{"status":1}`
- `{"mode":1}`
- `{"bookingId":1}`
- `{"isDeleted":1}`
- `{"patientId":1,"status":1,"createdAt":-1}`

## AssessmentQuestionTemplate (`assessmentquestiontemplates`)

[Source](../src/models/AssessmentQuestionTemplate.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `bodyPart` | String | Required |
| `questionId` | String | Required |
| `order` | Number | Required |
| `questionText` | String | Required |
| `answerType` | String | `text`, `scale`, `boolean`, `multiselect` |
| `options` | String[] |  |
| `required` | Boolean |  |
| `isActive` | Boolean |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"bodyPart":1}`
- `{"questionId":1}` (unique)
- `{"bodyPart":1,"order":1,"isActive":1}`

## Assignment (`assignments`)

[Source](../src/models/Assignment.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `therapistId` | ObjectId | Required / ref `User` |
| `patientId` | ObjectId | Required / ref `User` |
| `exercises` | Document[] | Required |
| `exercises[].name` | String | Required / maxlength 120 |
| `exercises[].sets` | Number | min 1 / max 20 |
| `exercises[].reps` | Number | min 1 / max 100 |
| `exercises[].instructions` | String | maxlength 1000 |
| `schedule.startDate` | Date | Required |
| `schedule.duration` | String | Required |
| `schedule.frequency` | String | Required |
| `schedule.timeOfDay` | String | Required |
| `completedAt` | Date |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"patientId":1,"_id":-1}`
- `{"therapistId":1,"_id":-1}`

## AuditLog (`auditlogs`)

[Source](../src/models/AuditLog.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `action` | String | Required |
| `resource` | String | Required |
| `resourceId` | Mixed |  |
| `userId` | String |  |
| `changes` | Mixed |  |
| `statusCode` | Number |  |
| `correlationId` | String |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"action":1}`
- `{"resource":1}`
- `{"userId":1}`
- `{"correlationId":1}`
- `{"createdAt":-1}`
- `{"userId":1,"createdAt":-1}`

## Availability (`availabilities`)

[Source](../src/models/Availability.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `therapistId` | ObjectId | Required / ref `User` |
| `windows` | Document[] |  |
| `windows[].dayOfWeek` | Number | Required / min 0 / max 6 |
| `windows[].startMinute` | Number | Required / min 0 / max 1439 |
| `windows[].endMinute` | Number | Required / min 0 / max 1439 |
| `timezone` | String | Required |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"therapistId":1}` (unique)
- `{"isDeleted":1}`

## Booking (`bookings`)

[Source](../src/models/Booking.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `therapistId` | ObjectId | Required / ref `User` |
| `patientId` | ObjectId | Required / ref `User` |
| `slotStart` | Date | Required |
| `durationMinutes` | Number | Required |
| `timezone` | String | Required |
| `status` | String | `pending`, `confirmed`, `cancelled`, `completed`, `instant_pending`, `instant_declined` |
| `notes` | String |  |
| `idempotencyKey` | String |  |
| `cancellationReason` | String |  |
| `cancelledAt` | Date |  |
| `cancelledBy` | String |  |
| `completedAt` | Date |  |
| `meetingType` | String | `video`, `in_person` |
| `scheduledMode` | String | `slot_booking`, `instant` |
| `instantDelayMinutes` | Number |  |
| `instantRequestedAt` | Date |  |
| `instantExpiresAt` | Date |  |
| `videoCallId` | ObjectId | ref `VideoCall` |
| `assessmentId` | ObjectId | ref `Assessment` |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"therapistId":1}`
- `{"patientId":1}`
- `{"slotStart":1}`
- `{"status":1}`
- `{"idempotencyKey":1}` (unique, sparse)
- `{"meetingType":1}`
- `{"instantExpiresAt":1}`
- `{"isDeleted":1}`
- `{"therapistId":1,"slotStart":1,"status":1}` (unique, partial `{"status":{"$in":["pending","confirmed"]},"isDeleted":false}`)
- `{"patientId":1,"slotStart":-1}`
- `{"therapistId":1,"slotStart":-1}`

## BookingProposal (`bookingproposals`)

[Source](../src/models/BookingProposal.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `therapistId` | ObjectId | Required / ref `User` |
| `patientId` | ObjectId | Required / ref `User` |
| `slotStart` | Date | Required |
| `durationMinutes` | Number | Required |
| `timezone` | String | Required |
| `meetingType` | String | Required / `video`, `in_person` |
| `notes` | String |  |
| `status` | String | `pending`, `accepted`, `declined`, `expired`, `cancelled_by_therapist` |
| `expiresAt` | Date | Required |
| `respondedAt` | Date |  |
| `declineReason` | String |  |
| `bookingId` | ObjectId | ref `Booking` |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"therapistId":1}`
- `{"patientId":1}`
- `{"slotStart":1}`
- `{"status":1}`
- `{"expiresAt":1}`
- `{"isDeleted":1}`
- `{"therapistId":1,"slotStart":1,"status":1}` (unique, partial `{"status":"pending","isDeleted":false}`)
- `{"therapistId":1,"status":1,"slotStart":-1}`
- `{"patientId":1,"status":1,"slotStart":-1}`
- `{"bookingId":1}` (sparse)
- `{"status":1,"expiresAt":1}`

## ChatRoom (`chatrooms`)

[Source](../src/models/ChatRoom.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `participants` | ObjectId[] | ref `User` |
| `type` | String | `direct`, `group` |
| `lastMessage.text` | String |  |
| `lastMessage.sender` | ObjectId | ref `User` |
| `lastMessage.sentAt` | Date |  |
| `lastSeq` | Number |  |
| `isActive` | Boolean |  |
| `metadata` | Map |  |
| `metadata.$*` | String |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `__v` | Number |  |

**Declared indexes**

- `{"participants":1}`

## Exercise (`exercises`)

[Source](../src/models/Exercise.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `name` | String | Required |
| `description` | String |  |
| `bodyPart` | String | Required |
| `difficulty` | String | `easy`, `medium`, `hard` |
| `videoKey` | String |  |
| `thumbnailKey` | String |  |
| `durationSeconds` | Number |  |
| `reps` | Number |  |
| `sets` | Number |  |
| `isPublic` | Boolean |  |
| `createdBy` | ObjectId | ref `User` |
| `tags` | String[] |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"bodyPart":1}`
- `{"isPublic":1}`
- `{"isDeleted":1}`
- `{"bodyPart":1,"difficulty":1,"isPublic":1}`
- `{"name":"text","description":"text"}`

## Message (`messages`)

[Source](../src/models/Message.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `roomId` | ObjectId | Required / ref `ChatRoom` |
| `sender` | ObjectId | Required / ref `User` |
| `text` | String | Required |
| `sequenceNumber` | Number | Required |
| `readBy` | Document[] |  |
| `readBy[].userId` | ObjectId | ref `User` |
| `readBy[].readAt` | Date |  |
| `readBy[]._id` | ObjectId |  |
| `isSystemMessage` | Boolean |  |
| `attachments` | Document[] |  |
| `attachments[].type` | String | `image`, `video`, `file` |
| `attachments[].url` | String |  |
| `attachments[].key` | String |  |
| `attachments[]._id` | ObjectId |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `__v` | Number |  |

**Declared indexes**

- `{"roomId":1}`
- `{"roomId":1,"sequenceNumber":1}`

## Notification (`notifications`)

[Source](../src/models/Notification.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `userId` | ObjectId | Required / ref `User` |
| `title` | String | Required |
| `body` | String | Required |
| `type` | String | Required |
| `read` | Boolean |  |
| `data` | Mixed |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"userId":1}`
- `{"type":1}`
- `{"read":1}`
- `{"isDeleted":1}`
- `{"userId":1,"read":1,"createdAt":-1}`

## OnboardingDraft (`onboardingdrafts`)

[Source](../src/models/OnboardingDraft.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `userId` | String | Required |
| `step` | String |  |
| `data` | Mixed |  |
| `expiresAt` | Date |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"userId":1}` (unique)
- `{"expiresAt":1}` (TTL 0s)

## OTP (`otps`)

[Source](../src/models/OTP.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `identifier` | String | Required |
| `code` | String | Required |
| `expiresAt` | Date | Required |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"identifier":1}` (unique)
- `{"expiresAt":1}` (TTL 0s)

## SessionNote (`sessionnotes`)

[Source](../src/models/SessionNote.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `bookingId` | ObjectId | Required / ref `Booking` |
| `therapistId` | String | Required |
| `patientId` | String | Required |
| `notes` | String | Required / maxlength 10000 |
| `painLevel` | Number | min 0 / max 10 |
| `mobility` | String | `poor`, `fair`, `good`, `excellent`, `null` |
| `nextSteps` | String | maxlength 2000 |
| `isDeleted` | Boolean |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |

**Declared indexes**

- `{"therapistId":1}`
- `{"patientId":1}`
- `{"isDeleted":1}`
- `{"therapistId":1,"patientId":1,"createdAt":-1}`
- `{"bookingId":1}` (unique)

## TrackingSession (`trackingsessions`)

[Source](../src/models/TrackingSession.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `patientId` | ObjectId | Required / ref `User` |
| `therapistId` | ObjectId | ref `User` |
| `bookingId` | ObjectId | ref `Booking` |
| `assessmentId` | ObjectId | ref `Assessment` |
| `exercises` | Document[] |  |
| `exercises[].exerciseId` | ObjectId | Required / ref `Exercise` |
| `exercises[].completedSets` | Number |  |
| `exercises[].completedReps` | Number |  |
| `exercises[].durationSeconds` | Number |  |
| `exercises[].painBefore` | Number | min 0 / max 10 |
| `exercises[].painAfter` | Number | min 0 / max 10 |
| `exercises[].completedAt` | Date |  |
| `exercises[]._id` | ObjectId |  |
| `painScoreBefore` | Number | min 0 / max 10 |
| `painScoreAfter` | Number | min 0 / max 10 |
| `notes` | String |  |
| `status` | String | `in_progress`, `completed`, `skipped` |
| `completedAt` | Date |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"patientId":1}`
- `{"status":1}`
- `{"isDeleted":1}`
- `{"patientId":1,"status":1,"createdAt":-1}`

## User (`users`)

[Source](../src/models/User.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `clerkId` | String |  |
| `email` | String | Required |
| `name` | String |  |
| `phone` | String |  |
| `role` | String | `patient`, `therapist`, `admin` |
| `fcmToken` | String |  |
| `specialty` | String |  |
| `rating` | Number | min 0 / max 5 |
| `isVerified` | Boolean |  |
| `verifiedAt` | Date |  |
| `availableNow` | Boolean |  |
| `availableNowSince` | Date |  |
| `medicalHistory` | String | excluded by default |
| `onboardingCompleted` | Boolean |  |
| `painLocation` | String | `leg`, `knee`, `back`, `neck`, `shoulder`, `ankle`, `general`, `null` |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `isDeleted` | Boolean |  |
| `deletedAt` | Date |  |

**Declared indexes**

- `{"clerkId":1}` (unique, sparse)
- `{"email":1}` (unique)
- `{"role":1}`
- `{"isVerified":1}`
- `{"availableNow":1}`
- `{"painLocation":1}`
- `{"isDeleted":1}`
- `{"role":1,"specialty":1,"rating":-1,"isVerified":1}`

## VideoCall (`videocalls`)

[Source](../src/models/VideoCall.model.js)

| Field | Type | Constraints and links |
| --- | --- | --- |
| `participants` | ObjectId[] | ref `User` |
| `roomId` | ObjectId | ref `ChatRoom` |
| `status` | String | `scheduled`, `initiated`, `ongoing`, `ended`, `missed` |
| `initiatedBy` | ObjectId | Required / ref `User` |
| `startedAt` | Date |  |
| `endedAt` | Date |  |
| `durationSeconds` | Number |  |
| `metadata` | Map |  |
| `metadata.$*` | String |  |
| `bookingId` | ObjectId | ref `Booking` |
| `assessmentId` | ObjectId | ref `Assessment` |
| `scheduledAt` | Date |  |
| `joinState` | Map |  |
| `joinState.$*` | Embedded |  |
| `joinState.$*.joinedAt` | Date |  |
| `joinState.$*.leftAt` | Date |  |
| `_id` | ObjectId |  |
| `createdAt` | Date |  |
| `updatedAt` | Date |  |
| `__v` | Number |  |

**Declared indexes**

- `{"bookingId":1}`
- `{"scheduledAt":1}`
- `{"participants":1,"status":1}`
